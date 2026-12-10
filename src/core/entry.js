// Kern ohne Oberfläche (Server): derselbe Abgleich wie in der App – Aktivitäten, Gesundheitswerte, Bereitschaft.
// Gebündelt von tools/build-core.mjs nach lib/core/hansport-core.mjs. Keine Ansichten, kein Browser.
import { getState, hydrate, takeOps } from '../store.js';
import { setTransport } from '../web/api.js';
import { syncActivities, syncZones } from '../web/acts.js';
import { syncHealth, healthDays } from '../web/health.js';
import { readiness, recommendation, LEVELS } from '../coach-logic.js';

export { LEVELS };
export const readinessFor = (H, date) => readiness(H, date);
export const recommendationFor = (R, H, date, plan) => recommendation(R, H, date, plan);

let busy = null;
// dbo: Datenbank wie lib/db.js sie liest; transport(url, opts) beantwortet /api/garmin und /api/withings.
export async function runCoreSync({ dbo, transport }) {
  while (busy) await busy.catch(() => {});
  let release;
  busy = new Promise((r) => { release = r; });
  try {
    hydrate(dbo);
    setTransport(transport);
    const S = getState();
    const settings = S.settings.main || null;
    // Der Server liest Garmin und Withings immer direkt (nur im Speicher, wird nicht geschrieben)
    S.settings = { ...S.settings, main: { ...(settings || {}), sources: { ...((settings && settings.sources) || {}), athletedata: false } } };
    await syncActivities(false, () => {}, { fit: false });
    try { await syncZones(); } catch (e) { /* optional wie in der App */ }
    await syncHealth({});
    const ops = takeOps().filter((o) => o.path !== 'settings/main');
    return { ops, health: healthDays(), plan: (S.meta && S.meta['coach-plan']) || null, settings };
  } finally { setTransport(null); busy = null; release(); }
}
