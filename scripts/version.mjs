// Versionsnummer von Atemwetter: eine Nummer für Website, Android und iPhone. Sie zählt von selbst weiter,
// sobald sich am Programm etwas ändert (nicht bei Texten für Entwickler oder Tests). Ausgabe: node scripts/version.mjs
// Der Bau braucht dafür den ganzen Verlauf (in den Workflows: fetch-depth: 0).
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const FROM = '0de28bd63ad87c33818d0eab84f25f1f2632696d', FIRST = 22;   // Dieser Stand ist als App 2.0.22 veröffentlicht
const PROGRAM = ['src', 'index.html', 'data/app-meta.json', 'vite.config.js', 'package-lock.json', 'capacitor.config.json', 'scripts/build-android.mjs', 'scripts/loader.mjs', 'android', 'ios'];

export function appVersion(){
  try {
    const n = execFileSync('git', ['rev-list', '--count', FROM + '..HEAD', '--', ...PROGRAM], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if(/^\d+$/.test(n)) return '2.0.' + (FIRST + Number(n));
  } catch(e){}
  if(process.env.CI) throw new Error('Versionsnummer unbekannt: Der Bau braucht den ganzen Verlauf (actions/checkout mit fetch-depth: 0).');
  return '2.0';   // nur beim Ausprobieren ohne Verlauf
}

if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(appVersion());
