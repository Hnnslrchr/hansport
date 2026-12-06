// Garmin Personal API: API-Schlüssel (GARMIN_API_KEY) gegen ein Zugriffstoken tauschen (ca. 24 h gültig)
// und nur freigegebene, lesende Endpunkte abfragen.
import { AppError } from './http.js';
import { getJson, putJson } from './blob.js';

const BASE = () => (process.env.GARMIN_BASE_URL || 'https://personal.connectapi.garmin.com').replace(/\/$/, '');
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const TOKEN_CACHE = 'sys/garmin-token.json';

// Nur diese Pfade dürfen abgefragt werden (alles nur lesend)
export const ALLOWED = [
  /^\/usersummary-service\/v2\/dailysummaries$/,
  /^\/usersummary-service\/usersummary\/daily$/,
  /^\/usersummary-service\/stats\/(steps|stress|hydration)\/daily\/\d{4}-\d\d-\d\d\/\d{4}-\d\d-\d\d$/,
  /^\/sleep-service\/sleep\/dailySleep$/,
  /^\/sleep-service\/sleep\/dailySleepSummariesByDate$/,
  /^\/hrv-service\/hrv\/\d{4}-\d\d-\d\d$/,
  /^\/hrv-service\/hrv\/daily\/\d{4}-\d\d-\d\d\/\d{4}-\d\d-\d\d$/,
  /^\/wellness-service\/wellness\/bodyBattery\/reports\/daily$/,
  /^\/wellness-service\/wellness\/dailyHeartRate$/,
  /^\/metrics-service\/metrics\/maxmet\/daily\/\d{4}-\d\d-\d\d\/\d{4}-\d\d-\d\d$/,
  /^\/fitnessage-service\/fitnessage\/v2\/\d{4}-\d\d-\d\d$/,
  /^\/weight-service\/weight\/range\/\d{4}-\d\d-\d\d\/\d{4}-\d\d-\d\d$/,
  /^\/goal-service\/goal\/user\/effective\/weightgoal\/\d{4}-\d\d-\d\d\/\d{4}-\d\d-\d\d$/,
  /^\/userprofile-service\/userprofile\/settings$/,
  /^\/biometric-service\/heartRateZones\/v2$/,
  /^\/activitylist-service\/activities\/search\/activities$/,
  /^\/activity-service\/activity\/\d{1,15}$/,
  /^\/activity-service\/activity\/\d{1,15}\/workouts$/,
];

let mem = null; // { jwt, exp }
let pending = null; // laufender Tokenabruf, damit gleichzeitige Abfragen einen teilen
let failed = null; // { at, err } – gescheiterter Abruf, kurz gemerkt
const FAIL_MS = 20000;

function jwtExp(jwt) {
  try {
    const p = JSON.parse(Buffer.from(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (p && p.exp) return p.exp * 1000;
  } catch (e) { /* kein JWT-Format */ }
  return Date.now() + 20 * 3600 * 1000;
}

export const garminConfigured = () => !!process.env.GARMIN_API_KEY;

async function fetchToken() {
  const key = process.env.GARMIN_API_KEY;
  if (!key) throw new AppError('garmin_not_configured', 'Der Garmin-Schlüssel fehlt. Trage GARMIN_API_KEY in Vercel ein.', 503);
  // Eine kurze Störung bei Garmin (5xx) oder ein abgebrochener Aufruf ist oft gleich wieder vorbei:
  // ein zweiter Versuch nach 1,2 s, bevor der Abgleich aufgibt. Ein abgelehnter Schlüssel wird nicht wiederholt.
  let r = null, netErr = null;
  for (let i = 0; i < 2; i++) {
    if (i) await new Promise((s) => setTimeout(s, 1200));
    try { r = await fetch(BASE() + TOKEN_PATH, { method: 'POST', headers: { Accept: '*/*', Authorization: 'ApiKey ' + key.trim() } }); netErr = null; }
    catch (e) { r = null; netErr = e; }
    if (r && r.status < 500) break;
  }
  if (!r) throw new AppError('garmin_unavailable', 'Garmin ist nicht erreichbar' + (netErr && netErr.message ? ' (' + String(netErr.message).slice(0, 80) + ')' : '') + '.', 502);
  const txt = (await r.text()).trim();
  // Der Grund steht im Status: 401/403 ist der Schlüssel, 429 Drosselung, 5xx eine Störung bei Garmin.
  // Vorher hieß jeder Fehler „Garmin lehnt den Schlüssel ab“ – das führte bei HTTP 500 in die falsche Richtung.
  if (!r.ok) {
    const hint = txt ? ' Antwort: ' + txt.replace(/\s+/g, ' ').slice(0, 160) : '';
    if (r.status === 401 || r.status === 403) throw new AppError('garmin_key_invalid', 'Garmin lehnt den Schlüssel ab (HTTP ' + r.status + ').' + hint, 502);
    if (r.status === 429) {
      const m = /retryInSeconds"?\s*[:=]\s*(\d+)/i.exec(txt) || /(\d+)/.exec(r.headers.get('retry-after') || '');
      const wait = m ? +m[1] : 60;
      throw new AppError('garmin_rate_limited', 'Garmin drosselt die Abfragen für ' + wait + ' s.', 429, { retry: wait });
    }
    if (r.status >= 500) throw new AppError('garmin_token_unavailable', 'Garmin gibt gerade kein Token aus (HTTP ' + r.status + ').' + hint, 502);
    throw new AppError('garmin_token_failed', 'Tokenabruf bei Garmin fehlgeschlagen (HTTP ' + r.status + ').' + hint, 502);
  }
  let jwt = txt;
  try { const j = JSON.parse(txt); jwt = (j && (j.accessToken || j.access_token || j.token)) || (typeof j === 'string' ? j : txt); } catch (e) { /* reiner Text */ }
  if (!jwt || jwt.length < 20) throw new AppError('garmin_token_failed', 'Garmin hat kein Token geliefert.', 502);
  mem = { jwt, exp: jwtExp(jwt) };
  failed = null;
  try { await putJson(TOKEN_CACHE, mem); } catch (e) { /* Zwischenspeicher optional */ }
  return mem.jwt;
}

async function token(force = false) {
  if (!force && mem && mem.exp > Date.now() + 120000) return mem.jwt;
  // Ein Abgleich löst viele Abfragen aus; ohne das hier fragt jede einzelne erneut nach einem Token
  // und alle scheitern gleich. „Verbindung testen“ (force) geht immer wirklich zu Garmin.
  if (!force && failed && Date.now() - failed.at < FAIL_MS) throw failed.err;
  if (!force && !mem) {
    try { const c = await getJson(TOKEN_CACHE); if (c && c.jwt && c.exp > Date.now() + 120000) { mem = c; return c.jwt; } } catch (e) { /* weiter */ }
  }
  if (!force && pending) return pending;
  pending = fetchToken().catch((e) => { failed = { at: Date.now(), err: e }; throw e; }).finally(() => { pending = null; });
  return pending;
}

export function checkPath(path) {
  if (typeof path !== 'string' || !ALLOWED.some((re) => re.test(path))) throw new AppError('not_allowed', 'Dieser Garmin-Endpunkt ist nicht freigegeben.', 400);
}

// Abfrage mit einem Wiederholversuch bei abgelaufenem Token und bei Drosselung
export async function garminFetch(path, query = {}, { raw = false } = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v != null && v !== '') qs.append(k, String(v));
  const url = BASE() + path + (qs.toString() ? '?' + qs : '');
  let force = false;
  for (let i = 0; i < 3; i++) {
    const jwt = await token(force);
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + jwt, Accept: raw ? '*/*' : 'application/json' } });
    if (r.status === 401 && !force) { force = true; continue; }
    if (r.status === 429) {
      // Garmin nennt die Wartezeit (retryInSeconds); kurze Pausen hier abwarten, längere an die App melden
      const t = (await r.text()).slice(0, 300);
      const m = /retryInSeconds"?\s*[:=]\s*(\d+)/i.exec(t) || /(\d+)/.exec(r.headers.get('retry-after') || '');
      const wait = m ? +m[1] : 30;
      if (wait <= 4 && i < 2) { await new Promise((s) => setTimeout(s, (wait + 0.5) * 1000)); continue; }
      throw new AppError('garmin_rate_limited', 'Garmin drosselt die Abfragen für ' + wait + ' s.', 429, { retry: wait });
    }
    if (r.status === 204 || r.status === 404) return raw ? null : { _empty: true, status: r.status };
    if (!r.ok) {
      const t = (await r.text()).slice(0, 300);
      throw new AppError('garmin_http_' + r.status, 'Garmin antwortet mit HTTP ' + r.status + (t ? ': ' + t : ''), 502);
    }
    if (raw) return Buffer.from(await r.arrayBuffer());
    const t = await r.text();
    if (!t) return { _empty: true, status: r.status };
    try { return JSON.parse(t); } catch (e) { return { _text: t.slice(0, 2000) }; }
  }
  throw new AppError('garmin_unavailable', 'Garmin ist gerade nicht erreichbar.', 502);
}

export async function garminPing() {
  await token(true);
  return true;
}
