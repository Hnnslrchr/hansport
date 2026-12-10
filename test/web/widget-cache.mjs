// Widget-Adresse: liest den Speicher höchstens alle 10 Minuten je Server-Instanz (Hobby-Kontingent schonen).
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { checker, romeToday } from './mock-health.mjs';

const DATA = '/tmp/hsdata-widget-cache';
rmSync(DATA, { recursive: true, force: true }); mkdirSync(DATA + '/sys', { recursive: true });
process.env.HANSPORT_LOCAL_DATA = DATA;
process.env.WIDGET_TOKEN = 'widget-token-test-123456';
const { check, done } = checker();
const { GET } = await import('../../lib/routes/widget.js');
const call = async () => (await GET(new Request('https://hs.example/api/widget', { headers: { authorization: 'Bearer widget-token-test-123456' } }))).json();
writeFileSync(DATA + '/sys/readiness.json', JSON.stringify({ score: 70, level: 'Normal', date: romeToday(), at: 1 }));
check((await call()).score === 70, 'erster Abruf liest den Speicher');
writeFileSync(DATA + '/sys/readiness.json', JSON.stringify({ score: 90, level: 'Intensiv', date: romeToday(), at: 2 }));
check((await call()).score === 70, 'zweiter Abruf kurz danach kommt aus dem Zwischenspeicher');
const src = (await import('node:fs')).readFileSync(new URL('../../tools/scriptable/hansport-widget.js', import.meta.url), 'utf8');
check(/refreshAfterDate = new Date\(Date\.now\(\) \+ 30 \* 60 \* 1000\)/.test(src), 'Widget fragt höchstens alle 30 Minuten');
done();
