// Atemwetter – gemeinsame Rechnung für App und Server.
// Kopiert Dateien aus src/ in die Edge Functions, damit beide gleich rechnen (eine Function kann nur eigene Dateien laden).
// Aufruf: node scripts/sync_shared.mjs          → kopieren (läuft in npm run build)
//         node scripts/sync_shared.mjs --check  → nur prüfen, ob die Kopien aktuell sind (läuft in npm run check)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SHARED = { 'weekly-tip': ['tips.js', 'pollen.js'], 'daily-air': ['air.js', 'geo.js'], 'weather-days': ['air.js'] };
const HEAD = '// Kopie von src/FILE – nicht hier bearbeiten, sondern dort (scripts/sync_shared.mjs kopiert sie).\n';
const check = process.argv.includes('--check'), stale = [];
for(const [fn, files] of Object.entries(SHARED)) for(const f of files){
  const dest = 'supabase/functions/' + fn + '/' + f, want = HEAD.replace('FILE', f) + readFileSync('src/' + f, 'utf8');
  if(want === (existsSync(dest) ? readFileSync(dest, 'utf8') : '')) continue;
  if(check) stale.push(fn + '/' + f); else { writeFileSync(dest, want); console.log('kopiert: ' + dest); }
}
if(stale.length){
  console.error('Veraltete Kopien: ' + stale.join(', ') + '. Bitte „npm run build“ ausführen und die betroffenen Edge Functions neu bereitstellen.');
  process.exit(1);
}
