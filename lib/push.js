// Web-Push (VAPID): Geräte-Abos im privaten Speicher, Senden an alle Geräte.
// Abgelaufene Abos (404/410) werden beim Senden entfernt; andere Fehler zählen nur.
import { getJson, putJson } from './blob.js';

const SUBS = 'sys/push-subs.json';
export const publicKey = () => process.env.VAPID_PUBLIC_KEY || '';
export const pushConfigured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);

const list = async () => { const l = await getJson(SUBS); return Array.isArray(l) ? l : []; };

export async function addSub(sub, label = '') {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw Object.assign(new Error('Ungültiges Abo'), { code: 'bad_request' });
  const l = (await list()).filter((s) => s.endpoint !== sub.endpoint);
  l.push({ endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, label: String(label).slice(0, 60), at: Date.now() });
  await putJson(SUBS, l.slice(-10));
}

export async function removeSub(endpoint) {
  const l = await list();
  const next = l.filter((s) => s.endpoint !== endpoint);
  if (next.length !== l.length) await putJson(SUBS, next);
}

async function defaultSender(sub, body) {
  const { default: webpush } = await import('web-push');
  return webpush.sendNotification(sub, body, { TTL: 6 * 3600, urgency: 'normal', vapidDetails: { subject: process.env.VAPID_SUBJECT, publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY } });
}

export async function sendAll(payload, { sender = defaultSender } = {}) {
  const l = await list();
  const body = JSON.stringify(payload);
  let sent = 0, failed = 0;
  const gone = new Set();
  await Promise.all(l.map(async (s) => {
    try { await sender({ endpoint: s.endpoint, keys: s.keys }, body); sent++; }
    catch (e) {
      if (e && (e.statusCode === 404 || e.statusCode === 410)) gone.add(s.endpoint);
      else { failed++; console.warn('[push] ' + (e && e.statusCode ? 'HTTP ' + e.statusCode : String(e && e.message).slice(0, 120))); }
    }
  }));
  if (gone.size) await putJson(SUBS, (await list()).filter((s) => !gone.has(s.endpoint)));
  return { sent, removed: gone.size, failed };
}
