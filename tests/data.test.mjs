// Datenabruf der App (src/data.js): Speicher, Ersatzwege, und nie Werte eines anderen Tages als „heute“.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isoWeek } from '../src/tips.js';
import { Q } from '../src/queries.js';

const RAW = JSON.parse(readFileSync(new URL('./fixtures/geosphere.json', import.meta.url), 'utf8'));
const PLACES = [{ id: 'dornbirn', name: 'Dornbirn', region: 'Vorarlberg', lat: 47.4125, lon: 9.7417, elev: 437, kind: 'ort' }, { id: 'wien', name: 'Wien', region: 'Österreich', lat: 48.2082, lon: 16.3738, elev: 190, kind: 'ort' }];
const DAY = 864e5, NOON = Date.parse('2026-12-24T09:00:00Z'), iso = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' });
const zero = { alder: 0, birch: 0, grass: 0, mugwort: 0, ragweed: 0 };
const row = (date, aqi) => ({ date, aqi_max: aqi, pm25: 2, pm10: 3, no2: 4, o3_max: 60, inversion: { level: 'keine', wind: 3, rh: 60, t2m: 4 }, aqi_hourly: Array(24).fill(aqi), pollen: zero, pollen_hourly: {}, updated_at: date + 'T04:45:00+00:00' });

/** Frische App: eigener Speicher, eigene Uhr, nachgestelltes Netz. */
let n = 0;
async function app({ store = {}, now = NOON, db = {}, geo = {}, snapshot = null } = {}){
  const t0 = performance.now(), log = [], clock = { skip: 0, get now(){ return now + this.skip + Math.round(performance.now() - t0); } };   // läuft mit der echten Zeit mit
  globalThis.localStorage = new Proxy(store, { get: (o, k) => k === 'getItem' ? x => o[x] ?? null : k === 'setItem' ? (x, v) => { o[x] = String(v); } : k === 'removeItem' ? x => { delete o[x]; } : o[k] });
  globalThis.document = { baseURI: 'https://beispiel.test/atemwetter/' };
  const RealDate = app.Date || (app.Date = Date);
  globalThis.Date = class extends RealDate { constructor(...a){ super(...(a.length ? a : [clock.now])); } static now(){ return clock.now; } };
  globalThis.fetch = async (url, o = {}) => {
    const u = new URL(url), ok = b => new Response(JSON.stringify(b), { status: 200 }); log.push((o.method || 'GET') + ' ' + u.pathname.split('/').pop() + u.search);
    if(u.pathname.endsWith('snapshot.json')) return snapshot ? ok(snapshot) : new Response('', { status: 404 });
    if(u.hostname.includes('geosphere')){
      if(geo.down) throw new TypeError('Failed to fetch');
      if(geo.noWeather && u.pathname.includes('nwp')) return new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('abgebrochen'))));
      const set = u.pathname.includes('chem') ? RAW.chem : RAW.nwp, i = u.search.includes('lat_lon=48.2') ? 1 : 0;
      return ok({ reference_time: '2026-12-24T00:00+00:00', timestamps: set.timestamps, features: [set.features[i]] });
    }
    if(db.down) throw new TypeError('Failed to fetch');
    if(db.hang) return new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('abgebrochen'))));
    if(u.pathname.endsWith('/places')) return ok(PLACES);
    if(u.pathname.endsWith('/content')) return ok([{ tip: {}, partner: { name: 'MAYOKA' }, app_link: '', store_url: '', push_public_key: 'k' }]);
    if(u.pathname.endsWith('/weekly_tips')) return ok([{ week: db.oldTip ? '2026-W40' : isoWeek(new Date(clock.now)), title: 'Wochentipp', text: 'Text' }]);
    if(u.pathname.endsWith('/air_days')){ const from = u.searchParams.get('date').slice(4), last = db.last || iso(clock.now + 2 * DAY); return ok([0, 1, 2].map(i => row(iso(app.Date.parse(from) + i * DAY), 20 + i)).filter(r => r.date <= last)); }
    return new Response('', { status: 204 });
  };
  const mod = await import('../src/data.js?neu=' + (++n));
  return { ...mod, log, clock, store, asked: k => log.filter(x => x.includes(k)).length };
}
const quiet = t => t.mock.method(console, 'warn', () => {});

test('erster Start: Werte von heute, wenige kleine Abfragen', async () => {
  const a = await app(), s = await a.start(null), p = s.places.find(x => x.id === s.placeId);
  assert.equal(s.placeId, 'dornbirn'); assert.equal(a.todayOf(p).date, '2026-12-24'); assert.equal(p.tip.title, 'Wochentipp'); assert.equal(s.state.partner.name, 'MAYOKA');
  assert.equal(a.log.length, 4); assert.ok(a.log.filter(x => x.includes('air_days')).every(x => x.includes('place_id=eq.dornbirn')), 'nur der gewählte Ort');
});
test('Wochentipp einer anderen Woche wird nicht gezeigt', async () => {
  const a = await app({ db: { oldTip: true } }), s = await a.start(null); assert.equal(s.places[0].tip, null);
});
test('schon gestartete Abfragen der Seite werden übernommen, nicht doppelt gestellt', async () => {
  globalThis.window = { __AW_PRE: { [Q.places]: Promise.resolve(new Response(JSON.stringify(PLACES.slice(0, 1)))), [Q.state]: Promise.reject(new Error('Netz weg')) } }; window.__AW_PRE[Q.state].catch(() => {});
  try { const a = await app(), s = await a.start(null); assert.equal(a.asked('places'), 0); assert.equal(s.places.length, 1); assert.equal(a.asked('air_days'), 1); assert.ok(a.todayOf(s.places[0])); } finally { delete globalThis.window; }
});
test('zweiter Start: sofort vom Gerät, ohne Abfrage', async () => {
  const store = {}; await (await app({ store })).start(null);
  const b = await app({ store, now: NOON + 5 * 60000 }), s = await b.start('dornbirn');
  assert.equal(b.log.length, 0); assert.ok(b.todayOf(s.places[0])); assert.equal(await b.loadPlace(s.places[0]), false); assert.equal(b.log.length, 0);
});
test('am nächsten Tag: alte Werte werden nie als „heute“ gezeigt', async t => {
  quiet(t); const store = {}; await (await app({ store })).start(null);
  const b = await app({ store, now: NOON + 5 * DAY, db: { down: true }, geo: { down: true } }), s = await b.start(null);
  assert.equal(b.todayOf(s.places.find(x => x.id === 'dornbirn')), null);
  await assert.rejects(b.loadPlace(s.places[0]), /keine Werte für heute/);
});
test('Datenbank nicht erreichbar: Luftwerte direkt von GeoSphere, Orte aus der Beilage', async t => {
  quiet(t); const a = await app({ db: { down: true }, snapshot: { places: PLACES, state: { partner: { name: 'MAYOKA' } } } }), s = await a.start(null);
  assert.equal(s.places.length, 2); assert.equal(s.state.partner.name, 'MAYOKA');
  const p = s.places[0]; assert.equal(await a.loadPlace(p), true);
  const d = a.todayOf(p); assert.equal(d.date, '2026-12-24'); assert.equal(typeof d.aqi_max, 'number'); assert.equal(d.pollen, null, 'fehlende Pollen bleiben leer');
  assert.ok(a.asked('chem') && a.log.filter(x => x.includes('chem')).every(x => x.includes('lat_lon=47.4125,9.7417')), 'gleiche Lage wie in der Datenbank, sonst andere Werte als dort');
});
test('Beilage im alten Aufbau (ältere Apps) wird verstanden', async t => {
  quiet(t); const a = await app({ db: { down: true }, snapshot: { air: { places: PLACES.map(p => ({ ...p, days: [] })) }, state: { partner: {} } } });
  assert.equal((await a.start(null)).places.length, 2);
});
test('Datenbank ohne Werte für heute: GeoSphere springt ein, Pollen bleiben erhalten', async t => {
  quiet(t); const store = {}; await (await app({ store })).start(null);
  const b = await app({ store, now: NOON + 3 * 3600e3, db: { last: '2026-12-23' } }), s = await b.start('dornbirn');
  assert.ok(b.todayOf(s.places[0])); await b.loadPlace(s.places[0], true); assert.equal(b.todayOf(s.places[0]).aqi_max, 20, 'gespeicherte Werte von heute bleiben gültig');
});
test('Wetterdienst antwortet nicht: Luftwerte kommen trotzdem nach höchstens 7 Sekunden', async t => {
  quiet(t); const a = await app({ db: { last: '2026-12-23' }, geo: { noWeather: true } }), t0 = performance.now(), p = { ...PLACES[0] }; await a.loadPlace(p); const d = a.todayOf(p), took = performance.now() - t0;
  assert.ok(d.aqi_max > 0); assert.equal(d.inversion, null, 'fehlender Luftaustausch bleibt leer'); assert.ok(took < 7500, 'hat ' + Math.round(took) + ' ms gewartet');
});

test('Datenbank antwortet nicht: Start wartet höchstens 3 Sekunden', async t => {
  quiet(t); const a = await app({ db: { hang: true }, snapshot: { places: PLACES, state: {} } }), t0 = performance.now(); await a.start(null);
  const ms = performance.now() - t0; assert.ok(ms > 2500 && ms < 4000, Math.round(ms) + ' ms');
});
test('gleichzeitige Aufrufe teilen sich eine Abfrage; der Speicher behält höchstens 8 Orte', async () => {
  const a = await app(), s = await a.start(null), wien = s.places.find(p => p.id === 'wien');
  await Promise.all([a.loadPlace(wien), a.loadPlace(wien), a.loadPlace(wien)]); assert.equal(a.asked('place_id=eq.wien&date'), 1);
  for(let i = 0; i < 12; i++) await a.loadPlace({ ...wien, id: 'ort' + i });
  assert.equal(Object.keys(JSON.parse(a.store['aw-cache-v2']).days).length, 8);
});
test('genauer Standort: gerundet auf rund 1 km, 3 Stunden gemerkt, nie ein anderer Tag als „heute“', async () => {
  const store = {}, a = await app({ store }), g = await a.loadGps(47.412345, 9.741234);
  assert.equal(g.lat, 47.41); assert.ok(a.asked('lat_lon=47.41,9.74')); assert.ok(a.log.every(x => !/47\.4123|9\.7412/.test(x)), 'genauer Punkt verlässt das Gerät nicht');
  const before = a.log.length; await a.loadGps(47.4131, 9.7449); assert.equal(a.log.length, before);
  a.clock.skip += DAY; assert.equal(a.todayOf(a.savedGps()).date, '2026-12-25', 'gestern für heute vorhergesagt: gilt, bis neue Werte da sind');
  a.clock.skip += 2 * DAY; assert.equal(a.savedGps(), null);
});
test('zurückgestellte Uhr: Werte „aus der Zukunft“ werden neu geholt', async () => {
  const store = {}; await (await app({ store, now: NOON + 6 * 3600e3 })).start(null);
  const b = await app({ store }), s = await b.start('dornbirn'); await b.loadPlace(s.places[0]); assert.equal(b.asked('air_days'), 1);
});
test('Speicher früherer Versionen wird aufgeräumt', async () => {
  const store = { 'aw-cache-v1': 'x', 'aw-wx1': 'x', 'aw-live-dornbirn': 'x', 'aw-wtip2:2026-W10:wien': 'x', 'aw-place': 'wien' }, a = await app({ store }); await a.start('wien');
  assert.deepEqual(Object.keys(store).sort(), ['aw-cache-v2', 'aw-place']);
});
test('Gespeicherte Ortsliste aus älteren Versionen (ohne „kind“) wird gleich erneuert', async () => {
  const a = await app(), s = await a.start(null), c = JSON.parse(a.store["aw-cache-v2"]); c.places.rows.forEach(r => { delete r.kind; }); a.store["aw-cache-v2"] = JSON.stringify(c);
  const b = await app({ store: a.store }); assert.equal(await b.loadBase(), true); assert.equal(b.asked('places'), 1); await b.loadBase(); assert.equal(b.asked('places'), 1); assert.ok(b.placesNow().every(p => p.kind === 'ort')); assert.ok(s.places.length);
});
