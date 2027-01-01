// Nach dem Build:
// 1. Einzeldatei-Version als dist/app.html bereitstellen und dist/version.json schreiben (version = Kennung, name = Versionsnummer).
//    Die Android- und iPhone-App vergleicht version.json mit ihrer laufenden Version und lädt app.html bei Bedarf nach.
// 2. Service Worker dist/sw.js bauen: Er bekommt die Liste der Dateien, die die Website zum Öffnen braucht (auch ohne Internet).
import { readFileSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { sum } from './loader.mjs';
import { appVersion } from './version.mjs';

const html = readFileSync('dist-single/index.html', 'utf8'), version = sum(html);
if(!html.includes('<title>Atemwetter') || !html.includes('aw-root')) throw new Error('app.html: Kennzeichen fehlen, installierte Apps würden diese Version ablehnen (src/native.js).');
const meta = JSON.parse(readFileSync('data/app-meta.json', 'utf8'));
copyFileSync('dist-single/index.html', 'dist/app.html');
writeFileSync('dist/version.json', JSON.stringify({ version, name: appVersion(), shell: meta.shell || meta.minShell, minShell: meta.minShell, storeUrl: meta.storeUrl, iosStoreUrl: meta.iosStoreUrl || '', apkUrl: meta.apkUrl || '', built: new Date().toISOString() }, null, 2));
console.log('app.html + version.json', version, appVersion());

// Was die Startseite selbst nennt (Programm, Gestaltung), die Schriften, dazu Allergie, Atemübungen, Eisbad, Hinweise und das Bild zum Teilen: Die braucht man auch dort, wo es kein Netz gibt.
// Regenradar und Verwaltung erst, wenn jemand sie öffnet.
const page = readFileSync('dist/index.html', 'utf8');
const files = readdirSync('dist/assets').filter(f => page.includes('assets/' + f) || f.endsWith('.woff2') || /^((allergy|breath|ice)-ui|breath|pull|geo-help|promo|picture|warn-ui)-.*\.js$/.test(f)).map(f => 'assets/' + f);
const FILES = ['./', ...files, 'manifest.webmanifest', 'favicon.png', 'icon-192.png'];
await build({ entryPoints: ['src/sw.js'], bundle: true, format: 'iife', minify: true, target: 'es2019', outfile: 'dist/sw.js', logLevel: 'warning',
  define: { __VERSION__: JSON.stringify(sum(page)), __FILES__: JSON.stringify(FILES) } });
console.log('sw.js gebaut,', FILES.length, 'Dateien für den Start ohne Internet');
