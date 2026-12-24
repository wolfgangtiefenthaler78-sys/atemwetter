// Abruf bei GeoSphere (src/geo.js): Der Dienst ist manchmal sehr langsam oder kurz gestört. Netz nachgestellt, Uhr echt.
import test from 'node:test';
import assert from 'node:assert/strict';

let n = 0;
/** answers[i] = Antwort auf die i-te Abfrage: { after, status, body }. Ohne „after“ kommt sie sofort, after: Infinity nie. */
async function hub(...answers){
  const log = [], t0 = performance.now();
  globalThis.fetch = (url, { signal } = {}) => new Promise((ok, no) => {
    const a = answers[log.length] || {}, e = { at: Math.round(performance.now() - t0), aborted: false }; log.push(e);
    const stop = () => { e.aborted = true; no(new DOMException('abgebrochen', 'AbortError')); };
    if(signal.aborted) return stop(); signal.addEventListener('abort', stop);
    if(a.after !== Infinity) setTimeout(() => a.fail ? no(new TypeError('Failed to fetch')) : ok(new Response(a.body ?? JSON.stringify({ nr: log.indexOf(e) + 1 }), { status: a.status || 200 })), a.after || 0);
  });
  const { getData } = await import('../src/geo.js?neu=' + (++n));
  return { getData, log, ms: () => Math.round(performance.now() - t0) };
}

// Nacheinander, weil jeder Test sein eigenes nachgestelltes Netz hat
test('GeoSphere-Abruf', async t => {
  await t.test('schnelle Antwort: genau eine Abfrage', async () => {
    const h = await hub({ after: 50 }); assert.deepEqual(await h.getData('u'), { nr: 1 }); await new Promise(r => setTimeout(r, 3200)); assert.equal(h.log.length, 1);
  });
  await t.test('keine Antwort nach 3 Sekunden: zweite Abfrage, die schnellere gilt, die andere wird abgebrochen', async () => {
    const h = await hub({ after: Infinity }, { after: 100 }); assert.deepEqual(await h.getData('u'), { nr: 2 });
    assert.ok(h.ms() > 2900 && h.ms() < 3900, h.ms() + ' ms'); assert.deepEqual(h.log.map(x => x.aborted), [true, false]);
  });
  await t.test('die erste Antwort kommt doch noch zuerst', async () => {
    const h = await hub({ after: 3400 }, { after: 5000 }); assert.deepEqual(await h.getData('u'), { nr: 1 }); assert.deepEqual(h.log.map(x => x.aborted), [false, true]);
  });
  await t.test('die zweite scheitert: auf die erste wird weiter gewartet', async () => {
    const h = await hub({ after: 3600 }, { fail: true }); assert.deepEqual(await h.getData('u'), { nr: 1 }); assert.equal(h.log.length, 2);
  });
  await t.test('kein Internet: sofort Fehler, keine zweite Abfrage', async () => {
    const h = await hub({ fail: true }); await assert.rejects(h.getData('u'), /Failed to fetch/); assert.ok(h.ms() < 500); await new Promise(r => setTimeout(r, 3200)); assert.equal(h.log.length, 1);
  });
  await t.test('keine Antwort bis zum Zeitlimit: Fehler, beide Abfragen beendet', async () => {
    const h = await hub({ after: Infinity }, { after: Infinity }); await assert.rejects(h.getData('u', 'json', 3500), { name: 'AbortError' });
    assert.ok(h.ms() > 3300 && h.ms() < 4200, h.ms() + ' ms'); assert.deepEqual(h.log.map(x => x.aborted), [true, true]);
  });
  await t.test('kurze Störung oder zu viele Abfragen: einmal neu versuchen, dann aufgeben', async () => {
    for(const status of [429, 503]){ const h = await hub({ status }, {}); assert.deepEqual(await h.getData('u'), { nr: 2 }); assert.ok(h.ms() > 1400 && h.ms() < 2500); }
    const h = await hub({ status: 503 }, { status: 503 }); await assert.rejects(h.getData('u'), /HTTP 503/); assert.equal(h.log.length, 2);
  });
  await t.test('außerhalb des Gebiets wird erkannt, andere Ablehnungen nicht', async () => {
    const h = await hub({ status: 400, body: '{"detail":"Requested point 53.55,10.0 is outside of dataset bounds!"}' }, { status: 400, body: '{"detail":"Parameters do not exist"}' });
    await assert.rejects(h.getData('u'), e => e.outside === true); await assert.rejects(h.getData('u'), e => e.outside === false && /HTTP 400/.test(e.message));
  });
  await t.test('höchstens 4 Abfragen pro Sekunde, erlaubt sind 5', async () => {
    const h = await hub(); await Promise.all(Array.from({ length: 9 }, () => h.getData('u'))); const at = h.log.map(x => x.at);
    assert.equal(at.length, 9); for(let i = 4; i < 9; i++) assert.ok(at[i] - at[i - 4] >= 1000, at.join(', '));
  });
});
