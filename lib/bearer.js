// Prüft einen Bearer-Schlüssel aus einer Umgebungsvariable, zeitkonstant. Fehlt die Variable, ist nichts erlaubt.
import { createHash, timingSafeEqual } from 'node:crypto';

export function bearerOk(req, envName) {
  const want = process.env[envName];
  if (!want || want.length < 16) return false;
  const m = /^Bearer\s+(.+)$/.exec(req.headers.get('authorization') || '');
  if (!m) return false;
  const a = createHash('sha256').update(m[1].trim()).digest(), b = createHash('sha256').update(want).digest();
  return timingSafeEqual(a, b);
}
