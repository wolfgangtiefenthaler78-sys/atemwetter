// Regenkarte: Kartenrechnung, Umrisse und das Zusammensetzen der Bilder (ohne Browser). Bedienung: tests/browser.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { karte } from './fixtures/karte.mjs';
import { project, unproject, bbox, beyond, loadRadar, loadWide, wideFrame, smooth, rainAt, rainText, sample, STEPS, VIEW, WIDE } from '../src/radar.js';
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
test('Regen in Worten: Einteilung des Deutschen Wetterdienstes (leicht unter 2,5 mm pro Stunde, stark ab 10)', () => {
  const say = (mm, kind = 2, type) => rainText(rainAt({ n: 2, mm: new Float32Array(4).fill(mm), kind: new Uint8Array(4).fill(kind) }, 0, 0), type);
  assert.equal(say(0.1), 'leichter Regen, 0,1 mm pro Stunde'); assert.equal(say(2.4), 'leichter Regen, 2,4 mm pro Stunde'); assert.equal(say(2.5), 'mäßiger Regen, 2,5 mm pro Stunde'); assert.equal(say(5), 'mäßiger Regen, 5 mm pro Stunde');
  assert.match(say(9.9), /^mäßiger/); assert.equal(say(10), 'starker Regen, 10 mm pro Stunde'); assert.equal(say(60), 'starker Regen, 60 mm pro Stunde'); assert.equal(say(3, 1), 'mäßiger Regen möglich'); assert.equal(say(0, 0), 'trocken'); assert.equal(say(0, 255), 'keine Daten');
  assert.equal(say(0.4, 2, 'snow'), 'leichter Schneefall, 0,4 mm pro Stunde'); assert.equal(rainText(rainAt({ n: 2, mm: new Float32Array(4), kind: new Uint8Array(4) }, 5, 0)), 'keine Daten', 'außerhalb der Karte');
});
test('Kartenbild: in jeder Feldmitte steht genau die Stufe der Daten, und Antippen zeigt überall dasselbe wie das Bild', () => {
  let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, n = 24, o = { n, mm: new Float32Array(n * n), kind: new Uint8Array(n * n) };
  for(let j = 0; j < n * n; j++){ const r = rnd(); o.kind[j] = r < 0.3 ? 0 : r < 0.5 ? 1 : r < 0.95 ? 2 : 255; o.mm[j] = Math.max(0.1, 60 * rnd() ** 4); }
  const code = (kind, s) => kind === 255 ? 255 : kind === 2 ? s : kind === 1 ? 10 + s : 0;
  for(const S of [3, 5, 9]){
    const p = smooth(o, S), N = n * S, m = (S - 1) / 2;
    for(let r = 0; r < n; r++) for(let c = 0; c < n; c++){ const j = r * n + c; assert.equal(p[(r * S + m) * N + c * S + m], code(o.kind[j], STEPS.findLastIndex(x => o.mm[j] >= Math.fround(x)) + 1), 'Feld ' + r + '/' + c); }
    for(let y = 0; y < N; y++) for(let x = 0; x < N; x++){ const a = rainAt(o, (x + 0.5) / S - n / 2, n / 2 - (y + 0.5) / S); assert.equal(p[y * N + x], code(a.kind, a.s)); }
  }
});
test('Farben der Regenkarte: hell und dunkel, auch bei Rot-Grün-Schwäche klar zu unterscheiden; Legende passt zu den Stufen', () => {
  // Farbabstand in OKLab (mal 100), Farbsehschwäche nach Machado 2009. Als Ziel gelten 15 bei normalem Sehen und 8 bei Rot-Grün-Schwäche.
  const lin = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), dot = (m, v) => m.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const lab = v => dot([[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]], dot([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], v).map(Math.cbrt));
  const EYE = [null, [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]], [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]]];
  const apart = (a, b, eye) => { const q = [a, b].map(h => lab((eye ? dot(eye, lin(h)) : lin(h)).map(c => Math.min(1, Math.max(0, c))))); return 100 * Math.hypot(...q[0].map((x, i) => x - q[1][i])); };
  const over = (a, b) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * 0.9 + parseInt(b.slice(i, i + 2), 16) * 0.1).toString(16).padStart(2, '0')).join('');      // Regen liegt zu 90 % deckend auf dem Land
  const css = readFileSync('src/styles.css', 'utf8'), all = [...css.matchAll(/--rain(\d):(#[0-9a-f]{6})/g)], land = [...css.matchAll(/--land:(#[0-9a-f]{6})/g)].map(m => m[1]); assert.equal(all.length, 18, 'hell, dunkel und dunkel nach Handy-Einstellung'); assert.equal(land.length, 3);
  for(let k = 0; k < 3; k++){
    const c = all.slice(k * 6, k * 6 + 6).map((m, i) => { assert.equal(+m[1], i + 1); return over(m[2], land[k]); });
    EYE.forEach((eye, e) => { for(let a = 0; a < 6; a++){ assert.ok(apart(c[a], land[k], eye) >= 8, 'Stufe ' + (a + 1) + ' gegen das Land'); for(let b = a + 1; b < 6; b++){ const d = apart(c[a], c[b], eye); assert.ok(d >= (e ? 8 : 15), 'Block ' + k + ', Stufen ' + (a + 1) + ' und ' + (b + 1) + (e ? ' bei Rot-Grün-Schwäche' : '') + ': ' + d.toFixed(1)); } } });
  }
  const leg = /<div class="wx-leg"[\s\S]*?<div class="n">([\s\S]*?)<\/div>/.exec(readFileSync('index.html', 'utf8'))[1]; assert.deepEqual([...leg.matchAll(/<span>([\d,]+)/g)].map(m => Number(m[1].replace(',', '.'))), STEPS);
});
test('Gelände: für jeden Ort ist ein Bild da, auch zum Vergrößern, und jedes bleibt klein', () => {
  const js = readFileSync('src/relief.js', 'utf8'), [dir, near] = [...js.matchAll(/'(berge(?:-nah)?\d+)\/'/g)].map(m => m[1]), [X, Y] = [/X = \[(-?\d+), (\d+)\]/, /Y = \[(\d+), (\d+)\]/].map(r => r.exec(js).slice(1).map(Number));
  for(const [d, n, one, all] of [[dir, 1, 12000, 400000], [near, 4, 24000, 11e6]]){      // Übersicht 100 km je Bild, nah 25 km
    const want = []; for(let x = X[0] * n; x < (X[1] + 1) * n; x++) for(let y = Y[0] * n; y < (Y[1] + 1) * n; y++) want.push(x + '_' + y + '.webp');
    const have = readdirSync('public/assets/' + d); assert.deepEqual(have.sort(), want.sort()); let sum = 0;
    for(const f of have){ const b = readFileSync('public/assets/' + d + '/' + f); assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP', f); assert.ok(b.length < one, f + ': ' + b.length); sum += b.length; } assert.ok(sum < all, sum + ' Bytes');
    assert.ok(readFileSync('scripts/make_relief.py', 'utf8').includes("'" + d + "'"), 'das Skript kennt denselben Ordner');
  }
  assert.ok(readFileSync('src/sw.js', 'utf8').includes(dir), 'der Service Worker auch');
  for(const p of JSON.parse(readFileSync('public/snapshot.json', 'utf8')).places){ const [x, y] = project(p.lat, p.lon); if(p.lat > 51.4) continue; assert.ok(x - WIDE / 2 >= X[0] * 100 && x + WIDE / 2 <= (X[1] + 1) * 100 && y - WIDE / 2 >= Y[0] * 100 && y + WIDE / 2 <= (Y[1] + 1) * 100, p.name + ' liegt ganz im Gelände'); }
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
  assert.equal(rainText(sample(d, i, d.center[0], d.center[1] + 120)), 'mäßiger Regen, 3 mm pro Stunde', 'Antippen weit im Norden'); assert.equal(rainText(sample(d, i, d.center[0], d.center[1] - 120)), 'trocken');
});
test('Kurz nach der vollen Stunde: Wo es kein Radar gibt, zeigt schon das erste Bild die Vorhersage', async () => {
  const real = Date.now, hour = Math.floor(real() / HOUR) * HOUR, shift = hour + 60000 - real(); Date.now = () => real() + shift;
  try {
    globalThis.fetch = async url => new Response(karte(new URL(url))); const d = await loadRadar({ name: 'Bregenz', lat: 47.5, lon: 9.75 }, false), f = d.frames[0]; assert.equal(f.t, hour); assert.equal(f.e, 0, 'die Stunde, die gerade begonnen hat');
    assert.equal(d.frames[1].e, 0); assert.equal(d.frames[5].e, 1);
  } finally { Date.now = real; }
});
