// Wetter: UV-Index, Sonnenstand, Sätze zum Wetter. Der Satz sagt immer, wie das Wetter wird – nie nur „kein Regen“.
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.localStorage = { getItem: () => null, setItem(){}, removeItem(){} };
const { uvClear, sunShare, build, outlook, sky, uvBand, station, UV } = await import('../src/weather.js');

const DO = { id: 'dornbirn', name: 'Dornbirn', lat: 47.4125, lon: 9.7417, elev: 437 }, H = 3600e3;
/** Nachgestellte Vorhersage: rain(h) in mm, cloud(h) in Prozent, je Stunde ab Mitternacht */
function data(start, rain, cloud){
  const t = Array.from({ length: 61 }, (_, i) => start + i * H), at = t[0], mm = t.map((_, i) => rain(i)), tcc = t.map((_, i) => cloud(i)), z = t.map(() => 0);
  return { fc: { ref: at, at, t, '2t': t.map(() => 5), '2r': t.map(() => 80), '10u': z, '10v': z, '10fg': z, tp: mm, sf: z, tcc, ssrd: z },
    ens: { ref: at, at, t, tp_p10: mm.map(x => x * .5), tp_p50: mm, tp_p90: mm.map(x => x * 1.5) } };
}
const JAN = Date.parse('2026-12-23T23:00:00Z'), at8 = JAN + 8 * H + 60000;

test('UV-Index: übliche Werte für Dornbirn', () => {
  const noon = d => uvClear(Date.parse(d + 'T11:25:00Z'), DO.lat, DO.lon, DO.elev);
  assert.ok(noon('2026-06-21') > 7 && noon('2026-06-21') < 9, String(noon('2026-06-21')));
  assert.ok(noon('2026-12-21') > .3 && noon('2026-12-21') < 1.2, String(noon('2026-12-21')));
  assert.equal(uvClear(Date.parse('2026-06-21T23:00:00Z'), DO.lat, DO.lon, DO.elev), 0);
  assert.equal(uvBand(0).name, 'niedrig'); assert.equal(uvBand(3).name, 'mittel'); assert.equal(uvBand(11).name, 'extrem'); assert.equal(UV.length, 5);
});
test('Sonne durch Wolken: zwischen 0 und 1, nachts keine Angabe', () => {
  const t = Date.parse('2026-06-21T12:00:00Z');
  assert.equal(sunShare(t, DO.lat, DO.lon, 5000), 1); assert.ok(sunShare(t, DO.lat, DO.lon, 200) < .4); assert.equal(sunShare(Date.parse('2026-12-24T23:00:00Z'), DO.lat, DO.lon, 0), null); assert.equal(sunShare(t, DO.lat, DO.lon, null), null);
});
test('Satz zum Wetter: sonnig, bewölkt oder Regen mit Uhrzeit', () => {
  const say = (rain, cloud) => outlook(build(DO, data(JAN, rain, cloud), at8));
  assert.match(say(() => 0, () => 5), /onn|klar/i); assert.match(say(() => 0, () => 100), /bewölkt|bedeckt/i);
  const wet = say(h => h >= 13 && h <= 16 ? 2 : 0, () => 100); assert.match(wet, /Regen/); assert.match(wet, /1[2-7] (Uhr|bis)/);
  for(const [r, c] of [[() => 0, () => 5], [() => 0, () => 100], [h => h % 5 ? 0 : 1, h => h * 7 % 100], [() => 3, () => 100]]){
    const s = say(r, c); assert.ok(s.length > 15, s); assert.doesNotMatch(s, /^kein Regen\.?$/i); assert.doesNotMatch(s, /undefined|NaN|null/);
    s.split(/(?<=[.!?])\s+/).forEach(x => assert.ok(x.split(/\s+/).length <= 16, x));
  }
});
test('Stunden und Tage: 12 Stunden ab jetzt, heute zuerst, keine erfundenen Werte', () => {
  const w = build(DO, data(JAN, h => h === 10 ? 1.2 : 0, () => 50), at8);
  assert.ok(w.hours.length >= 12); assert.equal(w.days[0].date, '2026-12-24'); assert.ok(w.hours.some(h => h.rain >= 1)); assert.ok(w.now && w.now.temp === 5);
  const leer = build(DO, {}, at8); assert.equal(leer.now, null); assert.deepEqual(leer.hours, []); assert.ok(leer.uv && leer.uv.clear, 'UV-Index geht auch ohne Wetterdaten');
});
test('Wetterlage in Worten', () => {
  assert.equal(sky({ mm: 0, tcc: 5, day: true }).text, 'Sonnig'); assert.equal(sky({ mm: 0, tcc: 5, day: false }).text, 'Klar'); assert.equal(sky({ mm: 5, type: 'snow' }).text, 'Schneefall'); assert.equal(sky({ mm: .3 }).text, 'Leichter Regen');
});
test('Messstation: nur in der Nähe und auf ähnlicher Höhe', () => {
  assert.equal(station({ lat: 54, lon: 10, elev: 20 }), null); const s = station({ lat: 48.2082, lon: 16.3738, elev: 190 }); assert.ok(s && s.id && /Wien/i.test(s.name));
});
