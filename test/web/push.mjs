// Web-Push: Abos speichern, senden, abgelaufene Abos entfernen; Service Worker kann Mitteilungen zeigen.
import { rmSync, mkdirSync, readFileSync } from 'node:fs';
import { checker } from './mock-health.mjs';

const DATA = '/tmp/hsdata-push';
rmSync(DATA, { recursive: true, force: true }); mkdirSync(DATA, { recursive: true });
process.env.HANSPORT_LOCAL_DATA = DATA;
process.env.VAPID_PUBLIC_KEY = 'BPub'; process.env.VAPID_PRIVATE_KEY = 'priv'; process.env.VAPID_SUBJECT = 'mailto:test@example.invalid';
const { check, done } = checker();
const { addSub, removeSub, sendAll, publicKey } = await import('../../lib/push.js');
const { getJson } = await import('../../lib/blob.js');

const sub = (n) => ({ endpoint: 'https://push.example/' + n, keys: { p256dh: 'k' + n, auth: 'a' + n } });
try {
  check(publicKey() === 'BPub', 'öffentlicher Schlüssel aus der Umgebung');
  await addSub(sub(1), 'iPhone');
  await addSub(sub(1), 'iPhone neu');
  let list = await getJson('sys/push-subs.json');
  check(list.length === 1 && list[0].label === 'iPhone neu', 'gleicher Endpunkt ersetzt den alten Eintrag');
  await addSub(sub(2), 'iPad');
  const seen = [];
  const sender = async (s, body) => {
    seen.push([s.endpoint, JSON.parse(body)]);
    if (s.endpoint.endsWith('/2')) { const e = new Error('gone'); e.statusCode = 410; throw e; }
    return { statusCode: 201 };
  };
  const r = await sendAll({ title: 'T', body: 'B', tag: 'x', url: '/#heute' }, { sender });
  check(r.sent === 1 && r.removed === 1, 'ein Gerät erreicht, abgelaufenes entfernt (' + JSON.stringify(r) + ')');
  check(seen[0][1].title === 'T' && seen[0][1].url === '/#heute', 'Inhalt kommt beim Gerät an');
  list = await getJson('sys/push-subs.json');
  check(list.length === 1 && list[0].endpoint.endsWith('/1'), 'nur das gültige Abo bleibt');
  const r2 = await sendAll({ title: 'T', body: 'B' }, { sender: async () => { const e = new Error('boom'); e.statusCode = 500; throw e; } });
  check(r2.sent === 0 && r2.removed === 0 && r2.failed === 1, 'andere Fehler: gezählt, Abo bleibt, keine Ausnahme');
  await removeSub(sub(1).endpoint);
  check(((await getJson('sys/push-subs.json')) || []).length === 0, 'Abmelden entfernt das Abo');
  const r3 = await sendAll({ title: 'T', body: 'B' }, { sender });
  check(r3.sent === 0, 'ohne Abos: nichts gesendet, keine Ausnahme');

  const sw = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
  check(sw.includes("addEventListener('push'"), 'Service Worker zeigt Mitteilungen');
  check(sw.includes("addEventListener('notificationclick'"), 'Service Worker öffnet hansport beim Antippen');
} catch (e) { console.error(e); check(false, 'Ausnahme: ' + e.message); }
done();
