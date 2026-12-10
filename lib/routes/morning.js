// POST /api/morning (über api/notify.js) – vom Zeitgeber (GitHub Action, siehe .github/workflows/morning.yml), Kopf: Authorization: Bearer <CRON_SECRET>
import { json, fail } from '../http.js';
import { bearerOk } from '../bearer.js';
import { runMorning } from '../morning.js';

export async function POST(req) {
  if (!bearerOk(req, 'CRON_SECRET')) return fail('unauthorized', 'Nicht erlaubt.', 401);
  try { return json(await runMorning(), 200, { 'cache-control': 'no-store' }); }
  catch (e) {
    console.warn('[morning] ' + ((e && e.code) || 'error') + ': ' + String((e && e.message) || e).slice(0, 200));
    return fail('server_error', 'Interner Fehler. Details stehen in den Vercel-Logs.', 500);
  }
}
