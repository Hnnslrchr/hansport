// Bewegung mit Bedeutung (Runde 15). Regeln: hansport-design.md → „Bewegung“.
// - Ein Diagramm baut sich einmal auf, wenn es zum ersten Mal ins Bild kommt (je Sitzung, je Schlüssel).
// - Werte, die sich ändern, rollen vom alten zum neuen Stand; unveränderte bleiben stehen.
// - „Bewegung reduzieren“: alles im Endzustand, keine Rollen, kein Wandern.
// Animiert werden transform, opacity und clip-path; die Klassen stehen in r5.css (a-…, cm, r-…).
import { h } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { reducedMotion } from './spring.js';

const seen = new Set();
const dayKey = () => new Date().toISOString().slice(0, 10);
function seenDaily(key) { try { return localStorage.getItem('hs.mo.' + key) === dayKey(); } catch (e) { return false; } }
function markDaily(key) { try { localStorage.setItem('hs.mo.' + key, dayKey()); } catch (e) { /* privat oder voll */ } }

// Liefert die Klasse für den Container: '' (statisch), 'cm' (wartet), 'cm go' (läuft).
// ref: das Element, das ins Bild kommen muss. daily: nur beim ersten Mal am Tag (über Neuladen hinweg).
export function useArrive(key, ref, { daily = false, delay = 0 } = {}) {
  const [st, setSt] = useState(() => {
    if (!key || reducedMotion() || typeof IntersectionObserver === 'undefined') return '';
    if (seen.has(key) || (daily && seenDaily(key))) return '';
    return 'cm';
  });
  useEffect(() => {
    if (st !== 'cm') return;
    const el = ref && ref.current;
    if (!el) return;
    let t = null;
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      seen.add(key);
      if (daily) markDaily(key);
      // Beim Kaltstart läuft noch die Startanimation: erst loslegen, wenn sich „Heute“ öffnet
      const wait = document.documentElement.classList.contains('intro-on') ? 420 : 0;
      t = setTimeout(() => setSt('cm go'), wait + delay);
    }, { threshold: 0.2 });
    io.observe(el);
    return () => { io.disconnect(); if (t) clearTimeout(t); };
  }, [st]);
  return st;
}

// Kurz true, nachdem sich ein Wert geändert hat (nicht beim ersten Anzeigen)
export function useChanged(v, ms = 1100) {
  const prev = useRef(v);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (prev.current === v) return;
    const first = prev.current === undefined;
    prev.current = v;
    if (first || reducedMotion()) return;
    setOn(true);
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
  }, [v]);
  return on;
}

// Zahl mit rollenden Ziffern: ändert sich der Wert bei gleicher Länge, fährt jede Ziffer vom alten
// zum neuen Stand. Beim ersten Anzeigen steht sie still. Für Screenreader steht der Wert als Text daneben.
const DIG = '0123456789';
export function Roll({ v }) {
  const s = v == null ? '–' : String(v);
  const rm = reducedMotion();
  return (
    <span class="rl">
      <span class="sr">{s}</span>
      <span class="rl-v" aria-hidden="true">
        {s.split('').map((c, i) => (DIG.indexOf(c) >= 0
          ? <span class="rl-c" key={'c' + (s.length - i)}><span class="rl-g">{c}</span><span class={'rl-s' + (rm ? ' rm' : '')} style={{ transform: `translateY(-${+c * 10}%)` }}>{DIG.split('').map((d) => <span>{d}</span>)}</span></span>
          : <span key={'x' + (s.length - i)}>{c}</span>))}
      </span>
    </span>
  );
}

// Startet eine Web-Animation, sobald der Container „go“ ist (für Bewegungen mit berechneten Stationen)
export function useWaapi(cls, ref, make) {
  useLayoutEffect(() => {
    if (!/\bgo\b/.test(cls) || !ref.current || !ref.current.animate) return;
    make(ref.current);
  }, [cls]);
}
