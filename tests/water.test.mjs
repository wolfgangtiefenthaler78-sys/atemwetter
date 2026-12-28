// Eisbad: Gewässer in der Nähe (Edge Function water), Richtwerte für die Dauer, beste Zeit am Tag, Texte und Belege.
// Die Dateien water_* sind echte Antworten der Quellen vom 27.12.2026, gekürzt auf wenige Messstellen:
// water_ch.json Schweiz (eine Stelle seit Mai 2025 veraltet), water_v.html und water_see.html Land Vorarlberg, water_t.csv Tirol, water_more.json Österreich, Deutschland, Badeplätze, Schweiz mit Wassermenge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { around, austria, bathing, baths, bregenz, gauss, germany, km, lakeKm, lakeNow, lakeOn, lakeUrl, near, sources, stations, tirol, vorarlberg } from '../supabase/functions/water/water.js';
import * as I from '../src/ice.js';

const PLACES = JSON.parse(readFileSync('public/snapshot.json', 'utf8')).places, at = id => PLACES.find(p => p.id === id), H = 3600e3, NOW = Date.parse('2026-12-27T12:00:00Z');
const CH = JSON.parse(readFileSync('tests/fixtures/water_ch.json', 'utf8')), SEE = { time: [-3, 0, 3].map(h => new Date(NOW + h * H).toISOString()), variables: { T: { data: [6.46, 6.48, null] } } };
const read = f => readFileSync('tests/fixtures/' + f), V = read('water_v.html').toString(), SEEN = read('water_see.html').toString(), TIR = read('water_t.csv'), MORE = JSON.parse(read('water_more.json')), LATE = Date.parse('2026-12-27T13:20:00Z');

test('Messwerte: nur frische, nur in der Nähe, jedes Gewässer einmal, unmögliche Werte fallen weg', () => {
  const L = stations(CH); assert.equal(L.length, 8);
  const r = near(L, at('dornbirn'), NOW); assert.deepEqual(r.map(x => [x.w, x.s, x.t, x.km]), [['Rhein', 'Diepoldsau', 5.4, 8], ['Rheintaler Binnenkanal', 'St. Margrethen', 7.7, 8], ['Goldach', 'Goldach', 5.8, 22], ['Liechtensteiner Binnenkanal', 'Ruggell', 8.4, 25]]);
  assert.deepEqual(near(L, at('wien'), NOW), []); assert.deepEqual(near(L, at('dornbirn'), NOW + 4 * H), [], 'nach drei Stunden zu alt');
  const odd = structuredClone(CH); odd.results.bindings.forEach(b => { b.t.value = '99.9'; }); assert.deepEqual(stations(odd), []); assert.deepEqual(stations({}), []);
});
test('Vorarlberg: Temperatur, Wassermenge, Vergleich mit dem Schnitt; Stellen ohne Temperatur oder Lage fallen weg', () => {
  const L = vorarlberg(V); assert.deepEqual(L.map(x => x.id).sort(), ['200196', '200204', '200246', '200261', '200311']);
  const r = L.find(x => x.id === '200196'); assert.deepEqual([r.w, r.s, r.t, r.q, r.f, new Date(r.at).toISOString()], ['Rhein', 'Lustenau', 5.5, 76, 2, '2026-12-27T13:10:00.000Z'], 'die Tabelle rechnet immer in Winterzeit');
  assert.equal(L.find(x => x.id === '200311').f, 4, 'über dem Schnitt'); assert.equal(vorarlberg(V.replace('>MQ-HQ1<', '>HQ5-HQ10<')).find(x => x.id === '200311').f, 5, 'Hochwasser');
  const a = around(L, at('dornbirn'), LATE); assert.deepEqual(a.map(x => [x.w, x.s, x.km]), [['Dornbirnerach', 'Enz', 2], ['Rhein', 'Lustenau', 7], ['Bregenzerach', 'Mellau', 12], ['Rotach', 'Thal', 16]], 'jedes Gewässer einmal, mit der nächsten Stelle');
  assert.deepEqual(vorarlberg('<html>Wartung</html>'), []); assert.deepEqual(around(L, at('dornbirn'), LATE + 4 * H), []);
});
test('Götzis: Die Bregenzerach steht in der Liste, Entwässerungskanäle kommen nach den Flüssen', () => {
  const at0 = LATE - 6e5, S = [['Rhein', 47.35, 9.65, 60], ['Frutz', 47.29, 9.65, 1], ['Ill', 47.26, 9.58, 17], ['Rheintaler Binnenkanal', 47.45, 9.63, 9], ['Dornbirnerach', 47.41, 9.72, 1.6], ['Rheintalbinnenkanal', 47.43, 9.66, 1], ['Liechtensteiner Binnenkanal', 47.24, 9.53, 2.7], ['Bregenzerach', 47.48, 9.77, 48], ['Sitter', 47.33, 9.41, 2], ['Lauterachbach', 47.49, 9.7, 0.1], ['Goldach', 47.48, 9.46, 0.9], ['Leiblach', 47.54, 9.73, 4]].map(([w, lat, lon, q], i) => ({ by: 'v', id: String(i), w, s: 'Ort', lat, lon, t: 5, q, at: at0 }));
  const w = around(S, at('goetzis'), LATE).map(x => x.w); assert.equal(w.length, 10); assert.ok(w.indexOf('Bregenzerach') > 0 && w.indexOf('Bregenzerach') < 6, w.join()); assert.ok(w.findIndex(x => /kanal/i.test(x)) > w.indexOf('Bregenzerach'), w.join());
});
test('Bodensee gemessen: Fällt der obere Fühler aus der Reihe, gilt der untere; der gemessene Wert geht vor dem berechneten', () => {
  const [b] = bregenz(SEEN); assert.deepEqual([b.t, b.d, new Date(b.at).toISOString()], [6.8, 2.5, '2026-12-27T13:20:00.000Z'], 'oben 12°, unten 6,8°');
  assert.deepEqual((({ t, d }) => ({ t, d }))(bregenz(SEEN.replace('>12 °C<', '>6,9 °C<'))[0]), { t: 6.9, d: 0.5 }); assert.deepEqual(bregenz(''), []); assert.deepEqual(bregenz(SEEN.replace('>6,8 °C<', '>- °C<')), []);
  const calc = { by: 'calc', w: 'Bodensee', km: 10, t: 6.5, at: LATE, d: 1 }, L = [...vorarlberg(V), b], r = around(L, at('dornbirn'), LATE, calc);
  assert.deepEqual([r[0].w, r[0].by, r[0].t, r[0].s], ['Bodensee', 'v', 6.8, 'Bregenz']); assert.equal(r.filter(x => x.w === 'Bodensee').length, 1); assert.equal(around(vorarlberg(V), at('dornbirn'), LATE, calc)[0].by, 'calc'); assert.deepEqual(around([], at('konstanz'), LATE, calc).map(x => x.by), ['calc']);
});
test('Tirol, Österreich, Deutschland und Schweiz: Lage, Einheiten, gestörte Fühler, Wassermenge aus einer zweiten Quelle', () => {
  const T = tirol(new TextDecoder('windows-1252').decode(TIR)), A = austria(MORE.at); assert.deepEqual(T.map(x => [x.w, x.s, x.t]), [['Inn', 'Innsbruck', 3.9], ['Sill', 'Innsbruck Reichenau', 3.2], ['Inn', 'Kufstein', 5.2]], 'je Stelle der letzte Wert');
  T.forEach(x => { const y = MORE.at.features.find(f => String(f.properties.hzbnr) === x.id); if(y) assert.ok(km(x.lat, x.lon, y.geometry.coordinates[1], y.geometry.coordinates[0]) < 0.3, 'Lage auf 300 m genau'); });
  assert.deepEqual(gauss(150000, 0).map(x => Math.round(x * 100) / 100), [45.14, 10.33], 'Mittelstreifen 10° 20′ bei 5.000 km Hochwert');
  const r = around([...T, ...A], at('innsbruck'), LATE)[0]; assert.deepEqual([r.w, r.t, r.q, r.f], ['Inn', 3.9, 37.3, 2]);
  assert.deepEqual(A.map(x => [x.w, x.q, x.f]), [['Rhein', 72.5, 2], ['Inn', 37.3, 2], ['Sill', 8.08, 2], ['Donau', 1890, 3]], 'Pegel in Zentimetern und der See zählen nicht als Wassermenge');
  const G = germany(MORE.de); assert.deepEqual(G.map(x => [x.w, x.s, x.t, x.q, x.f]), [['Rhein', 'Köln', 6.3, 1500, 3], ['Donau', 'Passau', 6.7, undefined, 3]], 'genau 0,0° in Hofkirchen ist ein gestörter Fühler'); assert.deepEqual(germany({}), []);
  const S = stations(MORE.ch); assert.equal(S.find(x => x.w === 'Rietholzbach').q, 0.258, 'der Rietholzbach wird in Litern gemeldet'); assert.equal(S.find(x => x.w === 'Rhein').q, 76.8); assert.ok(S.every(x => x.f === undefined), 'Stufe 1 heißt keine Gefahr');
  const flood = structuredClone(MORE.ch); flood.results.bindings.forEach(b => { b.d.value = '3'; }); assert.ok(stations(flood).every(x => x.f === 5));
});
test('Badeplätze: Alter Rhein in der Nähe, Wasserqualität in Worten, Temperatur nur, wenn sie frisch ist', () => {
  const L = bathing(MORE.bath), d = baths(L, at('dornbirn'), LATE); assert.deepEqual(d.map(x => [x.w, x.s, x.km, x.a, x.y]), [['Alter Rhein', 'Lustenau', 6, 'A', 2025], ['Riedsee', 'Lauterach', 7, 'A', 2025], ['Bruggerloch', 'Höchst', 8, 'A', 2025]]);
  assert.ok(d.every(x => !('t' in x)), 'im Dezember misst hier niemand'); const s = baths(L, at('dornbirn'), Date.parse('2026-08-30T10:00:00Z'))[0]; assert.equal(s.t, 24.7); assert.equal(new Date(s.at).toISOString().slice(0, 10), '2026-08-24');
  assert.equal(baths(L, at('innsbruck'), LATE)[0].s, 'Lans', '„Nord“ ist kein Ort'); assert.deepEqual(baths(L, at('hamburg'), LATE), []);
});
test('Nur Quellen, die für den Ort etwas liefern können', () => {
  const s = (id, t = NOW) => Object.entries(sources(at(id), t)).filter(x => x[1]).map(x => x[0]).join(' ');
  assert.equal(s('dornbirn'), 'ch v see bath lake'); assert.equal(s('dornbirn', Date.parse('2026-06-15T12:00:00Z')), 'ch v see bath', 'im Sommer keine Rechnung'); assert.equal(s('innsbruck'), 't at bath'); assert.equal(s('wien'), 'at bath'); assert.equal(s('hamburg'), 'de'); assert.equal(s('zuerich'), 'ch'); assert.equal(s('konstanz'), 'ch lake');
});
test('Bodensee: berechnet, nur in der Nähe und nur von Oktober bis Februar', () => {
  assert.equal(lakeKm(at('bregenz')) <= 2, true); assert.ok(lakeOn(at('dornbirn'), NOW)); assert.ok(!lakeOn(at('wien'), NOW)); assert.ok(!lakeOn(at('dornbirn'), Date.parse('2026-04-15T12:00:00Z')), 'im Frühling liegt die Rechnung 2 bis 4° daneben');
  assert.deepEqual(lakeNow(SEE, NOW), { t: 6.5, at: NOW }); assert.equal(lakeNow(SEE, NOW + 9 * H), null); assert.match(lakeUrl(NOW), /\/202612270800\/202612291200\/1\?/);
});
test('Edge Function: ein Ort je Anfrage, Störung bei einer Quelle schadet nicht, Apps bis 2.0.28 bekommen weiter ihre Felder', async () => {
  let handler, asked = [], down = new Set(), hang = 0; const real = globalThis.fetch, now = Date.now, count = h => asked.filter(x => x.includes(h)).length;
  Date.now = () => LATE; globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'k' })[k] }, serve: f => { handler = f; } };
  const FROM = { 'db.test': () => Response.json(PLACES), 'lindas.admin.ch': () => Response.json(MORE.ch), 'vowis.vorarlberg.at': u => new Response(/bodensee/.test(u) ? SEEN : V), 'hydro.tirol.gv.at': () => new Response(TIR), 'gis.lfrz.gv.at': () => Response.json(MORE.at), 'www.pegelonline.wsv.de': () => Response.json(MORE.de), 'www.ages.at': () => Response.json(MORE.bath), 'alplakes-api.eawag.ch': () => Response.json(SEE) };
  globalThis.fetch = async u => { u = String(u); const h = new URL(u).host; asked.push(h); if(down.has(h)) return new Response('', { status: 503 }); if(/eawag/.test(h) && hang-- > 0) return new Promise(() => {}); return FROM[h](u); };
  const load = () => { asked = []; return import('../supabase/functions/water/index.ts?neu=' + Math.random()); }, call = (q, o) => handler(new Request('https://x.test/water' + q, o)), get = async id => (await call('?ort=' + id)).json();
  try {
    await load(); const r = await call('?ort=dornbirn'), b = await r.json(); assert.equal(r.status, 200); assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*'); assert.ok(!('late' in b)); assert.equal(asked.length, 6);
    assert.deepEqual(b.near.map(x => x.w), ['Bodensee', 'Dornbirnerach', 'Rhein', 'Bregenzerach', 'Rotach']); assert.equal(b.near[0].t, 6.8); assert.equal(b.bath[0].w, 'Alter Rhein');
    assert.deepEqual(b.lake, { w: 'Bodensee', km: 10, t: 6.5, at: LATE - 80 * 6e4 }); assert.deepEqual(b.rows, [{ w: 'Rhein', s: 'Diepoldsau', t: 5.5, at: b.rows[0].at, km: 8 }], 'so lesen es Apps bis 2.0.28');
    await call('?ort=goetzis'); assert.equal(asked.length, 6, 'aus dem Arbeitsspeicher');
    const w = await get('wien'); assert.deepEqual(w.near, []); assert.deepEqual(w.bath.map(x => x.w), ['Alte Donau']); assert.deepEqual([w.rows, w.lake], [[], null]); assert.equal((await get('innsbruck')).near[0].q, 37.3); assert.equal((await get('koeln')).near[0].t, 6.3);
    for(const q of ['', '?ort=gibtsnicht', '?ort=../geheim']) assert.equal((await call(q)).status, 404); assert.equal((await call('?ort=dornbirn', { method: 'POST' })).status, 405); assert.equal((await call('', { method: 'OPTIONS' })).status, 204);
    await load(); await call('?ort=zuerich'); assert.deepEqual(asked, ['db.test', 'lindas.admin.ch'], 'keine unnötige Abfrage');
    down.add('vowis.vorarlberg.at'); await load(); let d = await get('dornbirn'); assert.deepEqual([d.near[0].by, d.near[0].t, d.near[1].w, d.late], ['calc', 6.5, 'Rhein', true], 'der berechnete Wert springt ein');
    down = new Set(['www.ages.at', 'gis.lfrz.gv.at']); await load(); d = await get('innsbruck'); assert.ok(!('late' in d) && d.near.some(x => x.t === 3.9), 'Badeplätze und Einstufung sind nur Zugabe');
    down = new Set(Object.keys(FROM).slice(1)); await load(); assert.equal((await call('?ort=dornbirn')).status, 502, 'ehrlich: nicht erreichbar');
    down.clear(); hang = 1; await load(); d = await get('konstanz'); assert.equal(d.near[0].t, 6.5, 'der zweite Versuch springt ein'); assert.equal(count('eawag'), 2);
    FROM['vowis.vorarlberg.at'] = () => new Response('<html>Wartung</html>'); await load(); d = await get('dornbirn'); assert.equal(d.late, true, 'geänderte Seite ohne Werte gilt als Störung');
  } finally { globalThis.fetch = real; Date.now = now; delete globalThis.Deno; }
});
test('Dauer: je kälter, desto kürzer; Neue nie länger als Geübte; jede Höchstdauer lässt sich einstellen', () => {
  for(const l of ['neu', 'oft']){ let was = 0; for(let t = 0; t <= 20; t++){ const m = I.limit(t, l); assert.ok(m >= was && I.STEPS.includes(m)); assert.ok(I.limit(t, 'neu') < I.limit(t, 'oft')); was = m; } }
  assert.deepEqual([3, 7, 12, 16].map(t => I.limit(t, 'neu')), [30, 60, 120, 180]); assert.deepEqual([30, 60, 90, 120].map(I.long), ['30 Sekunden', '1 Minute', '1:30 Minuten', '2 Minuten']);
  assert.equal(I.stage(-5, 60)[0], 'Gleich geht es los'); assert.equal(I.stage(10, 60)[0], 'Kälteschock'); assert.equal(I.stage(30, 30)[0], 'Geh jetzt heraus'); assert.match(I.stage(200, 300)[0], /steif/);
});
test('Beste Zeit: bei Tageslicht, wenig Wind; bei Sturm raten wir ab', () => {
  const day = (f, n = 24, from = 6) => Array.from({ length: n }, (_, i) => { const hour = (from + i) % 24, x = { date: from + i < 24 ? '2026-12-27' : '2026-12-28', hour, day: hour >= 8 && hour < 17, temp: 4, wind: 1, gust: 3, rain: 0, prob: 0 }; return Object.assign(x, f && f(hour)); });
  let r = I.fit(day(h => ({ temp: h < 12 ? -2 : 6 }))); assert.equal(r.level, 'gut'); assert.equal(r.title, 'Heute passt das Wetter'); assert.ok(r.from >= 12 && r.to <= 16, 'endet vor Sonnenuntergang: ' + r.text); assert.match(r.text, /^Am besten 12 bis 16 Uhr\. Die Luft hat dann rund 6°\. Es ist trocken und fast windstill\.$/);
  r = I.fit(day(null, 24, 18)); assert.equal(r.title, 'Morgen passt das Wetter'); assert.ok(r.tomorrow);
  r = I.fit(day(() => ({ wind: 14, gust: 22 }))); assert.equal(r.title, 'Heute besser nicht'); assert.match(r.text, /^Es ist stürmisch\. Bleib dem offenen Wasser fern\./);
  r = I.fit(day(() => ({ wind: 7, gust: 13 }))); assert.equal(r.title, 'Heute nur kurz'); assert.match(r.text, /windig\. Im Wind fühlt es sich an wie −1°\.$/);
  // Nieselt es vielleicht, heißt es „wahrscheinlich trocken“; Schnee heißt Schnee; bei gefrierendem Regen raten wir ab
  const wet = (rain, prob, type, when = () => true) => I.fit(day(h => when(h) ? { rain, prob, type } : {})); assert.match(wet(.3, 10, 'rain').text, /Es ist wahrscheinlich trocken und fast windstill\./); assert.ok(wet(.3, 10, 'rain', h => h < 11).from >= 11, 'sicher trocken geht vor');
  assert.match(wet(.3, 90, 'rain').text, /Es ist nass und/); assert.match(wet(.3, 90, 'snow').text, /Es schneit und ist fast windstill\./); r = wet(.3, 10, 'ice'); assert.equal(r.title, 'Heute besser nicht'); assert.match(r.text, /^Der Regen kann gefrieren, dann sind die Wege glatt\. Bleib dem offenen Wasser fern\./);
  r = wet(.3, 90, 'ice', h => h < 10); assert.equal(r.level, 'gut'); assert.match(r.text, /Es ist trocken und fast windstill\. Vorsicht, es kann glatt sein\.$/); assert.doesNotMatch(wet(.3, 90, 'ice', h => h > 18).text, /glatt/, 'erst am Abend');
  r = I.fit(day(), true); assert.equal(r.level, 'kurz'); assert.match(r.text, /Die Luft ist heute belastet/); assert.equal(I.fit([]), null); assert.equal(I.fit(day(() => ({ day: false }))), null);
  assert.ok(Math.abs(I.felt(-10, 30 / 3.6) + 19.5) < 0.3, 'Tabelle der Wetterdienste: −10° bei 30 km/h fühlen sich an wie −20°'); assert.equal(I.felt(15, 10), 15);
  for(const s of [I.fit(day()).text, r.text]) s.split(/(?<=[.!?])\s+/).forEach(x => assert.ok(x.split(' ').length <= 16, x));
});
test('Belege: jede Aussage nennt Studienart und Quelle, auch was nicht belegt ist', () => {
  for(const [h, brief, t, kind, ...s] of [...I.BODY, ...I.DOSE, ...I.USE]){ assert.ok(h && t && kind && s.length, h); assert.ok(brief && brief.length <= 50 && !brief.endsWith('.'), 'kurz genug für eine Zeile: ' + brief); s.forEach(x => assert.match(x[1], /^10\.\d{4,}\/\S+$/, h)); }
  [...I.HABIT_SRC, ...I.WARM_SRC, ...I.SAFE_SRC, ...I.HABIT_FACTS.flatMap(f => f.slice(4))].forEach(x => assert.ok(/^10\.\d{4,}\//.test(x[1]) || /^\d{7,8}$/.test(x[2]), x[0]));
  assert.match(I.HABIT.join(' '), /Füßen.*Unterschenkel.*Bauch/); assert.match(I.WARM.join(' '), /nicht gleich Auto/);
  assert.equal(I.USE.filter(x => /^Nicht (belegt|untersucht)$/.test(x[1])).length, 4); assert.doesNotMatch(JSON.stringify([I.BODY, I.DOSE, I.USE, I.HABIT, I.WARM]), /heilt|garantiert|gesund machen|stärkt das Immun/i);
});
