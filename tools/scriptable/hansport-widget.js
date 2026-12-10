// hansport – Bereitschaft auf dem Sperrbildschirm (für die App „Scriptable“)
// Rund: Ring mit Punkt, Wert und Stufe. Breit: Wert, Stufe und Skala. Zeile: Wert und Stufe.
// Adresse und Schlüssel setzt hansport beim Kopieren ein (Einstellungen → Mitteilungen → Widget einrichten).
const ORIGIN = '__ORIGIN__';
const TOKEN = '__TOKEN__';
const ZONES = [[0, 40], [40, 55], [55, 75], [75, 100]];

async function load() {
  try {
    const r = new Request(ORIGIN + '/api/widget');
    r.headers = { Authorization: 'Bearer ' + TOKEN };
    r.timeoutInterval = 10;
    const j = await r.loadJSON();
    return r.response && r.response.statusCode === 200 ? j : null;
  } catch (e) { return null; }
}

const d = await load();
const score = d && d.score != null ? Math.max(0, Math.min(100, d.score)) : null;
const stale = !d || d.stale;
const level = score == null ? 'keine Daten' : stale ? 'gestern' : d.level;
const A = stale ? 0.5 : 1;
const white = (a) => new Color('#ffffff', a * A);
const fam = config.widgetFamily || 'accessoryRectangular';

const w = new ListWidget();
w.url = ORIGIN + '/#heute';
w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

function ringImage() {
  const S = 120, c = new DrawContext();
  c.size = new Size(S, S); c.opaque = false; c.respectScreenScale = true;
  const R = 50, cx = S / 2, cy = S / 2, pt = (t) => { const a = (135 + 270 * t) * Math.PI / 180; return new Point(cx + R * Math.cos(a), cy + R * Math.sin(a)); };
  const arc = new Path();
  for (let i = 0; i <= 60; i++) { const p = pt(i / 60); if (i) arc.addLine(p); else arc.move(p); }
  c.addPath(arc); c.setStrokeColor(white(0.3)); c.setLineWidth(7); c.strokePath();
  if (score != null) { const p = pt(score / 100); c.setFillColor(white(1)); c.fillEllipse(new Rect(p.x - 8, p.y - 8, 16, 16)); }
  c.setTextAlignedCenter(); c.setTextColor(white(1));
  c.setFont(Font.semiboldRoundedSystemFont(38)); c.drawTextInRect(score == null ? '–' : String(score), new Rect(0, 30, S, 46));
  c.setFont(Font.semiboldSystemFont(15)); c.drawTextInRect(level, new Rect(0, 76, S, 20));
  return c.getImage();
}

function scaleImage() {
  const W = 300, H = 24, c = new DrawContext();
  c.size = new Size(W, H); c.opaque = false; c.respectScreenScale = true;
  const gap = 4, usable = W - gap * (ZONES.length - 1);
  let x = 0;
  for (const [a, b] of ZONES) {
    const wd = usable * (b - a) / 100, on = score != null && score >= a && (score < b || b === 100);
    const p = new Path(); p.addRoundedRect(new Rect(x, 8, wd, 8), 4, 4);
    c.addPath(p); c.setFillColor(white(on ? 1 : 0.3)); c.fillPath();
    x += wd + gap;
  }
  if (score != null) { const mx = Math.max(10, Math.min(W - 10, W * score / 100)); c.setFillColor(white(1)); c.fillEllipse(new Rect(mx - 10, 2, 20, 20)); }
  return c.getImage();
}

if (fam === 'accessoryCircular') {
  const img = w.addImage(ringImage()); img.centerAlignImage();
} else if (fam === 'accessoryInline') {
  w.addText((score == null ? '–' : score) + ' ' + level);
} else {
  const head = w.addText('Bereitschaft'); head.font = Font.semiboldSystemFont(13); head.textColor = white(0.75);
  const row = w.addStack(); row.centerAlignContent();
  const v = row.addText(score == null ? '–' : String(score)); v.font = Font.semiboldRoundedSystemFont(26); v.textColor = white(1);
  row.addSpacer(6);
  const l = row.addText(level); l.font = Font.semiboldSystemFont(16); l.textColor = white(1);
  w.addSpacer(4);
  const bar = w.addImage(scaleImage()); bar.imageSize = new Size(150, 12);
}

if (config.runsInWidget) Script.setWidget(w);
else if (fam === 'accessoryCircular') await w.presentAccessoryCircular();
else await w.presentAccessoryRectangular();
Script.complete();
