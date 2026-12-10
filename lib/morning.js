// Morgen-Prüfung: Ein externer Zeitgeber ruft sie von 5:30 bis 9:30 alle 10 Minuten auf.
// Sobald der Schlaf von heute bei Garmin ist, gleicht sie ab wie die App, speichert, berechnet die
// Bereitschaft und schickt sie einmal am Tag an alle Geräte. Das Widget liest das Ergebnis.
import { readRaw, decode, emptyDb, write } from './db.js';
import { getJson, putJson } from './blob.js';
import { sendAll } from './push.js';
import { serverTransport } from './core-transport.js';
import { runCoreSync, readinessFor, recommendationFor } from './core/hansport-core.mjs';

const TZ = 'Europe/Rome';
const STATE = 'sys/push-state.json';
export const READY = 'sys/readiness.json';
const FROM = '05:30', TO = '09:30';

export const romeDay = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(now);
const romeHm = (now) => new Intl.DateTimeFormat('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
const hmm = (m) => Math.floor(m / 60) + ':' + String(Math.round(m % 60)).padStart(2, '0');
const kg = (v) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v);

// Titel und Text der Mitteilung (Wortwahl wie die Empfehlung in der App)
export function morningMessage(R, rec, row) {
  const bits = [];
  const sl = row && row.sl && row.sl.total != null ? row.sl.total : row && row.slMin;
  if (sl != null) bits.push('Schlaf ' + hmm(sl) + ' h');
  const hrv = (R.parts || []).find((p) => p.k === 'hrv');
  if (hrv && hrv.z != null) bits.push('HRV ' + (hrv.z < -1.2 ? 'deutlich unter' : hrv.z < -0.3 ? 'unter' : hrv.z > 1.2 ? 'deutlich über' : hrv.z > 0.3 ? 'über' : 'nahe') + ' deiner Basis');
  if (row && row.weight != null) bits.push(kg(row.weight) + ' kg');
  const advice = (rec && (rec.planNote || rec.line)) || '';
  let body = (bits.length ? bits.join(', ') + '. ' : '') + advice;
  if (body.length > 178) { const cut = body.slice(0, 178); const i = cut.lastIndexOf('. '); body = i > 40 ? cut.slice(0, i + 1) : cut.slice(0, 177) + '…'; }
  return { title: 'Bereitschaft ' + R.score + ' · ' + R.level.name, body };
}

// deps (für Tests): sender, readDb, beforeWrite, transport
export async function runMorning({ now = new Date(), deps = {} } = {}) {
  const { sender, readDb = () => readRaw(), beforeWrite, transport = serverTransport } = deps;
  const hm = romeHm(now);
  if (hm < FROM || hm > TO) return { status: 'outside' };
  const day = romeDay(now);
  const st = (await getJson(STATE)) || {};
  if (st.sentDay === day) return { status: 'done' };
  const raw = await readDb();
  const dbo = raw && raw.body ? decode(raw.body) : emptyDb();
  const set = (dbo.colls.settings && dbo.colls.settings.main) || {};
  if (set.notify && set.notify.morning === false) return { status: 'off' };
  let r;
  try { r = await runCoreSync({ dbo, transport }); }
  catch (e) {
    console.warn('[morning] ' + ((e && e.code) || 'error') + ': ' + String((e && e.message) || e).slice(0, 200));
    return { status: 'error', code: (e && e.code) || 'unknown' };
  }
  if (beforeWrite) await beforeWrite();
  if (r.ops.length) await write(r.ops);
  const row = r.health.map[day];
  const hasSleep = row && ((row.sl && row.sl.total) || row.slMin);
  const R = hasSleep ? readinessFor(r.health, day) : null;
  if (!R || R.date !== day) return { status: 'waiting' };
  const rec = recommendationFor(R, r.health, day, r.plan);
  const msg = morningMessage(R, rec, row);
  const res = await sendAll({ ...msg, tag: 'bereitschaft', url: '/#heute' }, sender ? { sender } : {});
  await putJson(READY, { score: R.score, level: R.level.name, k: R.level.k, date: day, at: Date.now() });
  await putJson(STATE, { ...st, sentDay: day, sentAt: Date.now(), sent: res.sent });
  return { status: 'sent', score: R.score, level: R.level.name, ...res };
}
