// Täglicher Lauf: Pollen eintragen (scripts/fetch_pollen.py) und in die Datenbank schreiben (scripts/push_supabase.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const skip = spawnSync('python3', ['--version']).status !== 0 && 'python3 fehlt';
const python = (code, input) => { const r = spawnSync('python3', ['-c', "import sys, json, datetime; sys.path.insert(0, 'scripts'); sys.dont_write_bytecode = True\n" + code], { input: JSON.stringify(input || null), encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };

test('Pollen: Höchstwert und Stunden je Wiener Tag, vierter Tag extra', { skip }, () => {
  const out = python(`
import fetch_pollen as f
class V:                                   # kleiner Ersatz für den Copernicus-Datensatz
    def __init__(s, v): s.values = s; s.v = v
    def reshape(s, _): return s.v
    def __iter__(s): return iter(s.v)
class DS:
    def sel(s, latitude, **k): return {v: V([float('nan') if latitude == 60 and i == 5 else 100.0 if v == 'bpg_conc' and i == 30 else 0.0 for i in range(96)]) for v in f.VARS.values()}
    def __getitem__(s, k): return V([float(i) for i in range(96)])
air = {'places': [{'id': i, 'lat': lat, 'lon': 9, 'days': [{'date': '2026-04-0%d' % d, 'aqi_max': 20} for d in (1, 2, 3)]} for i, lat in (('a', 47), ('b', 60))]}
f.add(air, DS(), datetime.datetime(2026, 4, 1, tzinfo=datetime.timezone.utc))
print(json.dumps(air))`);
  const [d1, d2, d3] = out.places[0].days;
  assert.deepEqual(d1.pollen, { alder: 0, birch: 0, grass: 0, mugwort: 0, ragweed: 0 }); assert.deepEqual(d1.pollen_hourly, {});
  assert.equal(d2.pollen.birch, 100); assert.equal(d2.pollen_hourly.birch[8], 100, 'Stunde 30 ab 0 Uhr UTC ist der 2. April, 8 Uhr Sommerzeit');
  assert.ok(d3.pollen); assert.equal(out.pollen_ahead.date, '2026-04-04'); assert.ok(out.pollen_ahead.places.a.pollen);
  const [g1, g2] = out.places[1].days; assert.equal(g1.pollen, undefined, 'Tag mit Lücke bleibt leer und stört den Rest nicht'); assert.ok(g2.pollen);
});

test('Schreiben: Lücken überschreiben keine vorhandenen Werte', { skip }, async () => {
  const calls = [], srv = createServer((q, r) => { let b = ''; q.on('data', x => { b += x; }); q.on('end', () => { calls.push({ url: q.url, prefer: q.headers.prefer, body: JSON.parse(b) }); r.writeHead(201); r.end(); }); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const dir = mkdtempSync(join(tmpdir(), 'aw-')), file = join(dir, 'air.json');
  const pol = { alder: 1, birch: 0, grass: 0, mugwort: 0, ragweed: 0 }, base = { aqi_max: 20, pm25: 1, pm10: 1, no2: 1, o3_max: 1, aqi_hourly: [20] };
  const text = JSON.stringify({ updated: '2026-12-24T12:00+01:00', pollen_source: 'x', pollen_ahead: { date: '2026-12-27', places: {} }, places: [{ id: 'a', days: [
    { date: '2026-12-24', ...base, inversion: null, pollen: pol }, { date: '2026-12-25', ...base, inversion: { level: 'keine' }, pollen: pol }, { date: '2026-12-26', ...base, inversion: { level: 'keine' }, pollen: null }] }] }); writeFileSync(file, text);
  const run = key => new Promise(ok => { const p = spawn('python3', ['scripts/push_supabase.py', file], { env: { ...process.env, SUPABASE_URL: 'http://127.0.0.1:' + srv.address().port, SUPABASE_SERVICE_ROLE_KEY: key, NO_PROXY: '*', PYTHONDONTWRITEBYTECODE: '1' } }); let err = ''; p.stderr.on('data', x => { err += x; }); p.on('close', code => ok({ code, err })); });
  try {
    assert.equal((await run('sb_publishable_x')).code, 1, 'öffentlicher Schlüssel wird abgelehnt');
    assert.equal(calls.length, 0);
    const r = await run('sb_secret_test'); assert.equal(r.code, 0, r.err);
  } catch(e){ srv.close(); rmSync(dir, { recursive: true }); throw e; }
  const half = { ...JSON.parse(text), pollen_ahead: undefined }, before = calls.length; writeFileSync(file, JSON.stringify(half)); const h = await run('sb_secret_test').finally(() => { srv.close(); rmSync(dir, { recursive: true }); }); assert.equal(h.code, 0, h.err);
  assert.ok(!calls.slice(before).some(c => c.url.includes('/app_secrets')), 'unvollständiger Pollenlauf gilt nicht als erledigt'); calls.length = before;
  const days = calls.filter(c => c.url.includes('/air_days?')); assert.equal(days.length, 3);
  for(const c of days){ assert.match(c.prefer, /merge-duplicates/); const keys = c.body.map(x => Object.keys(x).sort().join()); assert.equal(new Set(keys).size, 1, 'gleiche Spalten je Aufruf'); }
  const row = date => days.flatMap(c => c.body).find(x => x.date === date);
  assert.ok(!('inversion' in row('2026-12-24')), 'fehlender Luftaustausch wird nicht mitgeschrieben');
  assert.ok(row('2026-12-24').pollen && !('pollen' in row('2026-12-26')), 'fehlende Pollen werden nicht mitgeschrieben');
  const notes = calls.find(c => c.url.includes('/app_secrets?')).body.map(x => x.name); assert.deepEqual(notes, ['pollen_updated', 'pollen_ahead']);
  assert.ok(calls.some(c => c.url.includes('cleanup_air_days')));
});

test('Fällt das Luftmodell von GeoSphere aus: Pollen kommen trotzdem, Luftwerte von Copernicus füllen nur Lücken', { skip }, () => {
  const out = python(`
import fetch_air as a, fetch_pollen as f, push_supabase as s, os, tempfile
a.time.sleep = lambda s: None; a.print = lambda *x, **k: None; asked = []
a.places_from_db = lambda: [('p%d' % i, 'P', 'R', 47.0, 9.7, 400) for i in range(45)]
def curl(cmd, **k): asked.append(cmd[-1]); raise RuntimeError('keine Antwort')
a.subprocess = type('S', (), {'run': staticmethod(curl)})
path = os.path.join(tempfile.mkdtemp(), 'air.json'); a.main(path); air = json.load(open(path)); os.remove(path)
bare = s.rows_of(json.loads(json.dumps(air)))
days = [d['date'] for d in air['places'][0]['days']]; base = datetime.datetime.fromisoformat(days[0] + 'T00:00:00+00:00') - datetime.timedelta(days=0)
class V:
    def __init__(s, v): s.values = s; s.v = v
    def reshape(s, _): return s.v
    def __iter__(s): return iter(s.v)
ug = {'pm2p5_conc': 10.0, 'pm10_conc': 12.0, 'no2_conc': 5.0, 'o3_conc': 30.0}
class DS:
    def sel(s, **k): return {v: V([float('nan') if v == 'pm2p5_conc' and i == 30 else ug.get(v, 0.0) for i in range(96)]) for v in list(ug) + list(f.VARS.values())}
    def __getitem__(s, k): return V([float(i) for i in range(96)])
class Few(DS):
    def sel(s, **k): return {v: V([0.0] * 96) for v in f.VARS.values()}
only = {'places': [{'id': 'x', 'lat': 47, 'lon': 9, 'days': [{'date': days[0]}]}]}; f.print = lambda *x, **k: None; f.add(only, Few(), base)
f.add(air, DS(), base); have = {('p0', days[0])}; rows = s.rows_of(air, have)
print(json.dumps({'only': only['places'][0]['days'][0], 'asked': len(asked), 'n': len(air['places']), 'bare': len(bare), 'days': air['places'][0]['days'], 'rows': rows[:3], 'batches': all(len({tuple(sorted(r)) for r in b}) == 1 for b in s.batches(rows))}))`);
  assert.equal(out.n, 45); assert.equal(out.asked, 6, 'nach dem ersten vergeblichen Paket fragt niemand weiter'); assert.equal(out.bare, 0, 'ohne Werte wird nichts geschrieben');
  const [d1, d2] = out.days; assert.equal(d2.aqi_max, 30, '10 µg/m³ Feinstaub PM2,5 = Index 30'); assert.equal(d2.pm25, 10); assert.equal(d2.no2, 5); assert.ok(d1.pollen && d1.backup);
  const [r1, r2] = out.rows; assert.ok(r1.pollen && !('aqi_max' in r1) && !('updated_at' in r1), 'vorhandene Luftwerte von GeoSphere bleiben'); assert.equal(r2.aqi_max, 30); assert.ok(r2.updated_at && out.batches);
  assert.ok(out.only.pollen && !('aqi_max' in out.only), 'fehlen die Luftwerte auch dort, kommen die Pollen trotzdem');
});
test('Luftwerte: Fällt der Wetterdienst aus, kommen Luftwerte trotzdem, nur der Luftaustausch fehlt', { skip }, () => {
  const out = python(`
import fetch_air as f, os, tempfile
f.time.sleep = lambda s: None; f.print = lambda *a, **k: None
f.places_from_db = lambda: [('p%d' % i, 'P', 'R', 53.0 if i == 3 else 47.0, 9.7, 400) for i in range(45)]
raw = json.load(open('tests/fixtures/geosphere.json')); asked = []
def run(down):
    asked.clear()
    def curl(cmd, **k):
        url = cmd[-1]; n = url.count('lat_lon='); wx = 'nwp' in url; asked.append(('wx' if wx else 'luft', n))
        if wx and down: raise f.subprocess.CalledProcessError(28, 'curl')
        r = raw['nwp' if wx else 'chem']
        return type('R', (), {'stdout': json.dumps({'timestamps': r['timestamps'], 'features': [r['features'][0]] * n}) + '\\n200'})
    f.subprocess = type('S', (), {'run': staticmethod(curl), 'CalledProcessError': f.subprocess.CalledProcessError})
    path = os.path.join(tempfile.mkdtemp(), 'air.json'); f.main(path); a = json.load(open(path)); os.remove(path)
    return {'ids': [p['id'] for p in a['places']], 'luft': sum(p['days'][0]['aqi_max'] is not None for p in a['places']), 'inv': [p['id'] for p in a['places'] if any(d['inversion'] for d in p['days'])], 'asked': list(asked)}
print(json.dumps({'ok': run(False), 'down': run(True)}))`);
  assert.equal(out.ok.ids.length, 45); assert.equal(out.ok.inv.length, 44); assert.ok(!out.ok.inv.includes('p3'), 'nördlich des Wettermodells bleibt der Luftaustausch leer');
  assert.deepEqual(out.ok.asked, [['luft', 20], ['luft', 20], ['luft', 5], ['wx', 19], ['wx', 20], ['wx', 5]], 'zuerst alle Luftwerte, dann das Wetter');
  assert.equal(out.down.luft, 45); assert.deepEqual(out.down.inv, []); assert.equal(out.down.asked.filter(x => x[0] === 'wx').length, 6, 'höchstens zwei Versuche je Abfrage');
});
