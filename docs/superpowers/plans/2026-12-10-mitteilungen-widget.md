# Mitteilungen und Sperrbildschirm-Widget – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Morgens eine Push-Mitteilung mit der Bereitschaft, sobald der Schlaf bei Garmin ist, und dieselbe Bereitschaft als Scriptable-Widget auf dem Sperrbildschirm.

**Architecture:** Der Server führt den Abgleich der App ohne Oberfläche aus („Kern“): dieselben Module `src/web/acts.js`, `src/web/health.js`, `src/store.js` und `src/coach-logic.js`, mit esbuild zu `lib/core/hansport-core.mjs` gebündelt. Der Zustand wird aus der Blob-Datenbank geladen, Schreibvorgänge werden als `ops` gesammelt und mit `lib/db.js` gespeichert. Damit zeigen Mitteilung, Widget und App denselben Wert. Ein externer Zeitgeber (cron-job.org) ruft `POST /api/morning` auf. Web-Push läuft über VAPID, das Widget liest `GET /api/widget`.

**Tech Stack:** Node ≥ 20 (ESM), Vercel Functions, Vercel Blob, esbuild, Preact, `web-push` (neue Laufzeit-Abhängigkeit), Scriptable (iOS).

**Spec:** `docs/superpowers/specs/2026-12-10-mitteilungen-widget-design.md`

## Global Constraints

- Zeitzone überall `Europe/Rome`. Zeitfenster der Morgen-Prüfung 05:30–09:30 Ortszeit. Außerhalb: `{ status: 'outside' }`, nichts lesen.
- Höchstens **eine** Bereitschafts-Mitteilung pro Kalendertag (Merker `sys/push-state.json` → `{ sentDay: 'JJJJ-MM-TT' }`).
- Auslöser ist der Schlaf von heute (`row.sl.total` oder `row.slMin` für das heutige Datum). Gewicht nur, wenn `row.weight` für **heute** vorhanden ist.
- Alle Texte auf Deutsch. Stufen-Namen aus `LEVELS` in `src/coach-logic.js` (Ruhe, Locker, Normal, Intensiv).
- Neue Umgebungsvariablen: `CRON_SECRET`, `WIDGET_TOKEN`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Schlüsselvergleich zeitkonstant (`crypto.timingSafeEqual`).
- Vercel installiert ohne devDependencies (`npm install --omit=dev`) und hat keinen Build-Schritt. `web-push` gehört deshalb in `dependencies`. `lib/core/hansport-core.mjs` und `public/sw.js` werden lokal erzeugt und eingecheckt, wie heute `public/`.
- Der Server liest Garmin und Withings direkt, auch wenn in der App athletedata eingeschaltet ist.
- Keine Garmin-FIT-Downloads im Kern (nur Aktivitätenliste und Tageswerte), damit die Morgen-Prüfung unter 60 s bleibt.
- Speicher-Operationen sparen: Vor dem Lesen der Datenbank zuerst `sys/push-state.json` prüfen (bereits gesendet / ausgeschaltet → Ende).

## Review Focus

1. **App öffnet und gleicht gleichzeitig mit der Morgen-Prüfung ab** → `lib/db.js write()` mit ETag muss bei Konflikt neu lesen und die eigenen `ops` erneut anwenden. Es darf nichts verloren gehen. Test in Task 3.
2. **Schlaf ist da, aber HRV noch nicht** → Bereitschaft aus den vorhandenen Faktoren, so wie die App. Keine Wartezeit auf HRV. Test in Task 3.
3. **Ein Gerät hat das Abo gelöscht (404/410)** → Abo wird entfernt, andere Geräte bekommen die Mitteilung trotzdem, der Tag gilt als gesendet. Test in Task 2.
4. **Widget fragt am Morgen, bevor die Prüfung lief** → liefert den Wert von gestern mit `stale: true`, das Skript zeigt „gestern“ gedimmt. Test in Task 4.
5. **Garmin-Token-Störung** → `{ status: 'error' }`, kein Senden, kein `sentDay`. Der nächste Aufruf versucht es wieder. Test in Task 3.

---

### Task 1: Kern ohne Oberfläche

**Files:**
- Modify: `src/web/api.js` (Transport austauschbar)
- Modify: `src/store.js` (Kopfloser Betrieb)
- Modify: `src/web/acts.js` (`syncActivities` mit Option `fit: false` exportieren)
- Create: `src/core/entry.js` (Einstieg des Bündels)
- Create: `tools/build-core.mjs`, Ausgabe `lib/core/hansport-core.mjs`
- Modify: `package.json` (Skript `build:core`, `test:core`)
- Test: `test/web/core.mjs`

**Interfaces:**
- Produces, in `src/web/api.js`: `setTransport(fn: (url: string, opts) => Promise<any>)`. Ohne Aufruf bleibt alles wie heute (`fetch`). `garmin()` und `api()` gehen über den Transport.
- Produces, in `src/store.js`: `hydrate(dbo: { colls: Record<string, Record<string, any>> })` füllt `state[c]` für alle `COLLS` und schaltet in den kopflosen Modus. In diesem Modus sammeln `setDoc`, `patchDoc` und `delDoc` die Änderungen, statt sie zu senden, und `saveCache` und `emit` greifen nicht auf `window` oder `localStorage` zu. `takeOps(): Array<{ path: string, op: 'set'|'del', data?: any }>` gibt die gesammelten Änderungen zurück und leert sie.
- Produces, in `lib/core/hansport-core.mjs` (aus `src/core/entry.js`):
  - `async runCoreSync({ dbo, transport, today }) → { ops, health: { map }, plan, settings }` hydratisiert, setzt für diesen Lauf `settings.main.sources.athletedata = false` (nur im Speicher, nicht in den `ops`), ruft `syncActivities(false, noop, { fit: false })`, dann `syncHealth()` und gibt `takeOps()` sowie den Stand zurück.
  - `readinessFor(H, date)` (= `readiness` aus `coach-logic.js`).
  - `recommendationFor(R, H, date, plan)` (= `recommendation`).
  - `LEVELS`.
- Der Transport auf dem Server: `/api/garmin?p=…` → `garminFetch(p, query)`. `/api/withings?a=status|meas|heart` → die Funktionen aus `lib/withings.js` in derselben Form, wie `api/withings.js` sie heute zurückgibt. Lege diese Zuordnung als `lib/core-transport.js` → `serverTransport(url, opts)` an. Andere URLs: Fehler `no_server_route`.

- [ ] **Step 1: Write the failing test** `test/web/core.mjs`: Startet `test/web/mock-garmin.mjs` auf Port 8791, setzt `GARMIN_BASE_URL=http://localhost:8791` und `GARMIN_API_KEY=test`, importiert `lib/core/hansport-core.mjs` und `lib/core-transport.js`. Es ruft `runCoreSync({ dbo: emptyDb(), transport: serverTransport, today: '2026-11-22' })` auf.
  Assertions:
  - `ops.some(o => o.path.startsWith('health/2026-11'))`
  - `ops.some(o => o.path.startsWith('acts/'))`
  - `ops.some(o => o.path === 'meta/health')`
  - `readinessFor(health, '2026-11-22')` ist entweder `null` oder hat `score` zwischen 0 und 100.
  - Kein Aufruf von `/api/fit` (der Mock zählt die FIT-Abrufe, erwartet 0).
  - Mit `settings/main.sources.athletedata = true` im `dbo`: Lauf geht trotzdem direkt an Garmin, und kein `op` ändert `settings/main`.
  - Derselbe Ablauf mit dem App-Bündel (Playwright aus `e2e.mjs`) ist nicht nötig. Gleichheit sichert, dass beide dieselben Module nutzen.
- [ ] **Step 2: Run to verify it fails:** `node test/web/core.mjs`. Expected: FAIL, `Cannot find module 'lib/core/hansport-core.mjs'`.
- [ ] **Step 3: Implement** `setTransport`, `hydrate`, `takeOps`, `syncActivities(..., { fit })`, `src/core/entry.js` und `tools/build-core.mjs`. Das Bündel nutzt dasselbe `swap`-Plugin wie `build-web.mjs` (ins eigene Modul auslagern: `tools/esbuild-swap.mjs`) mit `define: { __WEB__: 'true' }`, `platform: 'node'`, `format: 'esm'`, ohne Preact-Ansichten. Prüfe die Ausgabe auf `window.`/`document.` außerhalb von Prüfungen auf `typeof`.
- [ ] **Step 4: Run to verify it passes:** `npm run build:core && node test/web/core.mjs`. Expected: alle Zeilen `OK`, Exit 0. Danach `npm run build:web` und `node test/web/e2e.mjs` (die App verhält sich unverändert), falls Playwright lokal läuft. Sonst im Bericht vermerken.
- [ ] **Step 5: Commit:** `git add src tools lib/core lib/core-transport.js package.json test/web/core.mjs && git commit -m "Kern ohne Oberfläche: Abgleich und Bereitschaft auch auf dem Server"`

### Task 2: Web-Push (Abos, Senden, Service Worker)

**Files:**
- Create: `lib/push.js`, `api/push.js`
- Modify: `build-web.mjs` (Vorlage für `public/sw.js`: `push` und `notificationclick`)
- Modify: `package.json` (`web-push` in `dependencies`)
- Create: `tools/gen-keys.mjs` (gibt VAPID-Paar, `CRON_SECRET`, `WIDGET_TOKEN` aus)
- Test: `test/web/push.mjs`

**Interfaces:**
- Produces, `lib/push.js`:
  - `publicKey(): string`
  - `async addSub(sub: PushSubscriptionJSON, label: string)`, gespeichert in `sys/push-subs.json` als `[{ endpoint, keys, label, at }]`. Gleicher `endpoint` ersetzt den alten Eintrag.
  - `async removeSub(endpoint)`
  - `async sendAll(payload: { title, body, tag, url }, { sender = webpush.sendNotification } = {}) → { sent: number, removed: number }`. Bei 404/410 wird das Abo entfernt, andere Fehler werden gezählt, aber nicht geworfen.
- Produces, `api/push.js` (`guarded`): `GET ?a=key` → `{ key }`. `POST { a: 'sub', sub, label }`. `POST { a: 'unsub', endpoint }`. `POST { a: 'test' }` sendet „Testmitteilung“ / „So sieht eine Mitteilung von hansport aus.“. `GET ?a=widget` → `{ token: WIDGET_TOKEN, origin }` (für „Widget einrichten“).
- Service Worker: `push` → `showNotification(title, { body, tag, icon: '/icons/silber-192.png', badge: '/icons/silber-192.png', data: { url } })`. `notificationclick` → vorhandenes Fenster fokussieren und zu `url` navigieren (Standard `/#heute`), sonst `clients.openWindow`.

- [ ] **Step 1: Write the failing test** `test/web/push.mjs` mit lokalem Blob (`/tmp/hsdata`, wie in `e2e.mjs`) und einem nachgebauten `sender`:
  - zwei Abos anlegen, eines antwortet mit `{ statusCode: 410 }` → `sendAll` liefert `{ sent: 1, removed: 1 }`, danach liegt nur noch ein Abo in `sys/push-subs.json`.
  - `addSub` mit gleichem `endpoint` zweimal → ein Eintrag.
  - `public/sw.js` enthält `addEventListener('push'` und `addEventListener('notificationclick'`.
- [ ] **Step 2: Run to verify it fails:** `node test/web/push.mjs`. Expected: FAIL, Modul fehlt.
- [ ] **Step 3: Implement** `lib/push.js`, `api/push.js`, die SW-Vorlage und `tools/gen-keys.mjs`.
- [ ] **Step 4: Run:** `npm run build:web && node test/web/push.mjs`. Expected: alle `OK`.
- [ ] **Step 5: Commit:** `git commit -m "Web-Push: Abos, Senden, Service Worker"`

### Task 3: Morgen-Prüfung

**Files:**
- Create: `lib/morning.js`, `api/morning.js`
- Modify: `vercel.json` (`"api/morning.js": { "maxDuration": 60 }`)
- Test: `test/web/morning.mjs`

**Interfaces:**
- Consumes: `runCoreSync`, `readinessFor`, `recommendationFor`, `serverTransport` (Task 1). `sendAll` (Task 2). `readRaw`, `decode`, `write` (`lib/db.js`). `getJson`, `putJson` (`lib/blob.js`).
- Produces, `lib/morning.js`: `async runMorning({ now = new Date(), deps } = {}) → { status: 'outside'|'off'|'done'|'waiting'|'sent'|'error', score?, level?, code? }`. `deps` erlaubt im Test, Transport, Sender und Uhr zu ersetzen.
  Ablauf: Fenster prüfen → `sys/push-state.json` (`sentDay === heute` → `'done'`) → Datenbank lesen, `settings/main.notify.morning === false` → `'off'` (ohne Eintrag gilt eingeschaltet) → `runCoreSync` → kein Schlaf heute → `ops` trotzdem schreiben, `'waiting'` → sonst `ops` schreiben, `R = readinessFor(H, heute)`, Text bauen, `sendAll`, `sys/readiness.json` = `{ score, level, k, date, at }`, `sentDay` setzen → `'sent'`.
- Produces, `lib/morning.js`: `morningMessage(R, rec, row) → { title, body }`.
  - `title` = ``Bereitschaft ${R.score} · ${R.level.name}``.
  - `body` = Schlaf `h:mm h` (aus `row.sl.total`), HRV-Satz aus dem `dTxt` des HRV-Teils, falls vorhanden, Gewicht `72,4 kg` nur, wenn `row.weight` heute gemessen wurde, dann `rec.title + '.'`. Höchstens 178 Zeichen, sonst am letzten Satzende kürzen.
- `api/morning.js`: nur `POST`, Kopf `Authorization: Bearer <CRON_SECRET>`, zeitkonstant verglichen. Falsch → 401 ohne jede weitere Arbeit. Antwort `json(result)`. Nicht über `guarded`, keine Sitzung nötig. Fehler werden wie in `guarded` geloggt (nur Code und Meldung).

- [ ] **Step 1: Write the failing tests** `test/web/morning.mjs` (Mock-Garmin, lokaler Blob, nachgebauter Sender, feste Uhr):
  - 04:50 Ortszeit → `'outside'`, kein Blob-Lesezugriff (Zähler im Test-Blob = 0).
  - Mock ohne Schlaf für heute → `'waiting'`, Sender nie aufgerufen, `sentDay` nicht gesetzt.
  - Mock mit Schlaf → `'sent'`, Sender genau einmal, `title` beginnt mit `Bereitschaft `, `sys/readiness.json.date === heute`.
  - Gleich danach noch einmal → `'done'`, Sender nicht erneut aufgerufen, Datenbank nicht gelesen.
  - Schlaf da, HRV fehlt → `'sent'`, Bereitschaft ohne HRV-Teil.
  - Gewicht nur gestern gemessen → `body` enthält kein `kg`.
  - Garmin-Token-Fehler im Mock → `'error'`, kein `sentDay`.
  - `settings/main.notify.morning = false` → `'off'`.
  - Gleichzeitiges Schreiben: Vor `write` ändert der Test die Datenbank (anderer Schlüssel). Danach sind beide Änderungen vorhanden.
  - `api/morning.js` mit falschem Bearer → 401.
- [ ] **Step 2: Run to verify it fails:** `node test/web/morning.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `lib/morning.js` und `api/morning.js`. Falls `lib/db.js write()` bei ETag-Konflikt noch nicht neu liest und erneut anwendet, dort ergänzen (höchstens 3 Versuche).
- [ ] **Step 4: Run:** `node test/web/morning.mjs`. Expected: alle `OK`.
- [ ] **Step 5: Commit:** `git commit -m "Morgen-Prüfung: Bereitschaft senden, sobald der Schlaf da ist"`

### Task 4: Widget-Schnittstelle und Scriptable-Skript

**Files:**
- Create: `api/widget.js`
- Create: `tools/scriptable/hansport-widget.js` (Vorlage mit Platzhaltern `__ORIGIN__`, `__TOKEN__`)
- Test: `test/web/widget.mjs`

**Interfaces:**
- `GET /api/widget`, Kopf `Authorization: Bearer <WIDGET_TOKEN>`. Liest **nur** `sys/readiness.json`. Antwort: `{ score, level, date, at, stale }`, `stale = date !== heute (Europe/Rome)`. Fehlt die Datei: `{ score: null, stale: true }`. `cache-control: no-store`. Falscher Schlüssel → 401.
- Skript: liest die Adresse, zeichnet je nach `config.widgetFamily`:
  - `accessoryCircular`: Ring über 270°, Punkt an `score`, Wert und Stufe in der Mitte.
  - `accessoryRectangular`: „Bereitschaft“, Wert und Stufe, Skala mit 4 Abschnitten (0–40, 40–55, 55–75, 75–100), aktueller Abschnitt voll, Punkt an `score`.
  - `accessoryInline`: `"<score> <Stufe>"`.
  - Bei `stale` alles mit 50 % Deckkraft und „gestern“ statt der Stufe.
  - `widget.url = __ORIGIN__ + '/#heute'`, `refreshAfterDate` = jetzt + 15 Min.
  - Aussehen wie Artboard „Sperrbildschirm“ der Vorschau.

- [ ] **Step 1: Write the failing test** `test/web/widget.mjs`: falscher Schlüssel → 401. Ohne Datei → `{ score: null, stale: true }`. Datei mit heutigem Datum → `stale: false`. Datei von gestern → `stale: true`. Antwort enthält keine anderen Felder als die fünf genannten. Die Skript-Vorlage enthält `__ORIGIN__` und `__TOKEN__` und kein `eval`.
- [ ] **Step 2: Run:** `node test/web/widget.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** `api/widget.js` und das Skript.
- [ ] **Step 4: Run:** `node test/web/widget.mjs`. Expected: alle `OK`.
- [ ] **Step 5: Commit:** `git commit -m "Widget-Schnittstelle und Scriptable-Skript"`

### Task 5: Einstellungsseite „Mitteilungen“

**Files:**
- Create: `src/views/notify.jsx` (Ansicht `Notifications`, Blatt `WidgetSetup`)
- Modify: `src/views/more.jsx` (in `Settings` unter „Darstellung“ die Zeile `<Cell onClick={() => push('notifications')} title="Mitteilungen" sub="Bereitschaft am Morgen, Widget" />` ergänzen)
- Modify: `src/main.jsx:82` (Ansicht `notifications` registrieren)
- Modify: `src/hp2.css` oder `src/r5.css` nur, falls der vorhandene Schalter `Seg`/Listenzeilen nicht reichen. Ein Ein/Aus-Schalter im Stil der Vorschau (51×31, an = `var(--c-erh)`) als `Toggle` in `src/ui/kit.jsx`.
- Test: `test/web/e2e.mjs` (Abschnitt ergänzen)

**Interfaces:**
- Consumes: `api/push.js` (Task 2), `tools/scriptable/hansport-widget.js` (Task 4, beim Web-Build als Text eingebettet, Platzhalter im Browser ersetzt).
- Ansicht `Notifications`, Inhalt laut Spec:
  - Schalter „Bereitschaft“ mit Untertitel „Kommt, sobald dein Schlaf bei Garmin ist“. Einschalten: `Notification.requestPermission()` → `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` → `POST /api/push { a: 'sub' }` → `setDoc('settings/main', { ...set, notify: { morning: true } })`. Ausschalten: `unsub` und `morning: false`.
  - Läuft die App nicht eigenständig (`!matchMedia('(display-mode: standalone)').matches && !navigator.standalone`): Hinweis „Mitteilungen gehen auf dem iPhone nur, wenn hansport vom Home-Bildschirm gestartet wird.“ und Schalter gesperrt.
  - Hat der Nutzer Mitteilungen verweigert: Hinweis „In den iPhone-Einstellungen unter hansport → Mitteilungen erlauben.“
  - „Widget einrichten“ öffnet ein Blatt mit drei Schritten (Scriptable laden, Skript einfügen, Widget auf dem Sperrbildschirm wählen) und einem Knopf „Skript kopieren“ (`navigator.clipboard.writeText`, danach Toast „Skript kopiert“).
  - „Testmitteilung senden“ → `POST { a: 'test' }`, Toast „Gesendet“.
  - Die Schalter für Wochenrückblick, Service und Ziele gibt es in Runde 1 **nicht**.
- [ ] **Step 1: Write the failing test** (Abschnitt in `e2e.mjs`): Mehr → Zonen und Einstellungen → „Mitteilungen“ öffnet die Ansicht. Sie enthält die Texte „Bereitschaft“, „Widget einrichten“ und „Testmitteilung senden“. Im Browser-Kontext ohne Standalone-Modus ist der Schalter gesperrt und der Hinweis sichtbar. „Widget einrichten“ zeigt „Skript kopieren“.
- [ ] **Step 2: Run:** `npm run build:web && node test/web/e2e.mjs`. Expected: neue Zeilen `FAIL`.
- [ ] **Step 3: Implement** die Ansicht, `Toggle` und die Registrierung.
- [ ] **Step 4: Run:** `npm run build:web && node test/web/e2e.mjs`. Expected: alle `OK`. Läuft Playwright lokal nicht (Pfad in `e2e.mjs` ist Linux), Ansicht mit `npm run dev` im Browser prüfen und das im Bericht sagen.
- [ ] **Step 5: Commit:** `git commit -m "Einstellungen: Mitteilungen und Widget einrichten"`

### Task 6: Einrichtung dokumentieren

**Files:**
- Modify: `README.md` (Umgebungsvariablen-Tabelle um die fünf neuen ergänzen, Abschnitt „Mitteilungen und Widget einrichten“)

- [ ] **Step 1:** Abschnitt schreiben:
  1. `node tools/gen-keys.mjs` ausführen und die Werte in Vercel eintragen.
  2. Bei cron-job.org einen Auftrag anlegen: `POST https://<domain>/api/morning`, Kopf `Authorization: Bearer <CRON_SECRET>`, alle 10 Minuten von 5:30 bis 9:30, Zeitzone Europe/Rome.
  3. hansport vom Home-Bildschirm öffnen → Einstellungen → Mitteilungen einschalten → Testmitteilung.
  4. Widget einrichten wie in der App beschrieben.
- [ ] **Step 2:** Alle Tests laufen lassen: `node test/web/core.mjs && node test/web/push.mjs && node test/web/morning.mjs && node test/web/widget.mjs`. Expected: Exit 0.
- [ ] **Step 3: Commit:** `git commit -m "README: Mitteilungen und Widget einrichten"`
