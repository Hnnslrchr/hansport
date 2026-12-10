// Morgen-Prüfung: sendet die Bereitschaft einmal am Tag, sobald der Schlaf von heute bei Garmin ist.
import { rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { startMock, mockEnv, checker, romeToday } from './mock-health.mjs';

const PORT = 8792, DATA = '/tmp/hsdata-morning';
const reset = () => {
  rmSync(DATA, { recursive: true, force: true }); mkdirSync(DATA + '/sys', { recursive: true });
  writeFileSync(DATA + '/sys/withings.json', JSON.stringify({ access: 'wtok', refresh: 'r', exp: Date.now() + 3600_000, userid: '1', at: Date.now() }));
};
reset();
mockEnv(PORT, DATA);
process.env.CRON_SECRET = 'cron-secret-test';
const mock = await startMock(PORT, { sleepToday: false, hrvToday: false });
const { check, done } = checker();
const { runMorning, morningMessage } = await import('../../lib/morning.js');
const { getJson, putJson } = await import('../../lib/blob.js');
const db = await import('../../lib/db.js');
const { POST } = await import('../../lib/routes/morning.js');

// Uhrzeit heute in Rom → Date
const at = (hhmm) => { const d = romeToday(); for (const off of ['+01:00', '+02:00']) { const t = new Date(d + 'T' + hhmm + ':00' + off); if (new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(t) === hhmm) return t; } throw new Error('Zeit'); };
let sent = [];
let reads = 0;
const deps = () => ({
  sender: async (s, body) => { sent.push(JSON.parse(body)); },
  readDb: async () => { reads++; return db.readRaw(); },
});
const sub = { endpoint: 'https://push.example/1', keys: { p256dh: 'k', auth: 'a' } };
const addSub = async () => putJson('sys/push-subs.json', [{ ...sub, label: 't', at: 1 }]);
const calls = () => Object.values(mock.calls).reduce((a, b) => a + b, 0);
const dbDoc = async (c, id) => { const r = await db.readRaw(); return r && r.body ? (db.decode(r.body).colls[c] || {})[id] : undefined; };

try {
  await addSub();
  // außerhalb des Zeitfensters: nichts tun
  let r = await runMorning({ now: at('04:50'), deps: deps() });
  check(r.status === 'outside' && reads === 0 && calls() === 0, 'vor 5:30: nichts gelesen, nichts abgefragt (' + r.status + ')');
  r = await runMorning({ now: at('09:45'), deps: deps() });
  check(r.status === 'outside', 'nach 9:30: nichts tun');

  // Schlaf noch nicht da
  await db.write([{ path: 'journal/x', op: 'set', data: { note: 'bleibt' } }]);
  r = await runMorning({ now: at('06:00'), deps: deps() });
  check(r.status === 'waiting', 'ohne Schlaf von heute: warten (' + r.status + ')');
  check(sent.length === 0, 'ohne Schlaf: nichts gesendet');
  check(!((await getJson('sys/push-state.json')) || {}).sentDay, 'ohne Schlaf: Tag nicht als gesendet gemerkt');
  check(!!(await dbDoc('meta', 'health')), 'Abgleich trotzdem gespeichert (App ist beim Öffnen aktuell)');

  // Schlaf da, HRV von heute fehlt noch, Gewicht nur gestern
  mock.set({ sleepToday: true, hrvToday: false, weightYesterday: true });
  r = await runMorning({ now: at('06:10'), deps: { ...deps(), beforeWrite: () => db.write([{ path: 'journal/y', op: 'set', data: { note: 'gleichzeitig' } }]) } });
  check(r.status === 'sent', 'Schlaf da: gesendet (' + r.status + (r.code ? ' ' + r.code : '') + ')');
  check(sent.length === 1 && /^Bereitschaft \d+ · (Ruhe|Locker|Normal|Intensiv)$/.test(sent[0].title), 'Titel „Bereitschaft <Wert> · <Stufe>“ (' + (sent[0] && sent[0].title) + ')');
  check(sent[0] && /^Schlaf \d+:\d\d h/.test(sent[0].body), 'Text beginnt mit dem Schlaf (' + (sent[0] && sent[0].body) + ')');
  check(sent[0] && !/kg/.test(sent[0].body), 'Gewicht von gestern steht nicht drin');
  check(sent[0] && !/HRV/.test(sent[0].body), 'ohne HRV von heute: kein HRV-Satz');
  check(sent[0] && sent[0].body.length <= 178, 'Text höchstens 178 Zeichen');
  check(sent[0] && sent[0].url === '/#heute' && sent[0].tag === 'bereitschaft', 'öffnet „Heute“');
  const rd = await getJson('sys/readiness.json');
  check(rd && rd.date === romeToday() && rd.score === r.score && typeof rd.level === 'string', 'Bereitschaft fürs Widget abgelegt');
  check((await dbDoc('journal', 'x')) && (await dbDoc('journal', 'y')), 'gleichzeitige und frühere Änderungen bleiben erhalten');
  const H = await dbDoc('health', romeToday().slice(0, 7));
  check(H && H.days[romeToday()] && H.days[romeToday()].rdy === r.score, 'App zeigt denselben Wert (gespeicherte Bereitschaft = gesendete)');

  // gleich danach noch einmal: nichts mehr
  reads = 0; const c0 = calls();
  r = await runMorning({ now: at('06:20'), deps: deps() });
  check(r.status === 'done' && sent.length === 1 && reads === 0 && calls() === c0, 'zweiter Aufruf am selben Tag: nichts gelesen, nichts gesendet');

  // Gewicht heute gemessen, HRV da
  await putJson('sys/push-state.json', {});
  mock.set({ hrvToday: true, weightToday: true });
  r = await runMorning({ now: at('07:00'), deps: deps() });
  check(r.status === 'sent' && /72,4 kg/.test(sent[1].body), 'Gewicht von heute steht drin (' + (sent[1] && sent[1].body) + ')');
  check(/HRV/.test(sent[1].body), 'mit HRV von heute: HRV-Satz');

  // Schalter auf einem Gerät aus (alte globale Einstellung): Widget und andere Geräte laufen weiter
  await putJson('sys/push-state.json', {});
  await db.write([{ path: 'settings/main', op: 'set', data: { notify: { morning: false } } }]);
  r = await runMorning({ now: at('07:10'), deps: deps() });
  check(r.status === 'sent' && sent.length === 3, 'alter Aus-Schalter hält die anderen Geräte nicht auf (' + r.status + ')');
  await db.write([{ path: 'settings/main', op: 'set', data: {} }]);

  // kein Gerät angemeldet: Widget bekommt trotzdem den Wert von heute
  await putJson('sys/push-subs.json', []);
  await putJson('sys/push-state.json', {});
  await putJson('sys/readiness.json', { score: 1, level: 'Ruhe', date: '2000-01-01', at: 1 });
  r = await runMorning({ now: at('07:12'), deps: deps() });
  check(r.status === 'sent' && r.sent === 0 && ((await getJson('sys/readiness.json')) || {}).date === romeToday(), 'ohne Geräte: Bereitschaft fürs Widget trotzdem abgelegt');
  await addSub();

  // Push-Dienst vorübergehend gestört: Tag nicht als gesendet merken, nächster Aufruf versucht es wieder
  await putJson('sys/push-state.json', {});
  r = await runMorning({ now: at('07:14'), deps: { ...deps(), sender: async () => { const e = new Error('down'); e.statusCode = 503; throw e; } } });
  check(r.status === 'send_failed' && !((await getJson('sys/push-state.json')) || {}).sentDay, 'Push-Dienst gestört: später neuer Versuch (' + r.status + ')');
  check(((await getJson('sys/readiness.json')) || {}).date === romeToday(), 'Push-Dienst gestört: Widget hat den Wert trotzdem');
  r = await runMorning({ now: at('07:16'), deps: deps() });
  check(r.status === 'sent' && sent.length === 4, 'nächster Aufruf sendet');

  // Garmin-Störung
  mock.set({ down: true });
  await putJson('sys/push-state.json', {});
  r = await runMorning({ now: at('07:20'), deps: deps() });
  check(r.status === 'error' && sent.length === 4 && !((await getJson('sys/push-state.json')) || {}).sentDay, 'Garmin-Störung: Fehler, nichts gesendet, später neuer Versuch (' + r.status + ')');
  mock.set({ down: false });

  // Text-Bausteine direkt
  const m = morningMessage({ score: 82, level: { name: 'Intensiv' }, parts: [{ k: 'hrv', z: 0.8 }] }, { line: 'Intervalle oder eine lange Ausfahrt passen.', planNote: null }, { sl: { total: 468 }, weight: 72.4 });
  check(m.title === 'Bereitschaft 82 · Intensiv' && m.body === 'Schlaf 7:48 h, HRV über deiner Basis, 72,4 kg. Intervalle oder eine lange Ausfahrt passen.', 'Text wie im Design (' + m.body + ')');

  // Adresse: falscher Schlüssel
  const req = (auth) => new Request('https://hs.example/api/morning', { method: 'POST', headers: auth ? { authorization: auth } : {} });
  check((await POST(req('Bearer falsch'))).status === 401, 'falscher Schlüssel: 401');
  check((await POST(req(null))).status === 401, 'ohne Schlüssel: 401');
} catch (e) { console.error(e); check(false, 'Ausnahme: ' + e.message); }
await mock.close();
done();
