// Luftwerte: App/Server (src/air.js) und täglicher Lauf (scripts/fetch_air.py) müssen aus denselben Rohdaten dasselbe rechnen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { daysFrom, weatherHours, morningAir, exchange, subIndex, todayAt, local, BANDS } from '../src/air.js';

const RAW = JSON.parse(readFileSync(new URL('./fixtures/geosphere.json', import.meta.url), 'utf8'));
const hasPython = spawnSync('python3', ['--version']).status === 0;
const js = (chem, nwp) => daysFrom({ t: chem.timestamps, P: chem.features[0].properties.parameters }, nwp ? weatherHours({ t: nwp.timestamps, P: nwp.features[0].properties.parameters }) : {});
const py = cases => JSON.parse(execFileSync('python3', ['-c', `
import sys, json
sys.path.insert(0, 'scripts'); sys.dont_write_bytecode = True
import fetch_air as f
out = []
for c in json.load(sys.stdin):
    n = c['nwp']
    r = f.build(('x', 'X', '', 0, 0, 0), c['chem']['features'][0], n and n['features'][0], c['chem']['timestamps'], n['timestamps'] if n else [])
    for d in r['days']: d.pop('pollen')
    out.append(r['days'])
print(json.dumps(out))`], { input: JSON.stringify(cases), maxBuffer: 1 << 28, encoding: 'utf8' }));
const one = (set, i) => ({ timestamps: set.timestamps, features: [set.features[i]] });

test('echte Rohdaten: App und täglicher Lauf rechnen gleich', { skip: !hasPython && 'python3 fehlt' }, () => {
  const cases = RAW.chem.features.map((_, i) => ({ chem: one(RAW.chem, i), nwp: one(RAW.nwp, i) }));
  assert.deepEqual(cases.map(c => js(c.chem, c.nwp)), py(cases));
});

test('200 zufällige Tage mit Lücken: App und täglicher Lauf rechnen gleich', { skip: !hasPython && 'python3 fehlt' }, () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cases = Array.from({ length: 200 }, () => {
    const hole = rnd() < .5 ? 0 : rnd(), from = Math.floor(rnd() * 14), t = Array.from({ length: 73 }, (_, i) => new Date(Date.UTC(2026, 2, 27, 23 + i)).toISOString().slice(0, 16) + '+00:00');   // mit Zeitumstellung
    const data = (max, dg) => t.map(() => rnd() < hole ? null : Math.round(rnd() * max * 10 ** dg) / 10 ** dg);
    const P = { pm25surf: { data: data(120, 3) }, pm10surf: { data: data(200, 2) }, no2surf: { data: data(130, 2) }, o3surf: { data: data(190, 1) } };
    const N = { '2t': { data: data(30, 1) }, '2r': { data: data(100, 1) }, '10u': { data: data(3, 2) }, '10v': { data: data(3, 2) }, ...(rnd() < .2 ? {} : { '10fg': { data: data(11, 1) }, tp: { data: data(.3, 2) } }) };
    for(const k in N) N[k].data = N[k].data.slice(from);
    return { chem: { timestamps: t, features: [{ properties: { parameters: P } }] }, nwp: rnd() < .1 ? null : { timestamps: t.slice(from), features: [{ properties: { parameters: N } }] } };
  });
  const other = py(cases);
  cases.forEach((c, i) => assert.deepEqual(js(c.chem, c.nwp), other[i], 'Fall ' + i));      // einzeln vergleichen: zeigt bei Abweichungen gleich die Stelle
});

test('fehlt etwas, bleibt es leer und wird nie zu „0“ oder „gut“', () => {
  const t = Array.from({ length: 24 }, (_, i) => new Date(Date.UTC(2026, 11, 23, 23 + i)).toISOString()), none = { data: t.map(() => null) };
  const [d] = daysFrom({ t, P: { pm25surf: none, pm10surf: none, no2surf: none, o3surf: none } });
  assert.deepEqual([d.date, d.aqi_max, d.pm25, d.pm10, d.no2, d.o3_max, d.inversion], ['2026-12-24', null, null, null, null, null, null]);
  assert.ok(d.aqi_hourly.every(x => x === null));
});

test('Luftaustausch am Morgen braucht mindestens 4 der 5 Stunden', () => {
  const h = (wind, rh) => ({ wind, rh, t2m: 1 }), day = { 6: h(1, 95), 7: h(1, 95), 8: h(1, 95), 9: h(1, 95), 10: h(1, 95) };
  assert.equal(morningAir(day).level, 'stark');
  assert.equal(morningAir({ ...day, 6: undefined }).level, 'stark');
  assert.equal(morningAir({ 9: h(1, 95), 10: h(1, 95) }), null, 'der Lauf am Mittag kennt den Morgen nicht mehr');
  assert.equal(morningAir({ 6: h(2, 60), 7: h(2, 60), 8: h(2, 60), 9: h(2, 60), 10: h(2, 60) }).level, 'leicht');
  assert.equal(morningAir({ 6: h(4, 95), 7: h(4, 95), 8: h(4, 95), 9: h(4, 95), 10: h(4, 95) }).level, 'keine');
  assert.equal(morningAir(undefined), null);
});

test('Luftaustausch: Wind, Böen, Regen und wärmere Luft am Hang', () => {
  const level = (wind, gust, rh, rain, grad) => exchange({ wind, gust, rh, rain, grad });
  assert.equal(level(1, 3, 95, 0), 'stark'); assert.equal(level(1, 5.5, 95, 0), 'leicht', 'Böen mischen die Luft'); assert.equal(level(1, 3, 95, .5), 'leicht', 'Regenwetter ist keine Nebelluft'); assert.equal(level(1, 9, 95, 0), 'keine');
  assert.equal(level(2, 3, 60, 0), 'leicht'); assert.equal(level(2, 6, 60, 0), 'keine'); assert.equal(level(3.2, null, 95, 0), 'keine');
  assert.equal(level(1, 3, 60, 0, .5), 'stark', 'oben wärmer: Die Luft bleibt im Tal, auch wenn sie trocken ist'); assert.equal(level(1, 3, 95, 0, -.7), 'keine', 'oben viel kälter: Die Luft mischt sich'); assert.equal(level(1, 3, 95, 0, -.2), 'leicht'); assert.equal(level(2, 3, 95, 0, .5), 'leicht');
  assert.equal(exchange({ wind: 1, gust: null, rh: null, rain: null, grad: null }), 'leicht', 'ohne Feuchte und Hangwert nie „kaum“');
  // Götzis, 27.12.2026: kräftiger Wind bei Regenwetter. Früher stand hier „Kaum Luftaustausch“.
  const h = (gust, rain) => ({ wind: 1.3, rh: 90, t2m: 2, gust, rain }), day = (...a) => morningAir(Object.fromEntries([6, 7, 8, 9, 10].map(x => [x, h(...a)])));
  assert.equal(day(6.5, .2).level, 'leicht'); assert.equal(day(8.6, .2).level, 'keine'); assert.equal(day(2, 0).level, 'stark'); assert.equal(day(6.5, .2).gust, 6.5);
});

test('Index: Grenzen der Stufen nach der Europäischen Umweltagentur', () => {
  for(const [k, b] of Object.entries(BANDS)) b.forEach((c, i) => assert.equal(subIndex(k, c), (i + 1) * 20, k + ' ' + c));
  assert.equal(subIndex('pm25', 0), 0); assert.equal(subIndex('pm25', 5000), 120); assert.equal(subIndex('no2', null), null);
});

test('volle Stunde von heute in Wiener Zeit, auch bei Zeitumstellung', () => {
  assert.equal(todayAt(0, new Date('2026-12-24T05:00:00Z')), '2026-12-23T23:00');
  assert.equal(todayAt(6, new Date('2026-07-01T12:00:00Z')), '2026-07-01T04:00');
  assert.equal(todayAt(0, new Date('2026-03-29T10:00:00Z')), '2026-03-28T23:00');
  assert.equal(todayAt(6, new Date('2026-03-29T10:00:00Z')), '2026-03-29T04:00');
  assert.equal(todayAt(0, new Date('2026-10-25T22:30:00Z')), '2026-10-24T22:00');
  assert.deepEqual(local('2026-12-24T23:30:00Z'), { date: '2026-12-25', hour: 0, time: '00:30' });
});
