// Morgen-Prüfung: Ein externer Zeitgeber ruft sie von 5:30 bis 9:30 alle 10 Minuten auf.
// Sobald der Schlaf von heute bei Garmin ist, gleicht sie ab wie die App, speichert, berechnet die
// Bereitschaft und schickt sie einmal am Tag an alle Geräte. Das Widget liest das Ergebnis.
import { readRaw, decode, emptyDb, write } from './db.js';
import { getJson, putJson } from './blob.js';
import { sendAll } from './push.js';
import { serverTransport } from './core-transport.js';
import { runCoreSync, readinessFor, recommendationFor } from './core/hansport-core.mjs';
import { READY_PATH as READY, romeDay } from './readiness-store.js';

const TZ = 'Europe/Rome';
const STATE = 'sys/push-state.json';
const FROM = '05:30', TO = '09:30';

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
  // Das Widget bekommt den Wert immer – auch ohne angemeldete Geräte oder bei gestörtem Push-Dienst
  await putJson(READY, { score: R.score, level: R.level.name, k: R.level.k, date: day, at: Date.now() });
  const res = await sendAll({ ...msg, tag: 'bereitschaft', url: '/#heute' }, sender ? { sender } : {});
  // Kein Gerät erreicht, weil der Push-Dienst gestört ist: nicht merken, der nächste Aufruf versucht es wieder
  if (res.sent === 0 && res.failed > 0) return { status: 'send_failed', score: R.score, level: R.level.name, ...res };
  // Erneut lesen: ein zweiter, gleichzeitiger Aufruf könnte schon gesendet haben (dann nur dessen Stand behalten)
  const st2 = (await getJson(STATE)) || {};
  if (st2.sentDay !== day) await putJson(STATE, { ...st2, sentDay: day, sentAt: Date.now(), sent: res.sent });
  return { status: 'sent', score: R.score, level: R.level.name, ...res };
}
