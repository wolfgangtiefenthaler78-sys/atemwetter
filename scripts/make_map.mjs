// Atemwetter – erzeugt src/map.js: Landesgrenzen und größere Seen für die Regenkarte (einmalig, nur bei Bedarf).
// So braucht die Karte keinen fremden Kartendienst und keine zusätzlichen Abrufe.
// Quellen: Grenzen „world-atlas“ (Natural Earth, gemeinfrei), Seen „@geo-maps/earth-lakes-100m“ (© OpenStreetMap-Mitwirkende, ODbL).
// Aufruf: npm install --no-save world-atlas topojson-client @geo-maps/earth-lakes-100m && node scripts/make_map.mjs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const require = createRequire(pathToFileURL(process.cwd() + '/'));
const topo = require('topojson-client');
const B = { la1: 45.2, la2: 49.8, lo1: 7.4, lo2: 18.2 };          // Gebiet der Kurzfrist-Vorhersage plus Rand
const inB = ([x, y]) => x >= B.lo1 && x <= B.lo2 && y >= B.la1 && y <= B.la2;

// Linien vereinfachen (Douglas-Peucker), Abweichung in Grad
function simplify(p, tol){
  if(p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  let m = 0, k = 0;
  for(let i = 1; i < p.length - 1; i++){ const d = L ? Math.abs(dy * (p[i][0] - a[0]) - dx * (p[i][1] - a[1])) / L : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]); if(d > m){ m = d; k = i; } }
  return m <= tol ? [a, b] : simplify(p.slice(0, k + 1), tol).slice(0, -1).concat(simplify(p.slice(k), tol));
}
// Kompakt: ganze Zahlen in 1/1000 Grad, erster Punkt absolut, danach Unterschiede
const pack = l => { let x = 0, y = 0; return l.flatMap(p => { const X = Math.round(p[0] * 1000), Y = Math.round(p[1] * 1000), r = [X - x, Y - y]; x = X; y = Y; return r; }); };

const w = JSON.parse(readFileSync('node_modules/world-atlas/countries-10m.json'));
const borders = [];
for(const line of topo.mesh(w, w.objects.countries).coordinates){
  let cur = [];
  const flush = () => { if(cur.length > 1) borders.push(simplify(cur, 0.004)); cur = []; };
  for(const p of line) inB(p) ? cur.push(p) : flush();
  flush();
}
const geo = JSON.parse(readFileSync('node_modules/@geo-maps/earth-lakes-100m/map.geo.json'));
const polys = (geo.features ? geo.features.map(f => f.geometry) : geo.geometries || [geo]).flatMap(g => g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const km2 = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2) * 111 * 111 * Math.cos(r[0][1] * Math.PI / 180);
const lakes = polys.map(p => p[0]).filter(r => r.some(inB) && km2(r) > 4).map(r => simplify(r.slice(0, Math.ceil(r.length / 2) + 1), 0.002).concat(simplify(r.slice(Math.ceil(r.length / 2)), 0.002).slice(1)));
writeFileSync('src/map.js', '/* Atemwetter – Umrisse für die Regenkarte. Erzeugt von scripts/make_map.mjs, nicht von Hand bearbeiten.\n   Grenzen: Natural Earth (gemeinfrei). Seen: © OpenStreetMap-Mitwirkende (ODbL). Werte in 1/1000 Grad, Länge/Breite im Wechsel. */\n'
  + 'export const BORDERS = ' + JSON.stringify(borders.map(pack)) + ';\nexport const LAKES = ' + JSON.stringify(lakes.map(pack)) + ';\n');
console.log(borders.length + ' Grenzlinien, ' + lakes.length + ' Seen');
