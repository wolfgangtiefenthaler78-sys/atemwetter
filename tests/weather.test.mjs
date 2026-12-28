// Wetter: UV-Index, Sonnenstand, Sätze zum Wetter. Der Satz sagt immer, wie das Wetter wird – nie nur „kein Regen“.
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.localStorage = { getItem: () => null, setItem(){}, removeItem(){} };
const { rough, sun, uvClear, sunShare, build, outlook, brief, dayText, sky, uvBand, station, slope, beside, UV } = await import('../src/weather.js');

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
test('Tiefe Sonne: Bei dichten Wolken ist es auch kurz nach Sonnenaufgang und vor Sonnenuntergang nicht „sonnig“ oder „klar“', () => {
  const clear = t => { let g = 0; for(let m = 5; m < 60; m += 10){ const mu = sun(t - m * 60000, DO.lat, DO.lon).mu; if(mu > 0) g += 1098 * mu * Math.exp(-0.057 / mu) / 6; } return g; };
  const day = f => { const d = data(JAN, () => 0, () => 100); d.fc.ssrd = d.fc.t.map(t => { const g = clear(t); return g ? f(g) : 0; }); return d; };
  const grey = day(g => 6 + .38 * g);                    // so viel Licht kommt laut GeoSphere bei ganz bedecktem Himmel an (40 Orte, 27.12.2026): bei tiefer Sonne fast so viel, wie die Formel für klaren Himmel sagt
  for(let h = 0; h < 24; h++){ const w = build(DO, grey, JAN + h * H + 10 * 60000); assert.match(w.now.text, /^(Bewölkt|Bedeckt)$/, h + ' Uhr'); assert.doesNotMatch(outlook(w), /klar|onnen|sonnig/, h + ' Uhr'); }
  const thin = build(DO, day(g => .97 * g), JAN + 60000).hours.filter(h => h.day && h.date === '2026-12-24'); assert.ok(thin.length >= 8 && thin.every(h => h.tcc < 20), 'dünne hohe Wolken: auch am Rand des Tages sonnig');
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
test('Tage: vier Teile, Regen nur mit Teil des Tages, möglicher Regen heißt „möglich“', () => {
  const days = (rain, cloud, change) => { const d = data(JAN, rain, cloud); if(change) change(d); return build(DO, d, at8).days; }, say = (...a) => dayText(days(...a)[1]);       // [1]: morgen
  assert.deepEqual(days(() => 0, () => 5)[1].parts.map(x => x.name), ['Nacht', 'Vormittag', 'Nachmittag', 'Abend']);
  assert.equal(say(() => 0, () => 5), 'Meist sonnig und trocken. Um 5 Grad.'); assert.equal(say(() => 1, () => 100), 'Regen den ganzen Tag. Zusammen etwa 24 mm. Um 5 Grad.');
  assert.equal(say(h => h >= 24 + 12 && h < 24 + 18 ? 0 : h > 24 + 18 && h < 24 + 22 ? 1 : 0, () => 100), 'Regen am Abend. Zusammen etwa 3 mm. Sonst meist bewölkt. Um 5 Grad.');
  assert.equal(say(h => h > 24 + 6 && h <= 24 + 24 ? 1 : 0, () => 100).split('.')[0], 'Regen vom Vormittag bis zum Abend');
  const snow = days(() => 1, () => 100, d => { d.fc.sf = d.fc.tp; })[1]; assert.equal(snow.icon, 'snow'); assert.match(dayText(snow), /^Schnee den ganzen Tag\./);
  const m = days(h => h > 24 + 12 && h <= 24 + 18 ? 1 : 0, () => 100, d => { d.ens.tp_p10 = d.ens.tp_p50 = d.fc.t.map(() => 0); })[1];
  assert.ok(m.maybe && !m.sure && m.icon === 'cloud'); assert.equal(dayText(m), 'Meist bewölkt. Am Nachmittag ist etwas Regen möglich. Um 5 Grad.');
  assert.equal(days(h => h <= 6 ? 5 : 0, () => 100)[0].sure, false, 'heute zählt nur der Regen, der noch kommt');
  assert.equal(days(() => 2, () => 100, d => { delete d.ens; })[1].sure, true, 'ohne Wahrscheinlichkeiten gilt die Vorhersage');
  for(const r of [() => 0, h => h % 7 ? 0 : 1, h => h % 24 < 6 || h % 24 > 18 ? 2 : 0, () => 3]) for(const c of [() => 5, () => 40, h => h * 7 % 100]) for(const d of days(r, c)){
    const s = dayText(d); assert.doesNotMatch(s, /undefined|NaN|null|Infinity/); s.split(/(?<=[.!?])\s+/).forEach(x => assert.ok(x.split(/\s+/).length <= 16, x)); assert.ok(d.min <= d.max && d.parts.length);
  }
});
test('Startseite: ein kurzer Satz, möglicher Regen bleibt stehen', () => {
  const w = build(DO, data(JAN, h => h >= 13 && h <= 16 ? 2 : 0, () => 100), at8); assert.match(brief(w), /^Regen von 12 bis 16 Uhr\.$/);
  const d = data(JAN, () => 0, () => 5); d.ens.tp_p90 = d.fc.t.map((_, i) => i > 14 ? 1 : 0); assert.match(brief(build(DO, d, at8)), /onn.*möglich\.$/); assert.equal(brief(build(DO, {}, at8)), '');
  assert.equal(brief(build(DO, data(JAN, () => 1, () => 100), at8)), 'Regen die nächsten 12 Stunden.');
  const storm = data(JAN, () => 0, () => 100); storm.fc['10fg'] = storm.fc.t.map((_, i) => i === 15 ? 23 : 5); assert.match(brief(build(DO, storm, at8)), /bewölkt\. Stürmisch, Böen bis 83 km\/h\.$/); assert.doesNotMatch(brief(build(DO, storm, JAN + 16 * H)), /Stürmisch/, 'vorbei ist vorbei');
});
test('Luftaustausch jetzt: Messung vor Kurzfrist vor Vorhersage, Station nur in der Nähe', () => {
  const now = (o, p = DO) => { const d = data(JAN, () => 0, () => 100); return build(p, { ...d, ...o }, at8).air; }, st = (o, up) => ({ t: at8 - 5 * 60000, name: 'Dornbirn', elev: 407, km: 2.5, TL: 5, RF: 95, FF: 1, FFX: 3, RR: 0, up, ...o });
  const near = (ff, fx) => { const t = Array.from({ length: 13 }, (_, i) => JAN + 8 * H + i * H / 4), a = x => t.map(() => x); return { ref: t[0], at: t[0], t, rr: a(0), pt: a(255), t2m: a(4), ff: a(ff), fx: a(fx), rh2m: a(90) }; }, hill = TL => ({ name: 'Fraxern', elev: 807, TL });
  assert.deepEqual([now({}).level, now({}).live], ['leicht', false], 'nur Vorhersage'); assert.equal(build(DO, {}, at8).air, null, 'ohne Werte keine Angabe');
  let a = now({ st: st({ FF: 2, FFX: 8.4 }) }); assert.equal(a.level, 'keine', 'Böen bis 30 km/h'); assert.equal(a.live, true); assert.equal(a.gust, 8.4);
  a = now({ st: st({}, hill(7)) }); assert.equal(a.level, 'stark'); assert.deepEqual([a.low, a.high, a.at], [5, 7, 'Fraxern']); assert.equal(now({ st: st({}, hill(1)) }).level, 'keine', 'am Hang viel kälter');
  a = now({ now: near(3.4, 6), st: st({ km: 7.1, FF: .5 }, hill(4)) }); assert.equal(a.level, 'keine', 'Station zu weit weg: Es gilt der Wind am Ort'); assert.equal(a.wind, 3.4); assert.equal(a.low, 4);
  assert.equal(now({ now: near(1, 2), st: st({ t: at8 - 2 * H }, hill(9)) }).high, null, 'alte Messwerte zählen nicht');
  const GO = { name: 'Götzis', lat: 47.3333, lon: 9.6333, elev: 448 }, calm = { now: near(1.2, 3.5), st: { ...st({ km: 7.1, FF: .5 }, hill(3)), side: { name: 'Dornbirn', FFX: 8 } } };
  assert.equal(beside(GO).name, 'Dornbirn'); assert.equal(beside(DO), null, 'im Ort selbst wird gemessen'); a = now(calm, GO); assert.deepEqual([a.level, a.far.name, a.gust], ['keine', 'Dornbirn', 3.5]);
  a = now({ ...calm, st: { ...calm.st, up: hill(9) } }, GO); assert.equal(a.level, 'leicht', 'Böen nebenan senken nur um eine Stufe'); calm.st.side.FFX = 2; assert.equal(now(calm, GO).level, 'leicht'); assert.equal(now(calm, GO).far, null);
  const s = slope(DO); assert.ok(s.elev - DO.elev >= 250 && s.elev - DO.elev <= 1000 && s.km < 25, s.name); assert.equal(slope({ lat: 53.5, lon: 10, elev: 10 }), null);
});
test('Sturm oder Hitze: nur in den Stunden, die heute noch kommen, und nicht in der Nacht', () => {
  const see = (key, x, v, at = at8) => { const d = data(JAN, () => 0, () => 20); d.fc[key] = d.fc.t.map((_, i) => i === x ? v : key === '2t' ? 20 : 4); return rough(build(DO, d, at).hours, '2026-12-24'); };
  assert.equal(see('10fg', 15, 20), 'storm'); assert.equal(see('10fg', 15, 16), ''); assert.equal(see('2t', 15, 31), 'heat'); assert.equal(see('10fg', 23, 25), '', 'nachts'); assert.equal(see('10fg', 39, 25), '', 'erst morgen'); assert.equal(see('10fg', 10, 25, JAN + 14 * H), '', 'schon vorbei'); assert.equal(rough(undefined, '2026-12-24'), '');
});
test('Gefrierender Regen: Hinweis auf Glätte mit Uhrzeit, auch wenn der Regen nur möglich ist', () => {
  // icy: Stunden mit der Angabe „gefrierender Regen“ (Werte stehen am Ende der Stunde), wet: Stunden mit Regen
  const see = (icy, o = {}) => { const wet = o.wet || icy, d = data(JAN, i => wet.includes(i - 1) ? 1 : 0, () => 100); d.fc.pt = d.fc.t.map((_, i) => icy.includes(i - 1) ? 3 : wet.includes(i - 1) ? 1 : 0); d.fc['2t'] = d.fc.t.map(() => o.temp ?? .5);
    if(o.maybe) d.ens.tp_p10 = d.ens.tp_p50 = d.fc.t.map(() => 0); if(o.old) delete d.fc.pt; return build(DO, d, at8); }, today = '2026-12-24';
  let w = see([19, 20]); assert.equal(outlook(w, 24), 'Gefrierender Regen von 19 bis 21 Uhr. Zusammen etwa 2 mm. Sonst meist bewölkt, um 1 Grad. Vorsicht, ab 19 Uhr kann es glatt sein.'); assert.match(brief(w), /^Gefrierender Regen ab 19 Uhr\. Vorsicht, ab 19 Uhr kann es glatt sein\.$/);
  assert.match(dayText(w.days[0]), /^Gefrierender Regen am Abend\..* Vorsicht, es kann glatt sein\./); assert.equal(rough(w.hours, today), 'ice'); assert.equal(rough(see([22]).hours, today), '', 'in der Nacht'); assert.match(outlook(see([8])), /Vorsicht, es kann glatt sein\.$/, 'jetzt');
  w = see([19, 20], { maybe: true }); assert.match(brief(w), /möglich\. Vorsicht, ab 19 Uhr kann es glatt sein\.$/); assert.match(dayText(w.days[0]), /Am Abend ist etwas gefrierender Regen möglich\. Vorsicht, es kann glatt sein\./); assert.equal(rough(w.hours, today), 'ice');
  w = see([19], { wet: [14, 15, 16, 17, 18, 19, 20] }); assert.match(outlook(w, 24), /^Regen, teils gefrierend, von 14 bis 21 Uhr\. .*Vorsicht, ab 19 Uhr/); assert.match(dayText(w.days[0]), /^Regen am Nachmittag und am Abend\. .*Vorsicht, am Abend kann es glatt sein\./); assert.match(w.days[0].text, /, teils gefrierend$/);
  for(const x of [see([19, 20], { temp: 3 }), see([19, 20], { old: true })]){ assert.doesNotMatch(outlook(x, 24) + brief(x) + dayText(x.days[0]), /glatt|gefrier/, 'zu warm oder keine Angabe'); assert.equal(rough(x.hours, today), ''); }
  const t = Array.from({ length: 13 }, (_, i) => JAN + 8 * H + i * H / 4), a = x => t.map(() => x), near = build(DO, { ...data(JAN, () => 0, () => 100), now: { ref: t[0], at: t[0], t, rr: a(.2), pt: t.map((_, i) => i === 3 ? 3 : 1), t2m: a(0), ff: a(1), fx: a(2), rh2m: a(90) } }, at8);
  assert.equal(near.hours[0].type, 'ice', 'eine Viertelstunde genügt'); assert.equal(near.hours[1].type, 'rain');
});
test('Niederschlag nur möglich und der Hauptlauf trocken: Die Schneefallgrenze sagt, ob Regen oder Schnee fällt', () => {
  // DO liegt auf 437 m. Möglich ist etwas von 14 bis 17 Uhr, der Hauptlauf selbst bleibt trocken.
  const see = (lim, temp) => { const d = data(JAN, () => 0, () => 100); d.fc['2t'] = d.fc.t.map(() => temp); if(lim != null) d.fc.snowlmt = d.fc.t.map(() => lim); d.ens.tp_p90 = d.fc.t.map((_, i) => i >= 15 && i <= 17 ? .6 : 0); const w = build(DO, d, at8), h = w.hours.filter(x => x.prob === 10); assert.equal(h.length, 3); assert.equal(new Set(h.map(x => x.type)).size, 1); return [h[0].type, outlook(w), dayText(w.days[0])]; };
  let r = see(200, -3); assert.equal(r[0], 'snow'); assert.match(r[1], / Etwas Schnee ist ab 14 Uhr möglich\.$/); assert.match(r[2], /Am Nachmittag ist etwas Schnee möglich\./);
  r = see(430, 1); assert.equal(r[0], 'mix'); assert.match(r[1], / Etwas Regen oder Schnee ist ab 14 Uhr möglich\.$/); assert.match(r[2], /Am Nachmittag ist etwas Regen oder Schnee möglich\./);
  r = see(900, 4); assert.equal(r[0], 'rain'); assert.match(r[1], / Etwas Regen ist ab 14 Uhr möglich\.$/);
  r = see(900, -1); assert.equal(r[0], 'ice', 'oben warm, am Boden Frost'); assert.match(r[1], / Etwas Regen ist ab 14 Uhr möglich\. Vorsicht, ab 14 Uhr kann es glatt sein\.$/);
  const d = data(JAN, () => 0, () => 100); d.fc['2t'] = d.fc.t.map(() => -1); d.fc.snowlmt = d.fc.t.map(() => 900); d.ens.tp_p90 = d.fc.t.map((_, i) => i === 21 ? .2 : 0); assert.equal(dayText(build(DO, d, at8).days[0]), 'Meist bewölkt. Am Abend ist etwas gefrierender Regen möglich. Vorsicht, es kann glatt sein. Um −1 Grad.', 'eine Spur genügt, nie „trocken“ neben „glatt“');
  assert.equal(see(null, -3)[0], 'snow', 'ohne Angabe zählt der Frost'); assert.equal(see(null, 4)[0], 'rain');
});
test('Sicherer Regen erst später: Der Satz verschweigt nicht, dass es schon davor oder noch danach nass sein kann', () => {
  const see = (sure, maybe, n) => { const d = data(JAN, () => 0, () => 100); d.ens.tp_p50 = d.fc.t.map((_, i) => sure.includes(i - 1) ? 1 : 0); d.ens.tp_p90 = d.fc.t.map((_, i) => sure.includes(i - 1) ? 2 : maybe.includes(i - 1) ? .3 : 0); d.fc.snowlmt = d.fc.t.map(() => 1500); const w = build(DO, d, at8); return n ? outlook(w, n) : brief(w); };
  assert.equal(see([17, 18], [11, 12]), 'Regen von 17 bis 19 Uhr. Schon ab 11 Uhr ist etwas Regen möglich.'); assert.equal(see([17, 18], [8, 9]), 'Regen von 17 bis 19 Uhr. Schon jetzt ist etwas Regen möglich.');
  assert.equal(see([9, 10], [12, 14, 16]), 'Regen von 9 bis 11 Uhr. Auch danach ist etwas Regen möglich.'); assert.equal(see([17, 18], [16]), 'Regen von 17 bis 19 Uhr.', 'eine Stunde davor zählt nicht'); assert.equal(see([9, 10], [12]), 'Regen von 9 bis 11 Uhr.');
  assert.match(see([29, 30], [18, 19], 24), /^Regen morgen von 5 bis 7 Uhr\. Zusammen etwa 2 mm\. Schon heute ab 18 Uhr ist etwas Regen möglich\. Sonst meist bewölkt, um 5 Grad\.$/); assert.match(see([29, 30], [26, 27], 24), / Schon ab morgen 2 Uhr ist etwas Regen möglich\./);
});
test('Fallen die Wahrscheinlichkeiten von GeoSphere aus, warnt der Deutsche Wetterdienst vor möglichem Regen', () => {
  // Hauptlauf trocken bis auf 18 bis 19 Uhr, der Deutsche Wetterdienst hält Regen von 14 bis 16 Uhr für möglich
  const d = data(JAN, i => i === 19 ? 1 : 0, () => 100), f = g => Array.from({ length: 80 }, (_, i) => g(i)), far = { at: JAN, t0: JAN, temp: f(() => 5), mm: f(i => i === 14 || i === 15 ? .3 : 0), p: f(i => i === 14 || i === 15 ? 50 : 0), type: f(() => 0), tcc: f(() => 100), wind: f(() => 1), gust: f(() => 2), rad: f(() => 0) };
  const see = o => build(DO, { ...d, far, ...o }, at8), prob = w => w.hours.filter(h => h.hour >= 14 && h.hour < 19 && h.date === '2026-12-24').map(h => h.prob); let w = see({ ens: undefined });
  assert.deepEqual(prob(w), [10, 10, null, null, null]); assert.equal(brief(w), 'Regen von 18 bis 19 Uhr. Schon ab 14 Uhr ist etwas Regen möglich.', 'was der Hauptlauf sagt, gilt weiter als erwartet'); w = see({}); assert.deepEqual(prob(w), [0, 0, 0, 0, 90], 'sonst zählt nur GeoSphere'); assert.equal(brief(w), 'Regen von 18 bis 19 Uhr.');
  // Auch in den Stunden mit Radarbild: Es zieht vielleicht noch etwas auf. Nur für die laufende Stunde zählt allein das Radar.
  const t = Array.from({ length: 13 }, (_, i) => JAN + 8 * H + i * H / 4), a = x => t.map(() => x), now = { ref: t[0], at: t[0], t, rr: a(0), pt: a(255), t2m: a(5), ff: a(1), fx: a(2), rh2m: a(90) }, first = o => see({ now, far: { ...far, p: f(i => i > 7 && i < 11 ? 10 : 0), mm: f(() => 0) }, ...o }).hours.slice(0, 4).map(h => [h.prob, h.rain]);
  assert.deepEqual(first({ ens: undefined }), [[0, 0], [10, .1], [10, .1], [null, 0]]); assert.deepEqual(first({}), [[0, 0], [0, 0], [0, 0], [0, 0]]); assert.deepEqual(first({ ens: undefined, far: undefined }), [[0, 0], [0, 0], [0, 0], [null, 0]], 'fehlt beides, gelten Radar und Hauptlauf');
});
test('Tagessatz und Grafik sagen dasselbe: Kommt in einer Stunde Regen, steht es da, und nur mit der richtigen Tageszeit', () => {
  let z = 7; const rnd = () => (z = z * 16807 % 2147483647) / 2147483647, PART = { 'in der Nacht': 0, 'am Vormittag': 1, 'am Nachmittag': 2, 'am Abend': 3 };
  for(let n = 0; n < 300; n++){
    const much = rnd() * .5, d = data(JAN, () => rnd() < much ? rnd() * .6 : 0, () => 100); d.ens.tp_p50 = d.fc.tp.map(x => rnd() < .5 ? x : 0); d.ens.tp_p10 = d.fc.t.map(() => 0); const w = build(DO, d, at8);
    for(const x of w.days){
      const h = w.hours.filter(h => h.date === x.date), s = dayText(x); if(h.some(h => h.rain >= .1 && h.prob !== 10)) assert.match(s, /Regen/, s); else assert.doesNotMatch(s, /^Regen/, s); assert.doesNotMatch(s, /trocken.*glatt/, s);
      const said = (s.match(/[^.]*Regen[^.]*\./) || [''])[0].toLowerCase(); for(const k in PART) if(said.includes(k)) assert.ok(h.some(h => Math.floor(h.hour / 6) === PART[k] && h.rain >= .1), s + ' · ' + h.filter(h => h.rain >= .1).map(h => h.hour).join()); assert.doesNotMatch(s, /, (am|in der) \S+ ist etwas/, s);
    }
  }
});
test('Neue Reihe in der Vorhersage: Ein alter Stand am Gerät ohne sie verschiebt keine Stunden', async () => {
  const real = globalThis.fetch, clock = Date.now, at = Date.parse('2026-12-27T15:30:00Z'), T = (from, n) => Array.from({ length: n }, (_, i) => from + i * H), old = T(at - 16.5 * H, 60), key = DO.lat.toFixed(2) + ',' + DO.lon.toFixed(2);
  const names = ['2t', '2r', '10u', '10v', '10fg', 'tp', 'sf', 'tcc', 'ssrd'], save = JSON.stringify({ [key]: { used: 1, fc: Object.assign({ ref: old[0], at: at - 3 * H, t: old }, Object.fromEntries(names.map(k => [k, old.map(() => 0)]))) } });
  globalThis.localStorage.getItem = k => k === 'aw-wx2' ? save : null; Date.now = () => at;
  globalThis.fetch = async u => { u = new URL(String(u)); if(!/nwp-v2/.test(u.pathname)) return new Response('', { status: 503 }); const t = T(at - 3.5 * H, 60), par = u.searchParams.get('parameters').split(','); assert.ok(par.includes('pt'), 'Art des Niederschlags kommt in derselben Abfrage');
    return Response.json({ reference_time: new Date(t[0]).toISOString(), timestamps: t.map(x => new Date(x).toISOString()), features: [{ properties: { parameters: Object.fromEntries(par.map(k => [k, { data: t.map((x, i) => k === 'pt' ? (i === 9 ? 3 : 0) : k === 'tp' ? (i === 9 ? 1 : 0) : 0) }])) } }] }); };
  try {
    const W = await import('../src/weather.js?alter-stand'); await W.load(DO); const f = W.cached(DO).fc; assert.equal(f.t.length, 73); for(const k of names.concat('pt')) assert.equal(f[k].length, f.t.length, k);
    assert.equal(f.t[f.pt.indexOf(3)], at + 5.5 * H); assert.deepEqual(W.build(DO, W.cached(DO), at).hours.filter(W.icy).map(h => h.hour), [21]);
  } finally { globalThis.fetch = real; Date.now = clock; globalThis.localStorage.getItem = () => null; }
});
test('Station misst Niederschlag, das Radar nicht: Bei Frost ist es Schnee', () => {
  const t = Array.from({ length: 13 }, (_, i) => JAN + 8 * H + i * H / 4), a = x => t.map(() => x), dry = { ref: t[0], at: t[0], t, rr: a(0), pt: a(255), t2m: a(0), ff: a(1), fx: a(2), rh2m: a(90) };
  const text = (TL, o = {}) => build(DO, { ...data(JAN, () => 0, () => 100), now: { ...dry, ...o }, st: { t: at8 - 5 * 60000, name: 'Dornbirn', elev: 407, km: 2.5, TL, RF: 95, FF: 1, FFX: 3, RR: .1, RRM: 5 } }, at8).now.text;
  assert.equal(text(-4), 'Leichter Schneefall'); assert.equal(text(1), 'Schneeregen'); assert.equal(text(5), 'Leichter Regen'); assert.equal(text(-1, { rr: a(.2), pt: a(3) }), 'Gefrierender Regen', 'das Radar kennt die Art');
});
test('Wetterlage in Worten', () => {
  assert.equal(sky({ mm: 0, tcc: 5, day: true }).text, 'Sonnig'); assert.equal(sky({ mm: 0, tcc: 5, day: false }).text, 'Klar'); assert.equal(sky({ mm: 5, type: 'snow' }).text, 'Schneefall'); assert.equal(sky({ mm: .3 }).text, 'Leichter Regen');
});
test('Hohe Gipfel: Temperatur vom Deutschen Wetterdienst statt der zu warmen Kurzfrist, Messwerte gehen vor', () => {
  const t = Array.from({ length: 13 }, (_, i) => JAN + 8 * H + i * H / 4), a = x => t.map(() => x), now = { ref: t[0], at: t[0], t, rr: a(0), pt: a(255), t2m: a(-3), ff: a(1), fx: a(2), rh2m: a(90) }, f = x => Array(80).fill(x), cold = { at: JAN, t0: JAN, temp: f(-8), mm: f(0), p: f(0), type: f(0), tcc: f(100), wind: f(1), gust: f(2), rad: f(0) };
  const at = (elev, o, id = 'berg') => build({ ...DO, id, elev }, { ...data(JAN, () => 0, () => 100), now, far: cold, ...o }, at8), T = w => [w.now.temp, w.hours[0].temp, w.hours[5].temp];
  assert.deepEqual(T(at(2902)), [-8, -8, -8]); assert.equal(at(1500).now.temp, -3, 'weiter unten bleibt die Kurzfrist'); assert.equal(at(2902, {}, 'gps').now.temp, -3, 'am genauen Standort gelten die späteren Tage eines anderen Ortes'); assert.equal(at(2902, { far: undefined }).now.temp, -3, 'ohne Deutschen Wetterdienst bleibt die Kurzfrist');
  assert.equal(at(2902, { st: { t: at8 - 5 * 60000, name: 'Gipfel', elev: 2900, km: 1, TL: -9, RF: 95, FF: 1, FFX: 3, RR: 0 } }).now.temp, -9);
});
test('Schweigt eine Station im selben Abruf, zählen bei den anderen trotzdem die neuesten Messwerte', async () => {
  const real = globalThis.fetch, clock = Date.now, at = Date.parse('2026-12-28T20:15:00Z'); Date.now = () => at;
  const run = async (n, old) => {
    globalThis.fetch = async u => { u = new URL(String(u)); if(!/tawes/.test(u.pathname)) return new Response('', { status: 503 });
      const ids = u.searchParams.get('station_ids').split(','); assert.ok(ids.length > 1); return Response.json({ timestamps: ['2026-12-28T15:10+00:00', '2026-12-28T20:10+00:00'], features: ids.map((id, i) => ({ properties: { station: id, parameters: Object.fromEntries(u.searchParams.get('parameters').split(',').map(k => [k, { data: i === old ? [3, null] : [null, 7] }])) } })) }); };
    const W = await import('../src/weather.js?stumm' + n); await W.load(DO); return W.cached(DO).st;
  };
  try { const a = await run(1, 1); assert.equal(a.TL, 7); assert.equal(a.t, at - 5 * 60000); assert.equal(a.up.TL, null, 'alte Werte gelten nie als „jetzt“'); const b = await run(2, 0); assert.equal(b.TL, null); assert.equal(b.up.TL, 7); }
  finally { globalThis.fetch = real; Date.now = clock; }
});
test('Messstation: nur in der Nähe und auf ähnlicher Höhe', () => {
  assert.equal(station({ lat: 54, lon: 10, elev: 20 }), null); const s = station({ lat: 48.2082, lon: 16.3738, elev: 190 }); assert.ok(s && s.id && /Wien/i.test(s.name));
});
