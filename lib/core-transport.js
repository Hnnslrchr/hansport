// Transport für den Kern ohne Oberfläche: beantwortet die Aufrufe, die die App an /api/garmin
// und /api/withings schickt, direkt auf dem Server (gleiche Antwortform wie api/garmin.js, api/withings.js).
import { garminFetch, checkPath } from './garmin.js';
import { withingsConfigured, status, measures, heartList, ecgIntervals } from './withings.js';
import { AppError } from './http.js';

export async function serverTransport(url) {
  const u = new URL(url, 'http://server');
  if (u.pathname === '/api/garmin') {
    const path = u.searchParams.get('p');
    checkPath(path);
    const q = {};
    for (const [k, v] of u.searchParams) if (k !== 'p') q[k] = v;
    return garminFetch(path, q);
  }
  if (u.pathname === '/api/withings') {
    const a = u.searchParams.get('a') || 'status';
    const from = Math.max(0, parseInt(u.searchParams.get('from'), 10) || 0);
    const to = parseInt(u.searchParams.get('to'), 10) || Math.floor(Date.now() / 1000);
    if (a === 'status') return { configured: withingsConfigured(), ...(await status()) };
    if (a === 'meas') return { groups: await measures(from, to) };
    if (a === 'heart') {
      const records = await heartList(from, to);
      let intervals = [], note = null;
      try { intervals = await ecgIntervals(from, to); } catch (e) { note = 'EKG-Intervalle nicht verfügbar'; }
      return { records, intervals, note };
    }
  }
  throw new AppError('no_server_route', 'Auf dem Server nicht verfügbar: ' + u.pathname, 500);
}
