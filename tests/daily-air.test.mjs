// Morgenlauf in der Datenbank (Edge Function daily-air): mit nachgestellter Datenbank und nachgestelltem GeoSphere, 40-mal schneller als in echt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { daysFrom, weatherHours } from '../src/air.js';

const read = f => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')), RAW = read('./fixtures/geosphere.json'), PLACES = read('../public/snapshot.json').places;
const FAST = 40, later = setTimeout, now = performance.now.bind(performance), p0 = now(), d0 = Date.now(), clock = () => (now() - p0) * FAST;
globalThis.setTimeout = (f, ms, ...a) => later(f, ms / FAST, ...a); performance.now = () => p0 + clock(); Date.now = () => Math.round(d0 + clock());
registerHooks({ resolve: (s, c, next) => s.startsWith('jsr:') ? { url: 'data:text/javascript,export const createClient = () => globalThis.fakeDb;', format: 'module', shortCircuit: true } : next(s, c) });

/** Kleine Datenbank im Arbeitsspeicher: nur, was die Funktion braucht. */
function database(secrets = {}, old = []){
  const sec = { cron_key: 'schluessel-test', ...secrets }, days = new Map(old.map(r => [r.place_id + r.date, r]));
  const from = table => { const q = { eq: {}, nul: null }; const rows = () => table === 'places' ? PLACES : table === 'air_days' ? [...days.values()].filter(r => Object.entries(q.eq).every(([k, v]) => r[k] === v) && (!q.nul || r[q.nul] == null)) : q.eq.name in sec ? [{ value: sec[q.eq.name] }] : [];
    const api = { select: () => api, order: () => api, eq: (k, v) => { q.eq[k] = v; return api; }, is: k => { q.nul = k; return api; }, maybeSingle: async () => ({ data: rows()[0] || null }), then: (f, g) => Promise.resolve({ data: rows(), error: null }).then(f, g),
      upsert: async v => { if(table === 'app_secrets') sec[v.name] = v.value; else for(const r of v) days.set(r.place_id + r.date, { ...days.get(r.place_id + r.date), ...r }); return { error: null }; } };
    return api; };
  return { from, rpc: async () => ({}), sec, days };
}
/** Welche der beiden aufgezeichneten Reihen ein Ort bekommt: So fällt auf, wenn Werte beim falschen Ort landen. */
const pick = lat => Math.round(lat * 1000) % 2;
/** delay(Datensatz, Nummer) = Wartezeit in ms, Infinity = keine Antwort, Zahl unter 0 = Fehler 503 */
async function morning(delay, db = database(), key = 'schluessel-test', run = null, spare = null){
  const log = [], t0 = clock(); let handler, busy = 0; globalThis.fakeDb = db; globalThis.Deno = { env: { get: () => 'https://db.test' }, serve: h => { handler = h; } };
  globalThis.fetch = (url, { signal }) => new Promise((ok, no) => {
    if(url.includes('/weather-days?')){ const ids = new URL(url).searchParams.get('morgen').split(','); busy++; log.push({ at: clock(), set: 'ersatz', n: ids.length, busy });
      const nr = log.filter(x => x.set === 'ersatz').length; return void setTimeout(() => { busy--; ok(spare && nr !== 3 ? Response.json(Object.fromEntries(ids.map(id => [id, spare]))) : new Response('', { status: 502 })); }, ids.length * 210); }   // so schnell wie in echt; der dritte Aufruf scheitert immer
    const u = new URL(url), set = u.pathname.split('/').pop(), pts = u.searchParams.getAll('lat_lon').map(x => x.split(',').map(Number)); log.push({ at: clock(), set, n: pts.length });
    const ms = delay(set, log.filter(x => x.set === set).length), stop = () => no(new DOMException('abgebrochen', 'AbortError')); if(signal.aborted) return stop(); signal.addEventListener('abort', stop);
    if(ms === Infinity) return; const raw = set.startsWith('chem') ? RAW.chem : RAW.nwp, out = set === 'chem-v2-1h-3km' && pts.find(p => p[0] < 46.0);
    setTimeout(() => ms < 0 ? ok(new Response('', { status: 503 })) : out ? ok(new Response('{"detail":"Requested point ' + out + ' is outside of dataset bounds!"}', { status: 400 }))
      : ok(new Response(JSON.stringify({ reference_time: run || undefined, timestamps: raw.timestamps, features: pts.map(p => raw.features[pick(p[0])]) }))), Math.abs(ms));
  });
  await import('../supabase/functions/daily-air/index.ts?neu=' + Math.random()); const r = await handler(new Request('https://x.test', { method: 'POST', headers: { 'x-cron-key': key } }));
  return { status: r.status, log, days: db.days, result: db.sec.daily_air_result || '', seconds: (clock() - t0) / 1000 };
}
const want = (p, met = true) => { const f = r => ({ t: r.timestamps, P: r.features[pick(p.lat)].properties.parameters }); return daysFrom(f(RAW.chem), met ? weatherHours(f(RAW.nwp)) : {}); };
const quiet = t => t.mock.method(console, 'warn', () => {});

test('Morgenlauf daily-air', async t => {
  await t.test('langsamer Dienst: alle Orte weit vor der Grenze von 150 Sekunden, richtige Werte, Grenze von GeoSphere eingehalten', async () => {
    const slow = [9000, 1200, 39000, 800, 21000, 6000, 1500, 13000], r = await morning((set, nr) => set.startsWith('nwp') ? slow[nr % 8] : 1200);
    assert.equal(r.status, 202); assert.match(r.result, / ok \{/); assert.ok(r.seconds < 110, Math.round(r.seconds) + ' s');   // nacheinander wären es rund 175 s assert.equal(r.days.size, PLACES.length * 3);
    for(const p of PLACES.filter((_, i) => i % 9 === 0)) for(const d of want(p, p.lat < 51.49)){ const got = r.days.get(p.id + d.date); for(const k in d) if(d[k] !== null) assert.deepEqual(got[k], d[k], p.name + ' ' + d.date + ' ' + k); }
    for(let i = 8; i < r.log.length; i++) assert.ok(r.log[i].at - r.log[i - 8].at > 1700, 'mehr als 5 Abfragen pro Sekunde');
    assert.ok(r.log.length < 120, r.log.length + ' Abfragen, erlaubt sind 240 pro Stunde');
  });
  await t.test('Wetter antwortet gar nicht: Luftwerte trotzdem da, vorhandener Luftaustausch bleibt', async t => {
    quiet(t); const date = want(PLACES[0])[0].date, old = { place_id: PLACES[0].id, date, inversion: { level: 'stark' }, aqi_max: 99 }, r = await morning(set => set.startsWith('nwp') ? Infinity : 1000, database({}, [old]));
    assert.ok(r.seconds < 130, Math.round(r.seconds) + ' s, Supabase beendet nach 150 s'); assert.equal(r.days.size, PLACES.length * 3); assert.match(r.result, / ok .*"ohneWetter":[1-9]/);
    const d = r.days.get(PLACES[0].id + date); assert.equal(d.aqi_max, want(PLACES[0])[0].aqi_max); assert.deepEqual(d.inversion, { level: 'stark' }); assert.ok(!('inversion' in r.days.get(PLACES[1].id + date)));
  });
  await t.test('Wetter antwortet gar nicht: Der Luftaustausch kommt vom Deutschen Wetterdienst', async t => {
    quiet(t); const D = want(PLACES[0]).map(d => d.date), inv = { level: 'leicht', wind: 2, gust: 4, rh: 80, t2m: 3, src: 'dwd' };
    for(const ms of [Infinity, -500]){
      const r = await morning(set => set.startsWith('nwp') ? ms : 1000, database(), 'schluessel-test', null, { [D[0]]: inv, [D[1]]: inv }); assert.ok(r.seconds < 130, Math.round(r.seconds) + ' s');
      const at = PLACES.filter(p => p.lat <= 51.49), far = PLACES.find(p => p.lat > 51.49); assert.match(r.result, new RegExp('"ohneWetter":0,"ersatz":' + at.length)); assert.ok(r.log.filter(x => x.set === 'ersatz').every(x => x.n <= 25 && x.busy === 1), 'ein Paket nach dem anderen, sonst bricht der DWD ab');
      for(const p of at){ assert.deepEqual(r.days.get(p.id + D[0]).inversion, inv); assert.ok(!('inversion' in r.days.get(p.id + D[2])), 'ein Tag ohne Ersatz bleibt frei'); } assert.ok(!('inversion' in r.days.get(far.id + D[0])));
    }
    const ok = await morning(() => 500); assert.equal(ok.log.filter(x => x.set === 'ersatz').length, 0, 'läuft GeoSphere, fragt niemand den Ersatz');
  });
  await t.test('neuer Rechenlauf verspätet: Werte stehen da, aber mit dem Stand von gestern, damit noch einmal gefragt wird', async () => {
    const old = new Date(Date.now() - 30 * 3600e3).toISOString(), r = await morning(() => 300, database(), 'schluessel-test', old), [d] = r.days.values(); assert.equal(d.updated_at, old); assert.ok(r.result.includes('"lauf":"' + old));
    const [n] = (await morning(() => 300, database(), 'schluessel-test', new Date().toISOString())).days.values(); assert.ok(Date.now() - Date.parse(n.updated_at) < 3600e3);
  });
  await t.test('Luftwerte nicht erreichbar: nichts wird geschrieben, der Grund ist vermerkt', async t => {
    quiet(t); const r = await morning(set => set.startsWith('chem') ? -500 : 500); assert.equal(r.days.size, 0); assert.match(r.result, / Fehler .*503/); assert.ok(r.seconds < 150, Math.round(r.seconds) + ' s');
  });
  await t.test('Pollen vom Vortag füllen nur leere Tage', async () => {
    const days = want(PLACES[0]), a = { date: days[2].date, places: { [PLACES[0].id]: { pollen: { grass: 7 }, pollen_hourly: { grass: [7] } }, [PLACES[1].id]: { pollen: { grass: 7 } } } };
    const r = await morning(() => 300, database({ pollen_ahead: JSON.stringify(a) }, [{ place_id: PLACES[1].id, date: a.date, pollen: { grass: 1 } }]));
    assert.deepEqual(r.days.get(PLACES[0].id + a.date).pollen, { grass: 7 }); assert.deepEqual(r.days.get(PLACES[1].id + a.date).pollen, { grass: 1 }); assert.match(r.result, /"pollen":1/);
  });
  await t.test('falscher Schlüssel: abgelehnt, keine Abfrage', async () => {
    const r = await morning(() => 0, database(), 'falsch'); assert.equal(r.status, 401); assert.equal(r.log.length, 0);
  });
});
test('Ortsliste: Datenbank und Beilage (snapshot.json) stimmen überein, Kürzel sind eindeutig', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261228190000_places_ausflug.sql', import.meta.url), 'utf8'), trips = PLACES.filter(p => p.kind !== 'ort');
  const rows = [...sql.matchAll(/^  \('([^']+)', '([^']+)', '([^']+)', ([\d.]+), ([\d.]+), (\d+), '(ausflug|berg)', \d+\)/gm)].map(m => ({ id: m[1], name: m[2], region: m[3], lat: +m[4], lon: +m[5], elev: +m[6], kind: m[7] }));
  assert.deepEqual(rows, trips); assert.ok(trips.length > 150); assert.equal(new Set(PLACES.map(p => p.id)).size, PLACES.length); assert.equal(new Set(PLACES.map(p => p.name)).size, PLACES.length);
  assert.ok(PLACES.length <= 330, 'weekly-tip liest drei Tage je Ort, die Datenbank gibt höchstens 1.000 Zeilen auf einmal her');
});
