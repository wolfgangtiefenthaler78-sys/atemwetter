// Eisbad: Wassertemperaturen (Edge Function water), Richtwerte für die Dauer, beste Zeit am Tag, Texte und Belege.
// water_ch.json ist eine echte Antwort des Schweizer Bundes vom 27.12.2026, gekürzt auf acht Messstellen (eine davon seit Mai 2025 veraltet).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lakeKm, lakeNow, lakeOn, lakeUrl, near, stations, swiss } from '../supabase/functions/water/water.js';
import * as I from '../src/ice.js';

const PLACES = JSON.parse(readFileSync('public/snapshot.json', 'utf8')).places, at = id => PLACES.find(p => p.id === id), H = 3600e3, NOW = Date.parse('2026-12-27T12:00:00Z');
const CH = JSON.parse(readFileSync('tests/fixtures/water_ch.json', 'utf8')), SEE = { time: [-3, 0, 3].map(h => new Date(NOW + h * H).toISOString()), variables: { T: { data: [6.46, 6.48, null] } } };

test('Messwerte: nur frische, nur in der Nähe, jedes Gewässer einmal, unmögliche Werte fallen weg', () => {
  const L = stations(CH); assert.equal(L.length, 8);
  const r = near(L, at('dornbirn'), NOW); assert.deepEqual(r.map(x => [x.w, x.s, x.t, x.km]), [['Rhein', 'Diepoldsau', 5.4, 8], ['Rheintaler Binnenkanal', 'St. Margrethen', 7.7, 8], ['Goldach', 'Goldach', 5.8, 22], ['Liechtensteiner Binnenkanal', 'Ruggell', 8.4, 25]]);
  assert.deepEqual(near(L, at('wien'), NOW), []); assert.deepEqual(near(L, at('dornbirn'), NOW + 4 * H), [], 'nach drei Stunden zu alt');
  const odd = structuredClone(CH); odd.results.bindings.forEach(b => { b.t.value = '99.9'; }); assert.deepEqual(stations(odd), []); assert.deepEqual(stations({}), []);
  assert.ok(swiss(at('dornbirn')) && !swiss(at('wien')));
});
test('Bodensee: berechnet, nur in der Nähe und nur von Oktober bis Februar', () => {
  assert.equal(lakeKm(at('bregenz')) <= 2, true); assert.ok(lakeOn(at('dornbirn'), NOW)); assert.ok(!lakeOn(at('wien'), NOW)); assert.ok(!lakeOn(at('dornbirn'), Date.parse('2026-04-15T12:00:00Z')), 'im Frühling liegt die Rechnung 2 bis 4° daneben');
  assert.deepEqual(lakeNow(SEE, NOW), { t: 6.5, at: NOW }); assert.equal(lakeNow(SEE, NOW + 9 * H), null); assert.match(lakeUrl(NOW), /\/202612270800\/202612291200\/1\?/);
});
test('Edge Function: ein Ort je Anfrage, zwei Quellen, Störung bei einer schadet nicht, zweiter Versuch bei langsamer Antwort', async () => {
  let handler, asked = [], down = new Set(), hang = 0; const real = globalThis.fetch, now = Date.now;
  Date.now = () => NOW; globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'k' })[k] }, serve: f => { handler = f; } };
  globalThis.fetch = async u => { u = String(u); const h = new URL(u).host; asked.push(h); if(h === 'db.test') return Response.json(PLACES); if(down.has(h)) return new Response('', { status: 503 }); if(/eawag/.test(h) && hang-- > 0) return new Promise(() => {}); return Response.json(/lindas/.test(h) ? CH : SEE); };
  const load = () => { asked = []; return import('../supabase/functions/water/index.ts?neu=' + Math.random()); }, call = (q, o) => handler(new Request('https://x.test/water' + q, o));
  try {
    await load(); const r = await call('?ort=dornbirn'), b = await r.json(); assert.equal(r.status, 200); assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*'); assert.equal(b.rows.length, 4); assert.deepEqual(b.lake, { w: 'Bodensee', km: 10, t: 6.5, at: NOW }); assert.ok(!('late' in b)); assert.equal(asked.length, 3);
    await call('?ort=goetzis'); assert.equal(asked.length, 3, 'aus dem Arbeitsspeicher'); assert.deepEqual(await (await call('?ort=wien')).json(), { rows: [], lake: null });
    for(const q of ['', '?ort=gibtsnicht', '?ort=../geheim']) assert.equal((await call(q)).status, 404); assert.equal((await call('?ort=dornbirn', { method: 'POST' })).status, 405); assert.equal((await call('', { method: 'OPTIONS' })).status, 204);
    await load(); assert.deepEqual(await (await call('?ort=wien')).json(), { rows: [], lake: null }); assert.deepEqual(asked, ['db.test'], 'weit weg: keine unnötige Abfrage');
    down.add('alplakes-api.eawag.ch'); await load(); let d = await (await call('?ort=dornbirn')).json(); assert.equal(d.lake, null); assert.equal(d.rows.length, 4); assert.equal(d.late, true);
    down = new Set(['lindas.admin.ch']); await load(); d = await (await call('?ort=dornbirn')).json(); assert.equal(d.lake.t, 6.5); assert.deepEqual(d.rows, []); assert.equal(d.late, true);
    down.add('alplakes-api.eawag.ch'); await load(); assert.equal((await call('?ort=dornbirn')).status, 502, 'ehrlich: nicht erreichbar');
    down.clear(); hang = 1; await load(); d = await (await call('?ort=dornbirn')).json(); assert.equal(d.lake.t, 6.5, 'der zweite Versuch springt ein'); assert.equal(asked.filter(h => /eawag/.test(h)).length, 2);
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
  r = I.fit(day(), true); assert.equal(r.level, 'kurz'); assert.match(r.text, /Die Luft ist heute belastet/); assert.equal(I.fit([]), null); assert.equal(I.fit(day(() => ({ day: false }))), null);
  assert.ok(Math.abs(I.felt(-10, 30 / 3.6) + 19.5) < 0.3, 'Tabelle der Wetterdienste: −10° bei 30 km/h fühlen sich an wie −20°'); assert.equal(I.felt(15, 10), 15);
  for(const s of [I.fit(day()).text, r.text]) s.split(/(?<=[.!?])\s+/).forEach(x => assert.ok(x.split(' ').length <= 16, x));
});
test('Belege: jede Aussage nennt Studienart und Quelle, auch was nicht belegt ist', () => {
  for(const [h, t, kind, ...s] of [...I.BODY, ...I.DOSE, ...I.USE]){ assert.ok(h && t && kind && s.length, h); s.forEach(x => assert.match(x[1], /^10\.\d{4,}\/\S+$/, h)); }
  [...I.HABIT_SRC, ...I.WARM_SRC, ...I.SAFE_SRC].forEach(x => assert.ok(/^10\.\d{4,}\//.test(x[1]) || /^\d{7,8}$/.test(x[2]), x[0]));
  assert.equal(I.USE.filter(x => /nicht belegt|nicht untersucht/.test(x[0])).length, 4); assert.doesNotMatch(JSON.stringify([I.BODY, I.DOSE, I.USE, I.HABIT, I.WARM]), /heilt|garantiert|gesund machen|stärkt das Immun/i);
});
