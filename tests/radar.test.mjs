// Regenkarte: Kartenrechnung, Umrisse und das Zusammensetzen der Bilder (ohne Browser). Bedienung: tests/browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { karte } from './fixtures/karte.mjs';
import { project, unproject, bbox, beyond, loadRadar, loadWide, wideFrame, VIEW, WIDE } from '../src/radar.js';
import { BORDERS, LAKES, TOWNS } from '../src/map.js';

const HOUR = 36e5, DORNBIRN = { name: 'Dornbirn', lat: 47.41, lon: 9.74 };
console.log = (f => (...a) => /REFERENCE_LIST/.test(a[0]) || f(...a))(console.log); console.warn = () => {};      // Hinweis von jsfive, ohne Bedeutung

test('Kartenrechnung stimmt mit einer unabhängigen Bibliothek überein (PROJ, EPSG:31287)', () => {
  for(const [la, lo, x, y] of [[47.5, 40 / 3, 400, 400], [47.41, 9.74, 129.025, 396.265], [48.21, 16.37, 625.546, 483.317], [47.56, 7.59, -31.637, 422.627], [46.61, 13.85, 439.567, 301.229]]){
    const q = project(la, lo); assert.ok(Math.hypot(q[0] - x, q[1] - y) < 0.01, la + '/' + lo + ' → ' + q);
    const [a, o] = unproject(...q); assert.ok(Math.abs(a - la) < 1e-6 && Math.abs(o - lo) < 1e-6, 'und zurück');
  }
});
test('Ausschnitt: schließt das Quadrat ganz ein, bleibt im Gebiet des Dienstes', () => {
  const at = project(47.41, 9.74), A = { la1: 45.5, la2: 49.47, lo1: 8.1, lo2: 17.74 }, [a, b, c, d] = bbox(at, VIEW, A).split(',').map(Number);
  for(const dx of [-48, 0, 48]) for(const dy of [-48, 0, 48]){ const [la, lo] = unproject(at[0] + dx, at[1] + dy); assert.ok(la > a && la < c && lo > b && lo < d); }
  assert.equal(bbox(at, WIDE, A).split(',')[1], '8.10', 'im Westen am Rand des Radargebiets abgeschnitten');
  assert.throws(() => bbox(project(52.5, 13.4), VIEW, A), /außerhalb/);
});
test('Nachladen erst, wenn der Ausschnitt über die geladenen Daten hinausreicht', () => {
  const d = { center: [100, 200] }; assert.ok(beyond(d, { x: 100, y: 200, w: VIEW }) < 0); assert.ok(beyond(d, { x: 120, y: 200, w: 48 }) < 0); assert.ok(beyond(d, { x: 130, y: 200, w: 48 }) > 0); assert.ok(beyond(d, { x: 100, y: 200, w: 170 }) > 6);
});
test('Umrisse: Grenzen, Seen und Städte im erwarteten Gebiet, Datei bleibt klein', () => {
  const inside = l => { let x = 0, y = 0; for(let i = 0; i < l.length; i += 2){ x += l[i]; y += l[i + 1]; if(x < 4000 || x > 19500 || y < 44000 || y > 52500) return false; } return l.length > 3; };
  assert.ok(BORDERS.length > 20 && BORDERS.every(inside)); assert.ok(LAKES.length > 100 && LAKES.every(inside));
  const t = TOWNS.split(';').map(x => x.split(',')); assert.ok(t.length > 500); assert.ok(t.every(([n, la, lo]) => n && la > 44000 && la < 52500 && lo > 4000 && lo < 19500));
  for(const n of ['Dornbirn', 'Bregenz', 'Lustenau', 'Wien', 'Zürich', 'München', 'Vaduz', 'Konstanz']) assert.ok(t.some(x => x[0] === n), n);
  assert.ok(statSync('src/map.js').size < 70000);
});
test('Umkreis: Regen aus dem Norden steht im Norden, rund um den Ort gelten die genauen Werte, fehlende Teile werden nachgeholt', async () => {
  const asked = []; let broken = true;
  globalThis.fetch = async url => {
    const u = new URL(url), at = u.searchParams.getAll('lat_lon').map(x => x.split(',').map(Number)); asked.push(at.length || u.pathname.split('/').pop().slice(0, 8));
    if(!at.length) return new Response(karte(u));
    if(broken) return new Response('{}', { status: 404 });
    const t0 = Date.parse(u.searchParams.get('start') + 'Z'), ts = Array.from({ length: 14 }, (_, i) => new Date(t0 + i * HOUR).toISOString());      // Regen nur nördlich von Dornbirn
    return Response.json({ timestamps: ts, features: at.map(([la]) => ({ properties: { parameters: { tp_p50: { data: ts.map(() => la > 47.6 ? 3 : 0) }, tp_p90: { data: ts.map(() => la > 47.6 ? 6 : 0) } } } })) });
  };
  const d = await loadRadar(DORNBIRN, false); assert.deepEqual(asked.sort(), ['ensemble', 'nowcast-']); assert.ok(d.frames.length >= 20, d.frames.length + ' Zeitschritte'); assert.equal(d.wide, null);
  let parts = 0; await assert.rejects(loadWide(DORNBIRN, false, d, () => parts++)); assert.equal(parts, 1, 'das Radar ist schon zu sehen'); assert.ok(!d.full);
  while(asked.length < 6) await new Promise(r => setTimeout(r, 50));      // die Bremse lässt höchstens 4 Abfragen pro Sekunde hinaus
  broken = false; asked.length = 0; await loadWide(DORNBIRN, false, d, () => parts++); assert.ok(d.full); assert.deepEqual(asked.sort(), [95, 97, 97], 'nur die Vorhersage, auf drei Abfragen verteilt; die Reihenfolge ist egal');
  const i = d.frames.length - 1, o = wideFrame(d, i), f = d.frames[i], cell = (dx, dy) => (o.n / 2 - 0.5 - dy | 0) * o.n + (o.n / 2 - 0.5 + dx | 0);
  assert.equal(o.n, WIDE + 2); assert.equal(o.kind[cell(0, 120)], 2, '120 km nördlich: Regen'); assert.ok(Math.abs(o.mm[cell(0, 120)] - 3) < 0.01); assert.equal(o.kind[cell(0, -120)], 0, '120 km südlich: trocken'); assert.equal(o.kind[cell(120, -90)], 0);
  for(const [x, y] of [[0, 0], [5, 3], [-6, -4], [3, -7]]){ const j = (f.o.n / 2 - 0.5 - y | 0) * f.o.n + (f.o.n / 2 - 0.5 + x | 0); assert.equal(o.kind[cell(x, y)], f.o.kind[j]); assert.ok(Math.abs(o.mm[cell(x, y)] - f.o.mm[j]) < 1e-5); }
});
