// Einstellungen → Mitteilungen: Ansicht, Hinweis ohne Home-Bildschirm, Widget einrichten mit kopierbarem Skript.
import { spawn } from 'node:child_process';
import { rmSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { checker } from './mock-health.mjs';

const PORT = 8793, BASE = 'http://localhost:' + PORT;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
rmSync('/tmp/hsdata-ui', { recursive: true, force: true }); mkdirSync('/tmp/hsdata-ui/sys', { recursive: true });
const env = { ...process.env, APP_PASSWORD: 'pw-test-123456', HANSPORT_LOCAL_DATA: '/tmp/hsdata-ui', WIDGET_TOKEN: 'widget-token-ui-1234567', VAPID_PUBLIC_KEY: 'BPubTest', VAPID_PRIVATE_KEY: 'x', VAPID_SUBJECT: 'mailto:t@example.invalid' };
const srv = spawn('node', ['tools/dev-server.mjs', String(PORT)], { env, stdio: ['ignore', 'ignore', 'inherit'] });
await sleep(1200);
const { check, done } = checker();
// gebündeltes Chromium, sonst installiertes Chrome
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
try {
  const login = async (standalone) => {
    const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, locale: 'de-DE', timezoneId: 'Europe/Rome', bypassCSP: true });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write', 'notifications'], { origin: BASE });
    await ctx.addInitScript((sa) => {
      window.__SPUR_TEST__ = true;
      if (sa) { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q)); }
    }, standalone);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + '/');
    await page.fill('#pw', 'pw-test-123456');
    await page.click('#go');
    await page.waitForFunction(() => window.__spur && document.querySelector('.tabs-app'), null, { timeout: 15000 });
    return { ctx, page, errors };
  };

  // im Browser-Tab (nicht vom Home-Bildschirm)
  let { ctx, page, errors } = await login(false);
  await page.evaluate(() => { window.__spur.setTab('more'); window.__spur.push('settings'); });
  await page.getByRole('button', { name: /^Mitteilungen/ }).click();
  await page.waitForSelector('text=Bereitschaft am Morgen', { timeout: 5000 });
  check(true, 'Einstellungen → Mitteilungen öffnet die Ansicht');
  const tg = page.getByRole('switch', { name: 'Bereitschaft am Morgen' });
  check(await tg.isDisabled(), 'ohne Home-Bildschirm: Schalter gesperrt');
  check(await page.getByText('nur, wenn hansport vom Home-Bildschirm gestartet wird').isVisible(), 'Hinweis zum Home-Bildschirm sichtbar');
  check(await page.getByText('Sobald dein Schlaf da ist').isVisible(), 'Untertitel wie im Konzept');
  check(await page.getByRole('button', { name: 'Testmitteilung senden' }).isVisible(), 'Testmitteilung-Knopf vorhanden');
  check(!(await page.getByText('Wochenrückblick').count()), 'Runde 2 (Wochenrückblick) noch nicht da');
  await page.getByRole('button', { name: /^Widget einrichten/ }).click();
  await page.getByRole('button', { name: 'Skript kopieren' }).click();
  await page.waitForSelector('text=Skript kopiert', { timeout: 5000 });
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check(clip.includes("const ORIGIN = '" + BASE + "'") && clip.includes("const TOKEN = 'widget-token-ui-1234567'"), 'kopiertes Skript enthält Adresse und Schlüssel');
  check(!clip.includes('__ORIGIN__') && !clip.includes('__TOKEN__'), 'keine Platzhalter mehr im kopierten Skript');
  check(errors.length === 0, 'keine Fehler auf der Seite (' + errors.join(' | ') + ')');
  await ctx.close();

  // vom Home-Bildschirm
  ({ ctx, page, errors } = await login(true));
  await page.evaluate(() => { window.__spur.setTab('more'); window.__spur.push('notifications'); });
  await page.waitForSelector('text=Bereitschaft am Morgen', { timeout: 5000 });
  check(!(await page.getByRole('switch', { name: 'Bereitschaft am Morgen' }).isDisabled()), 'vom Home-Bildschirm: Schalter bedienbar');
  check(!(await page.getByText('nur, wenn hansport vom Home-Bildschirm gestartet wird').count()), 'vom Home-Bildschirm: kein Hinweis');
  await ctx.close();
} catch (e) { console.error(e); check(false, 'Ausnahme: ' + e.message); }
await browser.close();
srv.kill();
done();
