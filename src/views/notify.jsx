// Einstellungen → Mitteilungen: Bereitschaft am Morgen (Web-Push), Widget auf dem Sperrbildschirm, Testmitteilung.
import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Top, Section, Note, Cell, Toggle } from '../ui/kit.jsx';
import { push } from '../nav.js';
import { getState, setDoc, toast } from '../store.js';
import { api } from '../web/api.js';
import WIDGET_SCRIPT from '../../tools/scriptable/hansport-widget.js';

const standalone = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } };
const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = (b64) => { const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
const setNotify = (morning) => { const set = getState().settings.main || {}; setDoc('settings/main', { ...set, notify: { ...(set.notify || {}), morning } }); };

async function currentSub() {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

async function enable() {
  if ((await Notification.requestPermission()) !== 'granted') return 'denied';
  const { key, configured } = await api('/api/push?a=key');
  if (!configured || !key) throw Object.assign(new Error('Mitteilungen sind auf dem Server noch nicht eingerichtet (VAPID-Schlüssel in Vercel).'), { code: 'push_not_configured' });
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  await api('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ a: 'sub', sub: sub.toJSON(), label: /iPad/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : 'Browser' }) });
  setNotify(true);
  return 'on';
}

async function disable() {
  const sub = await currentSub();
  if (sub) {
    await api('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ a: 'unsub', endpoint: sub.endpoint }) });
    await sub.unsubscribe().catch(() => {});
  }
  setNotify(false);
}

export function Notifications() {
  const sa = standalone(), ok = supported();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(ok && Notification.permission === 'denied');
  useEffect(() => { currentSub().then((s) => setOn(!!s && ((getState().settings.main || {}).notify || {}).morning !== false)).catch(() => {}); }, []);
  const flip = async () => {
    setBusy(true);
    try {
      if (on) { await disable(); setOn(false); }
      else { const r = await enable(); if (r === 'denied') setDenied(true); else setOn(true); }
    } catch (e) { toast(e.message || 'Hat nicht geklappt.', 'error'); }
    setBusy(false);
  };
  const test = async () => {
    try { const r = await api('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ a: 'test' }) }); toast(r.sent ? 'Gesendet' : 'Kein Gerät angemeldet. Schalte die Mitteilung zuerst ein.'); }
    catch (e) { toast(e.message || 'Senden hat nicht geklappt.', 'error'); }
  };
  return (
    <div class="view">
      <Top title="Mitteilungen" />
      <Section title="Am Morgen">
        <div class="list">
          <Cell title="Bereitschaft am Morgen" sub="Sobald dein Schlaf da ist" right={<Toggle on={on} disabled={!sa || !ok || busy || denied} onChange={flip} label="Bereitschaft am Morgen" />} />
        </div>
        {!sa ? <div class="pad" style="margin-top:8px"><Note>Mitteilungen gehen auf dem iPhone nur, wenn hansport vom Home-Bildschirm gestartet wird. In Safari: Teilen → Zum Home-Bildschirm.</Note></div>
          : denied ? <div class="pad" style="margin-top:8px"><Note kind="warn">Mitteilungen sind blockiert. In den iPhone-Einstellungen unter hansport → Mitteilungen erlauben.</Note></div> : null}
      </Section>
      <Section title="Sperrbildschirm">
        <div class="list"><Cell onClick={() => push('widget-setup')} title="Widget einrichten" sub="Rund oder breit, zeigt die Bereitschaft" /></div>
      </Section>
      <div class="pad" style="margin-top:16px"><button type="button" class="btn sec2 wide" onClick={test}>Testmitteilung senden</button></div>
      <div class="spacer" />
    </div>
  );
}

export function WidgetSetup() {
  const copy = async () => {
    try {
      const { token, origin } = await api('/api/push?a=widget');
      const text = WIDGET_SCRIPT.replace("'__ORIGIN__'", JSON.stringify(origin).replace(/"/g, "'")).replace("'__TOKEN__'", JSON.stringify(token).replace(/"/g, "'"));
      await navigator.clipboard.writeText(text);
      toast('Skript kopiert');
    } catch (e) { toast(e.message || 'Kopieren hat nicht geklappt.', 'error'); }
  };
  return (
    <div class="view">
      <Top title="Widget einrichten" />
      <Section title="So geht's">
        <div class="card p stack" style="gap:10px">
          <div class="small"><b>1.</b> Lade die kostenlose App „Scriptable“ aus dem App Store.</div>
          <div class="small"><b>2.</b> Tippe unten auf „Skript kopieren“. Öffne Scriptable, tippe auf +, füge das Skript ein und nenne es „hansport“.</div>
          <div class="small"><b>3.</b> Sperrbildschirm lange drücken → Anpassen → Widgets hinzufügen → Scriptable. Wähle rund oder breit, tippe auf das Widget und wähle bei „Script“ hansport.</div>
          <div class="tiny faint">Das Skript enthält einen eigenen Schlüssel, der nur die Bereitschaft lesen kann. iOS aktualisiert das Widget etwa alle 15 bis 30 Minuten.</div>
        </div>
      </Section>
      <div class="pad" style="margin-top:12px"><button type="button" class="btn wide" onClick={copy}>Skript kopieren</button></div>
      <div class="spacer" />
    </div>
  );
}
