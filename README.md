# Atemwetter

Kostenlose App für Luftqualität, Pollen, Wetter und Atemübungen, mit Tageshinweisen bei COPD, Asthma und Allergie.
Für Orte in Österreich, Deutschland, der Schweiz und Liechtenstein, Schwerpunkt Rheintal.
Ein Service in Partnerschaft mit MAYOKA andersch gsund, Dornbirn.

- **Im Browser:** https://wolfgangtiefenthaler78-sys.github.io/atemwetter/
- **Android:** https://wolfgangtiefenthaler78-sys.github.io/atemwetter/android.html
- **iPhone:** https://wolfgangtiefenthaler78-sys.github.io/atemwetter/iphone.html

**Weiterentwickeln:** Dieses Repository in Claude Code öffnen (claude.ai/code → Repository „atemwetter“ wählen)
und in normaler Sprache beschreiben, was sich ändern soll. Claude Code liest `CLAUDE.md` und kennt damit Aufbau und Regeln.

## So hängt alles zusammen
```
GeoSphere Austria ──> Datenbank Supabase holt jeden Morgen die Luftwerte selbst (Funktion „daily-air“)
Copernicus ─────────> GitHub-Lauf „Tägliche Luft- und Pollendaten“ schreibt die Pollen dazu
Deutscher Wetterdienst ─> Funktion „weather-days“ (Supabase) ─> App: Wetter je Stunde für rund 10 Tage
Vorarlberg, Tirol, ehyd.gv.at, AGES, Schweiz, Deutschland ─> Funktion „water“ (Supabase) ─> App: Gewässer und Badeplätze in der Ansicht „Eisbad“
                          │
                          ▼
                Supabase-Datenbank (Frankfurt) ──> Website, Android- und iPhone-App
                          ▲                             (laden nur den gewählten Ort)
                          │
                „Verwaltung“ auf der Website (Anmeldung per E-Mail-Link)

GeoSphere Austria ──> Wetter, Regenradar und Werte für den genauen Standort: direkt aufs Gerät, ohne Umweg
```

## Alltag
| Was | Wie |
|---|---|
| Tipp der Woche, Partner-Box, Links | Website → „Verwaltung“ (Fußzeile) → anmelden → speichern. Gilt überall ab dem nächsten Öffnen. |
| Partner-Codes zählen | Verwaltung → Partner-Codes |
| Neuer Ort | Zeile in der Tabelle `places` (oder Claude Code bitten) |
| Programm ändern | Claude Code → Änderung → Pull Request → Freigabe → die Website ist nach wenigen Minuten neu. Installierte Apps holen sich die neue Version beim Öffnen selbst (Apps bis 2.0.19 bitte einmal neu herunterladen). Ganz unten in der App stehen die Version und der Knopf „Nach Update suchen“. |
| Neue Android-App zum Herunterladen | Actions → „Android-App veröffentlichen“ → Run workflow |
| Android-Test-App | Actions → „Android-Test-APK bauen“ → Run workflow → Datei unter „Artifacts“ |

## Was von selbst läuft
| Wann | Was |
|---|---|
| jeden Morgen | Luftwerte (Datenbank) und Pollen (GitHub, mit drei Ersatz-Zeiten). Fehlt ein Pollenlauf, gilt die Vorhersage vom Vortag. |
| alle 10 Minuten | Morgen-Mitteilungen an Browser verschicken, die gerade fällig sind |
| Montag früh | Tipp der Woche für alle Orte |
| bei jedem Pull Request | „Prüfen“: Texte, Tests, Probelauf im Browser, bei Bedarf Android-Test-App |
| bei jeder Freigabe auf `main` | Prüfen und Website veröffentlichen. Startet das Programm nicht fehlerfrei, geht nichts online. |

## Einmalige Einrichtung (erledigt)
1. **Supabase-Projekt** (Region Frankfurt): alle Dateien aus `supabase/migrations/` der Reihe nach und `supabase/seed.sql` ausführen,
   alle Funktionen aus `supabase/functions/` bereitstellen.
   Unter Authentication → URL Configuration die Adresse der Website als Site URL und Redirect URL eintragen.
   Eigenes Konto unter Authentication → Users einladen, dann `insert into public.admins (user_id) values ('<ID>');`
2. **`src/config.js`**: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (öffentlich) und `SITE_URL` eintragen.
3. **GitHub → Settings → Secrets and variables → Actions**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADS_API_KEY`,
   für die Android-App `ANDROID_KEYSTORE_B64` und `ANDROID_KEYSTORE_PASSWORD`.
4. **GitHub → Settings → Pages**: Source „GitHub Actions“.

## Am eigenen Rechner
```bash
npm install
npm run dev      # Vorschau
npm run check    # Texte und Programmdateien prüfen
npm run build    # Website und App-Version bauen
npm test         # Tests und Probelauf im Browser (nach dem Bauen, braucht Chrome)
```

## Datenquellen
GeoSphere Austria Data Hub (CC BY 4.0): Luft `chem-v2-1h-3km` und `chem-v2-1h-9km`, Wetter `nwp-v2-1h-1km`, `nowcast-v1-15min-1km`,
`ensemble-v2-1h-1km` und `tawes-v1-10min`. Deutscher Wetterdienst (CC BY 4.0): Wetter der Tage danach (Punktvorhersage `MOSMIX_L`, nur über unseren Server). Copernicus Atmosphere Monitoring Service: Pollen (`cams-europe-air-quality-forecasts`, Ensemble).
Luftqualitätsindex nach den Bändern der Europäischen Umweltagentur (Revision 2024), selbst berechnet.
