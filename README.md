# hansport

Training, Gesundheit und Coach – als eigenständige Web-App (PWA) auf Vercel.
Aktivitäten und Gesundheitswerte kommen direkt von **Garmin** (Personal API), die Waage von **Withings**,
der Coach nutzt die **Claude-API** mit eigenem Schlüssel. Alle Daten liegen privat im eigenen Vercel-Blob-Speicher
und sind nur nach Anmeldung erreichbar.

## Aufbau

| Teil | Ort |
| --- | --- |
| Oberfläche (Preact, offline-fähig) | `src/`, gebaut nach `public/index.html` |
| Web-spezifische Module (Speicher, Garmin, Withings, Coach) | `src/web/` |
| Serverfunktionen | `api/` (Login, Datenbank, Garmin, FIT, Withings, Coach, Medien, Status) |
| Gemeinsame Serverlogik | `lib/` |
| Zugangsprüfung für alle Seiten und Kartendaten | `middleware.js` |
| Offline-Karte und Relief | `public/map/`, `public/rel/` |

## Umgebungsvariablen (in Vercel eintragen, nie ins Repository)

| Name | Pflicht | Wofür |
| --- | --- | --- |
| `APP_PASSWORD` | ja | Passwort für die Anmeldung (mindestens 16 Zeichen empfohlen) |
| `GARMIN_API_KEY` | ja | Garmin Personal API Key (Garmin Connect → Einstellungen) |
| `ATHLETEDATA_API_KEY` | optional | Gesundheitsdaten (Garmin, Withings) über athletedata statt direkt; Schlüssel unter athletedata.health/dashboard/mcp |
| `ANTHROPIC_API_KEY` | für den Coach | Claude-API-Schlüssel |
| `WITHINGS_CLIENT_ID`, `WITHINGS_CLIENT_SECRET` | für die Waage ohne athletedata | eigene Withings-Entwickler-App, Callback `https://<domain>/api/withings-callback` |
| `SESSION_SECRET` | optional | zusätzlicher Schlüssel für Sitzungen; ändern meldet alle Geräte ab |
| `COACH_MODEL` | optional | Standard `claude-sonnet-5-5` |
| `BLOB_READ_WRITE_TOKEN` | automatisch | kommt von der verbundenen privaten Blob-Ablage |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | für Mitteilungen | Schlüsselpaar für Web-Push, erzeugt mit `node tools/gen-keys.mjs` |
| `VAPID_SUBJECT` | für Mitteilungen | Kontakt für die Push-Dienste, z. B. `mailto:du@beispiel.de` |
| `CRON_SECRET` | für Mitteilungen | Schlüssel, mit dem der Zeitgeber `/api/morning` aufruft |
| `WIDGET_TOKEN` | fürs Widget | Schlüssel, mit dem das Scriptable-Widget nur die Bereitschaft liest |

## Mitteilungen und Widget einrichten

Morgens kommt die Bereitschaft als Mitteilung aufs iPhone, sobald der Schlaf von heute bei Garmin ist (mit Gewicht, falls du dich schon gewogen hast). Dieselbe Zahl zeigt das Widget auf dem Sperrbildschirm.

1. **Schlüssel erzeugen:** `node tools/gen-keys.mjs` ausführen. Die fünf Werte in Vercel als Umgebungsvariablen eintragen (bei `VAPID_SUBJECT` deine E-Mail-Adresse einsetzen) und neu deployen.
2. **Zeitgeber:** Läuft als GitHub Action (`.github/workflows/morning.yml`) von 5:30 bis 9:30 alle 10 Minuten gegen `POST /api/morning`. Dafür im Repository das Secret `CRON_SECRET` (gleicher Wert wie in Vercel) und die Variable `HANSPORT_URL` (z. B. `https://hansport-two.vercel.app`) setzen. Geplante Läufe können sich bei GitHub um einige Minuten verspäten; wer es pünktlicher will, legt stattdessen bei [cron-job.org](https://cron-job.org) einen Auftrag an (URL `…/api/morning`, Methode POST, Kopfzeile `Authorization: Bearer <CRON_SECRET>`) und schaltet die Action ab.

   Außerhalb dieses Fensters und nach der ersten Mitteilung des Tages tut die Adresse nichts. Der Zeitgeber sieht nur Adresse und Schlüssel, keine Daten.
3. **Mitteilungen einschalten:** hansport vom Home-Bildschirm öffnen (in Safari: Teilen → Zum Home-Bildschirm), dann Mehr → Zonen und Einstellungen → Mitteilungen → „Bereitschaft am Morgen“. Mit „Testmitteilung senden“ prüfen.
4. **Widget:** Unter Mitteilungen → „Widget einrichten“ das Skript kopieren und in der App Scriptable einfügen, dann das Widget auf dem Sperrbildschirm hinzufügen.

Der Server gleicht dabei genauso ab wie die App (`lib/core/hansport-core.mjs`, erzeugt mit `npm run build:core` aus `src/`). Nach Änderungen an `src/` deshalb **beide** Bündel neu bauen: `npm run build:web && npm run build:core`.

## Entwickeln

```bash
npm install
npm run build:web        # baut public/index.html, login.html, sw.js, manifest
APP_PASSWORD=test HANSPORT_LOCAL_DATA=/tmp/hsdata npm run dev   # http://localhost:8787
```

Tests ohne Testdaten: `npm run test:server` (Kern, Push, Morgen-Prüfung, Widget) und `node test/web/notify-ui.mjs` (Oberfläche, braucht Chrome). Mit lokalen Testdaten, die nicht im Repository liegen: `npm run test:web` und `node test/web/e2e.mjs ad` (über athletedata).

## Datenschutz

- GPS-Spuren, Gesundheitswerte und Fotos sind privat; ohne Sitzung liefert der Server nichts aus, auch keine Kartenausschnitte.
- Schlüssel zu Garmin, Withings und Claude liegen nur als Umgebungsvariablen auf dem Server.
- Export und Löschen: in der App unter Mehr → Daten.

## Sicherheit

- Sitzungen gelten 60 Tage. Abmelden löscht nur das Cookie auf dem Gerät. Um **alle** Geräte abzumelden
  (z. B. bei verlorenem Handy), `SESSION_SECRET` in Vercel ändern und neu deployen.
- Fehlversuche bei der Anmeldung werden je IP gebremst. Die verlässliche Grenze über alle Instanzen ist
  eine Rate-Limit-Regel der Vercel Firewall auf `POST /api/login` (z. B. 10 Anfragen pro 10 Minuten je IP).
- Die CSP erlaubt nur Skripte von der eigenen Domain (kein `'unsafe-inline'`): App-Code liegt in
  `public/app-<version>.js`, das Login-Skript in `public/login.js`.
