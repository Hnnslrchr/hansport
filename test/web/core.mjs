// Kern ohne Oberfläche: derselbe Abgleich wie in der App, auf dem Server ausgeführt.
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { startMock, mockEnv, checker } from './mock-health.mjs';

const PORT = 8791, DATA = '/tmp/hsdata-core';
rmSync(DATA, { recursive: true, force: true }); mkdirSync(DATA + '/sys', { recursive: true });
writeFileSync(DATA + '/sys/withings.json', JSON.stringify({ access: 'wtok', refresh: 'r', exp: Date.now() + 3600_000, userid: '1', at: Date.now() }));
mockEnv(PORT, DATA);
const mock = await startMock(PORT);
const { check, done } = checker();
const { runCoreSync, readinessFor, recommendationFor, LEVELS } = await import('../../lib/core/hansport-core.mjs');
const { serverTransport } = await import('../../lib/core-transport.js');
const { emptyDb } = await import('../../lib/db.js');

try {
  const r = await runCoreSync({ dbo: emptyDb(), transport: serverTransport });
  const ops = r.ops;
  check(ops.some((o) => o.path.startsWith('health/')), 'Gesundheitstage werden geschrieben');
  check(ops.some((o) => o.path.startsWith('acts/')), 'Aktivitäten werden geschrieben');
  check(ops.some((o) => o.path === 'meta/health'), 'meta/health wird geschrieben');
  const R = readinessFor(r.health, mock.today);
  check(R && R.score >= 0 && R.score <= 100, 'Bereitschaft für heute zwischen 0 und 100 (' + (R && R.score) + ')');
  check(R && R.parts.some((p) => p.k === 'load'), 'Belastung aus den Aktivitäten fließt ein');
  check(!!recommendationFor(R, r.health, mock.today, r.plan), 'Empfehlung vorhanden');
  check(Array.isArray(LEVELS) && LEVELS.length === 4, 'Stufen exportiert');
  check(!Object.keys(mock.calls).some((k) => k.startsWith('/download-service')), 'keine FIT-Downloads');

  // athletedata in den Einstellungen eingeschaltet: trotzdem direkt Garmin, Einstellungen unverändert
  const dbo = emptyDb();
  dbo.colls.settings = { main: { sources: { athletedata: true } } };
  const before = mock.calls['/sleep-service/sleep/dailySleepSummariesByDate'] || 0;
  const r2 = await runCoreSync({ dbo, transport: serverTransport });
  check((mock.calls['/sleep-service/sleep/dailySleepSummariesByDate'] || 0) > before, 'mit athletedata-Schalter trotzdem direkt Garmin');
  check(!r2.ops.some((o) => o.path === 'settings/main'), 'settings/main wird nicht verändert');
  check(r2.settings && r2.settings.sources && r2.settings.sources.athletedata === true, 'Einstellungen im Ergebnis wie gespeichert');

  // zweiter Lauf auf dem Ergebnis des ersten: nur die letzten Tage, keine Fehler
  const dbo3 = emptyDb();
  for (const o of ops) { const [c, id] = o.path.split('/'); (dbo3.colls[c] ||= {})[id] = o.data; }
  const r3 = await runCoreSync({ dbo: dbo3, transport: serverTransport });
  check(readinessFor(r3.health, mock.today).score === R.score, 'zweiter Lauf: gleicher Wert');
} catch (e) { console.error(e); check(false, 'Ausnahme: ' + e.message); }
await mock.close();
done();
