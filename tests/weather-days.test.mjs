// Vorhersage für die späteren Tage: Datei des Deutschen Wetterdienstes lesen, Punkte mischen, Antwort der Edge Function, Übergang von GeoSphere.
// mosmix_*.kmz sind echte Dateien vom 26.12.2026 (Bregenz und Feldkirch), gekürzt auf die Werte, die wir brauchen. Quelle: Deutscher Wetterdienst, CC BY 4.0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { blend, cost, morning, pick, read } from '../supabase/functions/weather-days/mosmix.js';
import { STATIONS } from '../supabase/functions/weather-days/stations.js';
globalThis.localStorage = { getItem: () => null, setItem(){}, removeItem(){} };
const { build, dayText, outlook } = await import('../src/weather.js');

const kmz = id => readFileSync('tests/fixtures/mosmix_' + id + '.kmz'), H = 3600e3, PLACES = JSON.parse(readFileSync('public/snapshot.json', 'utf8')).places, DO = PLACES.find(p => p.id === 'dornbirn');
const A = await read(kmz(11101)), B = await read(kmz(11105)), far = blend(DO, [[A, 0.6, 424], [B, 0.4, 438]]);

test('Datei lesen: Zeiten und Werte stimmen, Unbrauchbares fällt auf', async () => {
  assert.equal(new Date(A.at).toISOString(), '2026-12-26T21:00:00.000Z'); assert.equal(new Date(A.t0).toISOString(), '2026-12-26T22:00:00.000Z'); assert.equal(A.n, 247);
  assert.equal(A.TTT[0], 278.05); assert.equal(A.R602[0], null, 'fehlende Werte bleiben leer'); assert.deepEqual(A.RR1c.slice(9, 12), [0.7, 0.7, 0.5]);
  await assert.rejects(read(Buffer.from('<html>Störung</html>'.repeat(9))));
});
test('Passende Punkte: Dornbirn aus Bregenz und Feldkirch, sonst die nächsten auf ähnlicher Höhe', () => {
  assert.deepEqual(pick(DO).map(x => x.slice(0, 2)), [['11101', 0.6], ['11105', 0.4]]);
  assert.equal(pick(PLACES.find(p => p.id === 'bregenz'))[0][0], '11101');
  for(const p of PLACES){ const l = pick(p); assert.ok(l.length >= 1 && l.length <= 3 && Math.abs(l.reduce((s, x) => s + x[1], 0) - 1) < 1e-9, p.id); assert.ok(p.id === 'dornbirn' || cost(p, STATIONS.find(s => s[0] === l[0][0])) < (p.kind === 'ort' ? 30 : 70), p.id + ' zu weit weg'); }      // am Berg zählt der Höhenunterschied mit: 1 km je 20 m
});
test('Mischen: gewichtet, Höhe berücksichtigt, Regen als „trocken“, „möglich“ oder „erwartet“', () => {
  assert.equal(far.temp.length, 246); for(const k in far) if(Array.isArray(far[k])) assert.ok(far[k].length === 246 && far[k].every(x => typeof x === 'number' && isFinite(x)), k);
  const i = 100, t = (d, h) => d.TTT[i] - 273.15 - (DO.elev - h) * 0.006; assert.ok(Math.abs(far.temp[i] - (0.6 * t(A, 424) + 0.4 * t(B, 438))) < 0.051);
  assert.ok(Math.abs(blend({ ...DO, elev: 1437 }, [[A, 1, 424]]).temp[i] - (A.TTT[i] - 273.15 - 6.078)) < 0.051, '1000 m höher ist es rund 6 Grad kälter');
  assert.deepEqual([...new Set(far.p)].sort((a, b) => a - b).filter(x => ![0, 10, 50, 90].includes(x)), []); far.p.forEach((p, k) => assert.equal(p > 0, far.mm[k] > 0, 'Menge nur bei Regen'));
  assert.equal(far.p[8], 50, 'Vormittag des 27.12.: 80 % für sechs Stunden'); assert.equal(far.p[60], 0);
});
test('Edge Function: ein Ort je Anfrage, nur bekannte Orte, Störung bei einem Punkt schadet nicht', async () => {
  let handler, asked = []; const down = new Set(), real = globalThis.fetch;
  globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'k' })[k] }, serve: f => { handler = f; } };
  globalThis.fetch = async u => { u = String(u); asked.push(u); if(u.startsWith('https://db.test')) return Response.json(PLACES); const id = u.match(/single_stations\/(\w+)\//)[1]; return down.has(id) ? new Response('', { status: 503 }) : new Response(kmz(id)); };
  const load = () => import('../supabase/functions/weather-days/index.ts?neu=' + Math.random()), call = (q, o) => handler(new Request('https://x.test/weather-days' + q, o));
  try {
    await load(); const r = await call('?ort=dornbirn'); assert.equal(r.status, 200); assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*'); assert.deepEqual(await r.json(), far); assert.equal(asked.length, 3);
    await call('?ort=dornbirn'); assert.equal(asked.length, 3, 'eine halbe Stunde aus dem Arbeitsspeicher');
    for(const q of ['', '?ort=gibtsnicht', '?ort=../geheim']) assert.equal((await call(q)).status, 404); assert.equal((await call('?ort=dornbirn', { method: 'POST' })).status, 405); assert.equal((await call('', { method: 'OPTIONS' })).status, 204);
    down.add('11105'); await load(); const one = await call('?ort=dornbirn'); assert.equal(one.status, 200); assert.deepEqual((await one.json()).mm, blend(DO, [[A, 0.6, 424]]).mm);
    down.add('11101'); await load(); assert.equal((await call('?ort=dornbirn')).status, 502, 'ehrlich: nicht erreichbar');
  } finally { globalThis.fetch = real; delete globalThis.Deno; }
});
test('Ersatz für GeoSphere: Luftaustausch am Morgen aus den Dateien des Deutschen Wetterdienstes', async () => {
  const day = id => readFileSync('tests/fixtures/morgen_' + id + '.kmz'), a = await read(day(11101)), b = await read(day(11105)), m = morning(DO, [[a, 0.6, 424], [b, 0.4, 438]]), D = Object.keys(m);   // echte Dateien, gekürzt auf 80 Stunden
  assert.ok(D.length >= 3, D.join()); const i = (Date.parse(D[1] + 'T06:00:00Z') - a.t0) / H, mid = k => { let s = 0; for(let j = i - 1; j < i + 4; j++) s += 0.6 * a[k][j] + 0.4 * b[k][j]; return s / 5; };       // 6 bis 10 Uhr Winterzeit = 5 bis 9 Uhr UTC
  assert.ok(Math.abs(m[D[1]].wind - mid('FF')) < 0.051, 'Wind'); assert.ok(Math.abs(m[D[1]].t2m - (0.6 * (a.TTT[i] - 273.15 + 0.078 * -1) + 0.4 * (b.TTT[i] - 273.15))) < 0.2, 'Temperatur um 7 Uhr');
  for(const d of D){ const x = m[d]; assert.ok(['keine', 'leicht', 'stark'].includes(x.level) && x.rh > 20 && x.rh <= 100 && x.gust >= x.wind && x.src === 'dwd', JSON.stringify(x)); }
  assert.deepEqual(morning(DO, [[{ ...a, Td: [] }, 1, 424]]), {}, 'ohne Feuchte keine Angabe');
  let handler, busy = 0, most = 0; const real = globalThis.fetch, down = new Set(), asked = []; globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'k' })[k] }, serve: f => { handler = f; } };
  globalThis.fetch = async u => { u = String(u); asked.push(u); if(u.startsWith('https://db.test')) return Response.json(PLACES); const id = u.match(/single_stations\/(\w+)\//)[1]; most = Math.max(most, ++busy); await new Promise(f => setTimeout(f, 3)); busy--; return down.has(id) ? new Response('', { status: 503 }) : new Response(day(id === '11105' ? id : 11101)); };
  try {
    await import('../supabase/functions/weather-days/index.ts?neu=' + Math.random()); const call = q => handler(new Request('https://x.test/weather-days?morgen=' + q));
    const r = await (await call('dornbirn,bregenz,gibtsnicht')).json(); assert.deepEqual(Object.keys(r).sort(), ['bregenz', 'dornbirn']); assert.deepEqual(r.dornbirn, m); assert.equal(asked.filter(u => u.startsWith('https://db')).length, 1, 'Ortsliste nur einmal');
    const many = PLACES.slice(0, 25).map(p => p.id); assert.equal(Object.keys(await (await call(many.join())).json()).length, 25); assert.ok(most <= 9, most + ' Dateien gleichzeitig, der DWD liefert rund 5 pro Sekunde');
    assert.equal((await call(PLACES.slice(0, 26).map(p => p.id).join())).status, 400, 'höchstens 25 Orte'); assert.equal((await call('../x')).status, 400);
  } finally { globalThis.fetch = real; delete globalThis.Deno; }
});
test('App: nahtlos von GeoSphere zum Deutschen Wetterdienst, neun ganze Tage', () => {
  const at = Date.parse('2026-12-27T07:10:00Z'), t = Array.from({ length: 61 }, (_, i) => Date.parse('2026-12-26T23:00:00Z') + i * H), z = t.map(() => 0);
  const fc = { ref: at, at, t, '2t': t.map(() => 9), '2r': t.map(() => 80), '10u': z, '10v': z, '10fg': z, tp: z, sf: z, tcc: t.map(() => 100), ssrd: z }, F = { ...far, id: 'dornbirn', got: at };
  const w = build(DO, { fc, far: F }, at); assert.equal(w.days.length, 9); assert.deepEqual(w.days.map(d => d.far), [0, 0, 1, 1, 1, 1, 1, 1, 1].map(Boolean), 'die Quelle steht dabei');
  const T = w.hours.map(h => h.temp), jump = Math.max(...T.slice(1).map((x, i) => Math.abs(x - T[i]))); assert.ok(jump < 2.2, 'kein Sprung an der Nahtstelle: ' + jump.toFixed(1)); w.hours.slice(1).forEach((h, i) => assert.equal(h.t - w.hours[i].t, H, 'keine Lücke'));
  for(const [i, d] of w.days.entries()){ const S = w.span(i); assert.ok(S.length === 25, 'Tag ' + i + ': ' + S.length); assert.ok(i === 8 || d.night != null); const s = dayText(d); assert.doesNotMatch(s, /undefined|NaN|null/); s.split(/(?<=[.!?])\s+/).forEach(x => assert.ok(x.split(/\s+/).length <= 16, x)); }
  assert.equal(w.span(0)[0].hour, 8, 'heute ab jetzt'); assert.equal(w.span(3)[0].hour, 0); assert.match(dayText(w.days[4]), /^Regen den ganzen Tag\. Zusammen etwa 13 mm\./);
  assert.equal(build(DO, { fc, far: { ...F, at: at - 49 * H } }, at).days.length, 3, 'zu alte Werte zählen nicht'); assert.equal(build(DO, { fc }, at).days.length, 3);
  const only = build(DO, { far: F }, at); assert.equal(only.days.length, 9, 'auch ohne GeoSphere'); assert.ok(outlook(only, 24).length > 15); assert.equal(only.now.temp, only.hours[0].temp);
});
