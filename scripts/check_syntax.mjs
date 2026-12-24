// Atemwetter – prüft alle Programmdateien auf Schreibfehler (läuft in npm run check). Neue Dateien sind automatisch dabei.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

let bad = 0;
for(const dir of ['src', 'scripts', 'tests']) for(const f of readdirSync(dir).filter(f => /\.m?js$/.test(f))){
  const r = spawnSync(process.execPath, ['--check', dir + '/' + f], { encoding: 'utf8' });
  if(r.status){ bad++; console.error('✗ ' + dir + '/' + f + '\n' + r.stderr); }
}
if(bad) process.exit(1);
console.log('Programmdateien: keine Schreibfehler.');
