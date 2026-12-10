import { h, render, Fragment } from 'preact';
import { useEffect, useState, useRef, useLayoutEffect } from 'preact/hooks';
import './styles.css';
import './hp.css';
import './hp2.css';
import './r4.css';
import './r5.css';
import { navState, onNav, setTab, fromHash, push, pop } from './nav.js';
import { boot, getState, subscribe, derived } from './store.js';
import { sync, analyzeQueue } from './strava.js';
import { Icon, Seg } from './ui/kit.jsx';
import HansportLogo from './ui/HansportLogo.jsx';
import { Ico, useSwipeBack, pageApply, vtRunning, clearSwiped } from './ui/hp.jsx';
import { springTo, setValue, reducedMotion } from './ui/spring.js';
import { Today } from './views/today.jsx';
import { Coach } from './views/coach.jsx';
import { Health } from './views/health2.jsx';
import { MetricView } from './views/metric.jsx';
import { syncHealth } from './health.js';
import { Overview, InsightDetail, AboutInsights } from './views/overview.jsx';
import { Activities } from './views/activities.jsx';
import { ActivityDetail } from './views/activity.jsx';
import { RouteView, SegmentView, MarkView, CompareView } from './views/routes.jsx';
import { MapTab } from './views/mapview.jsx';
import { GymSession, GymExercises, GymExercise, GymTemplates } from './views/gym.jsx';
import { Notifications, WidgetSetup } from './views/notify.jsx';
import { More, Goals, GearList, GearItem, Reviews, Review, Settings, DataView, ShareMap, Guide } from './views/more.jsx';
import { WEB } from './env.js';
import { webBoot, Sources } from './web/views.jsx';
import { Check } from './web/check.jsx';
import { Links } from './views/links.jsx';
import { Dashboard } from './views/dashboard.jsx';
import { AktHead } from './views/akt-head.jsx';
import { startAlign } from './ui/align.js';
import { startIntro } from './ui/intro.js';

// Aktivitäten: großer Titel wie Heute und Gesundheit, darunter Überblick | Liste | Karte.
// Der Umschalter bleibt beim Scrollen oben stehen; die Sportart gilt für alle drei Ansichten.
function ActivitiesRoot() {
  const [mode, setModeS] = useState(() => (location.hash === '#karte' ? 'map' : location.hash === '#liste' ? 'list' : 'dash'));
  const [sport, setSport] = useState('all');
  const sc = useRef();
  const pos = useRef({});
  const setMode = (m) => { if (sc.current) pos.current[mode] = sc.current.scrollTop; setModeS(m); };
  useLayoutEffect(() => { if (sc.current) sc.current.scrollTop = pos.current[mode] || 0; }, [mode]);
  if (mode === 'map') {
    return (
      <div class="view flush root" style="padding-bottom:0">
        <AktHead mode={mode} setMode={setMode} fixed />
        <div style="flex:1;min-height:0;display:flex;flex-direction:column;position:relative"><MapTab sport={sport} setSport={setSport} /></div>
      </div>
    );
  }
  return (
    <div class="view root ak" ref={sc}>
      <AktHead mode={mode} setMode={setMode} />
      {mode === 'dash' ? <Dashboard sport={sport} setSport={setSport} /> : <Activities embedded sport={sport} setSport={setSport} />}
      <div class="spacer" />
    </div>
  );
}
const ROOT = { today: Today, activities: ActivitiesRoot, health: Health, coach: Coach, more: More };
const VIEWS = {
  activity: (p) => <ActivityDetail id={p.id} />,
  activities: (p) => <Activities sport={p.sport} range={p.range} label={p.label} tab={p.tab} />,
  insight: (p) => <InsightDetail id={p.id} />,
  'about-insights': () => <AboutInsights />,
  route: (p) => <RouteView rkey={p.key || p.rkey} />,
  segment: (p) => <SegmentView id={p.id} />,
  mark: (p) => <MarkView id={p.id} />,
  compare: (p) => <CompareView a={p.a} b={p.b} />,
  gym: (p) => <GymSession id={p.id} />,
  'gym-exercises': () => <GymExercises />,
  'gym-exercise': (p) => <GymExercise name={p.name} />,
  'gym-templates': () => <GymTemplates />,
  more: () => <More />,
  goals: () => <Goals />,
  metric: (p) => <MetricView k={p.k} />,
  gear: () => <GearList />,
  'gear-item': (p) => <GearItem id={p.id} />,
  reviews: () => <Reviews />,
  review: (p) => <Review ym={p.ym} />,
  settings: () => <Settings />,
  notifications: () => <Notifications />,
  'widget-setup': () => <WidgetSetup />,
  sources: () => <Sources />,
  check: () => <Check />,
  links: () => <Links />,
  data: () => <DataView />,
  share: () => <ShareMap />,
  guide: () => <Guide />,
  overview: () => <Overview />,
  insights: () => <Overview />,
  map: () => <MapTab />,
};

const TABS = [
  ['today', 'Heute', 'view-grid'],
  ['activities', 'Aktivitäten', 'activity'],
  ['health', 'Gesundheit', 'heart'],
  ['coach', 'Coach', 'sparks'],
  ['more', 'Mehr', 'more-horiz'],
];

const SCROLL = {};
let lastShown = null;

function App() {
  const [, setV] = useState(0);
  useEffect(() => onNav(() => setV((x) => x + 1)), []);
  useEffect(() => subscribe(() => setV((x) => x + 1)), []);
  const nav = navState();
  const stack = nav.stacks[nav.tab];
  const top = stack[stack.length - 1];
  const Root = ROOT[nav.tab];
  const S = getState();
  const stageRef = useRef();
  const shown = nav.tab + ':' + (top ? top.key : 'root');
  // Neue Seite gleitet von rechts herein (Feder, unterbrechbar); zurück an die alte Scrollposition
  useEffect(() => {
    const v = document.querySelector('.stage > .view');
    if (v) v.scrollTop = nav.dir < 0 && SCROLL[shown] != null ? SCROLL[shown] : 0;
    const el = stageRef.current;
    if (el && top && nav.dir > 0 && !vtRunning && !reducedMotion()) { const ap = pageApply(el); setValue(el, 'x', el.offsetWidth * 0.3, ap); springTo(el, 'x', 0, { response: 0.38, apply: ap }); }
    clearSwiped();
  }, [shown]);
  useEffect(() => onNav(() => { const v = document.querySelector('.stage > .view'); if (v && lastShown) SCROLL[lastShown] = v.scrollTop; }), []);
  lastShown = shown;
  useSwipeBack(stageRef, pop, !!top);
  return (
    <div class="shell hp2 r4">
      <main class={'stage' + (top && nav.dir > 0 ? ' in-push' : '')} key={nav.tab + (top ? top.key : '')} ref={stageRef}>
        {top ? (VIEWS[top.view] ? VIEWS[top.view](top.params || {}) : <div class="view"><div class="empty">Unbekannte Ansicht.</div></div>) : <Root />}
      </main>
      <nav class="tabs2 tabs-app" aria-label="Bereiche">
        <div class="pill">
          {TABS.slice(0, 4).map(([k, l, ic]) => (
            <button type="button" aria-current={nav.tab === k ? 'page' : undefined} onClick={() => setTab(k)}><Ico n={ic} />{l}</button>
          ))}
        </div>
        <button type="button" class="more" aria-label="Mehr" aria-current={nav.tab === 'more' ? 'page' : undefined} onClick={() => setTab('more')}><Ico n="more-horiz" /></button>
      </nav>
      {nav.sheet ? <Fragment key={nav.sheet.key}>{nav.sheet.render()}</Fragment> : null}
      {S.toast ? <div class={'toast' + (S.toast.kind === 'error' ? ' error' : '')} role="status" aria-live="polite">{S.toast.text}</div> : null}
    </div>
  );
}

async function start() {
  startAlign();
  if (WEB) webBoot();
  fromHash();
  // iOS: :active (Druck-Zustand) sofort beim Berühren
  document.addEventListener('touchstart', () => {}, { passive: true });
  if (window.__SPUR_TEST__) window.__spur = { push, setTab, getState, derived, sync, syncHealth };
  render(<App />, document.getElementById('app'));
  const bootP = boot();
  startIntro(bootP);
  const cp = await bootP.catch(() => null);
  const set = getState().settings.main || {};
  if (set.theme && set.theme !== 'auto') document.documentElement.dataset.theme = set.theme;
  // Automatisch abgleichen (Strava, Garmin, Withings): beim Öffnen und beim Zurückkehren,
  // wenn der letzte Abgleich älter als 30 Minuten ist – und stündlich, solange die App offen ist.
  const tryAuto = (maxAge = 30 * 60000) => {
    const S = getState();
    if (!cp || !cp.mcp || S.status.syncing || !navigator.onLine) return;
    const last = (S.meta.sync && S.meta.sync.lastSync) || 0;
    if (Date.now() - last > maxAge && last) sync({}).catch(() => {});
    else if (last) analyzeQueue(10).catch(() => {});
    const hm = S.meta.health || {};
    const hl = hm.lastSync || 0;
    // War der letzte Abgleich unvollständig – etwa eine Störung bei Garmin –, früher erneut versuchen,
    // damit die Werte von selbst nachkommen, sobald die Quelle wieder antwortet.
    const hAge = hm.notes && hm.notes.length ? Math.min(maxAge, 8 * 60000) : maxAge;
    if (Date.now() - hl > hAge && !S.status.healthSyncing) syncHealth().catch(() => {});
  };
  setTimeout(() => tryAuto(), 2500);
  setInterval(() => { if (document.visibilityState === 'visible') tryAuto(55 * 60000); }, 10 * 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') tryAuto(); });
}
start();
