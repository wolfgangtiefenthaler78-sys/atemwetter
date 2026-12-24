// Atemwetter – erzeugt src/map.js: Landesgrenzen, Seen und Städte für die Regenkarte (einmalig, nur bei Bedarf).
// So braucht die Karte keinen fremden Kartendienst und keine zusätzlichen Abrufe, auch nicht beim Vergrößern und Verkleinern.
// Quellen: Grenzen „@geo-maps/countries-coastline-10m“ und Seen „@geo-maps/earth-lakes-10m“ (© OpenStreetMap-Mitwirkende, ODbL),
//          Städte „all-the-cities“ (GeoNames, CC BY 4.0). Beides steht im Impressum.
// Aufruf: npm install --no-save @geo-maps/countries-coastline-10m @geo-maps/earth-lakes-10m all-the-cities && node scripts/make_map.mjs
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const require = createRequire(pathToFileURL(process.cwd() + '/'));
const B = { la1: 44.6, la2: 51.7, lo1: 4.8, lo2: 18.9 };          // Gebiet der Vorhersage, soweit es von einem Ort der Liste aus zu sehen ist
const inB = ([x, y]) => x >= B.lo1 && x <= B.lo2 && y >= B.la1 && y <= B.la2;
const geo = n => { const g = JSON.parse(readFileSync('node_modules/@geo-maps/' + n + '/map.geo.json')); return g.features || (g.geometries || [g]).map(geometry => ({ geometry, properties: {} })); };
const rings = f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);

const core = ([x, y]) => y > 45.7 && y < 49.2 && x > 5.9 && x < 17.2;                             // Österreich, Schweiz, Liechtenstein, Süddeutschland: genauer als der Rest

const rhein = ([x, y]) => y > 46.9 && y < 47.86 && x > 8.95 && x < 10.3;                              // Rheintal und Bodensee: am genauesten
const allow = p => rhein(p) ? 0.5 : core(p) ? 1 : 3;

// Linien vereinfachen (Douglas-Peucker), erlaubte Abweichung in Grad, je nach Gebiet
function simplify(p, tol){
  if(p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  let m = 0, k = 0;
  for(let i = 1; i < p.length - 1; i++){ const d = (L ? Math.abs(dy * (p[i][0] - a[0]) - dx * (p[i][1] - a[1])) / L : Math.hypot(p[i][0] - a[0], p[i][1] - a[1])) / allow(p[i]); if(d > m){ m = d; k = i; } }
  return m <= tol ? [a, b] : simplify(p.slice(0, k + 1), tol).slice(0, -1).concat(simplify(p.slice(k), tol));
}
const ring = (r, tol) => simplify(r.slice(0, Math.ceil(r.length / 2) + 1), tol).concat(simplify(r.slice(Math.ceil(r.length / 2)), tol).slice(1));
// Kompakt: ganze Zahlen in 1/1000 Grad, erster Punkt absolut, danach Unterschiede
const pack = l => { let x = 0, y = 0; return l.flatMap(p => { const X = Math.round(p[0] * 1000), Y = Math.round(p[1] * 1000), r = [X - x, Y - y]; x = X; y = Y; return r; }); };
const length = l => l.reduce((s, p, i) => i ? s + Math.hypot((p[0] - l[i - 1][0]) * 76, (p[1] - l[i - 1][1]) * 111) : 0, 0);

// Einzelne Stücke zu möglichst langen Linien zusammensetzen
function chain(segs){
  const at = new Map(), key = p => p[0] + ',' + p[1], used = new Set(), out = [];
  segs.forEach((s, i) => s.forEach(p => { const k = key(p); at.has(k) ? at.get(k).push(i) : at.set(k, [i]); }));
  const walk = (i, p) => { const l = []; for(;;){ const c = at.get(key(p)); if(c.length !== 2) return l; const n = c.find(j => !used.has(j)); if(n === undefined) return l; used.add(n); const s = segs[n]; p = key(s[0]) === key(p) ? s[1] : s[0]; l.push(p); } };
  segs.forEach((s, i) => { if(used.has(i)) return; used.add(i); const b = walk(i, s[1]), a = walk(i, s[0]); out.push([...a.reverse(), s[0], s[1], ...b]); });
  return out;
}

/* ---------- Grenzen und Meer ---------- */
const seg = new Map(), id = p => p[0].toFixed(6) + ',' + p[1].toFixed(6);
for(const f of geo('countries-coastline-10m')) for(const p of rings(f)) for(const r of p) for(let i = 1; i < r.length; i++) if(inB(r[i]) && inB(r[i - 1])){
  const a = id(r[i - 1]), b = id(r[i]), k = a < b ? a + '|' + b : b + '|' + a; let e = seg.get(k); if(!e) seg.set(k, e = { s: k.split('|').map(q => q.split(',').map(Number)), c: new Set() }); e.c.add(f.properties.A3); }
const all = [...seg.values()], only = c => all.filter(e => e.c.size === 1 && c.includes([...e.c][0])).map(e => e.s);
// Grenze ist, was zwei Länder gemeinsam haben. Luxemburg: Mosel und Sauer gehören beiden Ländern, darum fehlt dort die gemeinsame Linie.
const borders = chain([...all.filter(e => e.c.size > 1).map(e => e.s), ...only(['LUX'])]).filter(l => length(l) > 2).map(l => simplify(l, 0.0025));
const coast = chain(only(['ITA', 'SVN', 'HRV'])).sort((a, b) => length(b) - length(a))[0];   // obere Adria; Inseln liegen zu weit südlich, um ins Bild zu kommen

/* ---------- Seen ---------- */
const km2 = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2) * 111 * 111 * Math.cos(r[0][1] * Math.PI / 180);
const lakes = geo('earth-lakes-10m').flatMap(rings).map(p => p[0]).filter(r => r.some(inB) && km2(r) > (core(r[0]) ? 2.5 : 10)).sort((a, b) => km2(b) - km2(a)).map(r => ring(r, km2(r) > 20 ? 0.0015 : 0.002));

/* ---------- Städte, wichtigste zuerst ---------- */
const places = JSON.parse(readFileSync('public/snapshot.json')).places;
const NAMES = { Milan: 'Mailand', Turin: 'Turin', Strasbourg: 'Straßburg', Mulhouse: 'Mülhausen', Bolzano: 'Bozen', Merano: 'Meran', Trento: 'Trient', Brixen: 'Brixen', Prague: 'Prag', Brno: 'Brünn', 'České Budějovice': 'Budweis', Pilsen: 'Pilsen', Trieste: 'Triest', Padova: 'Padua', Venice: 'Venedig', Luxembourg: 'Luxemburg', 'Liège': 'Lüttich', 'Wrocław': 'Breslau', 'Weinstadt-Endersbach': 'Weinstadt', 'Martigny-Ville': 'Martigny', 'Carpi Centro': 'Carpi', Saulgau: 'Bad Saulgau', 'Bad Homburg vor der Höhe': 'Bad Homburg' };
const PARTS = ['Mestre', 'Altes Lager', 'Neubrück', 'Viktring', 'Straßgang', 'Wülflingen', 'Klingenstein', 'Sesvete'];   // Ortsteile, die in der Liste als eigene Stadt stehen
const short = n => n.replace(/ \(.*\)| SG$|\/.*/, '').replace(/^Sankt /, 'St. ').replace(/ (an der|in der|ob der|im|bei|am (Main|Inn|Neckar|Lech|Wörthersee)) ?.*$/, '');
const MIN = { AT: 3500, CH: 9000, DE: 14000 }, km = (a, b) => Math.hypot((a.lon - b.lon) * 76, (a.lat - b.lat) * 111);
const towns = places.filter(p => inB([p.lon, p.lat])).map(p => ({ n: short(p.name), lat: p.lat, lon: p.lon, w: 3000, own: true }));
for(const c of require('all-the-cities').filter(c => inB(c.loc.coordinates) && c.featureCode !== 'PPLX' && !PARTS.includes(c.name) && c.population >= (core(c.loc.coordinates) && MIN[c.country] || 50000)).sort((a, b) => b.population - a.population)){
  const t = { n: short(NAMES[c.name] || c.name), lat: c.loc.coordinates[1], lon: c.loc.coordinates[0], w: c.population, c: c.country };
  const near = towns.filter(o => km(o, t) < (o.own ? 4 : 2.5)).sort((a, b) => km(a, t) - km(b, t))[0];
  if(!near) towns.push(t); else if(near.own) near.w = Math.max(near.w, t.w * 3);                 // Orte aus der App gehen vor
}
towns.sort((a, b) => b.w - a.w);

const J = JSON.stringify, out = '/* Atemwetter – Umrisse und Städte für die Regenkarte. Erzeugt von scripts/make_map.mjs, nicht von Hand bearbeiten.\n   Grenzen, Seen, Adria: © OpenStreetMap-Mitwirkende (ODbL). Städte: GeoNames (CC BY 4.0). Werte in 1/1000 Grad, Länge/Breite im Wechsel. */\n'
  + 'export const BORDERS = ' + J(borders.map(pack)) + ';\nexport const LAKES = ' + J([simplify(coast, 0.003), ...lakes].map(pack)) + ';\n'
  + '// Name, Breite, Länge; die wichtigsten zuerst\nexport const TOWNS = ' + J(towns.map(t => t.n + ',' + Math.round(t.lat * 1000) + ',' + Math.round(t.lon * 1000)).join(';')) + ';\n';
writeFileSync('src/map.js', out);
console.log(borders.length + ' Grenzlinien (' + (J(borders.map(pack)).length >> 10) + ' KB), ' + lakes.length + ' Seen (' + (J(lakes.map(pack)).length >> 10) + ' KB), ' + towns.length + ' Städte, zusammen ' + (out.length >> 10) + ' KB');
