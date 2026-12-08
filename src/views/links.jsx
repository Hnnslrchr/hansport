// Zusammenhänge (Runde 14): „Warum dieser Wert“ für die Hauptkarte, Hinweiskarte für Heute und die Seite
// mit Entwicklung, Verlauf im Zusammenhang und Erkenntnissen. Rechnung: ../relations.js.
import { h, Fragment } from 'preact';
import { useMemo } from 'preact/hooks';
import { Ico } from '../ui/hp.jsx';
import { Top } from '../ui/kit.jsx';
import { push } from '../nav.js';
import { healthDays, todayLocal } from '../health.js';
import { readiness } from '../coach-logic.js';
import { num, NB } from '../format.js';
import { useData, useStatus } from './common.jsx';
import { contrib, chain, trends, multi, findings } from '../relations.js';

const FCOL = { hrv: 'var(--c-erh)', sleep: 'var(--c-sch)', rhr: 'var(--c-herz)', load: 'var(--c-akt)', bb: 'var(--c-erh)', stress: 'var(--c-erh)', rec: 'var(--ink)', weight: 'var(--c-kor)' };
const sg = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v);
const TONE = { gut: 'günstig', schlecht: 'ungünstig', neutral: 'neutral' };
// Wertung als Form und Wort, nie nur als Farbe: Punkt = günstig, Raute = ungünstig, Ring = neutral
const Tone = ({ t }) => <i class={'lk-tn ' + t} aria-hidden="true" />;

// ---------- Warum dieser Wert (Hauptkarte, Detailansicht) ----------
export function Why({ R, H, day }) {
  const C = useMemo(() => contrib(R), [R]);
  const K = useMemo(() => chain(H, day, R), [H, day, R]);
  if (!C) return null;
  return (
    <div class="lk-why">
      <div class="lk-wh"><b>Warum {C.score}?</b><span>Üblich bei dir {C.base}</span></div>
      {C.groups.map((g) => (
        <div class="lk-wg" key={g.name}>
          <div class="lk-wgn"><span>{g.name}</span><span>{sg(g.c)}</span></div>
          {g.rows.map((r) => (
            <div class="lk-wr" key={r.k}>
              <div class="t"><b>{r.label}</b><span>{r.val} · {r.word}</span></div>
              <div class="bar" role="img" aria-label={`${r.label}: ${sg(r.c)} Punkte`}>
                {r.c ? <i class={r.c > 0 ? 'pos' : 'neg'} style={{ width: (Math.abs(r.c) / C.max) * 50 + '%', background: r.c > 0 ? FCOL[r.k] : null }} /> : null}
              </div>
              <em>{sg(r.c)}</em>
            </div>
          ))}
        </div>
      ))}
      <div class="lk-ws"><span>Tagesform heute</span><b>{C.score}</b></div>
      <p class="ck-line s">{C.say}{R.missing.length ? ` Fehlt: ${R.missing.join(', ')}.` : ''}</p>
      {K ? (
        <div class="lk-chain">
          {K.steps.map((s, i) => (
            <Fragment key={s.when}>
              {i ? <div class="lk-arrow" aria-hidden="true"><Ico n="nav-arrow-down" /></div> : null}
              <div class="lk-step">
                {s.nodes.map((n) => (
                  <div class="lk-node" key={n.name}>
                    <span class="w">{s.when} · {n.name}</span>
                    <b>{n.val}</b>
                    <span class="v"><Tone t={n.tone} />{n.word}<span class="sr">, {TONE[n.tone]}</span></span>
                  </div>
                ))}
              </div>
            </Fragment>
          ))}
          <p class="ck-line s">{K.say}</p>
        </div>
      ) : null}
      <button type="button" class="ck-link s" onClick={() => push('links')}>Zusammenhänge ansehen<Ico n="nav-arrow-right" /></button>
    </div>
  );
}

// ---------- Mini-Verlauf ----------
function Spark({ vals, color, w = 64, hgt = 24 }) {
  const v = vals.filter((x) => x != null);
  if (v.length < 2) return <span class="lk-spark" />;
  const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1, n = vals.length;
  let d = '', pen = false;
  vals.forEach((x, i) => { if (x == null) { pen = false; return; } d += (pen ? 'L' : 'M') + (2 + (i * (w - 4)) / (n - 1)).toFixed(1) + ' ' + (hgt - 4 - ((x - lo) / r) * (hgt - 8)).toFixed(1); pen = true; });
  return <svg class="lk-spark" width={w} height={hgt} viewBox={`0 0 ${w} ${hgt}`} aria-hidden="true"><path d={d} fill="none" stroke={color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>;
}

// ---------- Hinweiskarte auf Heute: nur bei deutlicher Veränderung ----------
export function Spot({ H, day }) {
  const T = useMemo(() => trends(H, day), [H, day]);
  const s = T.spot;
  if (!s) return null;
  return (
    <button type="button" class="ck-card lk-spot" data-m="spot" onClick={() => push('links')} aria-label={`${s.name} ${s.word}, ${s.delta} gegenüber dem Schnitt der letzten 28 Tage. Zusammenhänge öffnen`}>
      <div class="ck-kick"><Tone t={s.tone} />{s.tone === 'schlecht' ? 'Im Blick behalten' : 'Läuft gut'}</div>
      <div class="lk-sr">
        <div><b>{s.name} {s.word.split(',')[0]}</b><span>{s.delta} gegenüber Ø 28 Tage</span></div>
        <Spark vals={s.spark} color={FCOL[s.k]} w={84} hgt={34} />
        <Ico n="nav-arrow-right" />
      </div>
    </button>
  );
}

// ---------- Entwicklung ----------
function TrendRow({ r }) {
  return (
    <div class="lk-tr">
      <b>{r.name}</b>
      <Spark vals={r.spark} color={FCOL[r.k]} />
      <div class="d"><span>{r.delta}</span><span class="v"><Tone t={r.tone} />{r.word}</span></div>
    </div>
  );
}
function TrendGroup({ title, rows }) {
  if (!rows.length) return null;
  return <Fragment><div class="lk-gt">{title}</div>{rows.map((r) => <TrendRow key={r.k} r={r} />)}</Fragment>;
}

// ---------- Verlauf im Zusammenhang: kleine Verläufe auf gemeinsamer Zeitachse ----------
const W = 322, RP = 30;
function Panel({ name, val, vals, kind, color, hardAt, band, base = 0, unit, all }) {
  const v = vals.filter((x) => x != null);
  if (v.length < 2) return null;
  const n = vals.length, step = (W - RP) / n, Hh = 52;
  const x = (i) => step * (i + 0.5);
  let lo = kind === 'bars' ? base : Math.min(...v, band ? band[0] : Infinity), hi = Math.max(...v, band ? band[1] : -Infinity);
  if (hi - lo < 1e-9) hi = lo + 1;
  if (kind !== 'bars') { const p = (hi - lo) * 0.12; lo -= p; hi += p; }
  const y = (q) => Hh - 3 - ((q - lo) / (hi - lo)) * (Hh - 8);
  const marks = hardAt.map((hd, i) => (hd ? <rect x={x(i) - step / 2} y="0" width={step} height={Hh} class="lk-hard" /> : null));
  let body;
  if (kind === 'bars') {
    const bw = Math.min(14, step - 4);
    body = vals.map((q, i) => {
      if (q == null) return null;
      const bh = Math.max(1.5, Hh - y(q) - 0), top = Hh - bh, rr = Math.min(3, bh);
      return <path d={`M${x(i) - bw / 2} ${Hh}V${top + rr}q0 ${-rr} ${rr} ${-rr}h${bw - 2 * rr}q${rr} 0 ${rr} ${rr}V${Hh}z`} fill={all || hardAt[i] || i === n - 1 ? color : 'var(--lk-ctx)'} />;
    });
  } else {
    let d = '', pen = false;
    vals.forEach((q, i) => { if (q == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(q).toFixed(1); pen = true; });
    const li = vals.map((q) => q != null).lastIndexOf(true);
    body = (
      <Fragment>
        {band ? <rect x="0" y={y(band[1])} width={W - RP} height={Math.max(0, y(band[0]) - y(band[1]))} fill={color} opacity="0.14" /> : null}
        <path d={d} fill="none" stroke={color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx={x(li)} cy={y(vals[li])} r="4" fill={color} stroke="var(--tile)" stroke-width="2" />
      </Fragment>
    );
  }
  return (
    <div class="lk-pn">
      <div class="h"><b>{name}</b><span>{val}</span></div>
      <svg viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label={`${name} über ${n} Tage`}>
        {marks}{body}
        <line x1="0" y1={Hh - 0.5} x2={W - RP} y2={Hh - 0.5} class="lk-ax" />
        <text x={W - RP + 5} y={Hh - 2} class="lk-tx">{kind === 'bars' ? num(base, 0) + (unit || '') : num(lo, 0)}</text>
        <text x={W - RP + 5} y="10" class="lk-tx">{num(hi, 0)}</text>
      </svg>
    </div>
  );
}

// ---------- Erkenntnis: zwei Gruppen auf gemeinsamer Achse ----------
export function Finding({ f }) {
  if (!f.lo) {
    return (
      <div class="lk-card lk-find">
        <span class="q">{f.q}</span>
        <p class="ck-line s">{f.thin ? 'Die Gruppen sind noch zu klein für einen Vergleich.' : `Noch zu wenig Daten: ${f.have} von ${f.min} ${f.per}.`}</p>
      </div>
    );
  }
  const lo = Math.min(f.lo.q1, f.hi.q1, f.lo.m, f.hi.m), hi = Math.max(f.lo.q3, f.hi.q3, f.lo.m, f.hi.m), pad = (hi - lo) * 0.15 || 1;
  const x = (v) => ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100;
  const row = (g, main) => (
    <div class="gr">
      <span>{g.name}</span>
      <div class="ax" role="img" aria-label={`${g.name}: im Mittel ${f.f(g.m)} ${f.unit}, ${g.n} ${f.per}`}>
        <i class="rg" style={{ left: x(g.q1) + '%', width: Math.max(1, x(g.q3) - x(g.q1)) + '%', background: main ? FCOL[f.k] : null }} />
        <i class="pt" style={{ left: `calc(${x(g.m)}% - 5px)`, background: main ? FCOL[f.k] : null }} />
      </div>
      <b>{f.f(g.m)}{NB}{f.unit === 'Punkte' ? '' : f.unit}</b>
    </div>
  );
  return (
    <div class="lk-card lk-find">
      <span class="q">{f.q}</span>
      <b class="a">{f.a}</b>
      {row(f.lo, false)}{row(f.hi, true)}
      <span class="c">{f.lo.n} gegen {f.hi.n} {f.per} · {f.clear ? f.eff : 'kann Zufall sein'} · Zusammenhang, keine Ursache</span>
    </div>
  );
}

// Unter dem Diagramm einer Kennzahl: die Erkenntnis, die zu ihr gehört
export function FindingFor({ k }) {
  const d = useData();
  const H = healthDays();
  const F = useMemo(() => findings(H, d.list, todayLocal()).find((f) => f.k === k && f.lo), [H, d.list, k]);
  if (!F) return null;
  return <section class="lk-under"><div class="lbl2">Zusammenhang</div><Finding f={F} /><button type="button" class="ck-link s" onClick={() => push('links')}>Alle Zusammenhänge<Ico n="nav-arrow-right" /></button></section>;
}

// ---------- Seite ----------
export function Links() {
  const d = useData();
  useStatus();
  const H = healthDays();
  const day = todayLocal();
  const T = useMemo(() => trends(H, day), [H, day]);
  const Mu = useMemo(() => multi(H, day), [H, day]);
  const F = useMemo(() => findings(H, d.list, day), [H, d.list, day]);
  const R = useMemo(() => readiness(H, day), [H, day]);
  const last = (a) => { const v = a.filter((q) => q != null); return v.length ? v[v.length - 1] : null; };
  return (
    <div class="view ck lk">
      <Top title="Zusammenhänge" />
      {!H.list.length ? <div class="ck-card"><p class="ck-line">Noch keine Gesundheitsdaten. Sobald Garmin Werte liefert, zeigt diese Seite, wie sie zusammenhängen.</p></div> : null}

      {T.rows.length ? (
        <Fragment>
          <div class="ck-sec lk-sec"><h2>Entwicklung</h2><span>Ø 7 Tage gegen Ø 28 Tage</span></div>
          <div class="lk-card">
            <TrendGroup title="Im Blick behalten" rows={T.watch} />
            <TrendGroup title="Läuft gut" rows={T.good} />
            <TrendGroup title="Unverändert" rows={T.rest} />
            <p class="ck-line lk-say">{T.say}</p>
          </div>
        </Fragment>
      ) : H.list.length ? <div class="ck-card"><p class="ck-line s">Für die Entwicklung braucht es mindestens 14 Tage mit Werten.</p></div> : null}

      {Mu ? (
        <Fragment>
          <div class="ck-sec lk-sec"><h2>Verlauf im Zusammenhang</h2><span>14 Tage, eine Zeitachse</span></div>
          <div class="lk-card">
            <Panel name="Belastung" val={last(Mu.load) != null ? 'heute ' + num(last(Mu.load), 0) : ''} vals={Mu.load} kind="bars" color="var(--c-akt)" hardAt={Mu.hardAt} />
            <Panel name="Schlaf" val={last(Mu.sleep) != null ? 'letzte Nacht ' + Math.floor(last(Mu.sleep)) + ':' + String(Math.round((last(Mu.sleep) % 1) * 60)).padStart(2, '0') + NB + 'h' : ''} vals={Mu.sleep} kind="bars" base={4} unit={NB + 'h'} color="var(--c-sch)" all hardAt={Mu.hardAt} />
            <Panel name="HRV" val={last(Mu.hrv) != null ? num(last(Mu.hrv), 0) + NB + 'ms' + (Mu.band ? ' · Band = dein Normalbereich' : '') : ''} vals={Mu.hrv} kind="line" color="var(--c-erh)" band={Mu.band} hardAt={Mu.hardAt} />
            <Panel name="Tagesform" val={R ? 'heute ' + R.score : last(Mu.rdy) != null ? 'zuletzt ' + num(last(Mu.rdy), 0) : ''} vals={Mu.rdy} kind="line" color="var(--ink)" hardAt={Mu.hardAt} />
            <div class="lk-xa"><span>vor 14 Tagen</span><b>heute</b></div>
            {Mu.nHard ? <div class="lk-leg"><i />intensive Tage</div> : null}
            <p class="ck-line lk-say">{Mu.say}</p>
            <p class="ck-line s">Beobachtung aus 14 Tagen, kein Beweis für eine Ursache.</p>
          </div>
        </Fragment>
      ) : null}

      {H.list.length ? (
        <Fragment>
          <div class="ck-sec lk-sec"><h2>Erkenntnisse</h2><span>aus allen deinen Tagen</span></div>
          {F.map((f) => <Finding key={f.k} f={f} />)}
        </Fragment>
      ) : null}
      <p class="ck-foot">Alles aus deinen eigenen Werten berechnet. Wertungen beziehen sich auf deinen eigenen Durchschnitt, nicht auf Normwerte, und ersetzen keine ärztliche Einschätzung.</p>
    </div>
  );
}
