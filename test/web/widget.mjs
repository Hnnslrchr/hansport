// Widget-Schnittstelle: liefert nur die Bereitschaft, nur mit eigenem Schlüssel.
import { rmSync, mkdirSync, readFileSync } from 'node:fs';
import { checker, romeToday } from './mock-health.mjs';

const DATA = '/tmp/hsdata-widget';
rmSync(DATA, { recursive: true, force: true }); mkdirSync(DATA + '/sys', { recursive: true });
process.env.HANSPORT_LOCAL_DATA = DATA;
process.env.WIDGET_TOKEN = 'widget-token-test-123456';
const { check, done } = checker();
let n = 0; // je Fall eine frische Server-Instanz (die Adresse merkt sich den Wert 10 Minuten)
const { putJson } = await import('../../lib/blob.js');
const call = async (auth) => { const { GET } = await import('../../lib/routes/widget.js?i=' + n++); const r = await GET(new Request('https://hs.example/api/widget', { headers: auth ? { authorization: auth } : {} })); return { s: r.status, h: r.headers, j: await r.json().catch(() => null) }; };
const yesterday = (() => { const d = new Date(romeToday() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();

try {
  check((await call('Bearer falsch')).s === 401, 'falscher Schlüssel: 401');
  check((await call(null)).s === 401, 'ohne Schlüssel: 401');
  let r = await call('Bearer widget-token-test-123456');
  check(r.s === 200 && r.j.score === null && r.j.stale === true, 'noch keine Bereitschaft: leer und veraltet');
  await putJson('sys/readiness.json', { score: 82, level: 'Intensiv', k: 'intensiv', date: romeToday(), at: 1 });
  r = await call('Bearer widget-token-test-123456');
  check(r.j.score === 82 && r.j.level === 'Intensiv' && r.j.stale === false, 'Wert von heute: nicht veraltet');
  check(Object.keys(r.j).sort().join() === 'at,date,level,score,stale', 'nur die fünf Felder (' + Object.keys(r.j) + ')');
  check(r.h.get('cache-control') === 'no-store', 'nicht zwischenspeichern');
  await putJson('sys/readiness.json', { score: 64, level: 'Normal', k: 'normal', date: yesterday, at: 1 });
  r = await call('Bearer widget-token-test-123456');
  check(r.j.score === 64 && r.j.stale === true, 'Wert von gestern: veraltet');
  const src = readFileSync(new URL('../../tools/scriptable/hansport-widget.js', import.meta.url), 'utf8');
  check(src.includes('__ORIGIN__') && src.includes('__TOKEN__'), 'Skript-Vorlage mit Platzhaltern');
  check(!/\beval\s*\(|new Function/.test(src), 'Skript ohne eval');
  check(['accessoryCircular', 'accessoryRectangular', 'accessoryInline'].every((f) => src.includes(f)), 'Skript zeichnet alle drei Sperrbildschirm-Größen');
} catch (e) { console.error(e); check(false, 'Ausnahme: ' + e.message); }
done();
