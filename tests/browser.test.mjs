// Probelauf im Browser: öffnet die gebaute Website (dist/) und die App-Version (dist/app.html) in Chrome, mit nachgestellter Datenbank und GeoSphere.
// Läuft vor jeder Veröffentlichung. So geht nie eine Version online, die nicht startet, Fehler wirft oder am Handy seitlich verrutscht.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { chromePath, openChrome } from '../scripts/chrome.mjs';
import { loader, sum } from '../scripts/loader.mjs';
import { isoWeek } from '../src/tips.js';
import { SITE_URL } from '../src/config.js';
import { karte } from './fixtures/karte.mjs';

const ready = existsSync('dist/sw.js') && chromePath() && typeof WebSocket === 'function';
if(!ready && process.env.CI) throw new Error('Für den Probelauf fehlen dist/ (npm run build), Chrome oder Node 22.');
const opt = { skip: ready ? false : 'braucht „npm run build“, Chrome und Node 22', timeout: 60000 };

/* ---------- Nachgestellte Daten, immer für heute ---------- */
const DAY = 864e5, HOUR = 36e5, day = n => new Date(Date.now() + n * DAY).toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' });
const PLACES = JSON.parse(readFileSync('public/snapshot.json', 'utf8')).places, STATE = JSON.parse(readFileSync('public/snapshot.json', 'utf8')).state;
const pollen = { alder: 0, birch: 12, grass: 80, mugwort: 0, ragweed: 0 }, h24 = f => Array.from({ length: 24 }, (_, h) => f(h));
const DAYS = [0, 1, 2].map(n => ({ date: day(n), aqi_max: 47 + n, pm25: 16.4, pm10: 21.3, no2: 11.2, o3_max: 71.5, inversion: { level: 'stark', wind: 0.9, rh: 93, t2m: -1.4 }, aqi_hourly: h24(h => 30 + h % 18), pollen,
  pollen_hourly: { grass: h24(h => h * 3), birch: h24(() => 10) }, updated_at: new Date().toISOString() }));
const VAL = { rr: .1, pt: 1, t2m: 4, ff: 2, fx: 5, rh2m: 80, '2t': 4, '2r': 80, '10u': 1, '10v': 1, '10fg': 5, tp: .4, sf: 0, tcc: 70, ssrd: 90, tp_p10: 0, tp_p50: .3, tp_p90: 1.2, TL: 3.8, hill: -1, RF: 82, FF: 1.4, FFX: 3.1, RR: 0, RRM: 0, SO: 0, pm25surf: 9, pm10surf: 14, no2surf: 8, o3surf: 60 };
// Spätere Tage je Stunde (Edge Function weather-days): ab dem vierten Tag nachts −12, zu Mittag 3 Grad, Schnee von 8 bis 18 Uhr und danach vielleicht noch etwas
const FAR = (() => { const t0 = Math.floor(Date.now() / HOUR) * HOUR - 3 * HOUR, H = Array.from({ length: 245 }, (_, i) => new Date(t0 + i * HOUR)).map(d => ({ n: Math.round((Date.parse(d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' })) - Date.parse(day(0))) / DAY), h: +d.toLocaleTimeString('de-AT', { hour: '2-digit', timeZone: 'Europe/Vienna' }).slice(0, 2) })), f = g => H.map(g);
  const wet = x => x.n < 3 ? 0 : x.h >= 8 && x.h < 18 ? 50 : x.h >= 18 && x.h < 21 ? 10 : 0;
  return { at: t0, t0, temp: f(x => x.n < 3 ? 4 : x.h < 6 ? -12 : x.h < 12 ? -3 : x.h < 18 ? 3 : -2), mm: f(x => wet(x) ? 0.5 : 0), p: f(wet), type: f(() => 2), tcc: f(() => 95), wind: f(() => 4), gust: f(() => 8), rad: f(() => 0) }; })();
const WATER = { rows: [{ w: 'Rhein', s: 'Diepoldsau', t: 5.4, at: Date.now() - 6e5, km: 8 }, { w: 'Goldach', s: 'Goldach', t: 5.8, at: Date.now() - 6e5, km: 22 }], lake: { w: 'Bodensee', km: 10, t: 6.5, at: Date.now() } };
function database(u, method){
  if(method === 'OPTIONS') return '';
  if(u.pathname.endsWith('/places')) return PLACES;
  if(u.pathname.endsWith('/content')) return [{ tip: STATE.tip, partner: STATE.partner, app_link: '', store_url: '', push_public_key: '' }];
  if(u.pathname.endsWith('/air_days')) return DAYS;
  if(u.pathname.endsWith('/functions/v1/weather-days')) return u.far === false || !PLACES.some(p => p.id === u.searchParams.get('ort')) ? undefined : FAR;
  if(u.pathname.endsWith('/functions/v1/water')) return u.water || undefined;
  if(u.pathname.endsWith('/weekly_tips')) return [{ week: isoWeek(new Date(day(0) + 'T12:00:00')), title: 'Tipp zum Testen', text: 'Ein kurzer Text.' }];
}
function geosphere(u){
  const station = u.pathname.includes('station'), now = station || u.pathname.includes('nowcast'), step = station ? HOUR / 6 : now ? HOUR / 4 : HOUR, n = station ? 1 : now ? 13 : 61;   // Messwerte alle 10 Minuten
  const from = u.searchParams.get('start'), t0 = now ? Math.floor(Date.now() / step) * step : from ? Date.parse(from + 'Z') : Date.parse(day(0) + 'T00:00:00Z') - HOUR, ts = Array.from({ length: n }, (_, i) => new Date(t0 + i * step).toISOString().slice(0, 16) + '+00:00');
  const P = {}; for(const k of u.searchParams.get('parameters').split(',')) P[k] = { data: ts.map(() => VAL[k]) };
  if(station) return { timestamps: ts, features: u.searchParams.get('station_ids').split(',').map((id, i) => ({ properties: { station: id, parameters: { ...P, TL: { data: [i ? VAL.TL + VAL.hill : VAL.TL] } } } })) };      // zuerst die Station im Tal, dann die am Hang
  return { reference_time: ts[0], timestamps: ts, features: (u.searchParams.getAll('lat_lon').length ? u.searchParams.getAll('lat_lon') : [0]).map(() => ({ properties: { parameters: P } })) };
}

/* ---------- Server und Browser ---------- */
const TYPE = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2', webmanifest: 'application/manifest+json', svg: 'image/svg+xml' };
const extra = {};   // Seiten, die es nur im Test gibt
let chrome, server, base, online = true, lag = 0;      // lag: So viele Millisekunden später kommt der Programmteil „Eisbad“, der erst beim Öffnen lädt
before(async () => {
  if(!ready) return;
  server = createServer(async (q, r) => {
    if(lag && /ice-ui-/.test(q.url)) await new Promise(ok => setTimeout(ok, lag));
    const f = 'dist' + decodeURI(new URL(q.url, 'http://x').pathname).replace(/^\/atemwetter/, '').replace(/\/$/, '/index.html');
    if(!online) return q.socket.destroy();
    const own = extra[q.url.split('/').pop()]; if(own){ r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return r.end(own); }
    if(!existsSync(f) || !statSync(f).isFile()){ r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPE[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); r.end(readFileSync(f));
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); base = 'http://localhost:' + server.address().port + '/atemwetter/';
  chrome = await openChrome();
});
after(async () => { if(chrome) await chrome.close(); if(server){ server.closeAllConnections(); server.close(); } });

/** Neues Fenster. down: Datenbank und GeoSphere sind nicht erreichbar. noApp: Das Programm lässt sich nicht laden. hang: Für diesen Ort kommt nie eine Antwort.
    slow: Die Datenbank antwortet erst nach so vielen Millisekunden. site: Was die veröffentlichte Website liefert (nur die Apps fragen dort nach);
    null: nicht erreichbar, undefined: keine Antwort. */
async function visit({ width = 390, height = 844, down = false, noApp = false, hang = null, outside = false, slow = 0, site = () => null, forecast = () => 'ok', points = () => 'ok', far = true, water = WATER } = {}){
  const errors = [], asked = [], maps = [], p = await chrome.page(async (m, e, cmd) => {
    if(m === 'Runtime.exceptionThrown') errors.push(e.exceptionDetails.exception?.description || e.exceptionDetails.text);
    if(m !== 'Fetch.requestPaused') return;
    const u = Object.assign(new URL(e.request.url), { far, water }), answer = (how, o) => cmd('Fetch.' + how, { requestId: e.requestId, ...o }).catch(() => {});   // Fenster inzwischen geschlossen
    if(u.origin === new URL(base).origin) return noApp && u.pathname.endsWith('.js') ? answer('fulfillRequest', { responseCode: 404 }) : answer('continueRequest');
    if(e.request.method === 'GET') asked.push(u.pathname.split('/').pop());
    if(hang && u.search.includes('place_id=eq.' + hang)) return;
    if(u.origin === new URL(SITE_URL).origin || u.hostname === 'github.com'){ const b = site(u); if(b === undefined) return; return b === null ? answer('failRequest', { errorReason: 'InternetDisconnected' }) : answer('fulfillRequest', { responseCode: b ? 200 : 204, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(b).toString('base64') }); }
    if(slow && u.hostname.endsWith('supabase.co')) await new Promise(r => setTimeout(r, slow));
    const f = u.pathname.includes('nwp-v2') ? forecast(asked.filter(x => x.startsWith('nwp-v2')).length) : 'ok'; if(f === 'hang') return; if(f === 'fail') return answer('failRequest', { errorReason: 'ConnectionReset' });
    if(outside && u.hostname.includes('geosphere')) return answer('fulfillRequest', { responseCode: 400, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from('{"detail":"Requested point 53.55,10.0 is outside of dataset bounds!"}').toString('base64') });   // so antwortet GeoSphere außerhalb des Wettergebiets
    const many = u.searchParams.getAll('lat_lon').length; if(u.search.includes('bbox=')) maps.push(u.pathname.split('/').pop().split('-')[0]); else if(many > 1){ maps.push(many); if(points() === 'fail') return answer('failRequest', { errorReason: 'ConnectionReset' }); }      // Regenkarte
    if(!down && u.search.includes('netcdf')) return answer('fulfillRequest', { responseCode: 200, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }], body: karte(u).toString('base64') });
    let body; try { body = down ? undefined : u.hostname.endsWith('supabase.co') ? database(u, e.request.method) : u.hostname.includes('geosphere') && u.search.includes('geojson') ? geosphere(u) : undefined; } catch(err){ errors.push(String(err)); }
    if(body === undefined) return answer('failRequest', { errorReason: 'InternetDisconnected' });
    return answer('fulfillRequest', { responseCode: 200, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Content-Type', value: 'application/json' }], body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)).toString('base64') });
  });
  await p.size(width, height); await p.cmd('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  return { ...p, errors, asked, maps, text: id => p.eval('document.getElementById("' + id + '").textContent.trim().replace(/\\u00a0/g, " ")') };
}
const HEAD = { heute: 'verdict', wetter: 'wx-text', allergie: 'al-verdict', atmen: 'ex-name', copd: 'copd-verdict', asthma: 'as-verdict', eis: 'ice-verdict' };
async function views(p, name){
  for(const [v, id] of Object.entries(HEAD)){
    await p.eval('document.querySelector(\'nav.tabs button[data-view="' + v + '"]\').click()');
    assert.ok(await p.eval('document.getElementById("v-' + v + '").textContent.trim().length > 2'), name + ', ' + v + ': nie leer, auch nicht beim Laden');
    await p.until('(document.getElementById("' + id + '") || { textContent: "" }).textContent.trim().length > 2 && !document.getElementById("v-' + v + '").hidden', name + ': Ansicht ' + v);
    const wide = await p.eval('[document.documentElement, ...document.querySelectorAll("#app *")].filter(e => e.scrollWidth > e.clientWidth + 1 && (e === document.documentElement || /auto|scroll/.test(getComputedStyle(e).overflowX))).map(e => (e.id || e.className || e.tagName) + " " + (e.scrollWidth - e.clientWidth)).join(", ")');
    assert.equal(wide, '', name + ', ' + v + ': zu breit, man müsste seitlich wischen');
    const small = await p.eval('[...document.querySelectorAll("button,select,summary,input:not([type=checkbox])")].filter(b => b.offsetParent && !b.matches(".linkish,.x") && b.getBoundingClientRect().height < 43.5).map(b => (b.id || b.textContent).trim().slice(0, 30)).join(", ")');
    assert.equal(small, '', name + ', ' + v + ': Knöpfe unter 44 Punkten');
  }
  assert.deepEqual(p.errors, [], name + ': Programmfehler');
}

for(const [name, width, height] of [['Handy', 390, 844], ['kleines Handy', 320, 568], ['PC', 1280, 900]]) test('Website am ' + name + ': alle Ansichten', opt, async () => {
  const p = await visit({ width, height }); lag = width === 390 ? 900 : 0; await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte von heute');
  assert.equal(await p.text('tip-title'), 'Tipp zum Testen'); assert.match(await p.text('p-name'), /^Partner-Angebot · MAYOKA/); assert.match(await p.eval('document.title'), /^Atemwetter – /);
  for(const t of ['places', 'content', 'air_days', 'weekly_tips']) assert.equal(p.asked.filter(x => x === t).length, 1, t + ' nur einmal abfragen (früher Abruf in vite.config.js und src/data.js müssen gleich fragen)');
  await views(p, name).finally(() => { lag = 0; }); assert.match(await p.text('wx-src'), /^Gemessen um \d\d:\d\d Uhr, Station Dornbirn$/); await p.close();
});
test('Website, Luftaustausch: zeigt den gemessenen Wind, warnt nur bei belasteter Luft', opt, async () => {
  const was = { ...VAL }, dust = DAYS[0].pm25, see = async (o, pm25) => { Object.assign(VAL, was, o); DAYS[0].pm25 = pm25; const p = await visit(); await p.goto(base); await p.until('/km/.test(document.getElementById("inv-num").textContent)', 'Wind in der Karte Luftaustausch'); await p.until('/lüften/.test(document.getElementById("inv-best").textContent)', 'Lüftungszeit');
    const r = { title: await p.text('h-inv'), when: await p.text('inv-when'), text: await p.text('inv-text'), num: await p.text('inv-num'), best: await p.text('inv-best'), before: await p.text('inv-body'), warn: await p.eval('document.getElementById("inv-box").classList.contains("inv-stark")') };
    const asked = p.asked.length; await p.eval('document.querySelector("#inv-more summary").click()'); await p.until('document.querySelectorAll(".gusts .on").length > 1', 'Balken nach dem Antippen'); r.why = await p.text('inv-body'); assert.equal(p.asked.length, asked, 'Aufklappen lädt nichts nach');
    assert.equal(r.before, '', 'gezeichnet wird erst beim Aufklappen'); assert.match(r.best, /^(Am besten lüften: |Morgen am besten lüften: |Heute nur kurz lüften$|Morgen nur kurz lüften$)/); assert.match(r.why, /Böen je Stunde in km\/h/); assert.match(r.why, /Im Tal hat es 4°, am Hang \(.+\) /);
    await p.eval('document.querySelector(\'nav.tabs button[data-view="copd"]\').click()'); r.copd = await p.eval('/Kaum Luftaustausch/.test(document.getElementById("v-copd").textContent)'); assert.deepEqual(p.errors, []); await p.close(); return r; };
  try {
    const [calm, windy] = [{ ff: .5, fx: 1.5, FF: .4, FFX: 1.2, hill: 2 }, { ff: 3.4, fx: 8, FF: 3, FFX: 8.3 }];
    let r = await see(calm, 22); assert.equal(r.title, 'Kaum Luftaustausch'); assert.match(r.when, /jetzt$/); assert.ok(r.warn && r.copd); assert.match(r.why, /am Hang \(.+\) 6°\. Oben ist es nicht kälter\. Das wirkt wie ein Deckel über dem Tal\./); assert.match(r.num, /^Jetzt: Wind 2 km\/h · Böen bis 5 km\/h$/);
    r = await see(calm, 3); assert.equal(r.title, 'Kaum Luftaustausch'); assert.ok(!r.warn && !r.copd, 'saubere Luft: keine Warnung');
    r = await see(windy, 22); assert.equal(r.title, 'Guter Luftaustausch', 'die Vorhersage vom Morgen sagt „kaum“, gemessen weht Wind'); assert.ok(!r.warn && !r.copd); assert.match(r.num, /Böen bis 30 km\/h/);
  } finally { Object.assign(VAL, was); DAYS[0].pm25 = dust; }
});
test('Website, Lüftungszeit: wartet auf die genaue Vorhersage, statt mit dem Ersatz eine Zeit zu nennen, die sich gleich ändert', opt, async () => {
  const p = await visit({ forecast: n => n === 1 ? 'hang' : 'ok' }); await p.goto(base); await p.until('document.getElementById("wx-line-d").children.length > 2', 'Tage vom Deutschen Wetterdienst');
  assert.equal(await p.text('inv-best'), 'Beste Lüftungszeit wird geladen …'); await p.until('/lüften/.test(document.getElementById("inv-best").textContent)', 'Lüftungszeit nach dem zweiten Versuch', 9000); assert.deepEqual(p.errors, []); await p.close();
});
test('Allergie: Arten mit Tageswerten und Arten aus dem Blüh-Kalender sind klar getrennt, der Rest ist zugeklappt', opt, async () => {
  const p = await visit(), names = q => p.eval('[...document.querySelectorAll(' + JSON.stringify(q) + ')].filter(e => e.checkVisibility()).map(e => e.textContent).join(",")'), tap = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').click()');
  await p.goto(base + '#allergie'); await p.until('document.getElementById("al-table").rows.length > 1', 'Pollentabelle');
  assert.equal(await names('#al-chips .chip'), 'Erle,Birke,Gräser,Beifuß,Ambrosia'); assert.equal(await p.eval('document.querySelectorAll("#al-more .chip").length'), 25); assert.equal(await p.eval('/Vorhersage|Kalender/.test(document.getElementById("al-table").textContent)'), false);
  await tap('#al-more summary'); await tap('#al-more [data-k="hazel"]'); await tap('#al-chips [data-k="birch"]');
  assert.match(await p.text('al-more'), /Gewählt: Hasel/); assert.equal(await names('#al-table tbody th'), 'Birke'); assert.equal(await names('#al-cal .cal-jump b'), 'Hasel'); assert.equal(await p.eval('document.getElementById("al-more").open'), true, 'bleibt beim Auswählen offen');
  await tap('#al-cal .cal-jump'); await p.until('document.querySelector("#al-season .s-btn[data-n=hazel]").getAttribute("aria-expanded") === "true"', 'Sprung in den Blüh-Kalender');
  await tap('#al-chips [data-k="birch"]'); assert.equal(await p.text('h-al-days'), 'Jetzt im Blüh-Kalender', 'nur Kalender-Arten: keine leere Tabelle'); assert.equal(await p.eval('document.getElementById("al-table").checkVisibility()'), false);
  await tap('#al-more [data-k="hazel"]'); await p.eval('(m => { m.value = 11; m.dispatchEvent(new Event("input")); })(document.getElementById("al-month"))'); await tap('#al-rest summary'); await tap('#al-rest .s-btn'); assert.equal(await p.eval('document.querySelectorAll("#al-rest .sd").length'), 1);
  assert.equal(await p.eval('document.getElementById("al-rest").open'), true); assert.deepEqual(p.errors, []); await p.close();
});
test('Atmen: Übung aus COPD öffnen, starten, beenden; die Einschlaf-Atmung verdunkelt den Bildschirm', opt, async () => {
  const p = await visit(), tap = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').click()'), on = q => p.eval('document.querySelector(' + JSON.stringify(q + ' [aria-pressed=true]') + ').textContent');
  await p.goto(base + '#copd'); await p.until('document.getElementById("copd-verdict").textContent.length > 2 && document.getElementById("copd-factors").children.length', 'COPD'); assert.equal(await p.eval('performance.getEntriesByType("resource").some(r => /breath-ui/.test(r.name))'), false, 'Übungen laden erst beim Öffnen');
  await tap('#copd-ex [data-ex=gehen]'); await p.until('document.getElementById("ex-name").textContent === "Atmen beim Gehen"', 'gewählte Übung'); assert.equal(await on('#ex-goals'), 'COPD'); assert.equal(await on('#ex-chips'), 'Beim Gehen'); assert.equal(await p.eval('document.getElementById("ex-warn").checkVisibility()'), true);
  await tap('#start'); assert.equal(await p.text('phase'), 'Ein: 2 Schritte'); assert.equal(await p.text('remain'), 'noch 1:00 min'); await p.until('document.getElementById("phase").textContent === "Aus: 4 Schritte"', 'zweiter Teil'); await tap('#start'); assert.equal(await p.text('phase'), 'Bereit');
  await tap('#ex-goals [data-id=ruhe]'); await tap('#ex-chips [data-id=schlaf]'); await tap('#start'); assert.equal(await p.eval('getComputedStyle(document.getElementById("breath")).backgroundColor'), 'rgb(0, 0, 0)'); assert.equal(await p.eval('document.getElementById("breath").getBoundingClientRect().height'), 844); assert.equal(await p.text('count'), '');
  await p.eval('location.hash = "heute"'); await p.until('!document.getElementById("v-heute").hidden', 'Zurück-Taste'); assert.equal(await p.eval('document.documentElement.className'), ''); await p.eval('location.hash = "atmen"'); await p.until('!document.getElementById("v-atmen").hidden', 'Atmen'); assert.equal(await p.text('start'), 'Starten', 'Übung beendet');
  await tap('#ex-goals [data-id=asthma]'); await tap('#ex-view .go-row'); assert.equal(await p.eval('document.getElementById("v-asthma").hidden'), false); assert.deepEqual(p.errors, []); await p.close();
});
test('Eisbad: Wasser und Dauer einstellen, Zeitgeber mit Ende und Aufwärmen, Sicherheit immer sichtbar', opt, async () => {
  const p = await visit(), tap = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').click()'), seen = q => p.eval('[...document.querySelectorAll(' + JSON.stringify(q) + ')].every(e => e.checkVisibility())'), skip = s => p.eval('(() => { const d = Date.now.bind(Date); Date.now = () => d() + ' + s * 1000 + '; })()');
  await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte'); assert.ok(!p.asked.includes('water')); assert.equal(await p.eval('performance.getEntriesByType("resource").some(r => /ice-ui/.test(r.name))'), false, 'lädt erst beim Öffnen');
  await p.eval('location.hash = "eis"'); await p.until('/Wetter|nur kurz|besser nicht/.test((document.getElementById("ice-verdict") || {}).textContent)', 'Urteil zum Wetter'); await p.until('/Bodensee/.test(document.getElementById("ice-water-s").textContent)', 'Wassertemperaturen');
  assert.match(await p.text('ice-lede'), /^Am besten (jetzt bis|\d+ bis) \d+ Uhr\. Die Luft hat dann rund −?\d+°\./); assert.equal(await p.text('ice-water-s'), 'Bodensee 6,5° (berechnet), Rhein 5,4°'); assert.match(await p.text('ice-water-b'), /Berechnet, nicht gemessen.*Gemessen um \d\d:\d\d Uhr, 8 km entfernt.*Bade nicht in Flüssen/);
  assert.equal(await p.text('ice-temp'), '6°'); assert.equal(await p.text('ice-temp-s'), 'Bodensee, berechnet'); assert.equal(await p.text('ice-dur'), '1:00'); assert.match(await p.text('ice-max'), /^Bei 6° raten wir zu höchstens 1 Minute\. Für den Anfang ist das sehr kalt/);
  await tap('[data-s="dur+"]'); assert.equal(await p.text('ice-dur'), '1:30'); assert.match(await p.text('ice-max'), /^Das ist zu lang\./); await tap('#ice-level [data-id=oft]'); assert.equal(await p.text('ice-dur'), '3:00'); for(let i = 0; i < 2; i++) await tap('[data-s="temp-"]'); assert.equal(await p.text('ice-dur'), '2:00', 'kälter heißt kürzer'); assert.equal(await p.text('ice-temp-s'), 'Selbst eingestellt');
  assert.ok(await seen('#ice-safe, #ice-safe p, #ice-safe li'), 'Sicherheit ist nie zugeklappt'); assert.match(await p.text('ice-safe'), /Nie allein.*Asthma oder COPD.*Notruf 144 \(Deutschland: 112\)/); assert.equal(await p.eval('document.querySelectorAll("#v-eis details[open]").length'), 0, 'Einzelheiten zugeklappt'); assert.equal(await p.eval('document.querySelectorAll("#v-eis details").length'), 7);
  await p.eval('(() => { const c = document.getElementById("ice-clock"); window.seen = []; new MutationObserver(() => window.seen.push(c.textContent)).observe(c, { childList: true }); })()');
  await tap('#ice-go'); assert.equal(await p.text('ice-stage'), 'Gleich geht es los'); assert.equal(await p.text('ice-clock'), '20'); assert.equal(await p.text('ice-go'), 'Abbrechen'); assert.equal(await p.eval('document.getElementById("ice-set").checkVisibility()'), false); assert.ok(await seen('#ice-safe'));
  await p.until('window.seen.length >= 4', 'zählt herunter'); assert.equal(await p.eval('window.seen.slice(0, 4).join()'), '20,19,18,17', 'jede Sekunde wird gezeigt, auch vor dem Hineingehen');
  await skip(27); await p.until('document.getElementById("ice-stage").textContent === "Kälteschock"', 'erste Phase'); assert.match(await p.text('ice-clock'), /^1:(4[5-9]|50)$/); await skip(60); await p.until('/ruhiger/.test(document.getElementById("ice-stage").textContent)', 'zweite Phase');
  await skip(60); await p.until('document.getElementById("ice-stage").textContent === "Geh jetzt heraus"', 'Ende'); assert.match(await p.text('ice-clock'), /^\+0:\d\d$/); await tap('#ice-go'); assert.match(await p.text('ice-clock'), /^2:\d\d$/); assert.match(await p.text('ice-say'), /^Jetzt aufwärmen/); await tap('#ice-go'); assert.equal(await p.text('ice-go'), 'Starten');
  await tap('#ice-go'); await p.eval('location.hash = "heute"'); await p.until('!document.getElementById("v-heute").hidden', 'Heute'); await p.eval('location.hash = "eis"'); await p.until('!document.getElementById("v-eis").hidden', 'Eisbad'); assert.equal(await p.text('ice-go'), 'Starten', 'Verlassen beendet den Zeitgeber'); assert.equal(await p.text('ice-temp'), '4°', 'eigene Temperatur bleibt für heute');
  await tap('#v-eis .go-row'); await p.until('document.getElementById("ex-name").textContent === "Ruhige Atmung"', 'Übung'); assert.equal(p.asked.filter(x => x === 'water').length, 1, 'nur ein Abruf'); assert.deepEqual(p.errors, []); await p.close();
});
test('Eisbad: ohne Messwerte und mit Asthma ehrlich', opt, async () => {
  const p = await visit({ water: false }); await p.goto(base); await p.eval('localStorage.setItem("aw-profile", \'{"asthma":true}\')'); await p.goto(base + '?neu#eis'); await p.until('/erreichbar/.test((document.getElementById("ice-water-s") || {}).textContent)', 'Hinweis'); assert.equal(await p.text('ice-temp-s'), 'Bitte messen und einstellen');
  assert.equal(await p.eval('document.getElementById("ice-own").checkVisibility()'), true); assert.match(await p.text('ice-own'), /^Du hast Asthma angegeben\. .*wenn es deine Praxis erlaubt\.$/); assert.deepEqual(p.errors, []); await p.close();
  const q = await visit({ water: { rows: [], lake: null } }); await q.goto(base + '#eis'); await q.until('/Keine Messwerte/.test((document.getElementById("ice-water-s") || {}).textContent)', 'keine Messwerte'); assert.match(await q.text('ice-water-b'), /^Für deine Gegend gibt es keine frei nutzbaren Messwerte\./); assert.doesNotMatch(await q.text('ice-water-b'), /Quelle|Bodensee/); assert.deepEqual(q.errors, []); await q.close();
});
test('Aufklappen: Warnzeichen und Werte über dem Richtwert stehen immer sichtbar da, Unauffälliges ist zugeklappt', opt, async () => {
  const dust = DAYS[0].pm25, seen = (p, q) => p.eval('[...document.querySelectorAll(' + JSON.stringify(q) + ')].filter(e => e.checkVisibility()).map(e => e.textContent).join("|")');
  try { for(const pm25 of [3, 22]){ DAYS[0].pm25 = pm25; const p = await visit(); await p.goto(base); await p.until('document.getElementById("air-sum").textContent', 'Luftwerte'); const over = await seen(p, '#v-heute #pollutants .name b'); assert.equal(over, pm25 > 15 ? 'Feinstaub PM2,5' : '', 'nur was über dem Richtwert liegt'); assert.match(await p.text('air-sum'), pm25 > 15 ? /^Über dem Richtwert/ : /^Alle Werte liegen unter/);
    for(const v of ['copd', 'as']){ await p.eval('location.hash = "' + (v === 'as' ? 'asthma' : v) + '"'); await p.until('document.getElementById("' + v + '-factors").children.length', v); assert.equal(/Feinstaub PM2,5/.test(await seen(p, '#' + v + '-factors > .row b')), pm25 > 15); assert.match(await seen(p, '#v-' + (v === 'as' ? 'asthma' : v) + ' .inv-stark'), /Notruf 144/); assert.equal(await p.eval('!document.querySelector("details .inv-stark")'), true); }
    assert.deepEqual(p.errors, []); await p.close(); } } finally { DAYS[0].pm25 = dust; }
});
test('Website, Stromsparen: lädt Wetter und Karte nur, wenn man sie sieht; in Ruhe bewegt sich nichts', opt, async () => {
  const p = await visit(), wx = () => p.asked.filter(x => /nowcast|tawes|nwp|ensemble|weather-days/.test(x)), rest = ms => new Promise(r => setTimeout(r, ms)), tab = v => p.eval('document.querySelector(\'nav.tabs button[data-view="' + v + '"]\').click()');
  await p.goto(base + '#atmen'); await p.until('document.getElementById("ex-name").textContent', 'Übung'); await rest(1200); assert.ok(p.asked.includes('air_days')); assert.deepEqual(wx(), [], 'unter „Atmen“ braucht es kein Wetter');
  await tab('heute'); await p.until('document.getElementById("wx-line-d").children.length > 2', 'Wetter nach dem Wechsel'); const n = wx().length; assert.equal(n, 5, 'jede Quelle einmal');
  await tab('wetter'); await p.until('document.getElementById("wx-dlist").children.length > 5', 'Vorhersage'); await rest(600); assert.deepEqual(p.maps, [], 'Karte liegt noch unter dem Rand');
  for(const v of Object.keys(HEAD)){ await tab(v); await rest(120); assert.equal(await p.eval('document.getAnimations().filter(a => a.playState === "running").length'), 0, v + ': keine Bewegung in Ruhe'); }
  assert.equal(wx().length, n, 'Wechseln lädt nichts doppelt'); await tab('wetter'); await p.eval('document.getElementById("wx-map").scrollIntoView()'); await p.until('!document.getElementById("wx-map-box").hidden', 'Karte beim Hinscrollen');
  assert.deepEqual(p.maps.sort(), ['ensemble', 'nowcast']); assert.deepEqual(p.errors, []); await p.close();
});
test('Einstieg über einen Link wie „…/#allergie“: vollständige Seite samt Fußzeile', opt, async () => {
  const p = await visit(); await p.goto(base + '#allergie'); await p.until('document.getElementById("al-table").rows.length > 1', 'Pollentabelle');
  assert.match(await p.text('foot-actions'), /weiterempfehlen/); assert.equal(await p.eval('document.getElementById("app").classList.contains("start")'), false); assert.equal(await p.eval('getComputedStyle(document.querySelector("footer")).visibility'), 'visible');
  assert.deepEqual(p.errors, []); await p.close();
});
test('Anderer Ort gewählt, während der erste noch lädt: vollständige Seite', opt, async () => {
  const p = await visit({ hang: 'dornbirn' }); await p.goto(base); await p.until('document.getElementById("place-list") && document.getElementById("place-btn").getAttribute("aria-label").includes("Dornbirn")', 'Start ohne Werte', 9000);
  await p.eval('document.getElementById("place-btn").click()'); await p.eval('document.querySelector(\'#place-list [data-id="bregenz"]\').click()');
  await p.until('document.getElementById("aqi-val").textContent === "47" && document.getElementById("place-label").textContent === "Bregenz"', 'Werte für Bregenz');
  assert.equal(await p.eval('["start", "busy", "no-day"].filter(c => document.getElementById("app").classList.contains(c)).join()'), ''); assert.equal(await p.eval('getComputedStyle(document.getElementById("tip-title").closest("#v-heute > *")).visibility'), 'visible');
  assert.deepEqual(p.errors, []); await p.close();
});
test('Tagesverlauf: Beschriftung am Handy groß genug und ohne Überlappung', opt, async () => {
  for(const width of [320, 390]){
    const p = await visit({ width }); await p.goto(base); await p.until('document.querySelector("#spark text, .spark text, svg text")', 'Tagesverlauf');
    const [count, low, clash] = await p.eval('(() => { const t = [...document.querySelectorAll("svg text")].filter(e => e.textContent.trim() && e.getBoundingClientRect().width).map(e => ({ s: e.textContent, r: e.getBoundingClientRect() })); return [t.length, Math.min(...t.map(x => x.r.height)), t.flatMap((a, i) => t.slice(i + 1).filter(b => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 3 && b.r.top < a.r.bottom - 3).map(b => a.s + "/" + b.s))]; })()');
    assert.ok(count >= 5, 'Beschriftung ist da'); assert.ok(low >= 11, width + ' px: Schrift nur ' + low + ' hoch'); assert.deepEqual(clash, [], width + ' px'); await p.close();
  }
});
test('Verwaltung: eigener Programmteil, erst auf Wunsch geladen, zeigt die Anmeldung', opt, async () => {
  const p = await visit(), parts = () => p.eval('performance.getEntriesByType("resource").filter(r => /admin/.test(r.name)).length');
  await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte von heute'); assert.equal(await parts(), 0, 'Besucher laden die Verwaltung nicht');
  await p.eval('document.getElementById("open-admin").click()'); await p.until('document.getElementById("d-send-link") && document.getElementById("d-send-link").offsetParent !== null', 'Anmeldung');
  assert.equal(await p.eval('document.getElementById("d-admin").offsetParent === null'), true, 'ohne Anmeldung nichts zu ändern'); assert.equal(await p.eval('document.documentElement.scrollWidth <= innerWidth'), true);
  await p.eval('document.getElementById("close-dash").click()'); assert.equal(await p.eval('document.getElementById("app").offsetParent !== null || !document.getElementById("app").hidden'), true); assert.deepEqual(p.errors, []); await p.close();
});
test('Datenbank und GeoSphere nicht erreichbar: ehrlicher Hinweis, Übungen gehen trotzdem', opt, async () => {
  const p = await visit({ down: true }); await p.goto(base); await p.until('document.getElementById("verdict").textContent === "Keine Werte"', 'Hinweis „Keine Werte“', 15000);
  assert.equal(await p.eval('document.querySelector("#v-heute .day-retry").offsetParent !== null'), true, '„Nochmals versuchen“ ist da'); assert.equal(await p.eval('document.getElementById("aqi-val").offsetParent === null'), true, 'kein alter Indexwert sichtbar');
  await p.eval('document.querySelector(\'nav.tabs button[data-view="atmen"]\').click()'); await p.until('document.getElementById("ex-name").textContent === "Ruhige Atmung"', 'Übung ohne Daten'); assert.deepEqual(p.errors, []); await p.close();
});
test('Ort ohne Wetterdaten (z. B. Hamburg): Hinweis und UV-Index ohne leere Lücke, kein zweiter Versuch', opt, async () => {
  const p = await visit({ outside: true, far: false }); await p.goto(base + '#wetter');
  await p.until('/keine Wetterdaten/.test(document.getElementById("wx-status").textContent)', 'Hinweis');
  assert.match(await p.text('wx-uv-n'), /^\d+$/); const gap = await p.eval('document.getElementById("h-wx-uv").getBoundingClientRect().top - document.getElementById("wx-status").getBoundingClientRect().bottom');
  assert.ok(gap > 0 && gap < 45, 'Abstand ' + gap); assert.equal(await p.eval('document.getElementById("wx-line").hidden'), true, 'keine Wetterzeile auf „Heute“');
  const before = p.asked.filter(x => /1km|10min/.test(x)).length; assert.ok(before > 0);
  await p.goto(base + '?neu#wetter'); await p.until('/keine Wetterdaten/.test(document.getElementById("wx-status").textContent)', 'Hinweis beim zweiten Besuch'); assert.equal(p.asked.filter(x => /1km|10min/.test(x)).length, before, 'für 30 Tage gemerkt');
  assert.deepEqual(p.errors, []); await p.close();
});
test('Vorhersage lässt auf sich warten: Messwerte sofort, ehrlicher Hinweis, zweite Abfrage hilft', opt, async () => {
  const p = await visit({ far: false, forecast: nr => nr === 1 ? 'hang' : 'ok' }); await p.goto(base + '#wetter');
  await p.until('!document.getElementById("wx-now").hidden', 'Messwerte'); assert.equal(await p.text('wx-day-t'), 'Die Vorhersage wird geladen …'); assert.equal(await p.text('wx-line-s'), 'Die Vorhersage wird geladen …'); assert.equal(await p.text('wx-status'), '');
  const y = 'Math.round(document.getElementById("wx-map").getBoundingClientRect().top)', before = await p.eval(y);
  await p.until('/Grad/.test(document.getElementById("wx-day-t").textContent)', 'Vorhersage nach der zweiten Abfrage'); assert.equal(p.asked.filter(x => x.startsWith('nwp-v2')).length, 2);
  assert.match(await p.text('wx-line-s'), /Regen/); assert.ok(Math.abs(await p.eval(y) - before) < 30, 'die Seite springt nicht'); assert.deepEqual(p.errors, []); await p.close();
});
test('Vorhersage fällt aus: Messwerte bleiben, „Nochmals versuchen“ holt sie nach', opt, async () => {
  let down = true; const p = await visit({ far: false, forecast: () => down ? 'fail' : 'ok' }); await p.goto(base + '#wetter');
  await p.until('!document.getElementById("wx-retry").hidden', 'Knopf'); assert.equal(await p.text('wx-status'), 'Die Vorhersage kann gerade nicht geladen werden.'); assert.match(await p.text('wx-line-s'), /nicht erreichbar/); assert.equal(await p.eval('document.getElementById("wx-days").hidden && document.getElementById("wx-line-d").hidden'), true, 'keine leeren Tage');
  down = false; await p.eval('document.getElementById("wx-retry").click()'); await p.until('/Grad/.test(document.getElementById("wx-day-t").textContent)', 'Vorhersage'); assert.equal(await p.eval('document.getElementById("wx-retry").hidden'), true); assert.deepEqual(p.errors, []); await p.close();
});
test('Kopf der Seite: alle sieben Ansichten in einer Zeile, wenig Höhe, nichts abgeschnitten', opt, async () => {
  for(const width of [320, 390, 768]){
    const p = await visit({ width }); await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte');
    const k = await p.eval('(() => { const b = [...document.querySelectorAll("nav.tabs button")], r = b.map(x => x.getBoundingClientRect()); return { n: b.length, rows: new Set(r.map(x => Math.round(x.top))).size, cut: b.filter(x => x.scrollWidth > x.clientWidth).length, top: document.getElementById("v-heute").getBoundingClientRect().top }; })()');
    assert.equal(k.n, 7); assert.equal(k.rows, 1, width + ': eine Zeile'); assert.equal(k.cut, 0, width + ': abgeschnitten'); assert.ok(k.top < 150, width + ': Kopf zu hoch, ' + k.top);
    await p.eval('document.documentElement.style.fontSize = "130%"'); const big = await p.eval('[...document.querySelectorAll("nav.tabs button")].filter(x => x.scrollWidth > x.clientWidth).length + Math.max(0, document.documentElement.scrollWidth - innerWidth)'); assert.equal(big, 0, width + ': große Schrift');
    assert.deepEqual(p.errors, []); await p.close();
  }
});
const DAYBTN = '[...document.querySelectorAll("#wx-dlist button")]';
test('Vorhersage: Verlauf, Pfeile und Tage zum Antippen; am Handy sieben Tage, am PC neun', opt, async () => {
  for(const width of [320, 390, 1280]){
    const n = width > 600 ? 9 : 7, p = await visit({ width }); await p.goto(base + '#wetter'); await p.until(DAYBTN + '.length === ' + n, n + ' Tage'); await p.until('/ab|Heute/.test(document.getElementById("wx-day-h").textContent) && document.querySelectorAll(".wx-ch-b > span").length === 24', '24 Stunden');
    assert.match(await p.text('wx-day-h'), /^Heute( ab \d+ Uhr)?$/); assert.equal(await p.eval('document.getElementById("wx-prev").getAttribute("aria-disabled")'), 'true', 'vor heute gibt es nichts');
    await p.eval(DAYBTN + '[5].click()'); assert.match(await p.text('wx-day-t'), /^Schnee am Vormittag und am Nachmittag\. Zusammen etwa 7 mm\. .* −12 bis 3 Grad\.$/); assert.match(await p.text('wx-day-m'), /Neuschnee\. .*ändert sich.*Quelle: Deutscher Wetterdienst\.$/); assert.equal(await p.text('wx-ch-k'), 'Regen oder Schnee erwartetmöglich');
    assert.equal(await p.eval('document.querySelectorAll(".wx-ch-s").length + "/" + document.querySelectorAll("#wx-ch-h span").length + "/" + document.querySelectorAll(".wx-ch-b > span").length'), '6/6/24');
    // Eine Stunde antippen, dann mit den Pfeiltasten weiter
    await p.eval('(() => { const b = document.getElementById("wx-ch"), r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width * 9.5 / 24, clientY: r.top + 60 })); })()'); assert.equal(await p.text('wx-ch-r'), '9 bis 10 Uhr: −3°, leichter Schneefall, 0,5 mm');
    await p.eval('document.getElementById("wx-ch").dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })); document.getElementById("wx-ch").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))'); assert.match(await p.text('wx-ch-r'), /^22 bis 23 Uhr: −2°, bedeckt$/); assert.equal(await p.eval('document.getElementById("wx-ch").getAttribute("aria-valuetext").replace(/\\u00a0/g, " ")'), await p.text('wx-ch-r'));
    const top = 'Math.round(document.getElementById("wx-dlist").getBoundingClientRect().top - document.getElementById("wx-ch").getBoundingClientRect().top)', y = await p.eval(top), h = await p.text('wx-day-h'); await p.eval('document.getElementById("wx-next").click()'); assert.notEqual(await p.text('wx-day-h'), h); assert.equal(await p.eval(top), y, 'die Tage bleiben unter dem Finger'); assert.equal(await p.eval(DAYBTN + '.findIndex(b => b.getAttribute("aria-pressed") === "true")'), 6); assert.equal(await p.eval('document.getElementById("wx-ch-r").hidden'), true, 'neuer Tag, keine Stunde gewählt');
    assert.equal(await p.eval('document.getElementById("wx-next").getAttribute("aria-disabled")'), String(n === 7)); await p.eval('document.getElementById("wx-prev").click()'); assert.equal(await p.text('wx-day-h'), h);
    const cut = 'Math.max(0, document.documentElement.scrollWidth - innerWidth) + [...document.querySelectorAll(".wx-strip b, .wx-strip .hi, .wx-dh h2")].filter(b => b.offsetParent && b.getBoundingClientRect().width > b.parentElement.getBoundingClientRect().width + 1).length', apart = '(() => { const r = [...document.querySelectorAll("#wx-ch-h span")].map(x => x.getBoundingClientRect()); return r.every((x, i) => !i || x.left >= r[i - 1].right); })()';
    assert.equal(await p.eval('new Set(' + DAYBTN + '.map(b => Math.round(b.getBoundingClientRect().top))).size'), 1, 'alle in einer Zeile'); assert.equal(await p.eval(cut), 0, width + ': abgeschnitten'); assert.ok(await p.eval(apart), width + ': Uhrzeiten überlappen');
    await p.eval('document.documentElement.style.fontSize = "130%"'); assert.equal(await p.eval(cut), 0, width + ': große Schrift'); assert.ok(await p.eval(apart), width + ': Uhrzeiten überlappen bei großer Schrift');
    assert.equal(p.asked.filter(x => x === 'weather-days').length, 1); assert.deepEqual(p.errors, []); await p.close();
  }
  const p = await visit({ far: false }); await p.goto(base + '#wetter'); await p.until(DAYBTN + '.length >= 2', 'Tage von GeoSphere'); assert.ok(await p.eval(DAYBTN + '.length') <= 3); assert.equal(await p.eval('document.getElementById("wx-ch").hidden'), false); assert.deepEqual(p.errors, []); await p.close();
});
test('Ort ohne Wetterdaten von GeoSphere: Die Vorhersage des Deutschen Wetterdienstes ist trotzdem da', opt, async () => {
  const p = await visit({ outside: true }); await p.goto(base); await p.until('document.querySelectorAll("#wx-line-d button").length === 5', 'Tage auf „Heute“'); assert.ok((await p.text('wx-line-s')).length > 15);
  await p.eval('document.getElementById("wx-open").click()'); await p.until(DAYBTN + '.length === 7', 'Tage'); assert.match(await p.text('wx-day-h'), /^Heute/); assert.match(await p.text('wx-day-m'), /Quelle: Deutscher Wetterdienst\.$/); assert.deepEqual(p.errors, []); await p.close();
});
test('Startseite: einen Tag antippen öffnet „Wetter“ mit diesem Tag', opt, async () => {
  const p = await visit({ width: 320 }); await p.goto(base); await p.until('document.querySelectorAll("#wx-line-d button").length === 5', 'Tage auf „Heute“');
  const say = await p.eval('document.querySelectorAll("#wx-line-d button")[1].getAttribute("aria-label")'); assert.match(say, /^[A-Z][a-z]+, \d+\. [A-Zä-ü][a-zä-ü]+: .+ bis .+°, /); assert.doesNotMatch(say, /undefined|NaN|null/);
  await p.eval('document.querySelectorAll("#wx-line-d button")[1].click()'); await p.until('!document.getElementById("v-wetter").hidden && ' + DAYBTN + '.length === 7', 'Tag in „Wetter“');
  assert.ok(say.startsWith(await p.text('wx-day-h')), 'der angetippte Tag'); assert.match(await p.text('wx-day-t'), /Grad\.$/); assert.equal(await p.eval('document.querySelectorAll("#wx-dlist [aria-pressed=true]").length'), 1);
  await p.eval('document.querySelector("#wx-dlist button").click()'); assert.match(await p.text('wx-day-h'), /^Heute/); assert.deepEqual(p.errors, []); await p.close();
});
/* ---------- Regenkarte ---------- */
async function openMap(o = {}){
  const p = await visit(o); await p.goto(base + (o.page || '') + '#wetter'); await p.until('!document.getElementById("wx-map").hidden', 'Regenkarte im Wetter'); await p.eval('document.getElementById("wx-map").scrollIntoView()');
  await p.until('!document.getElementById("wx-map-box").hidden', 'Regenkarte'); await p.until('document.getElementById("wx-map-t").textContent', 'Bild');
  const $ = id => 'document.getElementById("wx-map-' + id + '")', wait = ms => new Promise(r => setTimeout(r, ms)), rest = () => wait(330);          // Übergang: 0,2 Sekunden
  return { ...p, $, wait, rest, async tap(id){ await p.eval($(id) + '.click()'); await rest(); }, pic: () => p.eval($('c') + '.toDataURL()'), shown: id => p.eval('!' + $(id) + '.hidden && ' + $(id) + '.offsetParent !== null'), off: id => p.eval($(id) + '.getAttribute("aria-disabled") === "true"'),
    /** Farbe an einer Stelle der Karte, x und y von 0 bis 1 */ color: (x, y) => p.eval('(() => { const c = ' + $('c') + '; return [...c.getContext("2d").getImageData(c.width * ' + x + ', c.height * ' + y + ', 1, 1).data].slice(0, 3); })()') };
}
test('Regenkarte: Knöpfe vergrößern, verkleinern und stellen zurück; der Umkreis lädt erst bei Bedarf', opt, async () => {
  const p = await openMap({ width: 320, height: 568 }), start = await p.pic(); assert.deepEqual(p.maps.sort(), ['ensemble', 'nowcast']); assert.equal(await p.shown('home'), false);
  assert.equal(await p.eval('document.documentElement.scrollWidth <= innerWidth'), true); assert.equal(await p.eval('[...document.querySelectorAll("#wx-map button")].filter(b => b.offsetParent && (b.getBoundingClientRect().height < 43.5 || b.getBoundingClientRect().width < 43.5)).length'), 0, 'Knöpfe groß genug');
  await p.tap('in'); const near = await p.pic(); assert.notEqual(near, start); assert.equal(await p.shown('home'), true, '„Mein Ort“ ist da'); await p.tap('in'); assert.equal(await p.off('in'), true, 'näher geht es nicht'); assert.notEqual(await p.pic(), near);
  await p.tap('home'); assert.equal(await p.pic(), start, 'wieder wie am Anfang'); assert.equal(await p.shown('home'), false); assert.equal(p.maps.length, 2, 'Vergrößern lädt nichts');
  await p.eval(p.$('in') + '.click(); ' + p.$('in') + '.click()'); await p.rest(); assert.equal(await p.off('in'), true, 'zweimal schnell tippen sind zwei Stufen'); await p.tap('home'); assert.equal(await p.pic(), start);
  await p.tap('out'); await p.until($none(p), 'Umkreis geladen'); assert.deepEqual(p.maps.slice(2).sort(), [95, 97, 97, 'nowcast']); const [r, g, b] = await p.color(0.12, 0.75); assert.ok(b > r + 40 && b > g, 'Regen im Umkreis ist blau: ' + [r, g, b]);
  await p.tap('out'); assert.equal(await p.off('out'), true, 'weiter hinaus geht es nicht'); assert.equal(p.maps.length, 6, 'kein weiteres Laden');
  await p.tap('p'); assert.equal(await p.eval(p.$('p') + '.textContent'), 'Anhalten'); await p.tap('in'); assert.equal(await p.eval(p.$('p') + '.textContent'), 'Anhalten', 'Vergrößern hält das Abspielen nicht an'); await p.tap('p'); assert.deepEqual(p.errors, []); await p.close();
});
test('Regenkarte mit Fingern: einer scrollt die Seite, zwei vergrößern die Karte, danach verschiebt einer', opt, async () => {
  const p = await openMap(); await p.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await p.wait(100);
  const spot = async () => { const r = await p.eval('(() => { const r = ' + p.$('c') + '.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, scrollY, visualViewport.scale]; })()'); return { x: r[0], y: r[1], top: Math.round(r[2]), page: r[3] }; };
  const touch = (type, pts) => p.cmd('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const move = async (from, to) => { await touch('touchStart', from.slice(0, 1)); if(from.length > 1) await touch('touchStart', from); for(let i = 1; i <= 8; i++){ await touch('touchMove', from.map((a, j) => [a[0] + (to[j][0] - a[0]) * i / 8, a[1] + (to[j][1] - a[1]) * i / 8])); await p.wait(16); } await touch('touchEnd', []); await p.rest(); };
  const start = await p.pic(); let a = await spot(); await move([[a.x, a.y + 60]], [[a.x, a.y - 60]]); let b = await spot(); assert.ok(b.top > a.top + 60, 'Seite scrollt: ' + a.top + ' → ' + b.top); assert.equal(await p.pic(), start, 'Karte bleibt');
  a = b; await move([[a.x - 40, a.y], [a.x + 40, a.y]], [[a.x - 110, a.y], [a.x + 110, a.y]]); b = await spot(); const near = await p.pic(); assert.notEqual(near, start, 'zwei Finger vergrößern'); assert.equal(b.page, 1, 'die Seite selbst bleibt gleich groß'); assert.equal(b.top, a.top);
  await move([[a.x, a.y]], [[a.x + 60, a.y + 60]]); b = await spot(); assert.notEqual(await p.pic(), near, 'ein Finger verschiebt'); assert.equal(b.top, a.top, 'die Seite bleibt stehen'); assert.equal(p.maps.length, 2, 'nichts nachgeladen');
  await p.tap('home'); assert.equal(await p.pic(), start);
  const knock = async n => { for(let i = 0; i < n; i++){ await touch('touchStart', [[a.x, a.y]]); await touch('touchEnd', []); await p.wait(60); } await p.rest(); };
  await knock(1); assert.equal(await p.pic(), start, 'einmal tippen ändert nichts'); await p.wait(400); await knock(2); assert.equal(await p.shown('home'), true, 'doppelt tippen vergrößert'); assert.equal(await p.off('in'), false);
  await p.tap('home'); await p.wait(400); await knock(4); assert.equal(await p.off('in'), true, 'viermal schnell tippen sind zwei Stufen'); await p.tap('home'); assert.equal(await p.pic(), start); assert.deepEqual(p.errors, []); await p.close();
});
test('Regenkarte in der App-Version: Umkreis lädt nicht → Hinweis und „Nochmals laden“ hilft', opt, async () => {
  let broken = true; const p = await openMap({ page: 'app.html', points: () => broken ? 'fail' : 'ok' }); await p.tap('out'); await p.until('/lädt gerade nicht/.test(' + p.$('n') + '.textContent)', 'Hinweis'); assert.equal(await p.shown('again'), true);
  await p.wait(1300); broken = false; const before = p.maps.length; await p.tap('again'); await p.until($none(p), 'Umkreis geladen'); assert.equal(await p.shown('again'), false);
  assert.deepEqual(p.maps.slice(before).sort(), [95, 97, 97], 'holt nur den fehlenden Teil'); assert.deepEqual(p.errors, []); await p.close();
});
const $none = p => p.$('n') + '.textContent === ""';
test('Der eigene Ort fällt auf: oben, in der Liste und auf der Regenkarte dasselbe Schild', opt, async () => {
  const p = await openMap({ width: 320, height: 568 }), rgb = t => t.match(/[\d.]+/g).slice(0, 3).map(Number), same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 14);
  const look = sel => p.eval('(() => { const s = getComputedStyle(document.querySelector(' + JSON.stringify(sel) + ')); return [s.backgroundColor, s.color].join(" / "); })()'), ink = rgb(await p.eval('getComputedStyle(document.body).color')), top = await look('#place-btn');
  assert.deepEqual(rgb(top), ink, 'oben: dunkles Schild mit heller Schrift');
  const h = await p.eval('parseFloat(getComputedStyle(' + p.$('c') + ').fontSize) * 1.15 * 1.8 / ' + p.$('c') + '.clientWidth');                                  // Höhe des Schilds, als Teil der Kartenbreite
  const spots = async () => Promise.all([[0, 0], [0, -0.2], [-0.4, 0], [0, -0.4]].map(async ([x, y]) => same(await p.color(0.5 + x * h, 0.5 + y * h), ink)));
  assert.deepEqual(await spots(), [true, false, true, true], 'Karte: Punkt am Ort, rundherum das Fenster zum Regen, dann das Schild'); await p.tap('in'); assert.deepEqual(await spots(), [true, false, true, true], 'auch vergrößert');
  await p.eval('document.getElementById("place-btn").click()'); await p.eval('document.querySelector(\'#place-list [data-id="kleinwalsertal"]\').click()'); await p.until('document.getElementById("place-label").textContent === "Riezlern (Kleinwalsertal)"', 'anderer Ort');
  assert.equal(await p.eval('(() => { const l = document.getElementById("place-label"); return l.scrollWidth <= l.clientWidth && document.documentElement.scrollWidth <= innerWidth; })()'), true, 'langer Name ganz zu lesen');
  await p.eval('document.getElementById("place-btn").click()'); await p.eval('document.querySelector(\'#place-list [data-id="zuerich"]\').click()'); await p.until('document.getElementById("place-label").textContent === "Zürich"', 'Ort weit unten in der Liste');
  await p.eval('document.getElementById("place-btn").click()'); const on = '#place-list [aria-pressed="true"]'; assert.equal(await look(on), top, 'Liste: gleiches Schild'); assert.equal(await p.eval('document.querySelectorAll(\'' + on + '\').length'), 1);
  assert.equal(await p.eval('(() => { const l = document.getElementById("place-list").getBoundingClientRect(), r = document.querySelector(\'' + on + '\').getBoundingClientRect(); return r.height >= 43.5 && r.top >= l.top && r.bottom <= l.bottom; })()'), true, 'gewählter Ort ist beim Öffnen gleich zu sehen');
  assert.deepEqual(p.errors, []); await p.close();
});
test('Programm nicht ladbar: Hinweis statt leerer Seite', opt, async () => {
  const p = await visit({ noApp: true }); await p.goto(base); await p.until('document.getElementById("load-error").offsetParent !== null', 'Hinweis mit „Nochmals versuchen“');
  assert.equal(await p.eval('document.getElementById("app").offsetParent === null'), true, 'leeres Gerüst ist ausgeblendet'); await p.close();
});
test('Zusatzseiten: am kleinen Handy vollständig, Jahr der Copernicus-Daten stimmt', opt, async () => {
  const p = await visit({ width: 320, height: 568 });
  for(const f of ['android', 'iphone', 'impressum', 'datenschutz']){
    await p.goto(base + f + '.html'); await p.until('document.querySelector("h1")', f);
    for(const z of ['100%', '130%']) assert.ok(await p.eval('document.documentElement.style.fontSize = "' + z + '", document.documentElement.scrollWidth - innerWidth') <= 0, f + ' bei Schrift ' + z + ': zu breit'); assert.equal(await p.eval('[...document.images].filter(i => !i.complete || !i.naturalWidth).length'), 0, f + ': Bild fehlt');
    assert.equal(await p.eval('[...document.querySelectorAll(".jahr")].every(e => e.textContent === String(new Date().getFullYear()))'), true, f + ': Jahr');
  }
  assert.deepEqual(p.errors, []); await p.close();
});
test('App-Version für Android und iPhone startet aus einer einzigen Datei', opt, async () => {
  const p = await visit(); await p.goto(base + 'app.html'); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte von heute'); await views(p, 'App-Version'); await p.close();
});
// Nachgestellte Handy-App: die Erweiterungen von Capacitor, wie sie auf Android und iPhone vorhanden sind
const PHONE = `window.__AW_SHELL = 99; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => true, Plugins: {
  Geolocation: { checkPermissions: async () => ({ location: 'granted' }), getCurrentPosition: async () => ({ coords: { latitude: 47.5031, longitude: 9.7471 } }) },
  Share: { share: async o => { window.shared = o; } },
  LocalNotifications: { requestPermissions: async () => ({ display: 'granted' }), cancel: async () => {}, addListener(){}, schedule: async o => { window.notes = o.notifications; } } } };`;
test('App am Handy: Pollen, Weiterempfehlen, Standort und Morgen-Mitteilung', opt, async () => {
  const p = await visit(); await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: PHONE });
  for(const start of ['erster', 'zweiter']){
    await p.goto(base + 'app.html'); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte von heute, ' + start + ' Start');
    assert.equal(await p.eval('window.__AW.curPlace().days.every(d => d.pollen && d.pollen.grass === 80)'), true, 'Pollen beim ' + start + ' Start');
  }
  await p.eval('[...document.querySelectorAll("#foot-actions button")].find(b => /weiterempfehlen/.test(b.textContent)).click()'); await p.until('window.shared', 'Teilen-Menü'); assert.match(await p.eval('window.shared.url'), /^https:\/\/.+atemwetter/);
  await p.eval('document.getElementById("dtip-on").click()'); await p.until('window.notes', 'geplante Mitteilungen'); assert.ok(await p.eval('window.notes.length') >= 27); assert.ok(await p.eval('window.notes.every(n => n.title && n.body)'));
  await p.eval('document.getElementById("place-btn").click()'); await p.eval('document.getElementById("locate-now").click()'); await p.until('document.getElementById("place-label").textContent === "Bei Bregenz"', 'eigener Standort');
  assert.equal(await p.eval('window.__AW.curPlace().days[0].pollen.grass'), 80, 'Pollen vom nächsten Ort'); assert.deepEqual(p.errors, []); await p.close();
});
/* Neue Versionen in den Apps: Lader (scripts/loader.mjs), Nachsehen und Herunterladen (src/native.js). Bis 2.0.19 sah die App beim Öffnen nie nach,
   weil die Werte aus der Datenbank länger brauchen als das Programm. Darum antwortet die Datenbank hier wie am Handy mit Verzögerung. */
const APP = ready ? readFileSync('dist/app.html', 'utf8') : '', OLD = APP + '<!-- ältere Version -->', INFO = ready ? JSON.parse(readFileSync('dist/version.json', 'utf8')) : {};
async function phone({ builtin = OLD, shell = INFO.shell, app = APP, id = sum(app) } = {}){
  const web = { app, id, up: true, asked: [] }; extra['handy.html'] = loader(builtin, shell);      // up: false = nicht erreichbar, 'stumm' = antwortet nie
  const p = await visit({ slow: 600, site: u => { const f = u.pathname.split('/').pop(); web.asked.push(f); return web.up === 'stumm' ? undefined : !web.up ? null : f === 'version.json' ? JSON.stringify({ ...INFO, version: web.id }) : f === 'app.html' ? web.app : ''; } });
  await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: PHONE });
  const open = async () => { await p.goto(base + 'handy.html'); }, values = () => p.until('document.getElementById("aqi-val") && document.getElementById("aqi-val").textContent === "47"', 'Werte von heute');
  const search = async want => { await p.eval('document.getElementById("foot-update").click()'); await p.until(want + '.test(document.getElementById("foot-update-text").textContent)', 'Antwort im Fußbereich ' + want); return p.text('foot-update'); };
  return { ...p, web, open, values, search, tap: id => p.eval('document.querySelector("' + id + '").click()'), runs: () => p.eval('window.__AW_RUNNING'), bar: () => p.eval('(document.querySelector("#aw-bar span") || {}).textContent || ""') };
}
test('App am Handy: findet eine neue Version schon beim Öffnen, lädt und startet sie', opt, async () => {
  const p = await phone(); await p.open(); await p.values(); assert.equal(await p.runs(), sum(OLD));
  await p.until('document.getElementById("aw-bar")', 'Hinweis auf die neue Version, ohne dass jemand die App verlässt'); assert.equal(await p.bar(), 'Eine neue Version von Atemwetter ist bereit (' + INFO.name + ').');
  assert.equal(await p.search('/ist bereit/'), 'Jetzt neu laden'); await p.tap('#aw-bar .linkish'); await p.until('window.__AW_RUNNING === "' + sum(APP) + '"', 'neue Version läuft'); await p.values();
  assert.equal(await p.text('foot-version'), 'Version ' + INFO.name); assert.equal(await p.search('/neueste Version/'), 'Nach Update suchen'); assert.equal(await p.bar(), '', 'kein Hinweis mehr'); assert.deepEqual(p.errors, []); await p.close();
});
test('App am Handy: Antwortet die Website nicht, sagt der Knopf das nach einer Frist', opt, async () => {
  const p = await phone(); p.web.up = 'stumm'; await p.open(); await p.values(); await p.eval('{ const s = window.setTimeout; window.setTimeout = (f, ms, ...a) => s(f, ms === 20000 ? 200 : ms, ...a); }');
  assert.equal(await p.search('/nicht geklappt/'), 'Nach Update suchen'); p.web.up = true; assert.equal(await p.search('/ist bereit/'), 'Jetzt neu laden'); assert.deepEqual(p.errors, []); await p.close();
});
test('App am Handy: unvollständige Datei und fehlendes Internet schaden nicht, neuer Versuch auf Knopfdruck', opt, async () => {
  const p = await phone(); p.web.app = APP.slice(0, APP.length >> 1); await p.open(); await p.values(); await p.until('performance.now() > 1500', 'Prüfung fertig');
  assert.ok(p.web.asked.includes('app.html')); assert.equal(await p.eval('localStorage.getItem("aw-bundle-v")'), null, 'halbe Datei nicht gespeichert'); assert.equal(await p.bar(), '');
  p.web.up = false; assert.equal(await p.search('/nicht geklappt/'), 'Nach Update suchen'); p.web.up = true; p.web.app = APP; assert.equal(await p.search('/ist bereit/'), 'Jetzt neu laden');
  await p.tap('#foot-update'); await p.until('window.__AW_RUNNING === "' + sum(APP) + '"', 'neue Version läuft'); await p.values(); assert.deepEqual(p.errors, []); await p.close();
});
test('App am Handy: ältere App bietet die neue App-Datei an', opt, async () => {
  const p = await phone({ builtin: APP, shell: INFO.shell - 1 }); await p.open(); await p.values(); await p.until('document.getElementById("aw-bar")', 'Hinweis'); assert.match(await p.bar(), /^Es gibt eine neue App-Version/);
  assert.equal(await p.eval('scrollTo(0, 1e6), new Promise(r => setTimeout(() => { const b = document.getElementById("foot-update"), q = b.getBoundingClientRect(); r(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2) === b); }, 600))'), true, 'Hinweis verdeckt den Knopf am Ende der Seite');
  assert.equal(await p.search('/neue App-Version/'), 'Jetzt aktualisieren'); await p.tap('#foot-update'); await p.until('/atemwetter\\.apk/.test(document.getElementById("foot-update-text").textContent)', 'Anleitung nach dem Antippen');
  for(let i = 0; i < 40 && !p.web.asked.includes('atemwetter.apk'); i++) await new Promise(r => setTimeout(r, 50)); assert.ok(p.web.asked.includes('atemwetter.apk')); assert.deepEqual(p.errors, []); await p.close();
});
test('App am Handy: startet eine neue Version nicht, läuft beim nächsten Öffnen wieder die mitgelieferte', opt, async () => {
  const bad = '<!doctype html><title>Atemwetter</title><div class="aw-root"></div><script>throw new Error("kaputt")</script>', p = await phone({ app: bad }); await p.open(); await p.values(); await p.until('document.getElementById("aw-bar")', 'Hinweis');
  await p.open(); assert.equal(await p.runs(), sum(bad)); await p.open(); await p.values(); assert.equal(await p.runs(), sum(OLD)); await p.until('performance.now() > 1500', 'Prüfung fertig'); assert.equal(await p.bar(), '', 'nicht noch einmal von selbst');
  p.web.app = APP; p.web.id = sum(APP); await p.search('/ist bereit/'); await p.open(); await p.values(); assert.equal(await p.runs(), sum(APP)); assert.equal(p.errors.length, 1); await p.close();
});
test('Zweiter Besuch ohne Internet: Seite und Werte kommen vom Gerät', opt, async () => {
  const p = await visit(); await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte von heute');
  await p.eval('navigator.serviceWorker.ready.then(() => 1)'); await p.until('navigator.serviceWorker.controller', 'Service Worker übernimmt');
  online = false; try { await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte ohne Internet');
    for(const [v, q] of [['atmen', '#ex-name'], ['eis', '#ice-clock, #ice-go']]){ await p.eval('location.hash = "' + v + '"'); await p.until('[...document.querySelectorAll("' + q + '")].some(e => e.textContent.length > 2)', v + ' noch nie geöffnet und ohne Internet'); }
    assert.deepEqual(p.errors, []); } finally { online = true; }
  await p.close();
});
