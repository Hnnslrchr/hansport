# Mitteilungen und Sperrbildschirm-Widget – Design

Stand: 10.12.2026 · Design-Vorschau: https://claude.ai/artifact/5r7zipdZKht6DjrXzTGBr8

## Wozu

Hannes will morgens die Bereitschaft sehen, ohne hansport zu öffnen:
- als **Push-Mitteilung**, sobald die Schlafdaten bei Garmin sind (mit Waage, falls an dem Morgen schon gewogen),
- als **Widget auf dem Sperrbildschirm** (rund und breit).

Die Mitteilung soll genau den Wert zeigen, den auch die App zeigt.

## Ziele

1. Web-Push für die installierte PWA (iPhone ab iOS 16.4, vom Home-Bildschirm gestartet).
2. Morgens eine Mitteilung „Bereitschaft 82 · Intensiv“ mit kurzer Begründung und Empfehlung, höchstens einmal am Tag.
3. Auslöser ist der **Schlaf**, nicht die Waage (Hannes wiegt sich nicht täglich).
4. Widget über die App **Scriptable**: rund (Ring mit Punkt, Wert, Stufe) und breit (Wert, Stufe, Skala mit vier Abschnitten).
5. Neue Einstellungsseite „Mitteilungen“ wie in der Vorschau.

## Nicht in dieser Runde

- Wochenrückblick, „Service fällig“, „Ziel erreicht“. In der Vorschau zu sehen, kommen aber in Runde 2. Ihre Werte entstehen heute nur in der App und brauchen eigene Arbeit auf dem Server.
- Eine eigene iPhone-App mit WidgetKit. Die Schnittstelle fürs Widget bleibt so, dass eine spätere App sie nutzen kann.
- Andere Sprachen. Alle Texte bleiben Deutsch.

## Was es nicht werden darf

- Eine Mitteilung mit einem anderen Wert als in der App.
- Mehr als eine Bereitschafts-Mitteilung am Tag, oder eine mit Werten von gestern, die als heute ausgegeben werden.
- Eine offene Tür: Alle neuen Adressen bleiben geschützt, und das Widget kann nichts außer der Bereitschaft lesen.
- Spürbar mehr Speicher-Operationen im Hobby-Kontingent.

## Rahmen

- Vercel, vermutlich Hobby-Tarif: zeitgesteuerte Aufgaben dort nur grob, deshalb ein externer Zeitgeber.
- Garmin Personal API kann nur abgefragt werden und meldet sich nicht von selbst.
- Gesundheitsabgleich (`src/web/health.js`, `doSync`) und Bereitschaft (`src/coach-logic.js`, `readiness`) laufen heute nur in der App. `doSync` hängt am Zustand der App (`store.js`: `getState`, `setDoc`, `setStatus`).
- Die Datenbank ist eine einzige gzip-JSON-Datei im Blob (`lib/db.js`). Gesundheitstage liegen in `health/<JJJJ-MM>`, Basiswerte in `meta/health`.
- `middleware.js` verlangt für alles eine Anmeldung. Neue Adressen für Zeitgeber und Widget brauchen eigene, geprüfte Ausnahmen.
- Zeitzone Europe/Rome.

## Ansätze (für den Auslöser am Morgen)

| Ansatz | Vorteil | Nachteil |
|---|---|---|
| **1. Externer Zeitgeber (cron-job.org) ruft alle 10 Min. von 5:30 bis 9:30 eine geschützte Adresse auf** | kostenlos, höchstens 10 Min. Verzögerung, wartet auf den Schlaf | zusätzlicher Dienst (sieht nur Adresse und Schlüssel) |
| 2. Vercel Cron mit Pro | alles in Vercel | ca. 20 $/Monat |
| 3. iPhone-Kurzbefehl beim Ausschalten des Weckers | kostenlos | Schlaf ist dann oft noch nicht bei Garmin |
| (verworfen) Withings meldet das Wiegen | sofort | Hannes wiegt sich nicht täglich |

**Gewählt: Ansatz 1** (Entscheidung von Hannes). Fürs Widget: **Scriptable** statt eigener App (Entscheidung von Hannes).

## Wie es funktioniert

### Morgen-Prüfung `POST /api/morning`
1. Der Zeitgeber ruft die Adresse mit dem Kopf `Authorization: Bearer <CRON_SECRET>` auf. Falscher oder fehlender Schlüssel: 401, sonst nichts.
2. Für heute schon gesendet (Merker im Blob, z. B. `sys/push-state.json`) oder Mitteilung ausgeschaltet: sofort Ende, ohne die Datenbank zu lesen.
3. Garmin für die letzten Tage abfragen. Gibt es für heute noch keinen Schlaf: Ende, der nächste Aufruf versucht es wieder.
4. Schlaf da: Gesundheitstage wie in der App zusammenführen, Withings mitnehmen, in `health/…` und `meta/health` schreiben (die App zeigt dann beim Öffnen sofort denselben Stand), Bereitschaft für heute mit `readiness()` berechnen.
5. Mitteilung an alle gespeicherten Geräte senden, Tag als gesendet merken, Bereitschaft für das Widget ablegen (`sys/readiness.json`: Wert, Stufe, Datum, Zeit).

Dazu wird der Abgleich aus `doSync` in einen reinen Teil (Garmin/Withings-Antworten → Tageszeilen und Basiswerte) und einen App-Teil (Zustand, Fortschritt) getrennt. Server und App nutzen denselben reinen Teil. Das ist die zentrale Bedingung dafür, dass beide denselben Wert zeigen.

### Push
- VAPID-Schlüssel als Umgebungsvariablen (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`).
- `POST /api/push` (angemeldet): Gerät an- oder abmelden, Testmitteilung. Abos liegen im Blob. Abgelaufene Abos (404/410) werden beim Senden entfernt.
- `sw.js` bekommt `push` (Mitteilung zeigen) und `notificationclick` (hansport auf „Heute“ öffnen).
- Inhalt: Titel „Bereitschaft 82 · Intensiv“, Text wie die Empfehlung in der App (Schlaf, HRV, Gewicht falls heute gemessen, Empfehlung für den Tag).

### Widget `GET /api/widget`
- Eigener Lese-Schlüssel (`WIDGET_TOKEN`) im Kopf. Liefert nur `{score, level, date, at}` aus `sys/readiness.json`.
- Ist der Wert von gestern, liefert die Adresse auch das, und das Widget zeigt dann gedimmt „gestern“.
- Ein Scriptable-Skript zeichnet beide Größen, einfarbig wie in der Vorschau. Antippen öffnet hansport.
- In den Einstellungen: „Widget einrichten“ zeigt eine kurze Anleitung und das Skript zum Kopieren, mit eingesetzter Adresse und Schlüssel.

### Einstellungsseite „Mitteilungen“
Erreichbar unter Mehr → Zonen und Einstellungen. Inhalt:
- Schalter „Bereitschaft am Morgen“ („Kommt, sobald dein Schlaf bei Garmin ist“). Beim ersten Einschalten fragt iOS nach der Erlaubnis.
- Hinweis, wenn die App nicht vom Home-Bildschirm läuft (dann geht Push auf dem iPhone nicht).
- „Widget einrichten“.
- „Testmitteilung senden“.

Die Zeile „Spätestens um 9:00“ aus der Vorschau entfällt, weil nicht mehr auf die Waage gewartet wird. Die drei weiteren Schalter kommen in Runde 2.

## Einrichtung durch Hannes (einmalig)
1. Neue Umgebungsvariablen in Vercel (Schlüssel erzeugt das Projekt mit einem kleinen Skript).
2. Konto bei cron-job.org mit einem Auftrag: alle 10 Min., 5:30–9:30 Europe/Rome, POST mit Kopf.
3. Scriptable installieren, Skript einfügen, Widget auf den Sperrbildschirm legen.

## Dem Umsetzer überlassen
- Genaue Aufteilung von `doSync` und wo der gemeinsame Teil liegt.
- Ob Web-Push mit der Bibliothek `web-push` oder selbst signiert umgesetzt wird.
- Texte der Mitteilung im Detail, solange sie der Empfehlung in der App entsprechen.
- Quelle: Der Server liest Garmin und Withings direkt, auch wenn in der App athletedata eingeschaltet ist (Claudes Entscheidung, damit es nur einen Server-Weg gibt).
- Empfehlungstext über `recommendation()` mit dem gespeicherten Wochenplan des Coaches, wie in der App.
- Tests: Morgen-Prüfung mit nachgestellten Garmin-Antworten (kein Schlaf / Schlaf / schon gesendet), Widget-Adresse mit falschem Schlüssel.

## Annahmen (von Claude, bitte prüfen)
- Der Zeitraum 5:30–9:30 passt zu deinem Aufstehen.
- Eine Bereitschafts-Mitteilung pro Tag reicht, auch wenn du dich später noch wiegst.
- Ohne Schlafdaten bis 9:30 kommt an dem Tag keine Mitteilung.
