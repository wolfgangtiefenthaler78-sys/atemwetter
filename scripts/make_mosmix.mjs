// Atemwetter – erzeugt supabase/functions/weather-days/stations.js: die Vorhersagepunkte des Deutschen Wetterdienstes rund um unsere Orte.
// Nur nötig, wenn neue Orte dazukommen, die weit weg von den bisherigen liegen. Danach die Edge Function „weather-days“ neu bereitstellen.
// Quelle: DWD, MOSMIX-Stationskatalog und Verzeichnis der Stationen (CC BY 4.0).
// Aufruf: node scripts/make_mosmix.mjs   (liest die Orte aus public/snapshot.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { cost } from '../supabase/functions/weather-days/mosmix.js';

const text = async u => { const r = await fetch(u); if(!r.ok) throw new Error(u + ': HTTP ' + r.status); return new TextDecoder('latin1').decode(await r.arrayBuffer()); };
const [cat, dir] = await Promise.all([text('https://www.dwd.de/DE/leistungen/met_verfahren_mosmix/mosmix_stationskatalog.cfg?view=nasPublication'), text('https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations/')]);
const there = new Set([...dir.matchAll(/href="([^"/]+)\/"/g)].map(m => m[1]));
const deg = s => { const v = +s, a = Math.abs(v), g = Math.floor(a + 1e-9); return Math.sign(v) * (g + (a - g) / 0.6); };      // der Katalog gibt Grad und Minuten an
const all = cat.split(/\r?\n/).map(l => l.match(/^(\w{4,5})\s+\S+\s+(.*?)\s+(-?\d+\.\d\d)\s+(-?\d+\.\d\d)\s+(-?\d+)\s*$/)).filter(Boolean)
  .map(m => [m[1], +deg(m[3]).toFixed(2), +deg(m[4]).toFixed(2), +m[5]]).filter(s => there.has(s[0]));
const places = JSON.parse(readFileSync('public/snapshot.json', 'utf8')).places, used = new Set(['11105']);                                 // Feldkirch: für Dornbirn, siehe mosmix.js
let worst = [];
for(const p of places){ const l = all.map(s => [cost(p, s), s]).sort((a, b) => a[0] - b[0]).slice(0, 3); l.forEach(x => used.add(x[1][0])); worst.push([Math.round(l[0][0]), p.name]); }
const out = all.filter(s => used.has(s[0]) || /^11\d{3}$/.test(s[0]) && s[2] < 17.3 && s[1] > 46.3 && s[1] < 49.1);                        // dazu alle in Österreich
writeFileSync('supabase/functions/weather-days/stations.js', '/* Vorhersagepunkte des Deutschen Wetterdienstes (MOSMIX_L): Nummer, Breite, Länge, Seehöhe. Erzeugt von scripts/make_mosmix.mjs. */\nexport const STATIONS = '
  + JSON.stringify(out).replace(/\],\[/g, '],\n[') + ';\n');
console.log(all.length + ' Punkte im Katalog, ' + out.length + ' übernommen. Am weitesten weg: ' + worst.sort((a, b) => b[0] - a[0]).slice(0, 6).map(x => x[1] + ' ' + x[0]).join(', '));
