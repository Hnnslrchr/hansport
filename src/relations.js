// Zusammenhänge zwischen den Kennzahlen (Runde 14): warum die Tagesform so ist, wie sie ist,
// wie sich die Werte entwickeln und was sie miteinander zu tun haben.
// Reine Rechnung aus den eigenen Tageswerten. Keine neuen Formeln für die Tagesform: der Beitrag je
// Faktor ist Gewicht × (Punkte − 60), also genau das, was readiness() ohnehin aufsummiert.
// Sätze entstehen aus Regeln über diesen Zahlen; fehlt etwas, steht dort „zu wenig Daten“.
import { M, series } from './metrics.js';
import { loadRatio } from './coach-logic.js';
import { addD, hmm, tOf, DAY } from './viz-data.js';
import { num } from './format.js';

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const sd = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)); };
const quant = (s, p) => { const i = (s.length - 1) * p, a = Math.floor(i), b = Math.ceil(i); return s[a] + (s[b] - s[a]) * (i - a); };
const n0 = (v) => num(v, 0).replace('-', '−');
const sg = (v, d = 0) => (v > 0 ? '+' : v < 0 ? '−' : '±') + num(Math.abs(v), d);
const isoOf = (t) => new Date(t).toISOString().slice(0, 10);

// ---------- 1. Warum dieser Wert ----------
export const WHY_GROUPS = [
  { name: 'Nacht', keys: ['sleep', 'bb'] },
  { name: 'Körpersignale', keys: ['hrv', 'rhr'] },
  { name: 'Belastung', keys: ['load'] },
];
const wordOf = (pts) => (pts >= 75 ? 'stark' : pts >= 62 ? 'gut' : pts >= 55 ? 'wie üblich' : pts >= 45 ? 'etwas belastet' : 'belastet');

// Beiträge in ganzen Punkten, so gerundet, dass ihre Summe genau (Rohwert − 60) ergibt
export function contrib(R) {
  if (!R || !R.parts || !R.parts.length) return null;
  const rows = R.parts.map((p) => ({ k: p.k, label: p.label, val: p.val, base: p.base, pts: p.pts, exact: p.w * (p.pts - 60), word: wordOf(p.pts) }));
  const target = R.raw - 60;
  for (const r of rows) r.c = Math.trunc(r.exact);
  let rest = target - rows.reduce((s, r) => s + r.c, 0);
  const byFrac = rows.slice().sort((a, b) => Math.abs(b.exact - b.c) - Math.abs(a.exact - a.c));
  for (let i = 0; rest !== 0 && i < byFrac.length * 2; i++) { const r = byFrac[i % byFrac.length]; r.c += rest > 0 ? 1 : -1; rest += rest > 0 ? -1 : 1; }
  const groups = WHY_GROUPS.map((g) => ({ name: g.name, rows: g.keys.map((k) => rows.find((r) => r.k === k)).filter(Boolean) })).filter((g) => g.rows.length);
  for (const g of groups) g.c = g.rows.reduce((s, r) => s + r.c, 0);
  const up = rows.filter((r) => r.c > 0).sort((a, b) => b.c - a.c)[0], down = rows.filter((r) => r.c < 0).sort((a, b) => a.c - b.c)[0];
  let say;
  if (up && down) say = `${up.label} hebt den Wert am stärksten, ${down.label} drückt ihn am stärksten.`;
  else if (up) say = `Nichts drückt den Wert, am stärksten hebt ihn ${up.label}.`;
  else if (down) say = `Nichts hebt den Wert über das Übliche, am stärksten drückt ihn ${down.label}.`;
  else say = 'Alle Faktoren liegen bei deinem üblichen Stand.';
  if (R.capped && R.capped.length) say += ` Wegen eines Warnsignals (${R.capped[0]}) ist der Wert auf 45 begrenzt.`;
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.c)));
  return { rows, groups, base: 60, raw: R.raw, score: R.score, capped: R.capped && R.capped.length > 0, say, max };
}

// Kette gestern → Nacht → Morgen → heute, je Station der Wert und seine Wertung
export function chain(H, day, R) {
  if (!R) return null;
  const r = R.r, y = H.map[addD(R.date, -1)], b = r.rb || r.base || {};
  const node = (name, val, word, tone) => ({ name, val, word, tone });
  const steps = [];
  const g1 = [];
  if (y && y.load != null) {
    const lr = loadRatio(H, addD(R.date, -1));
    const c = lr ? lr.chronic : null, L = y.load;
    const w = L === 0 ? 'Ruhetag' : c && L >= 1.5 * c ? 'intensiver Tag' : c && L >= 0.8 * c ? 'solider Tag' : 'lockerer Tag';
    g1.push(node('Belastung', n0(L), w, 'neutral'));
  }
  const st = y ? M.stress.get(y) : null;
  if (st != null) g1.push(node('Stress', 'Ø ' + n0(st), st <= 25 ? 'ruhig' : st <= 50 ? 'niedrig' : st <= 75 ? 'mittel' : 'hoch', st <= 50 ? 'gut' : st <= 75 ? 'neutral' : 'schlecht'));
  if (g1.length) steps.push({ when: 'Gestern', nodes: g1 });
  const g2 = [];
  const tot = r.sl && r.sl.total != null ? r.sl.total : r.slMin;
  if (tot != null) {
    const need = r.need;
    g2.push(node('Schlaf', hmm(tot) + ' h', !need ? 'gemessen' : tot >= need - 15 ? 'Bedarf gedeckt' : hmm(need - tot) + ' h unter Bedarf', !need ? 'neutral' : tot >= need - 15 ? 'gut' : tot >= need - 60 ? 'neutral' : 'schlecht'));
  }
  const ch = r.g && r.g.bbCh;
  if (ch != null) g2.push(node('Body Battery', sg(ch), ch >= 50 ? 'gut geladen' : ch >= 30 ? 'mäßig geladen' : 'kaum geladen', ch >= 50 ? 'gut' : ch >= 30 ? 'neutral' : 'schlecht'));
  if (g2.length) steps.push({ when: 'Nacht', nodes: g2 });
  const g3 = [];
  const rel = (v, bb, betterUp, unit) => {
    if (v == null || !bb || !bb[1]) return null;
    const d = v - bb[0], out = Math.abs(d) > bb[1];
    const word = !out ? 'im Bereich' : (d > 0 ? 'über' : 'unter') + ' Bereich';
    const tone = !out ? 'neutral' : (d > 0) === betterUp ? 'gut' : 'schlecht';
    return { word: word + (Math.round(d) ? ' (' + sg(d) + ')' : ''), tone, unit };
  };
  const rh = rel(r.rhr, b.rhr, false); if (rh) g3.push(node('Ruhepuls', n0(r.rhr) + ' bpm', rh.word, rh.tone));
  const hv = rel(r.hrv, b.hrv, true); if (hv) g3.push(node('HRV', n0(r.hrv) + ' ms', hv.word, hv.tone));
  if (g3.length) steps.push({ when: 'Morgen', nodes: g3 });
  if (steps.length < 2) return null;
  const bad = steps.flatMap((s) => s.nodes.filter((n) => n.tone === 'schlecht').map((n) => n.name));
  const nightOk = g2.length && g2.every((n) => n.tone !== 'schlecht'), sigBad = g3.some((n) => n.tone === 'schlecht');
  const hard = g1[0] && g1[0].word === 'intensiver Tag';
  let say;
  if (hard && nightOk && sigBad) say = 'Der Körper arbeitet den intensiven Tag noch ab: Die Nacht war gut, die Körpersignale sind noch nicht zurück.';
  else if (hard && !sigBad) say = 'Der intensive Tag ist gut verkraftet: Die Körpersignale liegen in deinem Bereich.';
  else if (!hard && sigBad) { const nm = g3.filter((n) => n.tone === 'schlecht').map((n) => n.name).join(' und '); say = `${nm} ${g3.filter((n) => n.tone === 'schlecht').length > 1 ? 'liegen' : 'liegt'} außerhalb deines Bereichs, ohne dass das Training gestern es erklärt. Oft stecken Schlaf, Stress oder ein beginnender Infekt dahinter; hält es mehrere Tage an, lass es ärztlich abklären.`; }
  else if (bad.length) say = 'Auffällig: ' + bad.join(', ') + '.';
  else say = 'Nichts Auffälliges von gestern bis heute Morgen.';
  return { steps, say };
}

// ---------- 2. Entwicklung: Ø 7 Tage gegen Ø 28 Tage ----------
const TREND = [
  { k: 'hrv', name: 'HRV', unit: 'ms', d: 0, better: 'up', minAbs: 3 },
  { k: 'rhr', name: 'Ruhepuls', unit: 'bpm', d: 0, better: 'down', minAbs: 2 },
  { k: 'sleep', name: 'Schlaf', unit: 'h', d: 0, better: 'up', fmt: (v) => hmm(Math.abs(v)), minAbs: 15 },
  { k: 'bb', name: 'Body Battery', unit: '', d: 0, better: 'up', minAbs: 5 },
  { k: 'stress', name: 'Stress', unit: '', d: 0, better: 'down', minAbs: 5 },
  { k: 'load', name: 'Belastung', unit: '', d: 0, better: null, get: (r) => (r.load != null ? r.load : null), words: ['Aufbau', 'Entlastung'] },
];
export function trends(H, day) {
  const out = [];
  for (const t of TREND) {
    const get = t.get || M[t.k].get;
    const vals = [];
    for (let i = 27; i >= 0; i--) { const r = H.map[addD(day, -i)]; const v = r ? get(r) : null; vals.push(v == null ? null : v); }
    const v28 = vals.filter((v) => v != null), v7 = vals.slice(21).filter((v) => v != null);
    if (v28.length < 14 || v7.length < 4) continue;
    const a7 = mean(v7), a28 = mean(v28), d = a7 - a28, s = sd(v28);
    // deutlich = größer als die übliche Schwankung und groß genug, um etwas zu bedeuten
    const floor = t.minAbs != null ? t.minAbs : Math.max(3, 0.2 * a28);
    const sig = s > 0 && Math.abs(d) >= 0.6 * s && Math.abs(d) >= floor;
    const good = t.better == null ? null : (d > 0) === (t.better === 'up');
    const tone = !sig ? 'neutral' : good == null ? 'neutral' : good ? 'gut' : 'schlecht';
    const dir = d > 0 ? 'steigt' : 'sinkt';
    const word = !sig ? 'unverändert' : t.words ? t.words[d > 0 ? 0 : 1] : dir + (good ? ', günstig' : ', ungünstig');
    const delta = !sig && !/[1-9]/.test(t.fmt ? t.fmt(d) : num(Math.abs(d), t.d)) ? '±0' : (d > 0 ? '+' : '−') + (t.fmt ? t.fmt(d) : num(Math.abs(d), t.d)) + (t.unit ? ' ' + t.unit : '');
    out.push({ k: t.k, name: t.name, a7, a28, d, z: s ? d / s : 0, sig, tone, word, delta, spark: vals.slice(14), up: d > 0 });
  }
  const watch = out.filter((r) => r.tone === 'schlecht').sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  const good = out.filter((r) => r.tone === 'gut').sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  const rest = out.filter((r) => r.tone === 'neutral');
  const L = out.find((r) => r.k === 'load'), loadUp = L && L.sig && L.up;
  const sig = (k) => watch.some((r) => r.k === k);
  const body = watch.filter((r) => r.k === 'hrv' || r.k === 'rhr').map((r) => r.name), bodyTxt = body.join(' und '), pl = body.length > 1;
  let say;
  if (!out.length) say = null;
  else if (loadUp && (sig('hrv') || sig('rhr'))) say = `Die Belastung steigt, und ${bodyTxt} ${pl ? 'reagieren' : 'reagiert'} darauf. Ein paar lockere Tage helfen.`;
  else if (sig('hrv') || sig('rhr')) say = `${bodyTxt} ${pl ? 'verschlechtern' : 'verschlechtert'} sich, ohne dass du mehr trainierst. Achte auf Schlaf und Stress; hält es an oder fühlst du dich krank, lass es ärztlich abklären.`;
  else if (watch.length) say = watch.map((r) => r.name).join(' und ') + (watch.length > 1 ? ' entwickeln' : ' entwickelt') + ' sich ungünstig, die Körpersignale bleiben stabil.';
  else if (loadUp) say = 'Du baust Belastung auf, und der Körper hält mit: HRV und Ruhepuls bleiben stabil.';
  else if (good.length) say = good.map((r) => r.name).join(' und ') + (good.length > 1 ? ' entwickeln' : ' entwickelt') + ' sich günstig, sonst bewegt sich alles im üblichen Rahmen.';
  else say = 'Alles bewegt sich im üblichen Rahmen.';
  return { rows: out, watch, good, rest, say, spot: watch[0] || good[0] || null };
}

// ---------- 3. Verlauf im Zusammenhang: 14 Tage auf einer Zeitachse ----------
export function multi(H, day, n = 14) {
  const days = []; for (let i = n - 1; i >= 0; i--) days.push(addD(day, -i));
  const rows = days.map((d) => H.map[d] || null);
  const load = rows.map((r) => (r && r.load != null ? r.load : null));
  const sleep = rows.map((r) => { const t = r && (r.sl && r.sl.total != null ? r.sl.total : r.slMin); return t != null ? t / 60 : null; });
  const hrv = rows.map((r) => (r && r.hrv != null ? r.hrv : null));
  const rdy = rows.map((r) => (r ? M.rec.get(r) : null)).map((v) => (v == null ? null : v));
  const have = [load, sleep, hrv, rdy].filter((a) => a.filter((v) => v != null).length >= 5).length;
  if (have < 2) return null;
  const lr = loadRatio(H, day), c = lr ? lr.chronic : mean(load.filter((v) => v != null)) || 0;
  const hardAt = load.map((v) => v != null && v >= Math.max(1.5 * c, 30));
  const last = rows.slice().reverse().find((r) => r && r.hrv != null);
  const band = last && M.hrv.normal ? M.hrv.normal(last) : null;
  // Was am Morgen nach intensiven Tagen passiert ist (gegen den Morgen des intensiven Tages)
  const dh = [], dr = [];
  hardAt.forEach((hd, i) => { if (!hd || i + 1 >= n) return; if (hrv[i] != null && hrv[i + 1] != null) dh.push(hrv[i + 1] - hrv[i]); if (rdy[i] != null && rdy[i + 1] != null) dr.push(rdy[i + 1] - rdy[i]); });
  const nHard = hardAt.filter(Boolean).length;
  let say;
  if (!nHard) say = 'In diesen 14 Tagen gab es keinen intensiven Tag, an dem sich eine Reaktion ablesen ließe.';
  else if (!dh.length && !dr.length) say = `${nHard === 1 ? 'Ein intensiver Tag' : nHard + ' intensive Tage'}, aber für den Morgen danach fehlen Werte.`;
  else {
    const p = [];
    if (dh.length) { const m = mean(dh); p.push(Math.abs(m) < 1 ? 'blieb die HRV gleich' : `lag die HRV im Schnitt ${n0(Math.abs(m))} ms ${m < 0 ? 'tiefer' : 'höher'}`); }
    if (dr.length) { const m = mean(dr); p.push(Math.abs(m) < 1 ? 'blieb die Tagesform gleich' : `die Tagesform ${n0(Math.abs(m))} Punkte ${m < 0 ? 'tiefer' : 'höher'}`); }
    say = `Am Morgen nach ${nHard === 1 ? 'dem intensiven Tag' : 'den ' + nHard + ' intensiven Tagen'} ${p.join(', ')}.`;
  }
  return { days, load, sleep, hrv, rdy, hardAt, band, nHard, say };
}

// ---------- 4. Erkenntnisse: zwei Gruppen im Vergleich ----------
// Dieselbe Rechnung wie Gesundheit → Zusammenhänge: nach dem Auslöser in drei gleich große Gruppen teilen,
// die äußeren vergleichen; „klar“ nur, wenn der Unterschied mehr als doppelt so groß ist wie der Zufallsfehler.
function compare(P, min, minG, names, zeroName) {
  if (P.length < min) return { have: P.length, min };
  const xs = P.map((p) => p.x).sort((a, b) => a - b);
  const c1 = quant(xs, 1 / 3), c2 = quant(xs, 2 / 3);
  const lo = P.filter((p) => p.x <= c1), hi = P.filter((p) => p.x > c2);
  if (lo.length < minG || hi.length < minG) return { have: P.length, min, thin: true };
  const st = (a, name) => { const ys = a.map((p) => p.y).sort((p, q) => p - q); return { name, n: a.length, m: mean(ys), q1: quant(ys, 0.25), q3: quant(ys, 0.75) }; };
  const ys = P.map((p) => p.y), s = sd(ys) || 1;
  const L = st(lo, Math.max(...lo.map((p) => p.x)) === 0 && zeroName ? zeroName : names[0]), Hh = st(hi, names[1]);
  const d = Hh.m - L.m, se = s * Math.sqrt(1 / L.n + 1 / Hh.n), es = Math.abs(d / s);
  return { lo: L, hi: Hh, d, clear: Math.abs(d) >= 2 * se, es, eff: es < 0.2 ? 'kaum ein Unterschied' : es < 0.5 ? 'kleiner Unterschied' : es < 0.8 ? 'spürbarer Unterschied' : 'deutlicher Unterschied', n: P.length };
}
export function findings(H, acts, end) {
  const out = [];
  // Training → HRV am nächsten Morgen
  let P = [];
  for (const r of H.list) { if (r.date > end || r.hrv == null) continue; const nx = H.map[addD(r.date, 1)]; if (!nx || nx.hrv == null) continue; P.push({ x: r.load || 0, y: nx.hrv }); }
  let c = compare(P, 20, 5, ['nach ruhigem Tag', 'nach intensivem Tag'], 'nach Ruhetag');
  out.push({ k: 'hrv', group: 'erh', q: 'Kostet ein intensiver Tag HRV?', per: 'Tage', unit: 'ms', f: n0, ...c,
    a: c.lo ? (!c.clear ? 'Kein klarer Unterschied am Morgen danach.' : `${c.d < 0 ? 'Ja' : 'Nein'}: am Morgen danach liegt sie im Schnitt ${n0(Math.abs(c.d))} ms ${c.d < 0 ? 'tiefer' : 'höher'}.`) : null });
  // Schlafdauer → Tagesform
  P = []; for (const r of H.list) { const v = M.rec.get(r); const t = r.sl && r.sl.total != null ? r.sl.total : r.slMin; if (r.date <= end && t && v != null) P.push({ x: t / 60, y: v }); }
  c = compare(P, 20, 5, ['nach kurzen Nächten', 'nach langen Nächten']);
  out.push({ k: 'rec', group: 'sch', q: 'Bringt mehr Schlaf eine bessere Tagesform?', per: 'Nächte', unit: 'Punkte', f: n0, ...c,
    a: c.lo ? (!c.clear ? 'Kein klarer Unterschied zwischen kurzen und langen Nächten.' : `${c.d > 0 ? 'Ja' : 'Nein'}: nach langen Nächten liegt sie ${n0(Math.abs(c.d))} Punkte ${c.d > 0 ? 'höher' : 'tiefer'}.`) : null });
  // Trainingszeit je Woche → Gewicht zur Vorwoche
  const wk = (iso) => { const d = new Date(tOf(iso)); return isoOf(tOf(iso) - ((d.getUTCDay() + 6) % 7) * DAY); };
  const vol = {}; for (const a of acts || []) { if (a.excluded) continue; const w = wk(a.date); vol[w] = (vol[w] || 0) + (a.mov || 0) / 3600; }
  const wt = {}; for (const r of H.list) if (r.date <= end && r.wi && r.wi.weight) { const w = wk(r.date); (wt[w] = wt[w] || []).push(r.wi.weight); }
  P = []; for (const w of Object.keys(wt)) { const pw = isoOf(tOf(w) - 7 * DAY); if (!wt[pw]) continue; P.push({ x: vol[w] || 0, y: mean(wt[w]) - mean(wt[pw]) }); }
  c = compare(P, 8, 3, ['Wochen mit wenig Training', 'Wochen mit viel Training'], 'Wochen ohne Training');
  out.push({ k: 'weight', group: 'koe', q: 'Verändert viel Training dein Gewicht?', per: 'Wochen', unit: 'kg', f: (v) => sg(v, 1), ...c,
    a: c.lo ? (!c.clear ? 'Kein klarer Unterschied zwischen Wochen mit viel und wenig Training.' : `In Wochen mit viel Training verändert es sich um ${sg(c.hi.m, 1)} kg, sonst um ${sg(c.lo.m, 1)} kg.`) : null });
  return out;
}
