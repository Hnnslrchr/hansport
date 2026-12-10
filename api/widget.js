// GET /api/widget – für das Scriptable-Widget auf dem Sperrbildschirm.
// Kopf: Authorization: Bearer <WIDGET_TOKEN>. Liefert nur die Bereitschaft, sonst nichts.
import { json, fail } from '../lib/http.js';
import { bearerOk } from '../lib/bearer.js';
import { getJson } from '../lib/blob.js';
import { READY_PATH, romeDay } from '../lib/readiness-store.js';

// Der Wert ändert sich einmal am Morgen: je Server-Instanz höchstens alle 10 Minuten aus dem Speicher lesen
const TTL = 10 * 60 * 1000;
let memo = null; // { at, r }

export async function GET(req) {
  if (!bearerOk(req, 'WIDGET_TOKEN')) return fail('unauthorized', 'Nicht erlaubt.', 401);
  if (!memo || Date.now() - memo.at > TTL) memo = { at: Date.now(), r: await getJson(READY_PATH) };
  const r = memo.r;
  const out = r && r.score != null
    ? { score: r.score, level: r.level || null, date: r.date || null, at: r.at || null, stale: r.date !== romeDay() }
    : { score: null, level: null, date: null, at: null, stale: true };
  return json(out, 200, { 'cache-control': 'no-store' });
}
