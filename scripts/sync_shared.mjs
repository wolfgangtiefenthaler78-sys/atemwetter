// Atemwetter – gemeinsame Logik für die Edge Function „weekly-tip“.
// Kopiert src/tips.js und src/pollen.js nach supabase/functions/weekly-tip/, damit App und Server gleich rechnen.
// Aufruf: node scripts/sync_shared.mjs          → kopieren (läuft in npm run build)
//         node scripts/sync_shared.mjs --check  → nur prüfen, ob die Kopien aktuell sind (läuft in npm run check)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const FILES = ['tips.js', 'pollen.js'];
const DEST = 'supabase/functions/weekly-tip/';
const HEAD = '// Kopie von src/FILE – nicht hier bearbeiten, sondern dort (scripts/sync_shared.mjs kopiert sie).\n';
const check = process.argv.includes('--check');
let stale = [];
for(const f of FILES){
  const want = HEAD.replace('FILE', f) + readFileSync('src/' + f, 'utf8');
  const have = existsSync(DEST + f) ? readFileSync(DEST + f, 'utf8') : '';
  if(want === have) continue;
  if(check) stale.push(f); else { writeFileSync(DEST + f, want); console.log('kopiert: ' + DEST + f); }
}
if(stale.length){
  console.error('Veraltet in ' + DEST + ': ' + stale.join(', ') + '. Bitte „npm run build“ ausführen und die Funktion „weekly-tip“ neu bereitstellen.');
  process.exit(1);
}
