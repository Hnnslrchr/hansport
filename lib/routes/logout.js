// GET/POST /api/logout (über api/hub.js) – Abmelden: Cookie löschen und zur Anmeldung
import { clearCookie } from '../auth.js';

export function GET() {
  return new Response(null, { status: 302, headers: { location: '/login.html', 'set-cookie': clearCookie(), 'cache-control': 'no-store' } });
}
export const POST = GET;
