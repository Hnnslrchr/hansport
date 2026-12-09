// POST /api/login { password } → Sitzungs-Cookie. Fehlversuche werden je IP-Adresse gebremst.
// Die Zählung lebt nur im Speicher dieser Instanz; die eigentliche Grenze über alle Instanzen
// setzt eine Rate-Limit-Regel der Vercel Firewall auf /api/login.
import { json, fail, readJson } from '../lib/http.js';
import { configured, passwordOk, makeSession, sessionCookie } from '../lib/auth.js';

const WINDOW = 15 * 60000;
const MAX_FAILS = 10;
const fails = new Map(); // IP → Zeitpunkte der Fehlversuche in diesem Fenster

function clientIp(req) {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'unknown';
}

function recentFails(ip, now) {
  const list = (fails.get(ip) || []).filter((t) => now - t < WINDOW);
  if (list.length) fails.set(ip, list); else fails.delete(ip);
  return list;
}

export async function POST(req) {
  if (!configured()) return fail('not_configured', 'Für hansport ist noch kein Passwort hinterlegt (APP_PASSWORD in Vercel).', 503);
  const now = Date.now();
  const ip = clientIp(req);
  if (fails.size > 5000) fails.clear(); // Speicher begrenzen
  if (recentFails(ip, now).length >= MAX_FAILS) return fail('locked', 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.', 429);
  let b = {};
  try { b = await readJson(req, 10000); } catch (e) { return fail('bad_request', 'Ungültige Anfrage'); }
  if (!(await passwordOk(String(b.password || '')))) {
    fails.set(ip, [...recentFails(ip, now), now]);
    await new Promise((r) => setTimeout(r, 900 + Math.random() * 400));
    return fail('wrong_password', 'Das Passwort stimmt nicht.', 401);
  }
  fails.delete(ip);
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await makeSession()) });
}
