// api/hub.js verteilt /api/push, /api/widget, /api/morning und /api/logout (Rewrites in vercel.json) richtig.
import fs from 'node:fs';
process.env.WIDGET_TOKEN = 'widget-token-test-123456';
process.env.CRON_SECRET = 'cron-secret-test-123456';
let bad = 0;
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const { GET, POST } = await import('../../api/hub.js');

ok((await GET(new Request('https://hs.example/api/hub?r=widget'))).status === 401, 'Rewrite ?r=widget landet beim Widget (ohne Schlüssel 401)');
ok((await GET(new Request('https://hs.example/api/widget'))).status === 401, 'ursprüngliche Adresse /api/widget landet beim Widget');
ok((await POST(new Request('https://hs.example/api/hub?r=morning', { method: 'POST' }))).status === 401, 'Rewrite ?r=morning landet bei der Morgen-Prüfung (ohne Schlüssel 401)');
ok((await GET(new Request('https://hs.example/api/hub?r=morning'))).status === 404, 'GET auf die Morgen-Prüfung: 404');
ok((await GET(new Request('https://hs.example/api/hub?r=constructor'))).status === 404, 'unbekannte Route: 404');
ok((await GET(new Request('https://hs.example/api/hub'))).status === 404, 'ohne Route: 404');

const v = JSON.parse(fs.readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
for (const n of ['push', 'widget', 'morning', 'logout']) ok(v.rewrites.some((r) => r.source === '/api/' + n && r.destination === '/api/hub?r=' + n), 'Rewrite für /api/' + n);
const fns = fs.readdirSync(new URL('../../api/', import.meta.url)).filter((f) => f.endsWith('.js'));
const mw = fs.existsSync(new URL('../../middleware.js', import.meta.url)) ? 1 : 0;
ok(fns.length + mw <= 12, 'höchstens 12 Funktionen für Vercel Hobby, Middleware mitgezählt (' + (fns.length + mw) + ')');
const lo = await GET(new Request('https://hs.example/api/hub?r=logout'));
ok(lo.status === 302 && lo.headers.get('location') === '/login.html' && /Max-Age=0|Expires=/i.test(lo.headers.get('set-cookie') || ''), 'Abmelden: Cookie löschen und zur Anmeldung');

console.log(bad ? bad + ' Fehler' : 'Alles OK');
process.exit(bad ? 1 : 0);
