// Kleine Nachbildung von Garmin Personal API und Withings für Server-Tests (Kern, Morgen-Prüfung).
// Antwortformen wie in mock-garmin.mjs; Werte deterministisch je Datum. Läuft im selben Prozess.
import http from 'node:http';

const day = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const range = (a, b) => { const out = []; for (let d = a; d <= b; d = day(d, 1)) out.push(d); return out; };
const h = (d) => [...d].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 9973, 7);
export const romeToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
const TOKEN = 'eyJhbGciOiJub25lIn0.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86400 })).toString('base64url') + '.sig';

// opts: { sleepToday, hrvToday, weightToday, weightYesterday, tokenFail, down (Garmin-Abfragen scheitern) } – jederzeit über mock.set() änderbar
export function startMock(port, opts = {}) {
  const o = { sleepToday: true, hrvToday: true, weightToday: false, weightYesterday: false, tokenFail: false, down: false, ...opts };
  const calls = {};
  const today = romeToday();
  const acts = [];
  for (let i = 1; i <= 40; i++) {
    const d = day(today, -i * 2);
    acts.push({ activityId: 9200000000 + i, activityName: 'Ausfahrt ' + i, startTimeLocal: d + ' 10:00:00', activityType: { typeKey: 'road_biking' }, distance: 40000, duration: 5400, movingDuration: 5200, elapsedDuration: 5400, elevationGain: 600, averageSpeed: 7.5, maxSpeed: 14, calories: 1100, averageHR: 138, maxHR: 168, activityTrainingLoad: 120, hasPolyline: false });
  }
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const q = Object.fromEntries(u.searchParams);
    const p = u.pathname;
    const key = p.replace(/\d{4}-\d\d-\d\d/g, 'D').replace(/\d{6,}/g, 'N');
    calls[key] = (calls[key] || 0) + 1;
    const json = (x, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
    let body = ''; for await (const c of req) body += c;
    // Withings
    if (p === '/v2/oauth2') return json({ status: 0, body: { access_token: 'wtok', refresh_token: 'wref', expires_in: 10800, userid: '42', scope: 'user.metrics' } });
    if (p === '/measure') {
      if ((new URLSearchParams(body).get('meastypes') || '').startsWith('135')) return json({ status: 0, body: { timezone: 'Europe/Rome', more: 0, offset: 0, measuregrps: [] } });
      const grps = [];
      const at = (d) => Math.floor(Date.parse(d + 'T05:30:00Z') / 1000);
      if (o.weightYesterday) grps.push({ grpid: 1, date: at(day(today, -1)), category: 1, measures: [{ value: 72600, type: 1, unit: -3 }] });
      if (o.weightToday) grps.push({ grpid: 2, date: at(today), category: 1, measures: [{ value: 72400, type: 1, unit: -3 }] });
      return json({ status: 0, body: { timezone: 'Europe/Rome', more: 0, offset: 0, measuregrps: grps } });
    }
    if (p === '/v2/heart') return json({ status: 0, body: { series: [], more: false, offset: 0 } });
    // Garmin
    if (p === '/personalapitoken-service/personal-api/personal-api-key/token') {
      if (o.tokenFail) return json({ error: 'internal' }, 500);
      res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(TOKEN);
    }
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return json({ error: 'unauthorized' }, 401);
    if (o.down) return json({ error: 'internal' }, 503);
    let m;
    if (p === '/activitylist-service/activities/search/activities') {
      let l = acts.slice().sort((a, b) => (a.startTimeLocal < b.startTimeLocal ? -1 : 1));
      if (q.startDate) l = l.filter((a) => a.startTimeLocal.slice(0, 10) >= q.startDate);
      if (q.endDate) l = l.filter((a) => a.startTimeLocal.slice(0, 10) <= q.endDate);
      if (q.sortOrder !== 'asc') l.reverse();
      return json(l.slice(+q.start || 0, (+q.start || 0) + (+q.limit || 99)));
    }
    if (/^\/download-service\//.test(p)) return json({ error: 'not in mock' }, 404);
    const upto = (e, flag) => range(q.startDate || e, e).filter((d) => d < today || flag);
    if (p === '/usersummary-service/v2/dailysummaries') return json({ data: range(q.startDate, q.endDate).filter((d) => d <= today).map((d) => ({ calendarDate: d, movement: { steps: { value: 8000 + h(d) % 4000, goal: 10000 } }, heartRate: { restingValue: 48 + h(d) % 5, maxValue: 160, minValue: 44 }, stress: { avgLevel: 25 }, bodyBattery: { maxValue: 90, minValue: 20 }, calories: { burnedResting: 1700, burnedActive: 600, burnedTotal: 2300 } })) });
    if (p === '/sleep-service/sleep/dailySleepSummariesByDate') return json(upto(q.endDate, o.sleepToday).filter((d) => d <= today).map((d) => ({ calendarDate: d, sleepTimeSeconds: 25200 + (h(d) % 3600), deepSleepSeconds: 5400, lightSleepSeconds: 14400, remSleepSeconds: 5400, awakeSleepSeconds: 1200, sleepNeed: { actual: 480 }, sleepScores: { overall: { value: 80 } } })));
    if (p === '/sleep-service/sleep/dailySleep') return json({});
    if ((m = /^\/hrv-service\/hrv\/daily\/(\S+)\/(\S+)$/.exec(p))) return json({ hrvSummaries: range(m[1], m[2]).filter((d) => d < today || (d === today && o.hrvToday)).map((d) => ({ calendarDate: d, lastNightAvg: 55 + h(d) % 12, weeklyAvg: 60, status: 'BALANCED', baseline: { balancedLow: 52, balancedUpper: 70 } })) });
    if (/^\/metrics-service\/metrics\/maxmet\/daily\//.test(p)) return json([]);
    if (/^\/fitnessage-service\/fitnessage\/v2\//.test(p)) return json({});
    if (p === '/usersummary-service/usersummary/daily') return json({ calendarDate: q.calendarDate, bodyBatteryAtWakeTime: 70 + h(q.calendarDate) % 20 });
    if (/^\/weight-service\/weight\/range\//.test(p)) return json({ dailyWeightSummaries: [] });
    if (p === '/biometric-service/heartRateZones/v2') return json([{ sport: 'DEFAULT', zone1Floor: 95, zone2Floor: 120, zone3Floor: 140, zone4Floor: 158, zone5Floor: 172 }]);
    json({ message: 'not found' }, 404);
  });
  return new Promise((res) => srv.listen(port, () => res({
    calls, today,
    set: (x) => Object.assign(o, x),
    close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()); }),
  })));
}

// Umgebung für lib/garmin.js und lib/withings.js (vor deren Import setzen)
export function mockEnv(port, dataDir) {
  Object.assign(process.env, {
    GARMIN_API_KEY: 'test-key', GARMIN_BASE_URL: 'http://localhost:' + port,
    WITHINGS_CLIENT_ID: 'wid', WITHINGS_CLIENT_SECRET: 'wsec', WITHINGS_BASE_URL: 'http://localhost:' + port,
    HANSPORT_LOCAL_DATA: dataDir,
  });
}

export function checker() {
  const fails = [];
  const check = (c, msg) => { console.log((c ? 'OK   ' : 'FAIL ') + msg); if (!c) fails.push(msg); };
  const done = () => { if (fails.length) { console.log(fails.length + ' Fehler'); process.exit(1); } console.log('Alles OK'); process.exit(0); };
  return { check, done };
}
