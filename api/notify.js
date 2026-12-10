// Eine Funktion für /api/push, /api/widget und /api/morning: Vercel Hobby erlaubt höchstens 12 Funktionen.
// Die drei Adressen leiten per Rewrite in vercel.json hierher (?r=push|widget|morning); die Logik liegt in lib/routes/.
import { fail } from '../lib/http.js';
import * as push from '../lib/routes/push.js';
import * as widget from '../lib/routes/widget.js';
import * as morning from '../lib/routes/morning.js';

const ROUTES = { push, widget, morning };

function handler(req) {
  const u = new URL(req.url);
  // Nach dem Rewrite steht das Ziel in ?r=; falls die Laufzeit die ursprüngliche Adresse zeigt, gilt deren letzter Teil
  const name = u.searchParams.get('r') || u.pathname.split('/').pop();
  const fn = Object.hasOwn(ROUTES, name) ? ROUTES[name][req.method] : null;
  if (!fn) return fail('not_found', 'Nicht gefunden.', 404);
  return fn(req);
}

export const GET = handler;
export const POST = handler;
