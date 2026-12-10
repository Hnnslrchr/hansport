// api/notify.js verteilt /api/push, /api/widget und /api/morning (Rewrites in vercel.json) richtig.
import fs from 'node:fs';
process.env.WIDGET_TOKEN = 'widget-token-test-123456';
process.env.CRON_SECRET = 'cron-secret-test-123456';
let bad = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const { GET, POST } = await import('../../api/notify.js');

ok((await GET(new Request('https://hs.example/api/notify?r=widget'))).status === 401, 'Rewrite ?r=widget landet beim Widget (ohne Schlüssel 401)');
ok((await GET(new Request('https://hs.example/api/widget'))).status === 401, 'ursprüngliche Adresse /api/widget landet beim Widget');
ok((await POST(new Request('https://hs.example/api/notify?r=morning', { method: 'POST' }))).status === 401, 'Rewrite ?r=morning landet bei der Morgen-Prüfung (ohne Schlüssel 401)');
ok((await GET(new Request('https://hs.example/api/notify?r=morning'))).status === 404, 'GET auf die Morgen-Prüfung: 404');
ok((await GET(new Request('https://hs.example/api/notify?r=constructor'))).status === 404, 'unbekannte Route: 404');
ok((await GET(new Request('https://hs.example/api/notify'))).status === 404, 'ohne Route: 404');

const v = JSON.parse(fs.readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
for (const n of ['push', 'widget', 'morning']) ok(v.rewrites.some((r) => r.source === '/api/' + n && r.destination === '/api/notify?r=' + n), 'Rewrite für /api/' + n);
const fns = fs.readdirSync(new URL('../../api/', import.meta.url)).filter((f) => f.endsWith('.js'));
ok(fns.length <= 12, 'höchstens 12 Funktionen für Vercel Hobby (' + fns.length + ')');

console.log(bad ? bad + ' Fehler' : 'Alles OK');
process.exit(bad ? 1 : 0);
