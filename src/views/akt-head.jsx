// Kopf von „Aktivitäten“: kleine Zeile mit Stand, großer Titel mit „+“, darunter der Umschalter
// Überblick | Liste | Karte. Der Umschalter haftet beim Scrollen oben und bekommt dann Glas.
import { h, Fragment } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { useData } from './common.jsx';
import { Icon } from '../ui/kit.jsx';
import { openAdd } from './activities.jsx';
import { SPORT_ORDER, dsport } from '../sports.js';
import { dateMid, today, int } from '../format.js';

const MODES = [['dash', 'Überblick'], ['list', 'Liste'], ['map', 'Karte']];

// Sportarten nach Zeit der letzten 12 Monate, danach der Rest in fester Reihenfolge – überall gleich
export function sportsByUse(list, opts = {}) {
  const t = today();
  const from = new Date(Date.parse(t + 'T12:00:00Z') - 364 * 864e5).toISOString().slice(0, 10);
  const by = {}, seen = new Set();
  for (const a of list) {
    if (a.excluded || !a.date) continue;
    if (opts.gps && (!a.poly || a.indoor)) continue;
    const s = dsport(a);
    seen.add(s);
    if (a.date >= from) by[s] = (by[s] || 0) + (a.mov || 0);
  }
  const rank = (s) => { const i = SPORT_ORDER.indexOf(s); return i < 0 ? 99 : i; };
  return [...seen].filter((s) => !(opts.skip || []).includes(s)).sort((x, y) => (by[y] || 0) - (by[x] || 0) || rank(x) - rank(y));
}

export function AktHead({ mode, setMode, fixed }) {
  const d = useData();
  const bar = useRef();
  const last = useMemo(() => d.list.find((a) => !a.excluded && a.date), [d]);
  const n = useMemo(() => d.list.filter((a) => !a.excluded).length, [d]);
  useEffect(() => {
    const el = bar.current, v = el && el.closest('.view');
    if (!el || fixed || !v) return;
    let on = null;
    const f = () => { const x = el.getBoundingClientRect().top - v.getBoundingClientRect().top <= parseFloat(getComputedStyle(v).paddingTop) + 0.5 && v.scrollTop > 0; if (x !== on) { on = x; el.classList.toggle('on', x); } };
    f(); v.addEventListener('scroll', f, { passive: true });
    return () => v.removeEventListener('scroll', f);
  }, [fixed, mode]);
  return (
    <Fragment>
      <div class="ak-title">
        <div class="ak-kick">{n ? int(n) + ' Einheiten' + (last ? ' · zuletzt ' + dateMid(last.date) : '') : 'Noch keine Einheiten'}</div>
        <div class="ak-h1row">
          <h1>Aktivitäten</h1>
          <button type="button" class="ck-sync ak-add" aria-label="Neue Einheit erfassen" onClick={openAdd}><span><Icon.plus /></span></button>
        </div>
      </div>
      <div class={'ak-bar' + (fixed ? ' fixed' : '')} ref={bar}>
        <div class="ak-seg" role="radiogroup" aria-label="Ansicht">
          {MODES.map(([v, l]) => <button type="button" role="radio" aria-checked={String(mode === v)} class={mode === v ? 'on' : ''} onClick={() => mode !== v && setMode(v)}><span>{l}</span></button>)}
        </div>
      </div>
    </Fragment>
  );
}
