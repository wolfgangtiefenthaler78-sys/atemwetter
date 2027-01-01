# Atemwetter – Hinweise für Claude Code

Antworte auf Deutsch (Österreich). Wolfgang (MAYOKA andersch gsund OG, Dornbirn) ist Inhaber, kein Entwickler:
Erkläre Änderungen in Alltagssprache, ohne Fachjargon, und sag am Ende, was er sehen oder testen kann.

## Was die App ist
Kostenlose Atem- und Luftqualitäts-App für Österreich, Deutschland, die Schweiz und Liechtenstein (Schwerpunkt Rheintal) unter neutralem Namen, MAYOKA als Partner.
Ziel: Reichweite für MAYOKA über Ärzte, Selbsthilfegruppen, Kneippvereine und Unternehmen.
Ansichten: Heute (oben Ort und Stand mit Datum und Uhrzeit = letzter gelungener Abruf, `drawStand()`; wann die Luftwerte berechnet wurden, steht bei „Einzelne Werte“; Luftqualitätsindex, Schadstoffe vs. WHO 2021, Luftaustausch, Pollen, Tagesverlauf, Tipp der Woche,
Persönlicher Tagestipp, Wetterkarte mit fünf Tagen, Partner-Box), Wetter (jetzt gemessen, Verlauf eines Tages als Grafik, darunter sieben Tage zum Antippen, am PC neun, Regenradar 12 Stunden zum Vergrößern und Verschieben, UV-Index), Allergie (Pollen-Check, Auswahl und Blühkalender mit rund 30 Pollen- und Sporenarten), Atmen (zehn geführte Übungen in vier Gruppen: Ruhe, Asthma, COPD, Summen; mit Evidenz-Etikett), COPD, Asthma, Eisbad (passt das Wetter, Wassertemperaturen, Zeitgeber, Wirkung nach Dauer mit Studien). Dashboard „Verwaltung“ für Admins.

## Aufbau
| Teil | Ort |
|---|---|
| Oberfläche (Markup) | `index.html` |
| Gestaltung (Farb-Tokens, Hell/Dunkel), Schriften | `src/styles.css`, `src/fonts.css` |
| Einstieg: Daten laden, Oberfläche starten, Service Worker anmelden | `src/main.js` |
| Logik der Oberfläche | `src/app.js` (`startApp(D, native)`); zeichnet nur die sichtbare Ansicht (`paint()`), andere erst beim Öffnen. `put(id, html)` schreibt nur, wenn sich der Inhalt geändert hat; `play(box)` startet die kurze Bewegung |
| Ansicht „Allergie“ | `src/allergy-ui.js` (`initAllergy()`; eigener Programmteil, lädt erst beim Öffnen) |
| Kurve „Luftqualität im Tagesverlauf“ | `src/air-chart.js` (Bild), `renderCourse()` und `markCourse()` in `src/app.js` |
| Grafiken zum Antippen (Luftqualität, Wetter, UV-Index) | `src/scrub.js`: Finger, Maus und Pfeiltasten, für alle drei gleich. Senkrecht wischen scrollt die Seite |
| Datenzugriff für Besucher: Abruf per REST ohne Zusatzbibliothek, nur der gewählte Ort (rund 2 KB), Speicher auf dem Gerät (`aw-cache-v2`) | `src/data.js`, Abfragen in `src/queries.js`. Beim ersten Besuch startet schon die Seite dieselben Abfragen (`PRE` in `vite.config.js`), `data.js` übernimmt sie |
| Verwaltung (Login, Speichern, Partner-Codes) | `src/admin.js`, `src/admin.html`; eigener Programmteil mit `supabase-js`, lädt nur dort. Die Apps öffnen dafür die Website (`#verwalten`) |
| Live-Daten für den genauen Standort und als Ersatz, wenn die Datenbank fehlt | `src/live.js`; Abruf mit Bremse (höchstens 4 pro Sekunde, für Luft, Wetter und Karte gemeinsam) in `src/geo.js` (Kopie in `supabase/functions/daily-air/`). GeoSphere antwortet zeitweise erst nach 10–40 s: Nach 3 s ohne Antwort fragt `getData()` dasselbe ein zweites Mal, die schnellere Antwort gilt |
| Rechnung Luftindex und Luftaustausch (`exchange()`, gemeinsam für App und Edge Function `daily-air`) | `src/air.js` (Kopie in `supabase/functions/daily-air/`); `scripts/fetch_air.py` rechnet gleich, `tests/air.test.mjs` vergleicht beide |
| Wetter: Abruf, Zwischenspeicher, UV-Index, Auswertung (alles je Stunde: `hours`, `span(i)` für die Grafik, `days` mit vier Teilen für die Sätze), Sätze (`outlook`, `brief`, `dayText`), ohne Bildschirmzugriff | `src/weather.js` |
| Tage nach den 2,5 Tagen von GeoSphere (Deutscher Wetterdienst, `MOSMIX_L`, stündlich, rund 10 Tage) | Edge Function `supabase/functions/weather-days` (`mosmix.js` = Datei lesen, passende Punkte mischen; `stations.js` = Vorhersagepunkte, erzeugt von `scripts/make_mosmix.mjs`), Abruf `…/functions/v1/weather-days?ort=dornbirn`, ohne Tabelle und ohne Zeitgeber; App: `farHours()` in `src/data.js`, Übergang in `build()` |
| Beste Zeit zum Lüften (Zeile auf der Karte „Wind und Luft“, aufklappbar) | `src/airing.js` (`airing()` rechnet, `airingLine()`/`airingWhy()` schreiben die Sätze), gezeichnet in `renderAir()`/`renderMore()` in `src/app.js` |
| Herunterziehen am Seitenanfang holt neue Werte (Kreis mit Pfeil, danach „Neuester Stand, … Uhr“) | `src/pull.js` (Finger, Anzeige; eigener Programmteil, nur für Geräte mit Fingerbedienung, lädt nach dem Start), `pullLoad()` in `src/app.js`. Fragt die Datenbank in jedem Fall, die Vorhersage erst, wenn sie älter als eine halbe Stunde ist; zweimal in 30 Sekunden fragt nicht doppelt. Ruht während Übung und Eisbad, auf der Regenkarte und bei offener Ortswahl. Das Neuladen durch den Browser ist dafür abgeschaltet (`overscroll-behavior-y`) |
| Hilfe, wenn der Standort gesperrt ist | `src/geo-help.js` (eigener Programmteil, lädt nur im Fehlerfall; hält die Startseite unter 75 KB) |
| Messstationen (Nummer, Name, Lage) | `src/stations.js` |
| Atemübungen | `src/breath.js` (Gruppen, Anleitung, Takt, Studien mit DOI; `plan()` rechnet ganze Runden), `src/breath-ui.js` (Auswahl, Kreis, Zeitgeber, Einschlaf-Modus; eigener Programmteil, lädt erst beim Öffnen von „Atmen“). Die Zeilen „Übungen für dich“ unter COPD, Asthma und Allergie stehen fest in `index.html` (`.go-row` mit `data-ex`), ein Test vergleicht sie mit `breath.js` |
| Eisbad | `src/ice.js` (Richtwerte `limit()`, Phasen `stage()`, beste Zeit `fit()`, alle Texte mit Studienart und DOI; ohne Bildschirmzugriff), `src/ice-ui.js` (Markup der ganzen Ansicht, Zeitgeber mit Tönen; eigener Programmteil, lädt erst beim Öffnen). Diese Programmteile (dazu Hinweise und Bild) speichert der Service Worker für den Start ohne Internet (Liste in `scripts/postbuild.mjs`) |
| Gewässer in der Nähe (Eisbad): Temperatur, Wassermenge, Strömung, Badeplätze | Edge Function `supabase/functions/water` (`water.js` = Auswahl und Rechnung, `index.ts` = Abruf der Quellen mit Zwischenspeicher je Quelle; fällt eine aus, gelten die anderen), Abruf `…/functions/v1/water?ort=dornbirn`, ohne Tabelle und ohne Zeitgeber. Antwort: `near` (Gewässer), `bath` (Badeplätze), dazu `rows` und `lake` für Apps bis 2.0.28. App: `waterTemps()` in `src/data.js`, nur beim Öffnen von „Eisbad“, höchstens alle 30 min |
| Amtliche Wetterwarnungen (Feld ganz oben) | Edge Function `supabase/functions/warnings` (`warnings.js` = Antworten der Wetterdienste lesen und auf einen Aufbau bringen, `index.ts` = Abruf, jede Quelle höchstens alle 3 min), Abruf `…/functions/v1/warnings?ort=dornbirn`, ohne Tabelle und ohne Zeitgeber. App: `warnings()` in `src/data.js` (höchstens alle 5 min, solange die App zu sehen ist), `src/warn.js` (zusammenfassen, Zeit in Worten, Ratschläge, `hazard()`; ohne Bildschirmzugriff), `src/warn-ui.js` (Anzeige; eigener Programmteil, lädt nach dem Start) |
| MAYOKA-Hinweise: jeden Tag ein anderes Thema, Kanäle am Seitenende | `src/promo.js` (`THEMES`, `LISTS`, Auswahl `pick()`; eigener Programmteil, lädt nach dem Start) |
| Testpreise, Aktionen und Öffnungszeiten von mayoka.at | Edge Function `supabase/functions/mayoka` (`site.js` = Seiten lesen, `index.ts` = Abruf, jede Seite höchstens einmal pro Stunde), ohne Tabelle und ohne Zeitgeber. Die App fragt höchstens alle 6 Stunden, nur bis 100 km um Dornbirn (`siteInfo()` in `src/data.js`) |
| Bild zum Teilen nach Eisbad und Atemübung | `src/picture.js`, entsteht am Gerät und erst auf Knopfdruck. Die Apps brauchen dafür `@capacitor/filesystem` (ab `shell` 4); ältere Apps sagen, dass ein Update nötig ist |
| Angaben zu Asthma, COPD und Allergie | eine einzige Stelle: `setCare()` in `src/app.js` (Merker `profile`, Häkchen und Knöpfe mit `data-care`). Wer irgendwo etwas ändert, ändert es überall. Texte dazu im Eisbad: `CARE` und `CARE_FACTS` in `src/ice.js` |
| Ansicht „Wetter“ (`drawDays`: Verlauf, Tage, Satz) und Wetterkarte auf „Heute“ | `src/weather-ui.js`, Grafik `src/weather-chart.js`, eigene Symbole `src/weather-icons.js` |
| Regenradar-Karte (eigener Programmteil, wird erst geladen, wenn sie ins Bild kommt) | `src/radar.js` (Abruf, NetCDF mit `jsfive`, `smooth()` = Regenbild, `rainAt()`/`rainText()` = Regen an einer Stelle in Worten, Zeichnen), `src/radar-ui.js` (Bedienung, Zeitbalken mit dem Regen am eigenen Ort, Antippen der Karte, Hinweise), `src/map-zoom.js` (Ausschnitt: Knöpfe, Finger, Maus, Tasten) |
| Berge und Täler unter der Regenkarte | `src/relief.js`, zwei Feinheiten, erzeugt mit `scripts/make_relief.py` aus Höhendaten (Copernicus DEM). Übersicht `public/assets/berge1/` (132 Bilder, 358 KB, für Dornbirn 25 KB). Nah `public/assets/berge-nah1/` (2.112 Bilder zu 25 km, zusammen 10 MB; 16 statt 2 Punkte je km): lädt erst bei einer Kartenbreite bis 50 km (`NEAR`), rund 80 bis 100 KB, danach vom Gerät. Die Apps holen beides von der Website. Bei Änderungen die Nummer im Ordnernamen erhöhen (`relief.js`, Skript, bei der Übersicht auch `sw.js`) |
| Umrisse und Städte der Karte (kein Kartendienst) | `src/map.js`, erzeugt von `scripts/make_map.mjs` aus OpenStreetMap (Grenzen, Seen; ODbL) und GeoNames (Städte, CC BY 4.0). Beide Quellen stehen unter der Karte und im Impressum |
| Android- und iPhone-Zusatz (Standort, Teilen, Selbst-Update) | `src/native.js`. Nur in `app.html` enthalten, auf der Website fällt er beim Bauen weg (`main.js`). Selbst-Update: sieht beim Öffnen und bei jeder Rückkehr (höchstens alle 6 h) in `version.json` nach, lädt `app.html`, vergleicht die Kennung der geladenen Datei und startet sie ab dem nächsten Öffnen oder über „Jetzt neu laden“. Im Fußbereich: Versionsnummer und Knopf „Nach Update suchen“, der immer eine Antwort gibt |
| Versionsnummer | `scripts/version.mjs`: **eine** Nummer für Website, Android und iPhone (`2.0.x`). Sie zählt von selbst weiter, wenn sich am Programm etwas ändert, darum brauchen alle Bau-Workflows den ganzen Verlauf (`fetch-depth: 0`). Nach einem Selbst-Update steht in den Handy-Einstellungen weiter die Nummer der installierten App-Datei; es zählt die Nummer in der App |
| Pollen- und Sporenkatalog (Blühzeiten, Hauptblüte, Allergiepotenzial) | `src/pollen.js` |
| Tagestipp und automatischer Tipp der Woche (gemeinsame Logik für App, Mitteilungen und Edge Function `weekly-tip`) | `src/tips.js` (Kopie mit `src/pollen.js` in `supabase/functions/weekly-tip/`, nachgezogen von `scripts/sync_shared.mjs` bei `npm run build`; `npm run check` stoppt bei veralteter Kopie → Funktion neu bereitstellen) |
| Morgen-Mitteilung: Steuerung je Plattform | `src/notify.js` (App: LocalNotifications, 28 Tage im Voraus geplant; Browser: Web-Push mit `src/sw.js` → `dist/sw.js`; ein-/ausschaltbar über „Jeden Morgen als Mitteilung“) |
| Service Worker (Mitteilung zeigen, Start ohne Internet) | `src/sw.js`; Dateiliste und Version setzt `scripts/postbuild.mjs` ein. Die Startseite kommt immer zuerst aus dem Netz, darum gilt eine neue Version ab dem nächsten Öffnen |
| Versand Web-Push (Schlüsselpaar in `app_secrets`, öffentlicher Teil in `content.push_public_key`) | Edge Function `supabase/functions/send-push` (in Supabase bereitgestellt, `verify_jwt` aus, Schutz über `app_secrets.cron_key`), ausgelöst von pg_cron alle 10 min (`atemwetter-push`). `scripts/send_push.mjs` + `push.yml` nur noch von Hand (Schlüssel anlegen). Nicht auf GitHub-Zeitpläne verlassen: die laufen verspätet oder gar nicht. |
| Öffentliche Verbindungsdaten | `src/config.js` (nur URL + anon-Schlüssel) |
| Datenbank-Schema und Zugriffsregeln | `supabase/migrations/*.sql`, Startdaten `supabase/seed.sql` |
| Tägliche Daten (GeoSphere, Copernicus) | `scripts/fetch_air.py`, `scripts/fetch_pollen.py`, `scripts/push_supabase.py`, feste Paketversionen in `scripts/requirements.txt`; `daily-data.yml` mit Ersatz-Zeiten (überspringt, wenn heute schon geschrieben) und `keepalive` (GitHub schaltet Zeitpläne sonst nach 60 Tagen ohne Änderung ab) |
| Tests | `tests/*.test.mjs` (`npm test`): Rechnung, Abruf bei langsamem oder gestörtem GeoSphere, Regenkarte (mit zwei kleinen echten Dateien in `tests/fixtures/`), Morgenlauf `daily-air`, Daten und Ersatzwege, Wetter, Tipps, fertiger Bau, Probelauf im Browser (alle Ansichten bei 320, 390 und 1280 px, ohne Datenbank, ohne Internet) und die Updates in den Apps (langsame Datenbank, halbe Datei, ältere App, Fehlstart). Chrome steuert `scripts/chrome.mjs` ohne Zusatzpaket |
| Vorschaubild beim Teilen des Links | `public/teilen.png`, erzeugt aus `scripts/teilen.html` mit `node scripts/make_share_image.mjs` |
| Automatik | `.github/workflows/` (`pruefen.yml` = Prüflauf bei jedem Pull Request, tägliche Daten, Web veröffentlichen (nur wenn alle Tests bestehen), Android-Test-APK, `ios.yml` = iPhone-Prüfbau und TestFlight, `android-release.yml` = unterschriebene App als GitHub-Release). `app-probe.yml` + `scripts/app_probe.mjs` = echtes Android-System bei GitHub: spielt Updates älterer Apps und die Regenkarte mit Fingern durch, Ergebnis und Bilder im Protokoll |
| Download-Seite Android | `public/android.html` (fester Link `releases/latest/download/atemwetter.apk`) |
| iPhone ohne App Store | `public/iphone.html` (Anleitung „Zum Home-Bildschirm“, QR `iphone-qr.svg`), `public/manifest.webmanifest`, `apple-touch-icon.png` |
| Android (Capacitor 7, `at.mayoka.atemwetter`) | `android/`, Startseite `scripts/build-android.mjs` mit dem Lader `scripts/loader.mjs` (startet die mitgelieferte oder die geladene neuere Version, bei einem Fehlstart wieder die mitgelieferte); Zurück-Taste geht zur vorigen Ansicht (`MainActivity.java`), keine Sicherung der App-Daten bei Google (`allowBackup="false"`, `data_extraction_rules.xml`) |
| iPhone (Capacitor 7, Swift Package Manager, gleiche ID) | `ios/`, `npm run ios`; Bau und TestFlight-Upload über `.github/workflows/ios.yml` (macOS bei GitHub, kein eigener Mac nötig) |

## Datenbank (Supabase, Region Frankfurt)
- `places` – Orte (Standardort `dornbirn`), 296 Stück. Neue Orte als Zeile einfügen, nicht im Code. `kind`: `ort`, `ausflug` (Wandern und Biken, im Tal) oder `berg`.
  Wunsch von Wolfgang (28.12.2026): Orte zum Wandern und Biken wie Bödele im ganzen Gebiet (165 Stück). In der Ortswahl liegen sie je Land in der Aufklapp-Zeile „Wandern und Biken“, bei der Suche offen. Dort steht der beste Treffer ganz oben: „Dornbirn“ vor „Karren (Dornbirn)“.
  Ein `berg` zählt beim automatischen Standort nur bis 600 m (`nearest()` in `src/app.js`), sonst bekäme jemand in Dornbirn die Seehöhe vom Karren.
  Lage aus GeoNames, Seehöhe aus dem Höhenmodell (Copernicus DEM GLO-90): Gipfel dort nachprüfen, im Verzeichnis lag der Herzogstand 470 m zu tief. Danach `public/snapshot.json` nachziehen, `node scripts/make_mosmix.mjs`, `weather-days` neu bereitstellen.
  Grenze: rund 330 Orte. `weekly-tip` liest drei Tage je Ort, die Datenbank gibt höchstens 1.000 Zeilen auf einmal her.
- `air_days` – je Ort und Tag: `aqi_max`, `pm25`, `pm10`, `no2`, `o3_max`, `inversion`, `aqi_hourly`, `pollen`, `pollen_hourly`.
  Schreiben die Edge Function `daily-air` (Luft) und die GitHub-Action (Luft + Pollen), beide mit service_role. Alte Tage löscht `cleanup_air_days()`.
  Fehlt ein Wert, bleibt er leer (`null`) und wird nie als „0“ oder „gut“ gezeigt; fehlende Teile überschreiben vorhandene nicht.
- Wie aktuell: Luft einmal am Tag (das Modell von GeoSphere rechnet nur um 0 Uhr UTC), Pollen einmal am Tag, Kurzfrist und Regenradar jede Viertelstunde, Messstationen alle 10 min, Wettervorhersage alle 3 h, DWD alle 6 h.
  Die App sieht nach: Tageswerte jede Stunde, vor dem Morgenlauf (Stand noch von gestern) alle 10 min. Kommt der Rechenlauf verspätet, schreibt `daily-air` den Stand des alten Laufs in `updated_at`; dann fragt der Zeitgeber in der nächsten Stunde noch einmal.
- Die App gibt nie Werte eines anderen Tages als „heute“ aus (`todayOf()` in `src/data.js`): zuerst Speicher am Gerät, dann Datenbank, dann GeoSphere direkt, sonst ehrlicher Hinweis.
- Fällt der Wetterdienst von GeoSphere aus (so am 28.12.2026 am Abend), dürfen Luft und Pollen nicht mit ausfallen: `fetch_air.py` holt zuerst alle Luftwerte und wartet auf das Wetter höchstens rund 10 Minuten, die App höchstens 6 Sekunden. Leer bleibt dann nur der Luftaustausch.
- **Ersatz bei Ausfall von GeoSphere** (Wunsch von Wolfgang, 29.12.2026). Anlass: Seit 28.12. abends meldete `nwp-v2-1h-1km` „failure to get a peer from the ring-balancer“ (Fehler 503): Der Eingang lief, dahinter antwortete kein Rechner. Luft, Kurzfrist und Stationen liefen weiter.
  1. Vorhersage: `farHours()` (Deutscher Wetterdienst) in der App; antwortet GeoSphere gar nicht, gilt sie nach 12 Sekunden auch für Luftaustausch und Lüftungszeit (`late` in `src/weather-ui.js`). Die Ansicht „Wetter“ sagt, woher die Werte kommen.
  2. Luftaustausch am Morgen (`inversion`): `daily-air` fragt `weather-days?morgen=…` (höchstens 25 Orte, `morning()` in `mosmix.js`), Kennzeichen `src: 'dwd'`. Der DWD liefert unserem Server rund 5 Dateien pro Sekunde: nie mehrere Pakete gleichzeitig fragen (am 29.12.2026 fehlten sonst 185 von 281 Orten). Alle Orte brauchen rund 60 s, darum beginnt der Ersatz schon nach 40 s. Gleiche Stufe wie GeoSphere in 58 von 100 Fällen, höchstens eine daneben in 97.
  3. Luftwerte: Der Lauf von GeoSphere reicht drei Tage, ein kurzer Ausfall fällt nicht auf. Fehlen sie im GitHub-Lauf, holt `fetch_pollen.py` sie bei Copernicus (`backup`); `push_supabase.py` füllt damit nur Tage ohne Wert, weil Copernicus im Rheintal gröber rechnet (Dornbirn Index 43 statt 28).
     Üben, ohne etwas zu schreiben: `daily-data.yml` von Hand mit „probe“ starten.
  Kein Ersatz: Messstationen, Regenradar, Luftwerte für den genauen Standort (dann gilt der nächste Ort).
- `content` – genau eine Zeile `id='main'`: `tip`, `partner`, `app_link`, `store_url`. Schreibt das Dashboard (Admins).
  Ein eigener Tipp (`tip.title/text`, `tip.date`) gilt bis Sonntag der Woche, in der er gespeichert wurde; danach automatisch.
- `weekly_tips` – Tipp der Woche je ISO-Woche und Ort (`week`, `place_id`, `title`, `text`), lesbar für alle.
  Erstellt jeden Montag die Edge Function `weekly-tip` (service_role), ausgelöst von pg_cron `atemwetter-weekly-tip`
  (05:20–10:20 UTC täglich) → `trigger_weekly_tip()`: nur wenn für die Woche noch nichts da ist und die Luftwerte von heute stehen.
  Fehlt der Eintrag, rechnet die App selbst (einmal pro Woche und Ort, auf dem Gerät gemerkt). Neu berechnen: Funktion mit `?force=1`.
- `partner_codes` – Partner-Codes mit Einlösungen, nur Admins. Zählen über `change_code_count()`.
- `admins` – freigeschaltete Konten (Supabase-Auth-Nutzer-IDs).
- `push_subscriptions` – Browser-Anmeldungen für die Morgen-Mitteilung (nur Empfangsadresse, Ort, Uhrzeit; keine Gesundheitsangaben).
  Schreiben nur über `save_push_subscription()` / `delete_push_subscription()`, Versand mit service_role.
- `app_secrets` – nur service_role (VAPID-Schlüsselpaar, `cron_key`, Merker wie `daily_air_result`, `pollen_updated`, `pollen_ahead`). Profil und Allergien bleiben immer auf dem Gerät.
- Schema nur über **neue** Migrationsdateien ändern (`supabase/migrations/<Zeitstempel>_<name>.sql`), nie alte bearbeiten.
  Jede neue Tabelle bekommt RLS mit Regeln. Nach Änderungen die Advisors (Sicherheit, Performance) prüfen.

- Tägliche Daten starten zuverlässig über pg_cron `atemwetter-daily-data` (04:45–08:45 UTC) → `trigger_daily_data()`: fehlen die Luftwerte von heute, ruft sie die Edge Function `supabase/functions/daily-air` auf (GeoSphere, gleiche Rechnung wie `fetch_air.py`, 6 Abfragen zu je 20 Orten gleichzeitig, zuerst alle Luftwerte; auf das Wetter wartet sie höchstens 90 s, weil Supabase nach 150 s beendet; schreibt die Luftspalten; Ergebnis in `app_secrets.daily_air_result`). Pollen liefert weiter `daily-data.yml` (Copernicus) und setzt `app_secrets.pollen_updated`; dessen Ersatz-Läufe prüfen diesen Merker. Der Pollenlauf legt zusätzlich den vierten Vorhersagetag in `app_secrets.pollen_ahead` ab: `daily-air` füllt damit am Morgen den neuen letzten Tag, bis die frischen Pollen da sind. Optional: mit `app_secrets.github_token` (fine-grained, nur Actions: Read and write, läuft jährlich ab) stößt die Funktion auch den GitHub-Lauf an.

## Geheimnisse – nie in Code, Commits oder Antworten
- `SUPABASE_SERVICE_ROLE_KEY`, `ADS_API_KEY` (Copernicus), `ANDROID_KEYSTORE_B64`/`ANDROID_KEYSTORE_PASSWORD` (App-Signatur, Sicherung bei Wolfgang),
  `APPLE_TEAM_ID`, `APPSTORE_KEY_ID`, `APPSTORE_ISSUER_ID`, `APPSTORE_KEY_P8` (iPhone/TestFlight): nur als GitHub-Secrets.
- Im Code steht ausschließlich der öffentliche anon-Schlüssel in `src/config.js`.

## Arbeiten
- Lokal: `npm install`, `npm run dev` (Vorschau), `npm run check`, `npm run build`, danach `npm test`.
- `public/snapshot.json` enthält Orte und Partner-Texte (keine Luftwerte) als Ersatz, wenn die Datenbank beim ersten Start nicht erreichbar ist oder `src/config.js` leer ist;
  die Luftwerte kommen dann live von GeoSphere, Pollen fehlen. Nach neuen Orten oder geänderter Partner-Box die Datei nachziehen.
- Geänderte Edge Functions neu bereitstellen: `daily-air` = `index.ts` + `air.js` + `geo.js`, `weekly-tip` = `index.ts` + `tips.js` + `pollen.js`, `weather-days` = `index.ts` + `mosmix.js` + `stations.js` + `air.js` (`verify_jwt` aus), `water` = `index.ts` + `water.js` (`verify_jwt` aus), `warnings` = `index.ts` + `warnings.js` (`verify_jwt` aus), `send-push` = `index.ts`, `mayoka` = `index.ts` + `site.js` (`verify_jwt` aus).
- Nach jeder Änderung an der Oberfläche: `npm run build`, dann im Browser bei 390 px und 1280 px Breite, hell und dunkel,
  prüfen (Playwright-Screenshot). Kein horizontales Scrollen am Handy.
- Push auf `main` veröffentlicht die Web-App automatisch (GitHub Pages). Die Android-App lädt neue Programmversionen
  selbst (`version.json` + `app.html`) – außer bei Änderungen am nativen Teil (Plugins, Berechtigungen, Symbol):
  dann `shell` in `data/app-meta.json` um 1 erhöhen und neue App bauen (Workflow `android-release.yml` bzw. `ios.yml`): ältere Apps zeigen
  „Jetzt aktualisieren“ und installieren die neue Version **über** die alte (keine Neuinstallation, Einstellungen bleiben). `minShell` nur erhöhen,
  wenn ältere Apps neue Programmversionen gar nicht mehr laden dürfen – oder die neue Funktion so bauen, dass ältere Apps ohne die Erweiterung
  verständlich darauf hinweisen (so bei den Mitteilungen: `notify.js` → „native-old“) – und eine neue APK/AAB bauen (Play-Store-Update) bzw. eine neue iPhone-Version hochladen.
- **Apps bis 2.0.19 sehen beim Öffnen nicht nach neuen Versionen**, nur wenn man kurz zum Startbildschirm und zurück geht. Wer so eine App hat, lädt sie einmal neu (`android.html`).
- Für größere Änderungen einen Branch und Pull Request anlegen und Wolfgang die Vorschau beschreiben.
- **Immer alle Anwendungen nachziehen** (Wunsch von Wolfgang): Nach jeder Veröffentlichung auf `main`
  1. Web: Lauf „Web-App veröffentlichen“ abwarten und online prüfen.
  2. Android: Workflow `android-release.yml` starten, damit Neu-Downloads die aktuelle Version enthalten (installierte Apps aktualisieren sich selbst).
  3. iPhone: Workflow `ios.yml` starten (Prüfbau; mit Apple-Secrets zusätzlich TestFlight). Die Home-Bildschirm-Version (`iphone.html`) ist die Website und damit automatisch aktuell.
  Beim Abschluss kurz melden, was in welcher App angekommen ist.

## Gestaltung
Ruhige Spalte, ab 960 px zwei Spalten. Farben nur als Tokens in `:root` (Hell- und Dunkelmodus).
Schriften: Familjen Grotesk (Titel), Atkinson Hyperlegible (Text), IBM Plex Mono (Zahlen).
MAYOKA-Farben (Tokens `--mk-*`: Orange `#fb8a40`, Hellblau `#5cc0de`) und Logo (`src/mayoka-logo.webp`) nur in Partner-Elementen;
das Logo erscheint nur, wenn der Partnername „MAYOKA“ enthält.
**Farbe sparsam** (Wunsch von Wolfgang, „zu bunt“): Partner-Elemente sichtbar nur in Orange (kein Orange-Blau-Streifen, neutraler Hintergrund).
Ampelfarben nur, wo sie etwas aussagen: auf der Skala nur die heutige Stufe kräftig, die anderen blass; farbige Randstreifen nur bei Warnung (rot; bei amtlichen Wetterwarnungen in der Farbe der Stufe, `--q3`, `--q4`, `--q6`, `--q7`).
Ausnahme Wetter, nach dem Vorbild search.ch: himmelblaues Feld, gelbe Sonne, weiße Wolken, blauer Regen, rote Temperaturlinie (Tokens `--sky`, `--sun`, `--cloud`, `--drop`, `--temp`). Sonst nirgends verwenden.
**Regenradar darf bunt sein** (Wunsch von Wolfgang, 27.12.2026: „noch mehr farbe in das Regenradar“): farbiges Gelände, Seen mit Ufer, sechs kräftige Regenstufen (Tokens `--rain1..6`, `--land`, `--lake`, `--shore`, `--border`, `--night`).
Die sechs Farben sind auch bei Rot-Grün-Schwäche klar zu unterscheiden, hell und dunkel; ein Test rechnet das nach. Neue Farben nur, wenn er besteht.

**Der eigene Ort fällt auf** (Wunsch von Wolfgang): Standort oder gewählter Ort steht oben, in der Ortsliste und auf der Regenkarte als dasselbe Schild in umgekehrten Farben
(`--ink` als Fläche, `--surface` als Schrift); sonst sieht nichts so aus. Auf der Karte liegt das runde Fenster im Schild genau am Ort und zeigt, ob es dort regnet.
Geprüft und verworfen: Rot (wirkt auf einer Wetterkarte wie eine Warnung), Blau (geht im Regen unter), Nadel mit Fahne (verdeckt Nachbarorte wie Bregenz).

**Alles sichtbar und bedienbar** (Wunsch von Wolfgang): keine abgeschnittenen Reiter oder Knöpfe, kein seitliches Wischen; Reiter am Handy in einer Zeile mit Symbol und Wort, bei großer Schrift von selbst in zwei Reihen (4 + 3);
Knöpfe mindestens 44 px hoch. Nach Änderungen auch mit großer Handy-Schrift (130 %) und 320 px Breite prüfen.

**Kurz halten, Einzelheiten zum Aufklappen** (Wunsch von Wolfgang): Sichtbar ist, was heute zählt: Werte über dem Richtwert, was zu beachten ist, die zwei wichtigsten Tipps.
Unauffällige Werte, weitere Tipps, Erklärungen, „Was die Forschung sagt“ und Quellen liegen in Aufklapp-Zeilen (`.fold`, in `app.js` über `fold()`); die Zeile sagt selbst, was drin ist.
**Nie zugeklappt:** Warnzeichen, Notruf, „Sicher ins kalte Wasser“, Warnungen bei belasteter Luft, Hinweise wie „Bei Lungenfibrose nicht geeignet“. Ein Test sichert das ab.
Verweise auf eine Übung oder eine andere Ansicht sind ganze Zeilen (`.go-row`), keine Links im Text.

**Kopf klein halten** (Wunsch von Wolfgang): Name und Ort in einer Zeile, darunter die sieben Ansichten. Am Handy beginnt der Inhalt bei rund 140 px (früher 240).
Kein Schieber: Er würde Ansichten verstecken. Beim Laden halten Platzhalter (`.wait`) die Höhe frei, damit nichts springt.

**Leiste bleibt oben** (am Handy): Beim Scrollen bleiben die sieben Ansichten oben stehen (Klasse `stick`, setzt `app.js`). Nicht im Querformat, nicht bei zwei Reihen (große Schrift) und nicht, solange ein Eisbad läuft.

**Bewegung kurz und genau einmal** (Wunsch von Wolfgang: modern, mit Animationen und Interaktivität): Beim Öffnen einer Ansicht, beim Aufklappen und beim Wechseln des Tages, höchstens 0,8 Sekunden (Klasse `play`, Regeln unter „Bewegung“ in `styles.css`).
Beim Auffrischen der Werte bewegt sich nichts. Wer am Handy „Bewegung reduzieren“ eingestellt hat, sieht keine Bewegung (`calm()`). Kein Zeitgeber, keine Schleife.
Bewegt werden Verschiebung, Größe und Deckkraft; das erledigt der Grafikteil. Farben, `clip-path` und einzelne Teile in einem SVG kosten ein Vielfaches: nur je einmal in einer Ansicht. Darum bewegen sich Sonne und Tropfen nur im großen Symbol für „jetzt“.

**Schriftgröße folgt dem Handy:** alle Größen in `rem`, auch auf den Seiten in `public/`.

**Stromsparen ist Grundbedingung** (Vorgabe von Wolfgang, 27.12.2026: „darf nicht zum Energieräuber werden“, gilt für jede künftige Änderung): Vor jeder Veröffentlichung prüfen, ob etwas Neues unnötig rechnet, lädt oder sich bewegt; Zweifel → weglassen.
- Keine Dauer-Zeitgeber oder Animationen außerhalb der Atemübung und des laufenden Eisbads (ein Schritt je Sekunde, gemessen unter 0,3 % Rechenzeit). Einzige Ausnahme, weil alle Werte immer aktuell sein sollen: Solange die App zu sehen ist, sieht sie einmal je Viertelstunde nach neuen Werten (`watch()` in `src/app.js`).
  Der Wecker ruht im Hintergrund, während einer Übung und im Datensparmodus des Handys. Live-Verbindungen nur, solange die App sichtbar ist (derzeit keine).
- Nur laden, was man gerade sieht: Wetter und Wind nur unter Heute, Wetter, COPD und Asthma (`LIVE`, sonst merkt sich `due` das Nachholen); die Karte (rund 480 KB) erst, wenn ein Stück davon im Bild ist.
- Wetterwarnungen gehen alle an und laden in jeder Ansicht (rund 1 bis 2 KB), zusammen mit den übrigen Abfragen beim Öffnen und je Viertelstunde.
- Nur laden, was veraltet ist, und mehrere Abfragen in einem Moment bündeln (jedes Aufwachen des Funkteils kostet mehr als ein paar KB). Orte und Partner-Texte bei offener App höchstens stündlich.
- Standort automatisch nur sparsam (WLAN/Mobilfunk, bis 10 min alt, höchstens alle 10 min und nur, solange die App zu sehen ist), GPS nur auf Knopfdruck.
  **Der Ort geht mit** (`follow()` in `src/app.js`; Meldung von Wolfgang, 29.12.2026: „Der Ort wird nicht automatisch geändert“): bei jeder Rückkehr in die App, nicht nur beim Start. Neue Werte lädt sie erst ab 1,5 km Abstand. Ein selbst gewählter Ort schaltet die Automatik nicht mehr aus: Er gilt, bis die App länger als eine halbe Stunde weg war. Findet sie den Standort nicht, steht es oben neben dem Stand, und das Häkchen bleibt.
  Mitteilungen in den Apps plant das Handy selbst, dafür läuft nichts im Hintergrund.
- Bildschirm-Sperre (`wakeLock`) und Ton nur während der Übung oder des Eisbads; beides endet von selbst und beim Wechsel der Ansicht. Einschlaf-Atmung (10 Minuten): schwarzer Bildschirm ohne Zahlen und ohne Sekunden-Zeitgeber, am Ende gibt sie die Sperre frei und das Handy schaltet sich ab.
- Richtwerte, gemessen am 27.12.2026: in Ruhe 0 Abfragen und unter 0,1 % Rechenzeit; eine Stunde offen rund 25 KB; eine Ansicht öffnen rund 20 ms Rechenzeit, „Heute“ und „Wetter“ mit ihren Bewegungen höchstens 75 ms. Der Test „Website, Stromsparen“ in `tests/browser.test.mjs` sichert das ab.

## Inhaltliche Regeln
- **Einfache Sprache** für alle Texte, die Nutzer sehen – auch automatische (Tagestipp, Tipp der Woche, Mitteilungen, Hinweise):
  Regeln und Wortliste in `docs/einfache-sprache.md` (Sätze höchstens 16 Wörter, Alltagswörter, Fachwörter erklären,
  Studien so beschreiben: was untersucht, was herausgekommen, wie sicher). `scripts/check_text.mjs` prüft das bei
  `npm run check` und `npm run build` für alle Seiten und Programmdateien; ein Verstoß stoppt den Bau. `npm run texte` zeigt zusätzlich Hinweise.
  Kennzeichnungen selbsterklärend in Worten, nicht als Punkt oder Symbol. Gilt etwas nur für einen Teil einer Liste, zwei Gruppen mit Überschrift bilden, keine Schilder an einzelnen Einträgen
  (Wunsch von Wolfgang: Das Schild „Vorhersage“ bei fünf von 30 Pollenarten hat verwirrt).
- Begriffe: „Longevity“ als Leitbegriff, dazu Wellness, Gesundheit, Auszeit. Longevity als Thema, nie als Versprechen.
- Sauerstoff-Sole-Inhalationsraum immer als Ergänzung, nie als Therapie oder Heilversprechen.
- Partner-Hinweise (Wünsche von Wolfgang, 29.12.2026: dezent im Hintergrund, jeden Tag etwas Neues, der Nutzen der App steht im Vordergrund, Leute auf Instagram und Facebook bringen): zugeklappt nur Kennzeichnung, Überschrift und eine Zeile; Text, Code, Adresse mit Weg, Knöpfe und „Werbung von …“ erst nach dem Antippen. × blendet alle Hinweise für heute aus, die Partner-Box auf „Heute“ bleibt.
  **Preise nie in die App schreiben:** Es gilt immer, was auf mayoka.at steht. Findet die App dort keinen eindeutigen Preis, zeigt sie keinen. Gelesen wird „Salzkabine testen: Nur 14€ (statt 29€)“; eine Aktion erscheint nur mit „Aktionszeitraum“ samt Datum und neutraler Überschrift (`CLAIM` in `site.js`).
  Bei COPD, Asthma und Allergie: kein Preis, kein Weg zur Website (dort steht, die Salzkabine helfe bei COPD und Asthma), nichts mit Kälte. Hat jemand eine dieser Angaben eingeschaltet, zeigt auch das Eisbad keine Kältekammer.
  Weiter als 100 km weg nur Blog, Kanäle und „Einmal in Vorarlberg unterwegs?“. Links zu mayoka.at tragen `utm_source=atemwetter` und das Thema, nie die Ansicht. Keine eingebetteten Beiträge, keine Zählpixel.
  Der Raum heißt überall „Salzkabine“, wie auf der Website. Kanäle, eigener Hinweis und Videos zu den Übungen: in der Verwaltung (Felder in `content.partner`).
  Bild zum Teilen: nichts über Krankheiten (Übungen bei Asthma und COPD ohne Namen), Ort nur mit Häkchen, Bäder über der empfohlenen Dauer ohne Zeit, damit niemand für ein Bild länger im Wasser bleibt.
- Partner-Hinweise: dezent, auf allen Seiten, als „Partner-Angebot“ gekennzeichnet, pro Tag ausblendbar;
  bei COPD, Asthma und Allergie erst unter den medizinischen Inhalten mit Hinweis „kein Ersatz für ärztliche Behandlung“.
  Beim Tagestipp (`partnerLine()` in `src/tips.js`): nur in der App, nie in Mitteilungen; nur an Tagen mit trüber Luft,
  Ozon, vielen Pollen oder Kälte; nur im Umkreis von 45 km um Dornbirn; höchstens alle 3 Tage. Auf „Heute“ höchstens zwei Partner-Elemente: erscheint der Tagestipp-Hinweis, entfällt der Hinweis `hint-heute`.
- Medizinische Texte: PubMed-Quellen mit DOI-Link, Evidenzstufe nennen (RCT, Metaanalyse, Beobachtungsstudie …),
  Nullbefunde erwähnen, Herstellerangaben von unabhängigen Belegen trennen, aktuellen Forschungsstand prüfen.
- Standort nur nach ausdrücklicher Freischaltung per Häkchen; bleibt auf dem Gerät.
- Quellenangaben Pflicht: GeoSphere Austria (CC BY 4.0), Copernicus CAMS, Deutscher Wetterdienst (CC BY 4.0, Zusatz „verändert“), für Wetterwarnungen GeoSphere Austria, DWD und MeteoSchweiz über Meteoalarm, für Gewässer Land Vorarlberg, Land Tirol, ehyd.gv.at (alle CC BY 4.0), Bundesamt für Umwelt BAFU (Schweiz), pegelonline.wsv.de und Eawag, Alplakes (CC BY 4.0), für Badeplätze AGES (CC BY 3.0 AT), für das Gelände Copernicus WorldDEM-90 und WorldDEM-30 (Wortlaut im Impressum ist vorgeschrieben).
- **Amtliche Wetterwarnungen** (Wunsch von Wolfgang, 1.1.2027). Die App gibt nur weiter, was die Wetterdienste ausgeben, sie warnt nie selbst.
  Österreich: GeoSphere (`warnungen.zamg.at`, je Gemeinde, CC BY 4.0, gilt für bewohnte Gebiete). Deutschland: DWD (`maps.dwd.de`, `Warnungen_Gemeinden`, je Gemeinde; antwortet in 4 bis 10 s, Höhen in Fuß).
  Schweiz und Liechtenstein: MeteoSchweiz über Meteoalarm (kurze Liste mit Umrissen, 2,7 MB, dann der deutsche Wortlaut je Warnung). Die JSON-Fassung ist 22 MB groß, nicht verwenden; in der kurzen Liste fehlen Aufgehobene schon.
  Bedingungen von Meteoalarm: Name des Wetterdienstes, Ausgabezeit, Verweis auf www.meteoalarm.org, der englische Hinweis zur Verzögerung wörtlich (Impressum), höchstens 10 Minuten später als dort, Wortlaut nicht verändern.
  Stufen: 1 gelb, 2 orange, 3 rot, 4 violett. Art, Stufe und Zeit sind nie zugeklappt, der Wortlaut schon. Ab Orange in jeder Ansicht; Gelb nur bei Heute, Wetter und Eisbad und erst ab einem Tag vorher; was nur weiter oben am Berg gilt, nur unter „Wetter“.
  **Gelesen → klein** (Wunsch von Wolfgang, 1.1.2027): Der Knopf „Gelesen“ macht aus dem Feld eine Zeile mit Art, Stufe und Zeit, in allen Ansichten und bis die Gefahr vorbei ist; Antippen zeigt wieder alles. Ganz verschwindet eine gültige Warnung nie.
  Groß kommt sie wieder beim neuen Öffnen, nach einer halben Stunde Pause und wenn eine neue oder stärkere Warnung dazukommt (`known()` in `src/warn.js`, gemerkt nur im Arbeitsspeicher).
  **Ein- und ausschaltbar** (Wunsch von Wolfgang, 1.1.2027): im Feld selbst, oben unter „Wetter“ und auf „Heute“ unter „Einstellungen“ (`turn()` in `src/warn-ui.js`, Merker `aw-warn-off` am Gerät). Vorgabe: eingeschaltet. Ausgeschaltet fragt die App nichts ab; unter „Wetter“ steht, dass die Warnungen ausgeschaltet sind, samt Knopf zum Einschalten.
  Der Rat „lieber drinnen“ bei Sturm kommt dann weiter aus der eigenen Vorhersage.
  Ist die Quelle nicht erreichbar, steht das da (nie „keine Warnung“). Gilt Sturm oder Gewitter ab Orange, Glätte oder Hitze ab Gelb, rät die App nicht zu Bewegung im Freien (`wild()` in `src/app.js`).
  Nur sichtbar, solange die App offen ist: kein Alarm als Mitteilung, kein Ersatz für amtliche Warnwege.
- Quelle für die späteren Tage, Vergleich vom 27.12.2026: Deutscher Wetterdienst gewählt. Er rechnet stündlich, 129 von 131 Orten haben einen Punkt in 20 km, gewerblich erlaubt, keine Anmeldung.
  Rheintal, 94 Tage gegen Messwerte, 3 Tage voraus: Modell des DWD (ICON) im Schnitt 1,4° daneben, Europäisches Modell (Basis von MET Norway) 1,8°. MOSMIX selbst ist nicht geprüft, davon gibt es kein Archiv.
  MeteoSchweiz ist gut, deckt aber nur Schweiz und Liechtenstein ab. MET Norway gab für Dornbirn Tiefstwerte von −11°, wo alle anderen um 0° lagen. Open-Meteo ist gewerblich kostenpflichtig.
  Dornbirn hat keinen eigenen Punkt: 60 % Bregenz, 40 % Feldkirch (`FIXED` in `mosmix.js`), geprüft mit einem Jahr Messwerten.
- Temperatur auf hohen Bergen: Ab 2.000 m Seehöhe (`PEAK` in `src/weather.js`) gilt der Deutsche Wetterdienst statt der Kurzfrist von GeoSphere, Messwerte gehen vor. Verglichen am 28.12.2026 um 21 Uhr mit 29 Bergstationen: Kurzfrist bis 2.000 m im Schnitt 0,5° zu warm, bis 2.500 m 1,7°, darüber 6,4° (Zugspitze −3° statt −8°).
- Messstationen in einem Abruf: Schweigt eine, liefert GeoSphere zwei Zeitspalten, vorne die alte. Immer die letzte Spalte lesen (am 28.12.2026 fehlten sonst die Messwerte in Seefeld, Kitzbühel, Ellmau und Wiener Neustadt).
- GeoSphere-Datensätze: Luft `chem-v2-1h-3km` (bis ca. 53,7° N), außerhalb `chem-v2-1h-9km` (Europa); Wetter `nwp-v2-1h-1km` (bis ca. 51,5° N, weiter nördlich kein Luftaustausch; v1 im Nov. 2026 eingestellt). Fehlt der Luftaustausch, zuerst `/metadata` des Datensatzes auf `last_forecast_reftime` prüfen.
- Wetter (direkt vom Gerät, ohne Datenbank): `nowcast-v1-15min-1km` (Regen, Temperatur, Wind alle 15 min für ca. 3 h; nur Österreich und Umgebung, in der Schweiz und
  Süddeutschland teilweise), `nwp-v2-1h-1km` (stündlich, ca. 2,5 Tage),
  `ensemble-v2-1h-1km` (Regen p10/p50/p90 = Wahrscheinlichkeit; nur diese drei Stufen, daher Klassen <10, 10+, 50+, 90+ statt genauer Prozent) und `tawes-v1-10min` (Messwerte der nächsten Station,
  höchstens 12 km und 150 Höhenmeter entfernt; gehen vor Vorhersage). Zusammen rund 8 KB je Ort. Karte (96 km rund um den Ort): Radar 65–125 KB, Vorhersage 110–370 KB (höchstens alle 2 h).
  Vergrößern (bis 24 km) braucht keine neuen Daten. Erst wer verkleinert oder über den Rand schiebt, lädt den Umkreis von 300 km nach: Radar 250–650 KB in voller Schärfe,
  Vorhersage als 17 × 17 Punkte alle 19 km (150 KB; volles Raster wären bis 2,5 MB, das Bild ist zu rund 90 % gleich). Rund um den Ort bleiben die genauen Werte. Ein Finger scrollt die Seite;
  erst nach dem Vergrößern oder Verkleinern verschiebt er die Karte. „Mein Ort“ stellt zurück.
  Fällt das Ensemble aus (so am 27.12.2026 ab etwa 16:47 Uhr, Fehler 500), sagt die Karte das und endet mit dem letzten Radarbild; „Regen möglich“ kommt dann aus den Wahrscheinlichkeiten des Deutschen Wetterdienstes, die schon am Gerät sind.
  Regen: bis 3 h Radar, danach Ensemble. Farbe = Menge (`STEPS`: ab 0,1/0,5 leicht, ab 2,5/5 mäßig, ab 10/25 mm pro Stunde stark; Einteilung des Deutschen Wetterdienstes), voll = über 50 %, gestreift = 10–50 %.
  `smooth()` mischt zuerst die Regenmenge zwischen den Nachbarfeldern und färbt dann ein: In der Mitte jedes Feldes steht genau der Wert der Daten, die Ränder sind rund.
  Wunsch von Wolfgang: Vorhersage so aufgebaut wie bei search.ch/meteo (Vorbild nur für den Aufbau, Symbole und Farben sind eigene): oben der Verlauf des gewählten Tages, darunter die Tage zum Antippen, dann das Wichtigste in Worten.
  Verlauf (`src/weather-chart.js`): Symbol alle 4 Stunden, Temperatur als Linie mit wenigen Zahlen, Regen je Stunde: dunkel = erwartet (über 50 %), hell = möglich. Heute die nächsten 24 Stunden. Antippen oder Pfeiltasten zeigen die Werte einer Stunde.
  Kleine Zahl zwischen zwei Tagen = tiefster Wert der Nacht dazwischen. Tropfen im Symbol: nach der Regenmenge (1 bis 3).
  Der Satz (`outlook()`) sagt, wie das Wetter wird (sonnig, bewölkt, Regen von … bis …), nie nur „kein Regen“.
  5 Tage auf „Heute“. Bis zum Ende der GeoSphere-Vorhersage gelten deren Stunden, danach der DWD; der Unterschied in der Temperatur klingt über 12 Stunden aus. Regen gilt je Tag ab 0,5 mm als sicher, darunter „möglich“. Zeigt die Grafik in einer Stunde Regen, nennt ihn auch der Satz zum Tag, mit der richtigen Tageszeit. Kommt sicherer Regen erst später, steht dabei „Schon ab … ist etwas Regen möglich“ (ab zwei Stunden davor) oder „Auch danach …“ (ab drei Stunden danach).
  Kurzfrist höchstens einmal je Viertelstunde (2 min nach der vollen Viertelstunde, davor ist der Dienst langsam), Vorhersage alle 2 h. Die Karte rund um den Ort bleibt am Gerät (Speicher `karte-1`, je Datensatz nur die letzte), der Umkreis nur im Arbeitsspeicher.
  **Karte sofort zeigen** (Meldung von Wolfgang, 1.1.2027: „Das Regenradar lädt oft sehr langsam“): GeoSphere antwortet auf eine der zwei Abfragen oft sofort, auf die andere erst nach 10 bis 20 Sekunden. Darum erscheint die Karte mit dem Teil, der zuerst da ist (`part` in `loadRadar()`), unten auf der Karte steht, was noch lädt. Nach einem Ortswechsel wartet sie nicht auf das übrige Wetter (`mapNow()`).
  Geprüft und verworfen: eine dritte Abfrage nach 6 oder 9 Sekunden war in vier Versuchen nie schneller.
  Grenze des Dienstes: 5 Abfragen/Sekunde und 240/Stunde je IP-Adresse. Außerhalb des Gebiets kommt Fehler 400 → 30 Tage gemerkt, ehrlicher Hinweis in der App.
- Luftaustausch: Die Karte auf „Heute“ zeigt den Stand **jetzt** (`airNow()` in `src/weather.js`): Wind und Böen am Ort (Station bis 5 km, Kurzfrist), Temperatur im Tal gegen die nächste Station am Hang (250 bis 1000 m höher, bis 25 km)
  und Böen im Nachbarort, wenn im Ort selbst keine Station steht. Alles in einer Abfrage. Die Vorhersage für 6 bis 10 Uhr (`inversion` in `air_days`) gilt nur für Mitteilungen, kommende Tage und als Ersatz am Morgen.
  Anlass: Am 27.12.2026 stand für Götzis „Kaum Luftaustausch“ mit rotem Rand, obwohl es den ganzen Morgen windig war. Die alte Regel (Wind unter 1,5 m/s, Feuchte ab 88 %) hielt feuchtes Regenwetter für Nebelluft: In Dornbirn war die Luft an rund einem Drittel der 56 „kaum“-Morgen gut gemischt.
  Gewarnt wird (roter Rand, COPD, Asthma, Tagestipp, Tipp der Woche, „Bei trüber Luft im Tal“) nur, wenn zugleich ein WHO-Tagesrichtwert für Feinstaub oder Stickstoffdioxid überschritten ist (`murky()` in `src/tips.js`).
- Allergie: Nur Erle, Birke, Gräser, Beifuß und Ambrosia haben Tageswerte (Copernicus), die übrigen 25 Arten nur die übliche Blühzeit. Beides bleibt getrennt: Auswahl „Mit Tageswerten“ und aufklappbar „Weitere 25 Arten mit Blüh-Kalender“,
  Tabelle nur mit Tageswerten (Arten ohne Pollen gemeinsam in einer Zeile), Kalender-Arten darunter mit einer Angabe je Art. Im Blüh-Kalender steht oben, was im gewählten Monat fliegt, der Rest ist zugeklappt. Aufklapp-Zeilen: Klasse `.fold`.
- Atemübungen: Aufgenommen wird nur, was in Studien untersucht ist, mit ehrlichem Etikett (auch „Erfahrungsbericht“ beim Summen). Bei Asthma und COPD kein Luftanhalten, außer beim Schleim lösen (kurz, mit Warnhinweis).
  Summen (Wunsch von Wolfgang): Der Nutzen steht kurz und sichtbar unter dem Namen (`gain`: Nebenhöhlen, Ruhe, Asthma). Vorgabe 4 Sekunden ein, 8 summen (Trivedi 2023: 12 bis 14 Sekunden je Atemzug am besten).
  „Atemzeiten anpassen“ gibt es bei allen zehn Übungen (Wunsch von Wolfgang; `fit` und `tuned()` in `breath.js`, gemerkt in `aw-breath` am Gerät), jede mit eigenem Rahmen. Beim Summen ist es genau der geprüfte Bereich, bei der Box-Atmung 3 bis 6 Sekunden (Balban 2023: eigene Zeit je Person, 3 bis 10).
  Das Ausatmen bleibt immer länger als das Einatmen, bei Einschlaf-Atmung, Lippenbremse und Gehen mindestens doppelt so lang (`need`; Huang 2024): Wer das Einatmen verlängert, verlängert das Ausatmen mit. Luft halten beim Schleim lösen höchstens 3 Sekunden. Kommt der Rahmen nicht aus einer Studie, steht „Der Rahmen ist unser Vorschlag“ dabei.
  Rückmeldung aus der Praxis (27.12.2026, über Wolfgang): Einschlaf-Atmung doppelt so lang aus wie ein (3 und 6 Sekunden), beim Seufzer darf ein Ton entstehen, „sanft“ statt „klein“, „Ha“ statt „Huff“. Jede Anleitung sagt, ob durch Nase oder Mund. Der Knopf „Nase“ war unklar, er heißt „Summen“ („Nebenhöhlen“ ist am Handy zu lang).
  Vorgewählt ist die Übung, die zu den Angaben beim Tagestipp passt (`exerciseFor()` in `src/tips.js`). Eine Übung endet immer nach einer ganzen Runde.
  Die ruhigste Stunde für Pollen rechnet eine Stelle (`calmHour()` in `src/tips.js`): im Tagestipp für die stärkste Art, unter „Allergie“ für alle gewählten Arten zusammen. Schimmelpilze blühen nicht: `peakName()` in `src/pollen.js` schreibt dort „Hauptsaison“.
- Rat zur Bewegung: Bei guter Luft rät die App nur dann zu Bewegung im Freien, wenn das Wetter passt (`outdoors()` in `src/tips.js`). Bei Böen ab 60 km/h (`STORM`) heißt es „lieber drinnen“, bei gefrierendem Regen „nur, wenn es nicht glatt ist“, ab 30° (`HEAT`) „wenn es kühler ist“ (alles in `src/weather.js`, gleiche Grenzen wie beim Lüften).
- Glätte (`icy()` in `src/weather.js`): GeoSphere gibt die Art des Niederschlags mit an (`pt`, 3 = gefrierender Regen, 12 = gefrierender Sprühregen; gilt nur unter 1°). Der Hinweis „Vorsicht, ab … kann es glatt sein“ steht auch, wenn der Regen nur möglich ist.
  Anlass: Am 27.12.2026 meldete die Vorhersage das für Bludenz am Abend, die App schrieb nur „Regen möglich“.
  Sturm, Glätte und Hitze liest der Tagestipp gleich aus der Vorhersage (`hours(true)` in `src/weather-ui.js`); die Lüftungszeit wartet weiter auf den Regen der nächsten Stunden, der manchmal erst nach 10 Sekunden kommt.
- Regen oder Schnee: Ist der Hauptlauf der Vorhersage in einer Stunde trocken und Niederschlag nur möglich, kennt er keine Art. Dann zählt die Schneefallgrenze (`snowlmt`, in derselben Abfrage): Ort mehr als 100 m darüber Schnee, bis 100 m darunter beides, tiefer Regen, bei Frost gefrierender Regen.
  Geprüft an 1.232 nassen Stunden an 118 Orten: über +100 m in 25 von 28 Stunden Schnee, unter −100 m in 1.173 von 1.177 Regen. Davor stand in solchen Stunden immer „Regen“, auch bei −3° in Davos.
- µg/m³ wird einmal je Karte unter den Werten erklärt (`UNIT` in `src/app.js`), im Fließtext steht „Mikrogramm“.
- Bei COPD und Asthma: Fehlt ein Wert, steht „Ein Wert fehlt, sonst nichts zu beachten“, nie „alles gut“.
- Bewölkung (`sunShare()` in `src/weather.js`): rechnet mit der Sonnenstrahlung. Steht die Sonne tief (unter 60 W/m² bei klarem Himmel), sagt das Verhältnis nichts aus; dann gilt die Nachbarstunde.
  Anlass: An 40 Orten zeigte die App am 27.12.2026 in der Hälfte der ganz bedeckten Stunden knapp nach Sonnenaufgang und vor Sonnenuntergang „sonnig“ oder „klar“.
- Beste Zeit zum Lüften steht nur an einer Stelle („Heute“), andere Ansichten verweisen dorthin. Jede Stunde von 6 bis 22 Uhr bekommt Minuspunkte für belastete Luft, Pollen (gewählte Arten, sonst alle fünf), Regen, Kälte unter 12°, Hitze über 23° und Sturm (Böen ab 60 km/h).
  Die zwei Stunden mit den wenigsten Punkten gelten, gleich gute Nachbarstunden kommen dazu (höchstens vier). Ist es jetzt fast so gut, steht „jetzt bis …“. Ab 21 Uhr gilt der nächste Tag.
  Passt keine Stunde, steht „Heute nur kurz lüften“ mit dem Grund. Die Gewichte sind Erfahrungswerte, keine Studie. Fehlt ein Wert, zählt die Stunde nicht mit.
  Bei trüber Luft im Tal zählen die Stunden vor 11 Uhr schlechter, damit es zum Satz „besser zu Mittag ins Freie“ passt. Solange die Vorhersage von GeoSphere lädt, steht „Beste Lüftungszeit wird geladen …“; ohne Werte „Genaue Werte“.
  Wunsch von Wolfgang: Startbildschirm nicht überladen. Zugeklappt bleibt es bei einer Zeile, Zahlen und Erklärung stehen erst nach dem Antippen (kein Abruf, gezeichnet erst beim Öffnen).
- UV-Index: rechnet das Gerät selbst (Sonnenstand, übliche Ozonmenge, Seehöhe, vorhergesagte Sonnenstrahlung), weil GeoSphere keinen liefert und Open-Meteo nur nicht gewerblich
  kostenlos ist. Bei klarem Himmel gegen ein Jahr Copernicus-Werte geprüft: im Monatsmittel höchstens 0,8 daneben (Februar bis Mai eher zu hoch, sonst unter 0,5). Immer als berechnet kennzeichnen.
- Eisbad: Wunsch von Wolfgang: sehr einfache Übersicht, in die Tiefe nur durch Antippen, nur gemessene Daten und Fakten aus wissenschaftlichen Datenbanken. Sichtbar sind Urteil zum Wetter, „Dein Bad“ und Sicherheit, alles andere ist zugeklappt.
  Nutzen immer mit „vielleicht“, „nicht belegt“ oder „nicht untersucht“ überschreiben. Eine beste Dauer ist nicht bekannt; die Höchstdauer in `limit()` ist Vorsicht, keine Studie. Bei Asthma, COPD und Allergie (auch Kälte-Allergie) steht der Hinweis auf die Praxis sichtbar oben.
  Hineingehen immer Stück für Stück, zuerst nur mit den Füßen (Hayward 1989). Danach nicht gleich Auto fahren: Der Hinweis steht schon in der zugeklappten Zeile.
  Das Urteil nimmt nur Stunden, die ganz vor Sonnenuntergang liegen. „Nur kurz“ bei Wind ab 40 km/h, gefühlt unter −5°, Regen oder belasteter Luft; „besser nicht“ ab 60 km/h, gefühlt unter −15° oder bei gefrierendem Regen. Ist in der empfohlenen Zeit Regen möglich, heißt es „wahrscheinlich trocken“.
  Aussagen mit Studien stehen als kurze Zeilen da (`facts()` in `ice-ui.js`: Zeit, Überschrift, Kurzfassung bis 50 Zeichen), Text und Quelle erst nach dem Antippen (Rückmeldung 28.12.2026: „vom Text erschlagen“). Warnungen gehören schon in die Kurzfassung.
  Gewässer: Höchstens zehn je Ort, Entwässerungskanäle nach den Flüssen (sonst fehlte die Bregenzerach in Götzis). Sichtbar sind höchstens drei Zeilen mit dem Nötigsten (Name, Temperatur, Entfernung), der Rest ist zugeklappt. **Gemessen** wird in der Schweiz und in Liechtenstein (BAFU), in Vorarlberg samt Bodensee in Bregenz, in Tirol und an deutschen Wasserstraßen:
  92 von 131 Orten haben eine gemessene Temperatur in der Nähe (bis 40 km, höchstens 3 h alt). Das übrige Österreich hat Wassermenge und amtliche Einstufung, aber keine Temperatur; dort steht „Bitte messen“.
  Strömung in m/s misst fast niemand; darum steht die Wassermenge samt Einstufung („mehr Wasser als üblich“) da. Am Alten Rhein misst keine Stelle laufend: Er steht bei den Badeplätzen (AGES: Wasserqualität, Temperatur nur in der Badesaison).
  Bodensee: Bregenz hat zwei Fühler (0,5 und 2,5 m). Weichen sie um mehr als 2° ab, gilt der untere (der obere zeigte am 27.12.2026 12,2° statt 6,8°). **Berechnet** (Eawag) ist der See nur noch, wo Bregenz zu weit weg ist oder schweigt, nur Oktober bis Februar, und heißt überall so.
  Nicht verwenden: Kanton St. Gallen, Kärnten, Salzburg, Bayern GKD, `hydrodaten.admin.ch` (Lizenz ungeklärt oder automatische Abfragen nicht erlaubt). Oberösterreich wäre frei nutzbar, ist aber noch nicht eingebaut.
  Angaben zu Asthma, COPD und Allergie (Wunsch von Wolfgang): Das Eisbad zeigt nur, was eingeschaltet ist. Ist nichts angegeben, fragt es kurz nach; die Antwort gilt in der ganzen App. Vorgabe beim Einstellen: abgerundet, im Zweifel kälter. Wasser über 20,5° gilt nicht mehr als Eisbad: Dann sagt die App „zu warm“ und schlägt 15° vor.
