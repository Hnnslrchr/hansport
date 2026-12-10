// (über api/notify.js) GET /api/push?a=key (öffentlicher VAPID-Schlüssel) | a=widget (Adresse und Schlüssel fürs Widget-Skript)
// POST { a: 'sub', sub, label } | { a: 'unsub', endpoint } | { a: 'test' }
import { guarded, json, fail, readJson } from '../http.js';
import { publicKey, pushConfigured, addSub, removeSub, sendAll } from '../push.js';

export const GET = guarded(async (req) => {
  const u = new URL(req.url);
  const a = u.searchParams.get('a') || 'key';
  if (a === 'key') return json({ key: publicKey(), configured: pushConfigured() });
  if (a === 'widget') {
    if (!process.env.WIDGET_TOKEN) return fail('widget_not_configured', 'WIDGET_TOKEN fehlt in Vercel.', 503);
    return json({ token: process.env.WIDGET_TOKEN, origin: u.origin }, 200, { 'cache-control': 'no-store' });
  }
  return fail('bad_request', 'Unbekannte Aktion');
});

export const POST = guarded(async (req) => {
  const b = await readJson(req, 20_000);
  if (b.a === 'sub') { try { await addSub(b.sub, b.label); } catch (e) { return fail('bad_request', 'Ungültiges Abo'); } return json({ ok: true }); }
  if (b.a === 'unsub') { await removeSub(String(b.endpoint || '')); return json({ ok: true }); }
  if (b.a === 'test') {
    if (!pushConfigured()) return fail('push_not_configured', 'VAPID-Schlüssel fehlen in Vercel.', 503);
    return json(await sendAll({ title: 'Testmitteilung', body: 'So sieht eine Mitteilung von hansport aus.', tag: 'test', url: '/#heute' }));
  }
  return fail('bad_request', 'Unbekannte Aktion');
});
