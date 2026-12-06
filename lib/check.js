// Systemcheck (aus api/status.js mit ?check=1): prüft jede Verbindung mit einem echten Aufruf und
// meldet je Quelle Zustand, Dauer und – klemmt es – den nächsten Schritt. Nie Schlüssel, nur
// Ja/Nein und Fehlertext. Liegt in lib/, weil der Hobby-Plan nur 12 Serverless-Funktionen erlaubt.
import { garminConfigured, garminFetch } from './garmin.js';
import { withingsConfigured, status as wStatus, measures } from './withings.js';
import { adConfigured, adTool } from './athletedata.js';
import { readRaw, decode } from './db.js';

const TIMEOUT = 12000;
const ymd = (d) => new Date(d).toISOString().slice(0, 10);

// Jede Prüfung bekommt dieselbe Form, damit die App sie gleich darstellen kann.
async function probe(id, name, fn) {
  const t0 = Date.now();
  const out = { id, name, ok: false, ms: 0 };
  try {
    const r = await Promise.race([
      fn(),
      new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('Zeitüberschreitung nach ' + Math.round(TIMEOUT / 1000) + ' s'), { code: 'timeout' })), TIMEOUT)),
    ]);
    Object.assign(out, { ok: true }, r && typeof r === 'object' ? r : {});
  } catch (e) {
    out.ok = false;
    out.code = (e && e.code) || 'error';
    out.msg = String((e && e.message) || e).slice(0, 220);
    out.hint = hintFor(out.code);
  }
  out.ms = Date.now() - t0;
  return out;
}

function hintFor(code) {
  switch (code) {
    case 'garmin_key_invalid': return 'Im Garmin-Entwicklerportal einen neuen Schlüssel erzeugen und in Vercel als GARMIN_API_KEY eintragen.';
    case 'garmin_token_unavailable':
    case 'garmin_unavailable': return 'Störung bei Garmin. Der Abgleich holt die Werte nach, sobald Garmin wieder antwortet.';
    case 'garmin_throttled': return 'Garmin drosselt gerade. In einigen Minuten erneut prüfen.';
    case 'withings_auth_failed': return 'Withings neu verbinden (Datenquellen → Mit Withings verbinden).';
    case 'coach_key_invalid': return 'Neuen Claude-API-Schlüssel in Vercel als ANTHROPIC_API_KEY eintragen.';
    case 'timeout': return 'Die Quelle hat nicht rechtzeitig geantwortet. Später erneut prüfen.';
    default: return null;
  }
}

export async function runCheck() {
  const items = await Promise.all([
    probe('speicher', 'Speicher', async () => {
      const raw = await readRaw();
      if (!raw || !raw.body) return { detail: 'noch leer' };
      const db = decode(raw.body);
      const colls = Object.keys(db.colls || {}).length;
      return { detail: Math.round(raw.body.length / 1024) + ' KB · ' + colls + ' Bereiche · Stand ' + (db.at ? new Date(db.at).toISOString().slice(0, 16).replace('T', ' ') : 'unbekannt') };
    }),
    probe('garmin', 'Garmin', async () => {
      if (!garminConfigured()) return { configured: false };
      // Echter Datenabruf, nicht nur das Token: ein Tag Tageswerte ist der kleinste sinnvolle Aufruf.
      const d = ymd(Date.now() - 86400000);
      const r = await garminFetch('/usersummary-service/usersummary/daily', { calendarDate: d });
      const has = r && (Array.isArray(r) ? r.length : Object.keys(r).length);
      return { configured: true, detail: has ? 'Token und Tageswerte für ' + d : 'Token gültig, für ' + d + ' keine Werte' };
    }),
    probe('withings', 'Withings', async () => {
      if (!withingsConfigured()) return { configured: false };
      const s = await wStatus();
      if (!s || !s.connected) return { ok: false, code: 'withings_not_connected', msg: 'Nicht verbunden.', hint: 'Datenquellen → Mit Withings verbinden.', configured: true };
      const now = Math.floor(Date.now() / 1000);
      const m = await measures(now - 30 * 86400, now);
      const n = Array.isArray(m) ? m.length : 0;
      return { configured: true, detail: n ? n + (n === 1 ? ' Messung' : ' Messungen') + ' in 30 Tagen' : 'verbunden, in 30 Tagen keine Messung' };
    }),
    probe('coach', 'Coach (Claude)', async () => {
      const key = process.env.ANTHROPIC_API_KEY;
      if (!key) return { configured: false };
      const base = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
      const r = await fetch(base + '/v1/models?limit=1', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } });
      if (!r.ok) {
        const t = (await r.text()).replace(/\s+/g, ' ').slice(0, 160);
        const e = new Error('Die Claude-API antwortet mit HTTP ' + r.status + '. ' + t);
        e.code = r.status === 401 || r.status === 403 ? 'coach_key_invalid' : 'coach_unavailable';
        throw e;
      }
      return { configured: true, detail: 'Schlüssel gültig · Modell ' + (process.env.COACH_MODEL || 'claude-sonnet-5-5') };
    }),
    probe('athletedata', 'athletedata', async () => {
      if (!adConfigured()) return { configured: false };
      const r = await adTool('athletedata_subscription_status', {});
      const t = Array.isArray(r && r.content) ? r.content.map((c) => c && c.text).filter(Boolean).join(' ') : '';
      return { configured: true, detail: (/plan is ([A-Z]+)/.exec(t) || [])[1] ? 'Plan ' + (/plan is ([A-Z]+)/.exec(t) || [])[1] : 'erreichbar' };
    }),
  ]);
  return { at: Date.now(), region: process.env.VERCEL_REGION || null, items };
}
