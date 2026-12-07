// Mehr → Datenquellen → Systemcheck: prüft jede Verbindung mit einem echten Aufruf und zeigt
// daneben, wie frisch die Daten je Quelle sind. Gedacht für die Frage „läuft noch alles?“.
import { h, Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Section, Top } from '../ui/kit.jsx';
import { Ico } from '../ui/hp.jsx';
import { getState } from '../store.js';
import { useData } from '../views/common.jsx';
import { api } from './api.js';
import { healthDays } from './health.js';

const DAY = 86400000;
const when = (ms) => (ms ? new Date(ms).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'noch nie');
const dMid = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

// Alter in Worten – „heute“, „gestern“, sonst Tage. Ohne Wert bleibt es bei „keine Daten“.
function age(ms) {
  if (!ms) return null;
  const d = Math.floor((Date.now() - ms) / DAY);
  return d <= 0 ? 'heute' : d === 1 ? 'gestern' : 'vor ' + d + ' Tagen';
}

function Line({ name, state, tone, detail, hint, ms }) {
  return (
    <div class="src-row">
      <div class="src-h">
        <b>{name}</b>
        <span class={'src-st' + (tone === 'ok' ? ' ok' : '')} style={tone === 'bad' || tone === 'warn' ? 'color:var(--warn-ink);font-weight:600' : null}>
          {tone === 'ok' ? <span class="dot" aria-hidden="true" /> : null}{state}
        </span>
      </div>
      {detail ? <div class="small muted">{detail}</div> : null}
      {hint ? <div class="small">{hint}</div> : null}
      {ms != null ? <div class="tiny faint">{ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1).replace('.', ',') + ' s'}</div> : null}
    </div>
  );
}

export function Check() {
  const d = useData();
  const S = getState();
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const live = useRef(true);

  const run = async () => {
    setBusy(true); setErr(null);
    try { const r = await api('/api/status?check=1'); if (live.current) setRes(r); }
    catch (e) { if (live.current) setErr(e.message || String(e)); }
    finally { if (live.current) setBusy(false); }
  };
  useEffect(() => { live.current = true; run(); return () => { live.current = false; }; }, []);

  const H = healthDays();
  // Ein Tag kann angelegt sein, ohne dass Garmin Werte geliefert hat – sonst stünde hier „heute“,
  // während seit Tagen nichts ankommt. Zählt nur, was wirklich einen Messwert trägt.
  const hasVals = (r) => r && (r.hrv != null || r.rhr != null || r.resp != null || r.slMin != null || r.slScore != null || r.akcal != null || r.vo2 != null || (r.g && Object.keys(r.g).length) || (r.sl && Object.keys(r.sl).length));
  const lastDay = H.list.filter(hasVals).slice(-1)[0] || null;
  const lastDayMs = lastDay ? new Date(lastDay.date + 'T12:00:00').getTime() : 0;
  const lastW = H.list.slice().reverse().find((r) => r.wi && r.wi.weight != null);
  const lastWMs = lastW ? new Date(lastW.date + 'T12:00:00').getTime() : 0;
  const lastAct = d.list.length ? d.list.reduce((a, b) => (String(a.date) > String(b.date) ? a : b)) : null;
  const lastActMs = lastAct ? new Date(lastAct.date).getTime() : 0;
  const sync = S.meta.sync || {}, hm = S.meta.health || {};
  const notes = hm.notes || [];

  // Daten können veralten, obwohl die Verbindung antwortet – deshalb steht beides nebeneinander.
  const dayAge = lastDayMs ? Math.floor((Date.now() - lastDayMs) / DAY) : null;
  const wAge = lastWMs ? Math.floor((Date.now() - lastWMs) / DAY) : null;
  const actAge = lastActMs ? Math.floor((Date.now() - lastActMs) / DAY) : null;
  const items = (res && res.items) || [];
  const bad = items.filter((x) => x.configured !== false && !x.ok);

  return (
    <div class="view">
      <Top title="Systemcheck" />
      <Section title="Verbindungen" action={busy ? null : 'Erneut prüfen'} onAction={run}>
        <div class="card p src-card">
          {busy && !res ? <div class="small muted" style="padding:10px 0">Prüft alle Verbindungen …</div> : null}
          {err ? <div class="small" style="padding:10px 0;color:var(--bad)">{err}</div> : null}
          {items.map((x) => (
            <Line
              key={x.id}
              name={x.name}
              state={x.configured === false ? 'nicht eingerichtet' : x.ok ? 'antwortet' : 'Fehler'}
              tone={x.configured === false ? null : x.ok ? 'ok' : 'bad'}
              detail={x.ok ? x.detail : x.msg}
              hint={x.ok ? null : x.hint}
              ms={x.configured === false ? null : x.ms}
            />
          ))}
        </div>
        {res ? <div class="tiny faint" style="margin-top:6px">Geprüft {when(res.at)}{res.region ? ' · ' + res.region : ''}{busy ? ' · prüft erneut …' : ''}</div> : null}
      </Section>

      <Section title="Daten">
        <div class="card p src-card">
          <Line
            name="Aktivitäten"
            state={actAge == null ? 'keine Daten' : age(lastActMs)}
            tone={actAge == null ? 'warn' : actAge <= 10 ? 'ok' : null}
            detail={lastAct ? lastAct.name || lastAct.sub || 'ohne Titel' : 'Noch keine Aktivität übernommen.'}
          />
          <Line
            name="Gesundheit"
            state={dayAge == null ? 'keine Daten' : age(lastDayMs)}
            tone={dayAge == null ? 'warn' : dayAge <= 1 ? 'ok' : 'warn'}
            detail={lastDay ? 'letzter Tag ' + dMid(lastDay.date) : 'Noch kein Tag übernommen.'}
            hint={dayAge != null && dayAge > 1 ? 'Garmin liefert seit ' + dayAge + ' Tagen keinen neuen Tag.' : null}
          />
          <Line
            name="Gewicht"
            state={wAge == null ? 'keine Daten' : age(lastWMs)}
            tone={wAge == null ? 'warn' : wAge <= 14 ? 'ok' : 'warn'}
            detail={lastW ? lastW.wi.weight.toFixed(1).replace('.', ',') + ' kg am ' + dMid(lastW.date) : 'Noch keine Messung übernommen.'}
            hint={wAge != null && wAge > 14 ? 'Withings liefert seit ' + wAge + ' Tagen keine Messung.' : null}
          />
        </div>
      </Section>

      <Section title="Letzter Abgleich">
        <div class="card p src-card">
          <Line name="Aktivitäten" state={when(sync.lastSync)} tone={sync.lastSync ? 'ok' : null} />
          <Line
            name="Gesundheit"
            state={when(hm.lastSync)}
            tone={notes.length ? 'warn' : hm.lastSync ? 'ok' : null}
            detail={notes.length ? notes.join(' · ') : null}
            hint={notes.length ? 'Unvollständig. Die App versucht es nach 8 Minuten erneut.' : null}
          />
        </div>
      </Section>

      <div class="card p" style="margin-top:12px">
        <div class="small">
          {!res ? 'Der Check ruft jede Quelle einmal wirklich auf – das dauert ein paar Sekunden.'
            : bad.length ? <Fragment><Ico n="warning-triangle" /> {bad.length === 1 ? 'Eine Verbindung antwortet nicht: ' : bad.length + ' Verbindungen antworten nicht: '}{bad.map((x) => x.name).join(', ')}.</Fragment>
            : 'Alle eingerichteten Verbindungen antworten.'}
        </div>
      </div>
    </div>
  );
}
