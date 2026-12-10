// Erzeugt die Schlüssel für Mitteilungen und Widget. Ausgabe in Vercel als Umgebungsvariablen eintragen.
import webpush from 'web-push';
import { randomBytes } from 'node:crypto';

const v = webpush.generateVAPIDKeys();
const out = {
  VAPID_PUBLIC_KEY: v.publicKey,
  VAPID_PRIVATE_KEY: v.privateKey,
  VAPID_SUBJECT: 'mailto:<deine E-Mail-Adresse>',
  CRON_SECRET: randomBytes(32).toString('base64url'),
  WIDGET_TOKEN: randomBytes(32).toString('base64url'),
};
for (const [k, val] of Object.entries(out)) console.log(k + '=' + val);
