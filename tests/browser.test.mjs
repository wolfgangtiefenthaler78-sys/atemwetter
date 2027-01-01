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
const hourNow = () => +new Date().toLocaleTimeString('de-AT', { hour: '2-digit', timeZone: 'Europe/Vienna' }).slice(0, 2);
const PLACES = JSON.parse(readFileSync('public/snapshot.json', 'utf8')).places, STATE = JSON.parse(readFileSync('public/snapshot.json', 'utf8')).state;
const pollen = { alder: 0, birch: 12, grass: 80, mugwort: 0, ragweed: 0 }, h24 = f => Array.from({ length: 24 }, (_, h) => f(h));
const DAYS = [0, 1, 2].map(n => ({ date: day(n), aqi_max: 47 + n, pm25: 16.4, pm10: 21.3, no2: 11.2, o3_max: 71.5, inversion: { level: 'stark', wind: 0.9, rh: 93, t2m: -1.4 }, aqi_hourly: h24(h => 30 + h % 18), pollen,
  pollen_hourly: { grass: h24(h => h * 3), birch: h24(() => 10) }, updated_at: new Date().toISOString() }));
const VAL = { rr: .1, pt: 1, t2m: 4, ff: 2, fx: 5, rh2m: 80, '2t': 4, '2r': 80, '10u': 1, '10v': 1, '10fg': 5, tp: .4, sf: 0, tcc: 70, ssrd: 90, tp_p10: 0, tp_p50: .3, tp_p90: 1.2, TL: 3.8, hill: -1, RF: 82, FF: 1.4, FFX: 3.1, RR: 0, RRM: 0, SO: 0, pm25surf: 9, pm10surf: 14, no2surf: 8, o3surf: 60 };
// Spätere Tage je Stunde (Edge Function weather-days): ab dem vierten Tag nachts −12, zu Mittag 3 Grad, Schnee von 8 bis 18 Uhr und danach vielleicht noch etwas
const FAR = (() => { const t0 = Math.floor(Date.now() / HOUR) * HOUR - 3 * HOUR, H = Array.from({ length: 245 }, (_, i) => new Date(t0 + i * HOUR)).map(d => ({ n: Math.round((Date.parse(d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' })) - Date.parse(day(0))) / DAY), h: +d.toLocaleTimeString('de-AT', { hour: '2-digit', timeZone: 'Europe/Vienna' }).slice(0, 2) })), f = g => H.map(g);
  const wet = x => x.n < 3 ? 0 : x.h >= 8 && x.h < 18 ? 50 : x.h >= 18 && x.h < 21 ? 10 : 0;
  return { at: t0, t0, temp: f(x => x.n < 3 ? 4 : x.h < 6 ? -12 : x.h < 12 ? -3 : x.h < 18 ? 3 : -2), mm: f(x => wet(x) ? 0.5 : 0), p: f(wet), type: f(() => 2), tcc: f(() => 95), wind: f(() => 4), gust: f(() => 8), rad: f(() => 0) }; })();
const WATER_OLD = { rows: [{ w: 'Rhein', s: 'Diepoldsau', t: 5.4, at: Date.now() - 6e5, km: 8 }, { w: 'Goldach', s: 'Goldach', t: 5.8, at: Date.now() - 6e5, km: 22 }], lake: { w: 'Bodensee', km: 10, t: 6.5, at: Date.now() } };      // so antwortete der Abruf bis 2.0.28
const WATER = { ...WATER_OLD, near: [{ by: 'v', w: 'Bodensee', s: 'Bregenz', km: 10, t: 6.8, d: 2.5 }, { by: 'v', w: 'Dornbirnerach', s: 'Enz', km: 2, t: 5, q: 2.3, f: 2 }, { by: 'ch', w: 'Rhein', s: 'Diepoldsau', km: 8, t: 5.4, q: 76.8 }, { by: 'v', w: 'Bregenzerach', s: 'Kennelbach', km: 7, t: 5, q: 61.2, f: 5 }].map(x => ({ ...x, at: Date.now() - 6e5 })), bath: [{ w: 'Alter Rhein', s: 'Lustenau', km: 6, a: 'A', y: 2025 }, { w: 'Bruggerloch', s: 'Höchst', km: 8, a: 'B', y: 2025, shut: true }] };
function database(u, method){
  if(method === 'OPTIONS') return '';
  if(u.pathname.endsWith('/places')) return PLACES;
  if(u.pathname.endsWith('/content')) return [{ tip: STATE.tip, partner: STATE.partner, app_link: '', store_url: '', push_public_key: '' }];
  if(u.pathname.endsWith('/air_days')) return DAYS;
  if(u.pathname.endsWith('/functions/v1/weather-days')) return u.far === false || !PLACES.some(p => p.id === u.searchParams.get('ort')) ? undefined : FAR;
  if(u.pathname.endsWith('/functions/v1/water')) return u.water || undefined;
  if(u.pathname.endsWith('/functions/v1/warnings')) return u.warn && u.warn(u.searchParams.get('ort'));
  if(u.pathname.endsWith('/functions/v1/mayoka')) return { trials: { salz: { now: 14, was: 29 }, kammer: { now: 25, was: 49 } }, campaigns: [], hours: null };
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
    null: nicht erreichbar, undefined: keine Antwort. warn: Wetterwarnungen für einen Ort (undefined: nicht erreichbar). forecast, near, prob: Vorhersage, Kurzfrist und Wahrscheinlichkeiten antworten ('ok'), gar nicht ('hang') oder mit Fehler ('fail'). */
async function visit({ width = 390, height = 844, down = false, noApp = false, hang = null, outside = false, slow = 0, site = () => null, forecast = () => 'ok', near = () => 'ok', prob = () => 'ok', points = () => 'ok', far = true, water = WATER, warn = () => ({ by: 'at', list: [] }) } = {}){
  const errors = [], asked = [], maps = [], p = await chrome.page(async (m, e, cmd) => {
    if(m === 'Runtime.exceptionThrown') errors.push(e.exceptionDetails.exception?.description || e.exceptionDetails.text);
    if(m !== 'Fetch.requestPaused') return;
    const u = Object.assign(new URL(e.request.url), { far, water, warn }), answer = (how, o) => cmd('Fetch.' + how, { requestId: e.requestId, ...o }).catch(() => {});   // Fenster inzwischen geschlossen
    if(u.origin === new URL(base).origin) return noApp && u.pathname.endsWith('.js') ? answer('fulfillRequest', { responseCode: 404 }) : answer('continueRequest');
    if(e.request.method === 'GET') asked.push(u.pathname.split('/').pop());
    if(hang && u.search.includes('place_id=eq.' + hang)) return;
    if(u.origin === new URL(SITE_URL).origin || u.hostname === 'github.com'){ const b = site(u); if(b === undefined) return; return b === null ? answer('failRequest', { errorReason: 'InternetDisconnected' }) : answer('fulfillRequest', { responseCode: b ? 200 : 204, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(b).toString('base64') }); }
    if(slow && u.hostname.endsWith('supabase.co')) await new Promise(r => setTimeout(r, slow));
    const f = u.pathname.includes('nwp-v2') ? await forecast(asked.filter(x => x.startsWith('nwp-v2')).length) : u.pathname.includes('nowcast') ? await near(u) : u.pathname.includes('ensemble') ? await prob(u) : 'ok'; if(f === 'hang') return; if(f === 'fail') return answer('failRequest', { errorReason: 'ConnectionReset' });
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
    const asked = p.asked.length; await p.eval('document.querySelector("#inv-more summary").click()'); const h = hourNow(), bars = h < 19 || h >= 21;      // Um 19 und 20 Uhr bleiben weniger als vier Stunden bis zum Abend: Da gibt es keine Balken
    await p.until(bars ? 'document.querySelectorAll(".gusts .on").length > 1' : 'document.getElementById("inv-body").textContent.length > 20', 'Inhalt nach dem Antippen'); r.why = await p.text('inv-body'); assert.equal(p.asked.length, asked, 'Aufklappen lädt nichts nach');
    if(bars){ const shown = '[...document.querySelectorAll(".gusts b")].filter(b => getComputedStyle(b).visibility === "visible").length', few = await p.eval(shown); await p.eval('document.querySelector(".gusts b:not(.n)").closest(".gusts > span").click()'); assert.equal(await p.eval(shown), few + 1, 'Antippen zeigt die Böen dieser Stunde'); assert.match(r.why, /Böen je Stunde in km\/h/); } else assert.equal(await p.eval('document.querySelectorAll(".gusts").length'), 0);
    assert.equal(r.before, '', 'gezeichnet wird erst beim Aufklappen'); assert.match(r.best, /^(Am besten lüften: |Morgen am besten lüften: |Heute nur kurz lüften$|Morgen nur kurz lüften$)/); assert.match(r.why, /Im Tal hat es 4°, am Hang \(.+\) /);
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
test('Tagestipp: Sturm und Glätte aus der Vorhersage zählen sofort, auch wenn der Regen der nächsten Stunden noch fehlt', opt, async () => {
  const was = { ...DAYS[0] }, val = { ...VAL }, late = +new Date().toLocaleTimeString('de-AT', { hour: '2-digit', timeZone: 'Europe/Vienna' }).slice(0, 2) > 20;      // ab 21 Uhr zählt der heutige Tag nicht mehr
  Object.assign(DAYS[0], { aqi_max: 20, pm25: 3, inversion: { level: 'keine', t2m: 8 }, pollen: {} });
  try { for(const [o, say] of [[{ '10fg': 20 }, 'Es ist aber stürmisch. Beweg dich heute lieber drinnen.'], [{ pt: 3, '2t': 0 }, 'Der Regen kann aber gefrieren. Geh nur hinaus, wenn es nicht glatt ist.']]){
    Object.assign(VAL, val, o); const p = await visit({ near: () => 'hang' }); await p.goto(base); await p.until('document.getElementById("wx-line-d").children.length > 2 && /geladen/.test(document.getElementById("inv-best").textContent) && /' + (late ? 'guter Tag' : say.slice(0, 20)) + '/.test(document.getElementById("dtip-text").textContent)', 'Tagestipp');
    assert.equal(await p.text('dtip-text'), 'Die Luft ist heute gut. ' + (late ? 'Ein guter Tag für Bewegung im Freien.' : say)); assert.deepEqual(p.errors, []); await p.close(); }
  } finally { Object.assign(DAYS[0], was); Object.assign(VAL, val); }
});
test('Allergie: Arten mit Tageswerten und Arten aus dem Blüh-Kalender sind klar getrennt, der Rest ist zugeklappt', opt, async () => {
  const p = await visit(), names = q => p.eval('[...document.querySelectorAll(' + JSON.stringify(q) + ')].filter(e => e.checkVisibility()).map(e => e.textContent).join(",")'), tap = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').click()');
  await p.goto(base + '#allergie'); await p.until('document.getElementById("al-table").rows.length > 1', 'Pollentabelle');
  assert.equal(await names('#al-chips .chip'), 'Erle,Birke,Gräser,Beifuß,Ambrosia'); assert.equal(await p.eval('document.querySelectorAll("#al-more .chip").length'), 25); assert.equal(await p.eval('/Vorhersage|Kalender/.test(document.getElementById("al-table").textContent)'), false);
  await tap('#al-chips [data-k="grass"]'); const times = await p.text('al-times'), calm = /heute gegen (\d+) Uhr am wenigsten Pollen/.exec(times); if(hourNow() >= 19) assert.match(times, /fliegen morgen gegen/, 'am Abend zählt der nächste Tag'); if(calm){ await tap('nav.tabs [data-view=heute]'); assert.match(await p.text('dtip-text'), new RegExp('Am wenigsten fliegen gegen ' + calm[1] + ' Uhr'), 'Tagestipp und „Allergie“ nennen dieselbe Stunde'); await tap('nav.tabs [data-view=allergie]'); } await tap('#al-chips [data-k="grass"]');
  await tap('#al-more summary'); await tap('#al-more [data-k="hazel"]'); await tap('#al-chips [data-k="birch"]');
  assert.match(await p.text('al-more'), /Gewählt: Hasel/); assert.equal(await names('#al-table tbody th'), 'Birke'); assert.equal(await names('#al-cal .cal-jump b'), 'Hasel'); assert.equal(await p.eval('document.getElementById("al-more").open'), true, 'bleibt beim Auswählen offen');
  await tap('#al-cal .cal-jump'); await p.until('document.querySelector("#al-season .s-btn[data-n=hazel]").getAttribute("aria-expanded") === "true"', 'Sprung in den Blüh-Kalender');
  await tap('#al-chips [data-k="birch"]'); assert.equal(await p.text('h-al-days'), 'Jetzt im Blüh-Kalender', 'nur Kalender-Arten: keine leere Tabelle'); assert.equal(await p.eval('document.getElementById("al-table").checkVisibility()'), false);
  await tap('#al-more [data-k="hazel"]'); await p.eval('(m => { m.value = 11; m.dispatchEvent(new Event("input")); })(document.getElementById("al-month"))'); await tap('#al-rest summary'); await tap('#al-rest .s-btn'); assert.equal(await p.eval('document.querySelectorAll("#al-rest .sd").length'), 1);
  assert.equal(await p.eval('document.getElementById("al-rest").open'), true); assert.deepEqual(p.errors, []); await p.close();
});
test('Angaben zu Asthma, COPD und Allergie: einmal ändern, überall gleich', opt, async () => {
  const p = await visit(), tap = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').click()'), tab = v => tap('nav.tabs button[data-view=' + v + ']'), shown = q => p.eval('(e => !!e && e.checkVisibility())(document.querySelector(' + JSON.stringify(q) + '))'), saved = () => p.eval('JSON.parse(localStorage.getItem("aw-profile"))');
  const ice = async () => { await tab('eis'); await p.until('document.getElementById("ice-care")', 'Eisbad'); return p.text('ice-notes'); }, ex = async id => { await tab('atmen'); await p.until('document.getElementById("ex-name").textContent === "' + id + '"', 'Übung ' + id); };
  await p.goto(base + '#eis'); await p.until('document.getElementById("ice-ask") && document.getElementById("ice-verdict").textContent.length > 2', 'Eisbad'); assert.ok(await shown('#ice-ask')); assert.equal(await ice(), '', 'nichts angegeben: kein Hinweis'); assert.equal(await shown('#ice-care-line'), false);
  await tap('#ice-ask [data-care=asthma]'); assert.match(await p.text('ice-notes'), /^Asthma:.*Notfallspray/); assert.doesNotMatch(await p.text('ice-notes'), /COPD|Allergie/, 'nur, was eingeschaltet ist'); assert.ok(await shown('#ice-ask'), 'bleibt offen, solange man auswählt');
  await tap('#ice-edit'); assert.equal(await shown('#ice-ask'), false); assert.match(await p.text('ice-care-line'), /^Deine Angaben: Asthma\s+Ändern$/); await ex('Bauchatmung');
  await tab('asthma'); assert.equal(await p.eval('document.querySelector("#v-asthma [data-care=asthma]").checked'), true); await tab('heute'); assert.match(await p.text('dtip-for'), /Asthma/); assert.equal(await shown('#dtip-ask'), false);
  await tab('copd'); await tap('#v-copd [data-care=copd]'); assert.match(await ice(), /COPD:/); await ex('Lippenbremse'); assert.equal(await p.eval('document.querySelector("#dtip-prof [data-care=copd]").getAttribute("aria-pressed")'), 'true');
  await tab('allergie'); await p.until('document.querySelector("#al-chips [data-k=grass]")', 'Auswahl'); await tap('#al-chips [data-k=grass]'); assert.equal((await saved()).allergy, true, 'Pollenart gewählt heißt Allergie'); assert.match(await ice(), /Allergie:.*Kälte-Allergie.*Heute fliegen Pollen: Gräser \(hoch\)\./);
  await tab('heute'); await tap('#dtip-prof [data-care=allergy]'); assert.doesNotMatch(await ice(), /Allergie/); await tab('allergie'); assert.match(await p.text('al-care'), /^Ausgeschaltet/); assert.equal(await p.eval('localStorage.getItem("aw-allergens")'), 'grass', 'die Auswahl bleibt gemerkt');
  await tab('eis'); await tap('#ice-edit'); await tap('#ice-ask [data-care=none]'); assert.equal(await p.text('ice-notes'), ''); assert.equal(await shown('#ice-ask'), false); await ex('Ruhige Atmung'); await tab('copd'); assert.equal(await p.eval('document.querySelector("#v-copd [data-care=copd]").checked'), false);
  await p.goto(base + '?neu#eis'); await p.until('document.getElementById("ice-care-t")', 'neu geöffnet'); assert.match(await p.text('ice-care-t'), /^Kein Asthma, keine COPD, keine Allergie/); assert.equal(await shown('#ice-ask'), false, 'nicht noch einmal fragen'); assert.deepEqual(p.errors, []); await p.close();
});
test('Asthma und COPD: fehlende Pollenwerte sind nie „in Ordnung“, Ozon zählt auch bei COPD', opt, async () => {
  const was = DAYS.map(d => ({ ...d })), see = async (o, set) => { DAYS.forEach((d, i) => Object.assign(d, was[i], o)); const p = await visit(); await p.goto(base); await p.eval('Object.entries(' + JSON.stringify(set) + ').forEach(x => localStorage.setItem(...x))'); await p.goto(base + '?neu#asthma'); await p.until('document.getElementById("as-factors").children.length', 'Asthma');
    const read = id => p.eval('({ open: [...document.querySelectorAll("#' + id + ' > .row")].map(r => r.textContent), dots: [...document.querySelectorAll("#' + id + ' > .row .dot")].map(d => d.style.background), ok: (document.querySelector("#' + id + ' details") || { textContent: "" }).textContent })'), as = await read('as-factors');
    await p.eval('document.querySelector(\'nav.tabs button[data-view="copd"]\').click()'); const copd = await read('copd-factors'), pill = await p.text('copd-pill'); assert.deepEqual(p.errors, []); await p.close(); return { as, copd, pill }; };
  try {
    let r = await see({ pollen: null, pollen_hourly: null, aqi_max: 55, pm25: 6, o3_max: 128 }, {}); const row = r.as.open.findIndex(t => /Pollen/.test(t)); assert.ok(row >= 0); assert.equal(r.as.dots[row], '', 'kein grüner Punkt'); assert.doesNotMatch(r.as.ok, /Pollen/); assert.ok(r.copd.open.some(t => /Ozon.*Vormittag/.test(t))); assert.ok(!r.copd.open.some(t => /zu Mittag/.test(t)), 'bei Ozon nicht auf Mittag verweisen');
    r = await see({}, { 'aw-allergens': 'grass', 'aw-profile': '{"allergy":false}' }); assert.ok(!/Gräser/.test(r.as.open.join() + r.as.ok), '„Allergie“ ausgeschaltet: Pollen zählen nicht');
    const mild = { aqi_max: 30, inversion: { level: 'keine', t2m: 8 } }; r = await see({ ...mild, pm25: null }, {}); assert.equal(r.pill, 'Ein Wert fehlt, sonst nichts zu beachten', 'fehlender Feinstaub ist nicht „nichts Besonderes“');
    r = await see({ ...mild, pm25: 6 }, {}); assert.equal(r.pill, 'Nichts Besonderes zu beachten');
  } finally { DAYS.forEach((d, i) => { for(const k of Object.keys(d)) delete d[k]; Object.assign(d, was[i]); }); }
});
test('Atmen: Übung aus COPD öffnen, starten, beenden; die Einschlaf-Atmung verdunkelt den Bildschirm', opt, async () => {
  const p = await visit(), tap = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').click()'), on = q => p.eval('document.querySelector(' + JSON.stringify(q + ' [aria-pressed=true]') + ').textContent');
  await p.goto(base + '#copd'); await p.until('document.getElementById("copd-verdict").textContent.length > 2 && document.getElementById("copd-factors").children.length', 'COPD'); assert.equal(await p.eval('performance.getEntriesByType("resource").some(r => /breath-ui/.test(r.name))'), false, 'Übungen laden erst beim Öffnen');
  await tap('#copd-ex [data-ex=gehen]'); await p.until('document.getElementById("ex-name").textContent === "Atmen beim Gehen"', 'gewählte Übung'); assert.equal(await on('#ex-goals'), 'COPD'); assert.equal(await on('#ex-chips'), 'Beim Gehen'); assert.equal(await p.eval('document.getElementById("ex-warn").checkVisibility()'), true);
  await tap('#start'); assert.equal(await p.text('phase'), 'Ein: 2 Schritte'); assert.equal(await p.text('remain'), 'noch 1:00 min'); const ring = 'parseFloat(document.getElementById("ex-ring").style.strokeDasharray)'; assert.equal(await p.eval(ring), 0, 'Ring beginnt leer'); await p.until('document.getElementById("phase").textContent === "Aus: 4 Schritte"', 'zweiter Teil'); await p.until(ring + ' > 0', 'Ring füllt sich'); assert.ok(await p.eval(ring) < 20); await tap('#start'); assert.equal(await p.text('phase'), 'Bereit'); assert.equal(await p.eval(ring), 0, 'Abbrechen leert den Ring');
  await tap('#ex-goals [data-id=ruhe]'); await tap('#ex-chips [data-id=schlaf]'); await tap('#start'); assert.equal(await p.eval('getComputedStyle(document.getElementById("breath")).backgroundColor'), 'rgb(0, 0, 0)'); assert.equal(await p.eval('document.getElementById("breath").getBoundingClientRect().height'), 844); assert.equal(await p.text('count'), '');
  await p.eval('location.hash = "heute"'); await p.until('!document.getElementById("v-heute").hidden', 'Zurück-Taste'); assert.equal(await p.eval('document.documentElement.className'), ''); await p.eval('location.hash = "atmen"'); await p.until('!document.getElementById("v-atmen").hidden', 'Atmen'); assert.equal(await p.text('start'), 'Starten', 'Übung beendet');
  await tap('#ex-goals [data-id=asthma]'); await tap('#ex-view .go-row'); assert.equal(await p.eval('document.getElementById("v-asthma").hidden'), false); assert.deepEqual(p.errors, []); await p.close();
});
test('Atmen: Summen zeigt den Nutzen, Atemzeiten lassen sich im Rahmen anpassen, bleiben gemerkt und gelten im Takt', opt, async () => {
  const p = await visit(), tap = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').click()'), seen = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').checkVisibility()'), open = async () => { await p.until('document.querySelector("#ex-goals [data-id=nase]")', 'Atmen'); await tap('#ex-goals [data-id=nase]'); };
  await p.goto(base + '#atmen'); await p.until('document.getElementById("ex-name").textContent', 'Übung'); assert.equal(await p.text('ex-fit-s'), 'Empfohlen: 4 ein, 6 aus'); assert.equal(await seen('#ex-gain'), false);
  await open(); assert.equal(await seen('#ex-gain'), true); assert.equal(await p.eval('document.querySelectorAll("#ex-gain li").length'), 3); assert.equal(await p.text('ex-fit-s'), 'Empfohlen: 4 ein, 8 summen'); assert.equal(await p.eval('document.getElementById("ex-fit").open'), false);
  await tap('#ex-fit summary'); assert.equal(await seen('#ex-std'), false); for(let i = 0; i < 6; i++) await tap('#ex-times [data-i="1"][data-d="-1"]'); await tap('#ex-times [data-i="0"][data-d="-1"]');
  assert.equal(await p.text('ex-fit-s'), 'Deine Zeiten: 3 ein, 5 summen', 'nicht unter den Rahmen'); assert.equal(await p.eval('document.querySelector(\'#ex-times [data-i="1"][data-d="-1"]\').disabled'), true); assert.match(await p.text('ex-steps'), /3 Sekunden durch die Nase.*5 Sekunden mit/); assert.match(await p.text('ex-fit-t'), /8 Sekunden je Atemzug.*kürzer/);
  await tap('#start'); assert.equal(await p.text('count'), '3'); assert.equal(await p.text('remain'), 'noch 1:04 min'); assert.equal(await seen('#ex-fit'), false, 'während der Übung fest'); await tap('#start'); assert.equal(await seen('#ex-fit'), true);
  await p.goto(base + '?neu#atmen'); await open(); assert.equal(await p.text('ex-fit-s'), 'Deine Zeiten: 3 ein, 5 summen', 'gemerkt'); await tap('#ex-fit summary'); await tap('#ex-std'); assert.equal(await p.text('ex-fit-s'), 'Empfohlen: 4 ein, 8 summen'); assert.equal(await seen('#ex-std'), false);
  await tap('#ex-goals [data-id=ruhe]'); await tap('#ex-chips [data-id=schlaf]'); assert.equal(await p.eval('document.getElementById("ex-fit").open'), false); await tap('#ex-fit summary'); assert.equal(await p.eval('document.querySelector(\'#ex-times [data-i="1"][data-d="-1"]\').disabled'), true);
  await tap('#ex-times [data-i="0"][data-d="1"]'); assert.equal(await p.text('ex-fit-s'), 'Deine Zeiten: 4 ein, 8 aus', 'Ausatmen bleibt doppelt so lang'); await tap('#start'); assert.equal(await seen('#ex-fit'), false); assert.equal(await p.text('phase'), 'Einatmen'); await tap('#start');
  await tap('#ex-goals [data-id=copd]'); await tap('#ex-chips [data-id=gehen]'); await tap('#ex-times [data-i="0"][data-d="1"]'); assert.equal(await p.text('ex-fit-s'), 'Deine Zeiten: 3 Schritte ein, 6 Schritte aus'); await tap('#start'); assert.equal(await p.text('phase'), 'Ein: 3 Schritte'); await tap('#start');
  await tap('#ex-chips [data-id=schleim]'); assert.equal(await p.eval('document.querySelectorAll("#ex-times .ice-step").length'), 3); await tap('#ex-goals [data-id=ruhe]'); await tap('#ex-chips [data-id=box]'); assert.equal(await p.eval('document.querySelectorAll("#ex-times .ice-step").length'), 1); await tap('#ex-chips [data-id=schlaf]'); assert.equal(await p.text('ex-fit-s'), 'Deine Zeiten: 4 ein, 8 aus', 'jede Übung hat eigene Zeiten');
  assert.deepEqual(p.errors, []); await p.close();
});
test('Eisbad: Wasser und Dauer einstellen, Zeitgeber mit Ende und Aufwärmen, Sicherheit immer sichtbar', opt, async () => {
  const p = await visit(), tap = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').click()'), seen = q => p.eval('[...document.querySelectorAll(' + JSON.stringify(q) + ')].every(e => e.checkVisibility())'), skip = s => p.eval('(() => { const d = Date.now.bind(Date); Date.now = () => d() + ' + s * 1000 + '; })()');
  await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte'); assert.ok(!p.asked.includes('water')); assert.equal(await p.eval('performance.getEntriesByType("resource").some(r => /ice-ui/.test(r.name))'), false, 'lädt erst beim Öffnen');
  await p.eval('location.hash = "eis"'); await p.until('/Wetter|nur kurz|besser nicht/.test((document.getElementById("ice-verdict") || {}).textContent)', 'Urteil zum Wetter'); await p.until('/Bodensee/.test(document.getElementById("ice-w").textContent)', 'Gewässer');
  assert.match(await p.text('ice-lede'), /^Am besten (jetzt bis|\d+ bis) \d+ Uhr\. Die Luft hat dann rund −?\d+°\./); assert.equal(await p.text('ice-temp'), '7°'); assert.equal(await p.text('ice-temp-s'), 'Bodensee, gemessen'); assert.equal(await p.text('ice-dur'), '1:00'); assert.match(await p.text('ice-max'), /^Bei 7° raten wir zu höchstens 1 Minute\. Für den Anfang ist das sehr kalt/);
  await tap('[data-s="dur+"]'); assert.equal(await p.text('ice-dur'), '1:30'); assert.match(await p.text('ice-max'), /^Das ist zu lang\./); await tap('#ice-level [data-id=oft]'); assert.equal(await p.text('ice-dur'), '3:00'); for(let i = 0; i < 3; i++) await tap('[data-s="temp-"]'); assert.equal(await p.text('ice-dur'), '2:00', 'kälter heißt kürzer'); assert.equal(await p.text('ice-temp-s'), 'Selbst eingestellt');
  assert.ok(await seen('#ice-safe, #ice-safe p, #ice-safe li'), 'Sicherheit ist nie zugeklappt'); assert.match(await p.text('ice-safe'), /Nie allein.*Asthma oder COPD.*Notruf 144 \(Deutschland: 112\)/); assert.equal(await p.eval('document.querySelectorAll("#v-eis details[open]").length'), 0, 'Einzelheiten zugeklappt');
  await p.eval('(() => { const c = document.getElementById("ice-clock"); window.seen = []; new MutationObserver(() => window.seen.push(c.textContent)).observe(c, { childList: true }); })()');
  await tap('#ice-go'); assert.equal(await p.text('ice-stage'), 'Gleich geht es los'); assert.equal(await p.text('ice-clock'), '20'); assert.equal(await p.text('ice-go'), 'Abbrechen'); assert.equal(await p.eval('document.getElementById("ice-set").checkVisibility()'), false); assert.ok(await seen('#ice-safe'));
  await p.until('window.seen.length >= 4', 'zählt herunter'); assert.equal(await p.eval('window.seen.slice(0, 4).join()'), '20,19,18,17', 'jede Sekunde wird gezeigt, auch vor dem Hineingehen');
  await skip(27); await p.until('document.getElementById("ice-stage").textContent === "Kälteschock"', 'erste Phase'); assert.match(await p.text('ice-clock'), /^1:(4[5-9]|50)$/); const bar = 'parseFloat(document.querySelector("#ice-bar span").style.width)', part = await p.eval(bar); assert.ok(part > 5 && part < 15, 'Balken: ' + part + ' % der zwei Minuten'); await skip(60); await p.until('/ruhiger/.test(document.getElementById("ice-stage").textContent)', 'zweite Phase');
  await skip(60); await p.until('document.getElementById("ice-stage").textContent === "Geh jetzt heraus"', 'Ende'); assert.match(await p.text('ice-clock'), /^\+0:\d\d$/); assert.equal(await p.eval(bar), 100); await tap('#ice-go'); assert.match(await p.text('ice-clock'), /^2:\d\d$/); assert.equal(await p.eval('document.getElementById("ice-bar").checkVisibility()'), false, 'beim Aufwärmen zählt kein Balken'); assert.match(await p.text('ice-say'), /^Jetzt aufwärmen/); await tap('#ice-go'); assert.equal(await p.text('ice-go'), 'Starten');
  await tap('#ice-go'); await p.eval('location.hash = "heute"'); await p.until('!document.getElementById("v-heute").hidden', 'Heute'); await p.eval('location.hash = "eis"'); await p.until('!document.getElementById("v-eis").hidden', 'Eisbad'); assert.equal(await p.text('ice-go'), 'Starten', 'Verlassen beendet den Zeitgeber'); assert.equal(await p.text('ice-temp'), '4°', 'eigene Temperatur bleibt für heute');
  await tap('#v-eis .go-row'); await p.until('document.getElementById("ex-name").textContent === "Ruhige Atmung"', 'Übung'); assert.equal(p.asked.filter(x => x === 'water').length, 1, 'nur ein Abruf'); assert.deepEqual(p.errors, []); await p.close();
});
test('Eisbad: Gewässer in der Nähe, Einzelheiten nach dem Antippen, gewähltes Gewässer gilt für „Dein Bad“ und bleibt gemerkt', opt, async () => {
  const p = await visit(), tap = q => p.eval('document.querySelector(' + JSON.stringify(q) + ').click()'), rows = () => p.eval('[...document.querySelectorAll("#ice-w .wt")].filter(e => e.checkVisibility()).map(e => e.querySelector("summary").innerText.replace(/\\s+/g, " ").trim())'), ready = () => p.until('document.querySelectorAll("#ice-w .wt").length === 4', 'Gewässer');
  await p.goto(base + '#eis'); await ready(); assert.deepEqual(await rows(), ['6,8° Bodensee Bregenz, 10 km', '5,0° Dornbirnerach Enz, 2 km, eher wenig Wasser', '5,4° Rhein Diepoldsau, 8 km'], 'drei stehen offen da, der Rest ist zugeklappt');
  assert.match(await p.eval('[...document.querySelectorAll("#ice-w > p")].map(e => e.innerText).join(" ")'), /Bade nicht in Flüssen und Kanälen\. Die Strömung ist gefährlich\./); assert.match(await p.text('ice-bath'), /^BadeplätzeAlter Rhein, Bruggerloch.*Alter Rhein, Lustenau6 km entfernt\. Wasserqualität 2025: ausgezeichnet\.Bruggerloch, HöchstDerzeit gesperrt\./);
  const row = async w => { await p.until('document.querySelector("#ice-w [data-w=' + w + '] > p").checkVisibility()', w + ' geöffnet'); return p.eval('document.querySelector("#ice-w [data-w=' + w + ']").innerText.replace(/\\s+/g, " ")'); }; await tap('#ice-w [data-w=Dornbirnerach] summary'); assert.match(await row('Dornbirnerach'), /Gemessen um \d\d:\d\d Uhr\. Jede Sekunde fließen rund 2\.300 Liter vorbei\. .*Die Geschwindigkeit misst hier niemand\..*Land Vorarlberg, CC BY 4\.0/); assert.equal(await p.eval('document.querySelectorAll("#ice-w [data-w=Dornbirnerach] .lvl .on").length'), 2);
  await tap('#ice-w-more summary'); await tap('#ice-w [data-w=Bregenzerach] summary'); assert.match(await row('Bregenzerach'), /7 km, Hochwasser .*Bleib weg vom Ufer\./); await tap('#ice-w [data-w=Bodensee] summary'); assert.match(await row('Bodensee'), /in 2,5 Meter Tiefe\./); assert.doesNotMatch(await row('Bodensee'), /Liter|Strömung/);
  await tap('#ice-w [data-use=Dornbirnerach]'); assert.deepEqual([await p.text('ice-temp'), await p.text('ice-temp-s'), await p.text('ice-dur')], ['5°', 'Dornbirnerach, gemessen', '1:00']);
  await p.goto(base + '?neu#eis'); await ready(); assert.equal(await p.text('ice-temp-s'), 'Dornbirnerach, gemessen', 'gilt auch beim nächsten Öffnen'); assert.deepEqual(p.errors, []); await p.close();
  const o = await visit({ water: WATER_OLD }); await o.goto(base + '#eis'); await o.until('document.querySelectorAll("#ice-w .wt").length === 3', 'alte Antwort'); assert.match(await o.text('ice-w'), /^6,5°Bodensee10 km, berechnet.*Berechnet für 1 Meter Tiefe, nicht gemessen\..*5,4°RheinDiepoldsau, 8 km/); assert.equal(await o.text('ice-temp-s'), 'Bodensee, berechnet'); assert.deepEqual(o.errors, []); await o.close();
});
test('Eisbad: ohne Messwerte und mit Asthma ehrlich', opt, async () => {
  const p = await visit({ water: false }); await p.goto(base); await p.eval('localStorage.setItem("aw-profile", \'{"asthma":true}\')'); await p.goto(base + '?neu#eis'); await p.until('/erreichbar/.test((document.getElementById("ice-w") || {}).textContent)', 'Hinweis'); assert.equal(await p.text('ice-temp-s'), 'Bitte messen und einstellen');
  const n = p.asked.filter(x => x === 'water').length; await p.eval('document.querySelector("#ice-w [data-again]").click()'); await p.until('document.querySelector("#ice-w [data-again]")', 'nochmals versucht'); assert.equal(p.asked.filter(x => x === 'water').length, n + 1);
  assert.equal(await p.eval('document.getElementById("ice-notes").checkVisibility()'), true); assert.match(await p.text('ice-notes'), /^Asthma: .*wenn es deine Praxis erlaubt\./); assert.equal(await p.eval('document.getElementById("ice-ask").checkVisibility()'), false, 'schon angegeben: nicht noch einmal fragen'); assert.deepEqual(p.errors, []); await p.close();
  const q = await visit({ water: { near: [], bath: [], rows: [], lake: null } }); await q.goto(base + '#eis'); await q.until('/misst niemand/.test((document.getElementById("ice-w") || {}).textContent)', 'keine Messwerte'); assert.equal(await q.text('ice-w'), 'Bei dir misst niemand laufend, wie warm das Wasser ist.Miss vor dem Bad selbst. Seichtes Wasser am Ufer kann ' + (new Date().getMonth() > 8 || new Date().getMonth() < 3 ? 'kälter' : 'wärmer') + ' sein.'); assert.deepEqual(q.errors, []); await q.close();
});
test('Eisbad: Aussagen stehen als kurze Zeilen da, Text und Quelle erst nach dem Antippen', opt, async () => {
  const p = await visit(); await p.goto(base + '#eis'); await p.until('document.getElementById("ice-body")', 'Eisbad'); await p.eval('document.querySelector("#ice-body summary").click()'); await p.until('document.querySelector("#ice-body .fact-f").checkVisibility()', 'geöffnet');
  assert.equal(await p.eval('document.querySelectorAll("#ice-body .fact-f[open]").length'), 0); assert.match(await p.eval('document.querySelector("#ice-body .fact-f summary").innerText.replace(/\\s+/g, " ")'), /^0–30 Sekunden Kälteschock Der gefährlichste Moment/); const src = 'document.querySelector("#ice-body .fact-f .src").checkVisibility()'; assert.equal(await p.eval(src), false);
  await p.eval('document.querySelector("#ice-body .fact-f summary").click()'); await p.until(src, 'Quelle'); assert.deepEqual(p.errors, []); await p.close();
});
const pause = ms => new Promise(r => setTimeout(r, ms));
/** Mit einem Finger ziehen. hold: am Ende nicht loslassen. */
const drag = async (p, from, to, hold) => { const t = (type, pts) => p.cmd('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 0 })) }); await t('touchStart', [from]); for(let i = 1; i <= 8; i++){ await t('touchMove', [[from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8]]); await pause(16); } if(!hold) await t('touchEnd', []); return () => t('touchEnd', []); };
test('Herunterziehen: ganz oben holt es neue Werte und sagt den Stand, sonst scrollt nur die Seite; nicht während einer Übung', opt, async () => {
  const p = await visit({ slow: 300 }), pull = () => p.eval('(document.querySelector("#pull span") || { textContent: "" }).textContent'), up = () => p.eval('!!document.getElementById("pull") && getComputedStyle(document.getElementById("pull")).opacity > 0'), n = () => p.asked.filter(x => x === 'air_days').length;
  const gone = why => p.until('+getComputedStyle(document.getElementById("pull")).opacity === 0', why);      // wartet auf das Ausblenden: auf langsamen Rechnern dauert es länger als im Programm steht
  await p.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte'); await p.until('performance.getEntriesByType("resource").some(r => /pull-/.test(r.name))', 'Programmteil'); await pause(200); const n0 = n();
  await drag(p, [200, 300], [200, 360]); await gone('das Zeichen verschwindet wieder'); await pause(300); assert.equal(n(), n0, 'zu kurz gezogen'); assert.equal(await up(), false);
  const off = await drag(p, [200, 250], [200, 500], true); assert.equal(await pull(), 'Loslassen'); await off(); assert.equal(await pull(), 'Wird aktualisiert …'); assert.equal(await p.eval('document.getAnimations().some(a => a.animationName === "pull-go")'), true);
  await p.until('/^Neuester Stand, \\d\\d:\\d\\d Uhr$/.test(document.querySelector("#pull span").textContent)', 'Rückmeldung'); assert.equal(n(), n0 + 1, 'die Datenbank wird gefragt'); assert.match(await p.text('hero-date'), /^Dornbirn · Stand \d{1,2}\. [A-ZÄa-zä]+, \d\d:\d\d Uhr$/, 'Ort, Datum und Uhrzeit stehen oben'); assert.equal(await p.eval('scrollY'), 0);
  await gone('die Rückmeldung verschwindet'); await pause(300); assert.equal(await p.eval('document.getAnimations().length'), 0, 'danach steht alles still');
  await drag(p, [200, 250], [200, 500]); await p.until('/^Neuester Stand/.test(document.querySelector("#pull span").textContent)', 'gleich noch einmal'); assert.equal(n(), n0 + 1, 'fragt nicht doppelt'); await gone('die zweite Rückmeldung verschwindet');
  await p.eval('scrollTo(0, 400)'); await pause(100); await drag(p, [200, 300], [200, 500]); await pause(100); assert.ok(await p.eval('scrollY') < 400, 'die Seite scrollt'); assert.equal(await up(), false);
  await p.eval('location.hash = "atmen"'); await p.until('document.getElementById("ex-name").textContent', 'Übung'); await p.eval('document.getElementById("start").click(); scrollTo(0, 0)'); await pause(200); await drag(p, [200, 250], [200, 500]); assert.equal(await up(), false, 'stört keine Übung'); assert.deepEqual(p.errors, []); await p.close();
  const q = await visit({ down: true }); await q.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await q.goto(base); await q.until('performance.getEntriesByType("resource").some(r => /pull-/.test(r.name))', 'Programmteil'); await pause(200); await drag(q, [200, 250], [200, 500]); await q.until('/^Gerade nicht alles erreichbar$/.test(document.querySelector("#pull span").textContent)', 'ehrlich bei Störung'); await q.close();
});
test('Stand auf „Heute“: ohne Internet bleibt die Zeit des letzten Abrufs stehen', opt, async () => {
  const p = await visit({ down: true }), at = Date.now() - 9e5, day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vienna' }).format(new Date()), e = { at, used: at, updated: new Date(at).toISOString(), days: [{ ...DAYS[0], date: day }], tip: null };
  await p.goto(base + 'version.json'); await p.eval('localStorage.setItem("aw-cache-v2", ' + JSON.stringify(JSON.stringify({ days: { dornbirn: e } })) + ')'); await p.goto(base + '?neu'); await p.until('document.getElementById("aqi-val").textContent === "47"', 'gespeicherte Werte'); await pause(600);
  const d = new Date(at), o = { timeZone: 'Europe/Vienna' }; assert.equal(await p.text('hero-date'), 'Dornbirn · Stand ' + d.toLocaleDateString('de-AT', { ...o, day: 'numeric', month: 'long' }) + ', ' + d.toLocaleTimeString('de-AT', { ...o, hour: '2-digit', minute: '2-digit' }) + ' Uhr'); assert.deepEqual(p.errors, []); await p.close();
});
test('Eisbad im Sommer: zu warmes Wasser gilt nicht als Vorgabe', opt, async () => {
  const at = Date.now() - 6e5, lake = { by: 'v', w: 'Bodensee', s: 'Bregenz', km: 10, t: 24.4, d: 2.5, at }, ach = { by: 'v', w: 'Dornbirnerach', s: 'Enz', km: 2, t: 16.2, q: 2.3, f: 2, at };
  for(const [near, temp, from] of [[[lake], '15°', 'Draußen zu warm, bitte einstellen'], [[lake, ach], '16°', 'Dornbirnerach, gemessen']]){
    const p = await visit({ water: { near, bath: [], rows: [], lake: null } }); await p.goto(base + '#eis'); await p.until('document.querySelectorAll("#ice-w .wt").length === ' + near.length, 'Gewässer'); assert.deepEqual([await p.text('ice-temp'), await p.text('ice-temp-s')], [temp, from]);
    await p.eval('document.querySelector("#ice-w [data-w=Bodensee] summary").click()'); await p.until('document.querySelector("#ice-w [data-w=Bodensee] > p").checkVisibility()', 'Einzelheiten'); assert.match(await p.eval('document.querySelector("#ice-w [data-w=Bodensee]").textContent'), /Für ein Eisbad ist das Wasser zu warm\./); assert.equal(await p.eval('document.querySelectorAll("#ice-w [data-use=Bodensee]").length'), 0); assert.deepEqual(p.errors, []); await p.close();
  }
});
test('Aufklappen: Warnzeichen und Werte über dem Richtwert stehen immer sichtbar da, Unauffälliges ist zugeklappt', opt, async () => {
  const dust = DAYS[0].pm25, seen = (p, q) => p.eval('[...document.querySelectorAll(' + JSON.stringify(q) + ')].filter(e => e.checkVisibility()).map(e => e.textContent).join("|")');
  try { for(const pm25 of [3, 22]){ DAYS[0].pm25 = pm25; const p = await visit(); await p.goto(base); await p.until('document.getElementById("air-sum").textContent', 'Luftwerte'); const over = await seen(p, '#v-heute #pollutants .name b'); assert.equal(over, pm25 > 15 ? 'Feinstaub PM2,5' : '', 'nur was über dem Richtwert liegt'); assert.match(await p.text('air-sum'), pm25 > 15 ? /^Über dem Richtwert/ : /^Alle Werte liegen unter/);
    for(const v of ['copd', 'as']){ await p.eval('location.hash = "' + (v === 'as' ? 'asthma' : v) + '"'); await p.until('document.getElementById("' + v + '-factors").children.length', v); assert.equal(/Feinstaub PM2,5/.test(await seen(p, '#' + v + '-factors > .row b')), pm25 > 15); assert.match(await seen(p, '#v-' + (v === 'as' ? 'asthma' : v) + ' .inv-stark'), /Notruf 144/); assert.equal(await p.eval('!document.querySelector("details .inv-stark")'), true); }
    assert.deepEqual(p.errors, []); await p.close(); } } finally { DAYS[0].pm25 = dust; }
});
// Neue Werte gibt es zu festen Zeiten: Kurzfrist 2 Minuten nach der Viertelstunde, Messung 4 Minuten nach der vollen Zehn (slot() und stSlot() in weather.js).
// Fällt das mitten in eine Prüfung, holt die App sie beim nächsten Wechsel zu Recht. due() zählt diese Zeitpunkte.
const due = () => Math.floor((Date.now() - 12e4) / 9e5) + Math.floor((Date.now() - 24e4) / 6e5);
const gale = (l, o) => ({ k: 'wind', l, from: Date.now() - HOUR, till: Date.now() + 5 * HOUR, t: 'Orange Windwarnung\n* Große Äste können abbrechen', d: 'Meiden Sie Wälder <b>!', at: Date.now() - 2 * HOUR, ...o });
test('Website, Wetterwarnung: Art, Stufe und Zeit sofort sichtbar, Wortlaut nach dem Antippen, in jeder Ansicht, auch nach Ortswechsel', opt, async () => {
  const was = DAYS[0].aqi_max; DAYS[0].aqi_max = 15; try {
  const p = await visit({ width: 320, height: 568, warn: id => ({ by: 'at', list: id === 'dornbirn' ? [gale(2), { k: 'cold', l: 1, from: Date.now() + 80 * HOUR, till: Date.now() + 90 * HOUR, t: 'Kälte', d: '', at: Date.now() }] : [] }) }); await p.goto(base); const box = 'document.getElementById("warn")', tab = v => p.eval('document.querySelector(\'nav.tabs button[data-view="' + v + '"]\').click()');
  await p.until(box + '.querySelectorAll("details").length === 1', 'Warnung auf „Heute“, ohne die gelbe in drei Tagen'); const t = await p.text('warn'); assert.match(t, /Amtliche Wetterwarnung · Dornbirn/); assert.match(t, /Sturm, Stufe Orange\s*jetzt bis /); assert.match(t, /Meide Wälder und hohe Bäume/);
  assert.equal(await p.eval(box + '.querySelector("details b").checkVisibility()'), true); assert.equal(await p.eval(box + '.querySelector("details p").checkVisibility({ contentVisibilityAuto: true })'), false); await p.eval(box + '.querySelector("summary").click()');
  await p.until('/Empfehlung/.test(' + box + '.querySelector("details").innerText)', 'Wortlaut nach dem Antippen'); assert.match(await p.eval(box + '.querySelector("details").innerText'), /• Große Äste[^]*Ausgegeben am [^]*Meiden Sie Wälder <b>!/, 'Wortlaut als Text, nie als Programm'); assert.match(await p.text('warn'), /Wortlaut: GeoSphere Austria\. Abgerufen um \d\d:\d\d Uhr/);
  await p.until('/lieber drinnen/.test(document.getElementById("v-heute").textContent)', 'kein Rat zu Bewegung im Freien'); await views(p, 'Warnung'); assert.equal(await p.eval(box + '.checkVisibility()'), true);
  await tab('wetter'); assert.equal(await p.eval(box + '.querySelectorAll("details").length'), 2, '„Wetter“ zeigt auch, was in den nächsten Tagen kommt'); const n = p.asked.filter(x => x === 'warnings').length; assert.equal(n, 1, 'Wechseln fragt nicht neu');
  await tab('heute'); await p.eval('document.getElementById("place-btn").click()'); await p.eval('document.querySelector(\'#place-list [data-id="bregenz"]\').click()'); await p.until(box + '.hidden', 'Warnung eines anderen Ortes verschwindet'); await tab('wetter'); await p.until('/Keine amtliche Wetterwarnung für Bregenz/.test(' + box + '.textContent)', 'Entwarnung mit Stand'); assert.deepEqual(p.errors, []); await p.close();
  } finally { DAYS[0].aqi_max = was; }
});
test('Website, Wetterwarnung: „Gelesen“ macht sie klein, in allen Ansichten; Antippen, neues Öffnen und eine stärkere Warnung zeigen wieder alles', opt, async () => {
  let level = 2; const box = 'document.getElementById("warn")', big = box + '.querySelectorAll("details").length === 1', mini = box + '.querySelector(".warn-mini")', click = (p, q) => p.eval(box + '.querySelector("' + q + '").click()');
  const p = await visit({ width: 320, height: 568, warn: () => ({ by: 'at', list: [gale(level)] }) }), tab = v => p.eval('document.querySelector(\'nav.tabs button[data-view="' + v + '"]\').click()'); await p.goto(base); await p.until(big, 'Warnung groß');
  const high = await p.eval(box + '.offsetHeight'); await click(p, '.warn-ok'); await p.until(mini, 'kleine Zeile'); assert.match(await p.text('warn'), /^Sturm, Stufe Orange\s*jetzt bis [^.]*Uhr$/, 'Art, Stufe und Zeit bleiben sichtbar'); assert.ok(await p.eval(box + '.offsetHeight') < high / 2); assert.equal(await p.eval('document.activeElement === ' + mini), true);
  await views(p, 'kleine Warnung'); await tab('atmen'); assert.equal(await p.eval('!!' + mini), true); await click(p, '.warn-mini'); assert.equal(await p.eval(big), true, 'Antippen zeigt alles'); await click(p, '.warn-ok');
  level = 3; await p.eval('localStorage.removeItem("aw-warn"); document.dispatchEvent(new Event("visibilitychange"))'); await p.until(big + ' && /Stufe.Rot/.test(' + box + '.textContent)', 'stärkere Warnung wieder groß'); await click(p, '.warn-ok'); assert.equal(await p.eval('!!' + mini), true);
  await p.goto(base + 'impressum.html'); await p.goto(base); await p.until(big, 'neu geöffnet: wieder groß'); assert.deepEqual(p.errors, []); await p.close();
});
test('Website, Wetterwarnung: ganz ausschalten und wieder einschalten, im Feld, unter „Wetter“ und in den Einstellungen; ausgeschaltet fragt die App nichts ab', opt, async () => {
  const box = 'document.getElementById("warn")', big = box + '.querySelectorAll("details").length === 1', tick = 'document.getElementById("warn-on")', p = await visit({ width: 320, height: 568, warn: () => ({ by: 'at', list: [gale(2)] }) }), asked = () => p.asked.filter(x => x === 'warnings').length, press = s => p.eval(box + '.querySelector(\'[data-warn="' + s + '"]\').click()');
  const tab = v => p.eval('document.querySelector(\'nav.tabs button[data-view="' + v + '"]\').click()'), gone = '/sind ausgeschaltet/.test(' + box + '.textContent)'; await p.goto(base); await p.until(big, 'Warnung'); assert.equal(await p.eval(tick + '.checked'), true, 'Vorgabe: eingeschaltet');
  assert.equal(await p.eval('[...' + box + '.querySelectorAll("button")].every(b => b.offsetHeight >= 44)'), true, 'Knöpfe groß genug'); await press('off'); assert.equal(await p.eval(gone + ' && !' + box + '.querySelector("details")'), true, 'Rückweg steht gleich da'); assert.equal(await p.eval(tick + '.checked'), false); assert.equal(await p.eval('localStorage.getItem("aw-warn")'), null);
  await tab('atmen'); assert.equal(await p.eval(box + '.hidden'), true); await tab('heute'); assert.equal(await p.eval(box + '.hidden'), true); await tab('wetter'); assert.equal(await p.eval(gone), true); await views(p, 'Warnungen aus');
  const n = asked(); await p.goto(base + 'impressum.html'); await p.goto(base + '#wetter'); await p.until(gone, 'bleibt nach dem Neustart aus'); await p.until('document.getElementById("wx-temp").textContent', 'Wetter'); assert.equal(asked(), n, 'kein Abruf'); await press('on'); await p.until(big, 'wieder da'); assert.equal(asked(), n + 1);
  await tab('heute'); await p.eval(tick + '.click()'); assert.equal(await p.eval(box + '.hidden'), true, 'über die Einstellungen aus'); await p.eval(tick + '.click()'); await p.until(big, 'über die Einstellungen ein'); assert.deepEqual(p.errors, []); await p.close();
});
test('Website, Wetterwarnung: Gelb nicht bei den Übungen, Berg-Warnung nur unter „Wetter“, Störung wird gesagt', opt, async () => {
  const box = 'document.getElementById("warn")', tab = (p, v) => p.eval('document.querySelector(\'nav.tabs button[data-view="' + v + '"]\').click()');
  const p = await visit({ warn: () => ({ by: 'ch', list: [gale(1), gale(4, { up: 1500 })] }) }); await p.goto(base); await p.until(box + '.querySelectorAll("details").length === 1', 'gelbe Warnung'); assert.match(await p.text('warn'), /Starker Wind, Stufe Gelb/); assert.match(await p.text('warn'), /MeteoSchweiz, über Meteoalarm[^]*www\.meteoalarm\.org/);
  await tab(p, 'atmen'); assert.equal(await p.eval(box + '.hidden'), true); await tab(p, 'wetter'); assert.match(await p.text('warn'), /Sturm ab 1\.500 m Höhe, Stufe Violett/); assert.equal(await p.eval(box + '.className'), 'warn l1', 'Rand nach der Warnung im Ort'); assert.deepEqual(p.errors, []); await p.close();
  const q = await visit({ warn: () => undefined }); await q.goto(base); await q.until('/gerade nicht erreichbar/.test(' + box + '.textContent)', 'Hinweis auf die Störung'); await tab(q, 'allergie'); assert.equal(await q.eval(box + '.hidden'), true); assert.deepEqual(q.errors, []); await q.close();
});
test('Website, Stromsparen: lädt Wetter und Karte nur, wenn man sie sieht; in Ruhe bewegt sich nichts', opt, async () => {
  const p = await visit(), wx = () => p.asked.filter(x => /nowcast|tawes|nwp|ensemble|weather-days/.test(x)), rest = ms => new Promise(r => setTimeout(r, ms)), tab = v => p.eval('document.querySelector(\'nav.tabs button[data-view="' + v + '"]\').click()');
  await p.goto(base + '#atmen'); await p.until('document.getElementById("ex-name").textContent', 'Übung'); await rest(1200); assert.ok(p.asked.includes('air_days')); assert.deepEqual(wx(), [], 'unter „Atmen“ braucht es kein Wetter');
  await tab('heute'); await p.until('document.getElementById("wx-line-d").children.length > 2', 'Wetter nach dem Wechsel'); const n = wx().length, t0 = due(); assert.equal(n, 5, 'jede Quelle einmal');
  await tab('wetter'); await p.until('document.getElementById("wx-dlist").children.length > 5', 'Vorhersage'); await rest(600); assert.deepEqual(p.maps, [], 'Karte liegt noch unter dem Rand');
  // Kurze Bewegung beim Öffnen ist erlaubt, aber jede endet nach höchstens einer Sekunde von selbst, danach steht alles still
  const ends = 'Math.max(0, ...document.getAnimations().map(a => a.effect.getComputedTiming().endTime))'; let moved = 0;
  for(const v of Object.keys(HEAD)){ await tab(v); await rest(120); const ms = await p.eval(ends); moved += ms; assert.ok(ms <= 1000, v + ': Bewegung dauert ' + ms + ' ms'); }
  assert.ok(moved > 0, 'beim Öffnen bewegt sich etwas'); await rest(1300); for(const v of ['heute', 'wetter']){ await tab(v); await rest(1300); assert.equal(await p.eval('document.getAnimations().length + "," + document.querySelectorAll(".play").length'), '0,0', v + ': keine Bewegung in Ruhe'); }
  await p.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await tab('heute'); await p.eval('document.querySelector("#scale summary").click()'); assert.equal(await p.eval('document.getAnimations().length'), 0, '„Bewegung reduzieren“ am Gerät eingeschaltet'); await p.cmd('Emulation.setEmulatedMedia', { features: [] });
  const more = wx().length - n; assert.ok(more >= 0 && more <= due() - t0, 'Wechseln lädt nichts doppelt: ' + more + ' mehr'); await tab('wetter'); await p.eval('document.getElementById("wx-map").scrollIntoView()'); await p.until('!document.getElementById("wx-map-box").hidden', 'Karte beim Hinscrollen');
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
test('Tagesverlauf der Luft: Stunde antippen, Tag wählen; Beschriftung groß genug und ohne Überlappung', opt, async () => {
  const hourly = DAYS[2].aqi_hourly; DAYS[2].aqi_hourly = null;
  try { for(const width of [320, 390]){
    const p = await visit({ width }), key = k => p.eval('document.getElementById("aq-ch").dispatchEvent(new KeyboardEvent("keydown", { key: "' + k + '", bubbles: true }))'), day = n => p.eval('document.querySelector("#aq-days button:nth-child(' + n + ')").click()'); await p.goto(base); await p.until('document.querySelector("#aq-ch svg")', 'Grafik');
    const labels = '(() => { const t = [...document.querySelectorAll("#aq-ch small, #aq-h span")].map(e => ({ s: e.textContent, f: parseFloat(getComputedStyle(e).fontSize), r: e.getBoundingClientRect() })); return [t.map(x => x.s).join(), Math.min(...t.map(x => x.f)), t.flatMap((a, i) => t.slice(i + 1).filter(b => a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom - 3 && b.r.top < a.r.bottom - 3).map(b => a.s + "/" + b.s)).join()]; })()';
    for(const zoom of [100, 130]){ await p.eval('document.documentElement.style.fontSize = "' + zoom + '%"'); const [names, low, clash] = await p.eval(labels); assert.equal(names, 'gut,recht gut,mäßig,0 Uhr,6,12,18,24'); assert.ok(low >= 11, width + ' px: Schrift nur ' + low); assert.equal(clash, '', width + ' px, ' + zoom + ' %'); assert.ok(await p.eval('document.documentElement.scrollWidth <= innerWidth')); }
    const [, now, name] = /^Jetzt: Index (\d+), (.+)$/.exec(await p.text('aq-r')); assert.ok(DAYS[0].aqi_hourly.includes(+now)); assert.equal(name, now > 40 ? 'mäßig' : 'recht gut'); assert.match(await p.text('aq-days'), /^HeuteMäßig([A-Z][a-z]\., \d+\.\d+\.Mäßig){2}$/);
    await day(2); assert.equal(await p.text('aq-r'), 'Höchster Wert: Index 48, mäßig'); assert.equal(await p.text('aq-t'), 'Am saubersten ist die Luft gegen 18 Uhr. Am stärksten belastet ist sie gegen 17 Uhr. Am Morgen gibt es kaum Luftaustausch.');
    await p.eval('(() => { const b = document.getElementById("aq-ch"), r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width * 8.5 / 24, clientY: r.top + 30 })); })()'); assert.equal(await p.text('aq-r'), '8 bis 9 Uhr: Index 38, recht gut');
    await key('ArrowRight'); await key('ArrowRight'); await key('ArrowRight'); assert.equal(await p.text('aq-r'), '11 bis 12 Uhr: Index 41, mäßig'); await key('End'); assert.equal(await p.text('aq-r'), '23 bis 24 Uhr: Index 35, recht gut'); assert.equal(await p.eval('document.getElementById("aq-ch").getAttribute("aria-valuetext")'), await p.text('aq-r'));
    await day(3); assert.equal(await p.text('aq-r'), 'Höchster Wert: Index 49, mäßig'); assert.match(await p.text('aq-t'), /^Für diesen Tag fehlen die Stundenwerte\./); assert.equal(await p.eval('document.getElementById("aq-ch").checkVisibility()'), false, 'fehlende Werte: keine leere Grafik');
    await day(1); assert.match(await p.text('aq-r'), /^Jetzt: /); assert.deepEqual(p.errors, []); await p.close();
  } } finally { DAYS[2].aqi_hourly = hourly; }
});
test('Skala antippen erklärt die Stufen; am Handy bleiben die Ansichten beim Scrollen oben stehen', opt, async () => {
  const p = await visit(), bar = () => p.eval('Math.round(document.querySelector("nav.tabs").getBoundingClientRect().top)'), to = y => p.eval('new Promise(ok => { scrollTo(0, ' + y + '); requestAnimationFrame(() => requestAnimationFrame(() => ok())); })'); await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte');
  assert.equal(await p.eval('document.getElementById("scale-list").checkVisibility()'), false); await p.eval('document.querySelector("#scale summary").click()'); await p.until('document.getElementById("scale-list").checkVisibility()', 'Liste'); assert.equal(await p.eval('[...document.querySelectorAll("#scale-list .row")].map(r => r.querySelector("b").textContent + " " + r.querySelector(".val").textContent).join(", ")'), 'Gut bis 20, Recht gut 21–40, Mäßig (heute) 41–60, Schlecht 61–80, Sehr schlecht 81–100, Extrem schlecht über 100');
  await to(900); assert.equal(await bar(), 6, 'steht oben'); await p.eval('document.querySelector("nav.tabs [data-view=copd]").click()'); await p.until('scrollY === 0', 'neue Ansicht beginnt oben');
  await p.eval('document.documentElement.style.fontSize = "150%"'); await p.until('!document.querySelector("nav.tabs").classList.contains("stick")', 'zwei Reihen'); await to(900); assert.ok(await bar() < 0, 'zwei Reihen brauchen zu viel Platz und scrollen mit'); assert.deepEqual(p.errors, []); await p.close();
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
    // UV-Index: ohne Auswahl die stärkste Stunde, Antippen zeigt jede andere
    assert.match(await p.text('wx-uv-r'), /^Am stärksten: \d+ bis \d+ Uhr, UV-Index \d+,\d$/); await p.eval('(() => { const b = document.getElementById("wx-uv-bars"), r = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width * 4.5 / 16, clientY: r.top + 20 })); })()'); assert.match(await p.text('wx-uv-r'), /^9 bis 10 Uhr, UV-Index \d+,\d, niedrig$|^9 bis 10 Uhr, UV-Index \d+,\d, mittel$/); assert.equal(await p.eval('document.querySelectorAll("#wx-uv-bars .sel").length'), 1);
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
  const say = await p.eval('document.querySelectorAll("#wx-line-d button")[1].getAttribute("aria-label")'); assert.match(say, /^[A-Z][a-z]( −?\d+°){1,2}, [A-Z][a-z]+, \d+\. [A-Zä-ü][a-zä-ü]+: .+ bis .+°, /, 'beginnt mit dem, was zu sehen ist'); assert.doesNotMatch(say, /undefined|NaN|null/);
  await p.eval('document.querySelectorAll("#wx-line-d button")[1].click()'); await p.until('!document.getElementById("v-wetter").hidden && ' + DAYBTN + '.length === 7', 'Tag in „Wetter“');
  assert.ok(say.includes(', ' + await p.text('wx-day-h') + ': '), 'der angetippte Tag'); assert.match(await p.text('wx-day-t'), /Grad\.$/); assert.equal(await p.eval('document.querySelectorAll("#wx-dlist [aria-pressed=true]").length'), 1);
  await p.eval('document.querySelector("#wx-dlist button").click()'); assert.match(await p.text('wx-day-h'), /^Heute/); assert.deepEqual(p.errors, []); await p.close();
});
/* ---------- Partner-Hinweise ---------- */
test('Partner-Hinweise: kurz und gekennzeichnet, Einzelheiten nach dem Antippen, × gilt für alle Ansichten', opt, async () => {
  const p = await visit({ width: 320 }), h = 'document.getElementById("hint-copd")'; await p.goto(base + '#copd'); await p.until('!' + h + '.hidden', 'Hinweis bei COPD');
  const shut = await p.eval(h + '.innerText'); assert.match(shut, /^Partner-Angebot · MAYOKA/i); assert.match(shut, /kein Ersatz für ärztliche Behandlung/, 'steht da, ohne aufzuklappen'); assert.doesNotMatch(shut, /Werbung von/); assert.ok(await p.eval(h + '.offsetHeight') < 160);
  await p.eval(h + '.querySelector("summary").click()'); await p.until('/Werbung von MAYOKA/.test(' + h + '.innerText)', 'Einzelheiten');
  await p.eval('document.dispatchEvent(new Event("visibilitychange"))'); await new Promise(r => setTimeout(r, 300)); assert.equal(await p.eval(h + '.querySelector("details").open'), true, 'bleibt beim Auffrischen offen'); assert.equal(await p.eval('document.documentElement.scrollWidth <= innerWidth'), true);
  await p.eval(h + '.querySelector(".x").click()'); assert.equal(await p.eval(h + '.hidden'), true);
  for(const v of ['wetter', 'asthma', 'heute']){ await p.eval('location.hash = "' + v + '"'); await p.until('!document.getElementById("v-' + v + '").hidden', v); await new Promise(r => setTimeout(r, 150)); assert.equal(await p.eval('[...document.querySelectorAll(".hint")].every(x => x.hidden)'), true, v); }
  assert.equal(await p.eval('document.getElementById("partner").hidden'), false, 'die Partner-Box auf „Heute“ bleibt'); assert.deepEqual(p.errors, []); await p.close();
});
test('MAYOKA: Themen je Ansicht, bei COPD, Asthma und Allergie kein Weg zur Website; Kanäle am Seitenende', opt, async () => {
  const p = await visit(); await p.goto(base + '#heute'); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte');
  for(const v of ['wetter', 'atmen', 'eis', 'copd', 'asthma', 'allergie']){
    const h = 'document.getElementById("hint-' + v + '")'; await p.eval('location.hash = "' + v + '"'); await p.until('document.getElementById("hint-' + v + '") && !' + h + '.hidden', 'Hinweis bei ' + v);
    const links = await p.eval('[...' + h + '.querySelectorAll("a")].map(a => a.href)'), site = links.filter(x => x.includes('mayoka.at')), text = await p.eval(h + '.textContent');
    assert.match(text, /^Partner-Angebot · MAYOKA/, v); assert.match(text, /Werbung von MAYOKA/, v);
    if(/copd|asthma|allergie/.test(v)){ assert.deepEqual(links.filter(x => !x.includes('google.com/maps')), [], v); assert.doesNotMatch(text, /€/); } else assert.ok(links.length && site.every(x => x.includes('utm_source=atemwetter')), v + ': ' + links);
  }
  assert.ok(p.asked.filter(x => x === 'mayoka').length <= 1, 'Preise höchstens einmal abfragen');
  assert.deepEqual(await p.eval('[...document.querySelectorAll("#foot-social a")].map(a => a.textContent + " " + new URL(a.href).hostname + " " + (a.offsetHeight >= 44))'), ['Instagram www.instagram.com true', 'Facebook www.facebook.com true', 'YouTube www.youtube.com true']);
  assert.deepEqual(p.errors, []); await p.close();
});
test('Bild zum Teilen: entsteht erst auf Knopfdruck, Ort nur mit Häkchen', opt, async () => {
  const p = await visit({ width: 320 }), tap = q => p.eval('document.querySelector(\'' + q + '\').click()'); await p.goto(base + '#atmen'); await p.until('document.getElementById("ex-name").textContent', 'Übung');
  await p.eval('document.getElementById("dur").value = "60"'); await tap('#start'); assert.equal(await p.eval('document.getElementById("ex-pic").hidden'), true); await p.eval('(() => { const d = Date.now; Date.now = () => d() + 7e4; })()');      // die Minute ist um, die Übung endet mit der laufenden Runde
  await p.until('!document.getElementById("ex-pic").hidden', 'Knopf nach der Übung', 15000); assert.equal(await p.eval('performance.getEntriesByType("resource").some(x => /picture-/.test(x.name))'), false, 'noch nichts geladen');
  await tap('#ex-pic button'); await p.until('document.querySelector("#ex-pic .pic-go") && !document.querySelector("#ex-pic .pic-go").hidden', 'fertiges Bild'); assert.equal(await p.eval('document.querySelector("#ex-pic input").checked'), false); assert.match(await p.eval('document.querySelector("#ex-pic label").textContent'), /Ort zeigen \(Dornbirn\)/);
  const mark = () => p.eval('document.querySelector("#ex-pic canvas").toDataURL("image/jpeg", .3).length'), a = await mark(); await tap('#ex-pic input'); await p.until('document.querySelector("#ex-pic canvas").toDataURL("image/jpeg", .3).length !== ' + a, 'jetzt steht der Ort darauf');
  // Gleich nach dem Umschalten speichern: Es zählt das Bild, das man sieht, nicht das vorige
  const saved = on => p.eval('(async () => { const box = document.querySelector("#ex-pic"), files = [], u = URL.createObjectURL; URL.createObjectURL = f => { files.push(f.size); return u.call(URL, f); }; if(box.querySelector("input").checked !== ' + on + ') box.querySelector("input").click(); [...box.querySelectorAll(".pic-go button")].pop().click(); while(!files.length) await new Promise(r => setTimeout(r, 20)); URL.createObjectURL = u; const now = await new Promise(r => box.querySelector("canvas").toBlob(b => r(b.size), "image/jpeg", .9)); return [files[0], now]; })()');
  for(const on of [false, true]){ const [file, now] = await saved(on); assert.equal(file, now, 'gespeichert wird das sichtbare Bild'); } assert.equal(await p.eval('document.documentElement.scrollWidth <= innerWidth'), true);
  await p.eval('location.hash = "heute"'); await p.until('!document.getElementById("v-heute").hidden', 'Heute'); await p.eval('location.hash = "atmen"'); await p.until('!document.getElementById("v-atmen").hidden', 'Atmen'); assert.deepEqual(p.errors, []); await p.close();
});
/* ---------- Regenkarte ---------- */
async function openMap(o = {}){
  const p = await visit(o); await p.goto(base + (o.page || '') + '#wetter'); await p.until('!document.getElementById("wx-map").hidden', 'Regenkarte im Wetter'); await p.eval('document.getElementById("wx-map").scrollIntoView()');
  await p.until('!document.getElementById("wx-map-box").hidden', 'Regenkarte'); await p.until('document.getElementById("wx-map-t").textContent', 'Bild');
  if(!o.part) await p.until('!document.getElementById("wx-map-n").textContent', 'Radar und Vorhersage');      // part: ein Teil fehlt noch
  if(!o.page){ await p.until('performance.getEntriesByType("resource").filter(r => /berge1/.test(r.name) && r.responseEnd).length === 4', 'Gelände, nur die vier Bilder rund um den Ort'); await new Promise(r => setTimeout(r, 150)); }
  const $ = id => 'document.getElementById("wx-map-' + id + '")', wait = ms => new Promise(r => setTimeout(r, ms)), rest = () => wait(330);          // Übergang: 0,2 Sekunden
  return { ...p, $, wait, rest, async tap(id){ await p.eval($(id) + '.click()'); await rest(); }, pic: () => p.eval($('c') + '.toDataURL()'), shown: id => p.eval('!' + $(id) + '.hidden && ' + $(id) + '.offsetParent !== null'), off: id => p.eval($(id) + '.getAttribute("aria-disabled") === "true"'),
    /** Farbe an einer Stelle der Karte, x und y von 0 bis 1 */ color: (x, y) => p.eval('(() => { const c = ' + $('c') + '; return [...c.getContext("2d").getImageData(c.width * ' + x + ', c.height * ' + y + ', 1, 1).data].slice(0, 3); })()') };
}
test('Regenkarte: Knöpfe vergrößern, verkleinern und stellen zurück; der Umkreis lädt erst bei Bedarf', opt, async () => {
  const p = await openMap({ width: 320, height: 568 }), start = await p.pic(); assert.deepEqual(p.maps.sort(), ['ensemble', 'nowcast']); assert.equal(await p.shown('home'), false);
  assert.equal(await p.eval('document.documentElement.scrollWidth <= innerWidth'), true); assert.equal(await p.eval('[...document.querySelectorAll("#wx-map button")].filter(b => b.offsetParent && (b.getBoundingClientRect().height < 43.5 || b.getBoundingClientRect().width < 43.5)).length'), 0, 'Knöpfe groß genug');
  const fine = 'performance.getEntriesByType("resource").filter(r => /berge-nah1/.test(r.name) && r.responseEnd).length'; assert.equal(await p.eval(fine), 0, 'feines Gelände erst beim Vergrößern');
  await p.tap('in'); await p.until(fine + ' >= 4', 'feines Gelände'); await p.wait(200); assert.ok(await p.eval(fine) <= 9, 'nur was zu sehen ist'); const near = await p.pic(); assert.notEqual(near, start); assert.equal(await p.shown('home'), true, '„Mein Ort“ ist da'); await p.tap('in'); assert.equal(await p.off('in'), true, 'näher geht es nicht'); assert.notEqual(await p.pic(), near);
  await p.tap('home'); assert.equal(await p.pic(), start, 'wieder wie am Anfang'); assert.equal(await p.shown('home'), false); assert.equal(p.maps.length, 2, 'Vergrößern lädt nichts');
  await p.eval(p.$('in') + '.click(); ' + p.$('in') + '.click()'); await p.rest(); assert.equal(await p.off('in'), true, 'zweimal schnell tippen sind zwei Stufen'); await p.tap('home'); assert.equal(await p.pic(), start);
  await p.tap('out'); await p.until($none(p), 'Umkreis geladen'); assert.deepEqual(p.maps.slice(2).sort(), [95, 97, 97, 'nowcast']); const [r, g, b] = await p.color(0.12, 0.75); assert.ok(b > r + 40 && b > g, 'Regen im Umkreis ist blau: ' + [r, g, b]);
  await p.tap('out'); assert.equal(await p.off('out'), true, 'weiter hinaus geht es nicht'); assert.equal(p.maps.length, 6, 'kein weiteres Laden');
  await p.tap('p'); assert.equal(await p.eval(p.$('p') + '.textContent'), 'Anhalten'); await p.tap('in'); assert.equal(await p.eval(p.$('p') + '.textContent'), 'Anhalten', 'Vergrößern hält das Abspielen nicht an'); await p.tap('p');
  // Knapp 6 Minuten nach einer Viertelstunde ist das erste Bild schon das nächste, rund 9 Minuten voraus: Es heißt trotzdem „jetzt“, das danach nicht
  const label = i => p.eval('(() => { const Q = 9e5, real = Date.now, t = (Math.floor((real() - 3e5) / Q) + 1) * Q - 57e4, r = ' + p.$('r') + '; Date.now = () => t; r.value = ' + i + '; r.dispatchEvent(new Event("input")); Date.now = real; return ' + p.$('d') + '.textContent; })()'); assert.equal(await label(0), 'jetzt'); assert.equal(await label(1), 'aus dem Radar');
  assert.deepEqual(p.errors, []); await p.close();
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
  await p.wait(1300); broken = false; const before = p.maps.length; assert.ok(p.asked.includes('0_3.webp') && p.asked.includes('1_4.webp'), 'Gelände von der Website; fehlt es, geht die Karte trotzdem'); await p.tap('again'); await p.until($none(p), 'Umkreis geladen'); assert.equal(await p.shown('again'), false);
  assert.deepEqual(p.maps.slice(before).sort(), [95, 97, 97], 'holt nur den fehlenden Teil'); assert.deepEqual(p.errors, []); await p.close();
});
test('Regenkarte, wenn die Wahrscheinlichkeiten ausfallen: ehrlicher Hinweis, Radar läuft weiter, keine Uhrzeit doppelt', opt, async () => {
  for(const width of [320, 390]){ const p = await openMap({ width, prob: () => 'fail' }), end = await p.eval('document.querySelector("#wx-map-x span:last-child").textContent'); assert.match(end, /^\d\d:\d\d Uhr$/);
    assert.match(await p.text('wx-map-s'), new RegExp('^Die Vorhersage für später lädt gerade nicht\\. Die Karte reicht nur bis ' + end.replace(' Uhr', '') + ' Uhr\\.')); const x = await p.eval('[...document.querySelectorAll("#wx-map-x span")].map(e => { const r = e.getBoundingClientRect(); return [e.textContent, r.left, r.right]; })');
    assert.ok(x.length > 2 && x.every((a, i) => !i || a[1] >= x[i - 1][2]), JSON.stringify(x)); assert.equal(new Set(x.map(a => parseInt(a[0]))).size >= x.length - 1, true); assert.equal(await p.eval('document.documentElement.scrollWidth <= innerWidth'), true);
    await p.eval(p.$('r') + '.value = 99; ' + p.$('r') + '.dispatchEvent(new Event("input"))'); assert.equal(await p.text('wx-map-d'), 'aus dem Radar'); assert.match(await p.text('wx-day-t'), /Grad\.|möglich\./); assert.deepEqual(p.errors, []); await p.close(); }
});
test('Regenkarte: Ein Teil antwortet langsam → Karte sofort mit dem anderen, der Rest kommt dazu; beim nächsten Öffnen nichts doppelt laden', opt, async () => {
  const map = u => u.search.includes('bbox='), frames = p => p.eval('Number(document.getElementById("wx-map-r").max) + 1'), when = p => p.eval('document.getElementById("wx-map-t").textContent');
  for(const late of ['prob', 'near']){
    let free, n = 0; const gate = new Promise(r => { free = r; }), p = await openMap({ part: true, width: 320, [late]: async u => { if(map(u)){ n++; await gate; } return 'ok'; } });      // openMap wartet schon auf das erste Bild
    await p.until(p.$('n') + '.textContent', 'Hinweis'); assert.equal(await p.text('wx-map-n'), late === 'prob' ? 'Radar. Die Stunden danach laden noch …' : 'Vorhersage. Das Radar lädt noch …'); assert.equal(await p.shown('again'), false);
    assert.doesNotMatch(await p.text('wx-map-s'), /gerade nicht/); assert.equal(await p.text('wx-map-d'), late === 'prob' ? 'jetzt' : 'Vorhersage'); assert.equal(await p.eval('document.documentElement.scrollWidth <= innerWidth'), true);
    const few = await frames(p), top = await p.eval(p.$('v') + '.getBoundingClientRect().top'); let t = '';
    if(late === 'prob'){ await p.tap('p'); await p.wait(600); } else { await p.eval(p.$('r') + '.value = 6; ' + p.$('r') + '.dispatchEvent(new Event("input"))'); t = (await when(p)).replace(/^.*bis /, ''); }
    free(); await p.until($none(p), 'vollständig'); const all = await frames(p); assert.ok(all > few, few + ' → ' + all); assert.ok(n <= 2);
    if(late === 'prob') assert.equal(await p.eval(p.$('p') + '.textContent'), 'Anhalten', 'Abspielen läuft weiter'); else { assert.equal((await when(p)).replace(/^.*bis /, ''), t, 'gleiche Uhrzeit'); assert.equal(await p.eval(p.$('v') + '.getBoundingClientRect().top'), top, 'Karte springt nicht'); }
    const before = p.maps.length; await p.goto(base + 'impressum.html'); await p.goto(base + '#wetter'); await p.until('document.getElementById("wx-map") && !document.getElementById("wx-map").hidden', 'neu geöffnet'); await p.eval('document.getElementById("wx-map").scrollIntoView()'); await p.until('!document.getElementById("wx-map-box").hidden', 'Karte vom Gerät');
    assert.equal(await frames(p), all); assert.equal(p.maps.length, before, 'kommt vom Gerät, kein Abruf'); assert.deepEqual(p.errors, []); await p.close();
  }
});
test('Regenkarte: Fällt der fehlende Teil ganz aus, kommt der Hinweis dazu, ohne dass die Karte springt', opt, async () => {
  let free; const gate = new Promise(r => { free = r; }), p = await openMap({ part: true, prob: async u => { if(!u.search.includes('bbox=')) return 'ok'; await gate; return 'fail'; } }), top = () => p.eval('Math.round(' + p.$('v') + '.getBoundingClientRect().top)'), high = () => p.eval(p.$('s') + '.offsetHeight');
  await p.until(p.$('n') + '.textContent', 'ein Teil fehlt noch'); const [t, h] = [await top(), await high()]; free(); await p.until('/lädt gerade nicht/.test(' + p.$('s') + '.textContent)', 'Hinweis'); await p.wait(200);
  assert.equal(await p.text('wx-map-n'), ''); assert.ok(await high() > h, 'der Satz braucht Platz'); assert.ok(Math.abs(await top() - t) <= 1, 'Karte bleibt stehen: ' + t + ' → ' + await top()); assert.deepEqual(p.errors, []); await p.close();
});
test('Regenkarte nach einem Ortswechsel: wartet nicht auf die Vorhersage für die nächsten Tage', opt, async () => {
  let free, later = false; const gate = new Promise(r => { free = r; }), p = await openMap({ forecast: async () => { if(later) await gate; return 'ok'; } }); later = true;
  await p.eval('document.getElementById("place-btn").click()'); await p.eval('document.querySelector(\'#place-list [data-id="bregenz"]\').click()'); await p.until('document.getElementById("place-label").textContent === "Bregenz"', 'anderer Ort'); await p.eval('document.getElementById("wx-map").scrollIntoView()');
  await p.until('!document.getElementById("wx-map-box").hidden && /^Bregenz/.test(document.getElementById("wx-map-o").textContent)', 'Karte für Bregenz, obwohl die Vorhersage noch fehlt'); await p.until($none(p), 'vollständig'); assert.equal(p.maps.length, 4, 'Radar und Vorhersage je Ort einmal');
  free(); await p.until('document.querySelectorAll("#wx-dlist [data-d]").length > 2', 'Vorhersage'); await p.wait(300); assert.equal(p.maps.length, 4, 'nichts doppelt geladen'); assert.deepEqual(p.errors, []); await p.close();
});
const $none = p => p.$('n') + '.textContent === ""';
test('Regenkarte: sechs Farben, Zeitbalken mit dem Regen am Ort, Antippen zeigt den Regen an jeder Stelle', opt, async () => {
  const p = await openMap({ width: 320, height: 568 }), n = await p.eval(p.$('b') + '.children.length'), say = () => p.eval(p.$('r') + '.getAttribute("aria-valuetext")');
  assert.equal(await p.eval('new Set([...document.querySelectorAll("#wx-map .wx-leg i")].map(e => getComputedStyle(e).backgroundColor)).size'), 6, 'sechs verschiedene Farben'); assert.equal(await p.eval('Number(' + p.$('r') + '.max)'), n - 1, 'je Zeitschritt ein Stück Balken');
  for(const i of [0, n >> 1, n - 1]){
    await p.eval(p.$('r') + '.value = ' + i + '; ' + p.$('r') + '.dispatchEvent(new Event("input"))'); const o = await p.text('wx-map-o'), t = await p.text('wx-map-t'); assert.equal(await say(), t + ', ' + o);
    assert.match(o, /^Dornbirn: (trocken|(leichter|mäßiger|starker) [\wß ]+( möglich|, [\d,]+ mm pro Stunde))$/); const cls = await p.eval(p.$('b') + '.children[' + i + '].className'); assert.equal(/trocken/.test(o), cls === '', o + ' / ' + cls); assert.equal(/möglich/.test(o), /maybe/.test(cls)); assert.equal(/leichter/.test(o), /r[12]/.test(cls)); assert.equal(/starker/.test(o), /r[56]/.test(cls));
  }
  const clock = await p.eval('[...Array(' + n + ').keys()].map(i => { ' + p.$('r') + '.value = i; ' + p.$('r') + '.dispatchEvent(new Event("input")); return ' + p.$('t') + '.textContent; })'), min = t => { const [, h, m] = t.match(/(\d+)(?::(\d+))?/); return h * 60 + Number(m || 0); };
  clock.forEach((t, i) => { assert.match(t, /^(\d\d:\d\d|(\d+ )?bis \d+) Uhr$/); if(i) assert.ok((min(t) - min(clock[i - 1]) + 1440) % 1440 <= 60, 'die Uhrzeit springt nie zurück: ' + clock[i - 1] + ' → ' + t); });
  assert.match(await p.text('wx-map-x'), /^(jetzt|\d+ Uhr).*\d+ Uhr$/); assert.equal(await p.eval('(() => { const r = [...document.querySelectorAll("#wx-map-x span")].map(e => e.getBoundingClientRect()); return r.every((a, i) => !i || a.left >= r[i - 1].right); })()'), true, 'Uhrzeiten überdecken sich nicht');
  // Finger auf die Karte: Sprechblase kommt, nochmals: weg. Doppelt tippen vergrößert und lässt nichts stehen.
  await p.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await p.eval(p.$('c') + '.scrollIntoView({ block: "center" })'); await p.wait(100);
  const at = await p.eval('(() => { const r = ' + p.$('c') + '.getBoundingClientRect(); return [r.x + r.width * 0.42, r.y + r.height * 0.57]; })()'), knock = async () => { await p.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1], id: 0 }] }); await p.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  assert.equal(await p.shown('q'), false); await knock(); await p.until('!' + p.$('q') + '.hidden', 'Sprechblase'); assert.match(await p.text('wx-map-q'), /^(trocken|(leichter|mäßiger|starker) Regen( möglich|, [\d,]+ mm pro Stunde))$/);
  assert.equal(await p.eval('(() => { const a = ' + p.$('q') + '.firstChild.getBoundingClientRect(), b = ' + p.$('v') + '.getBoundingClientRect(); return a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom; })()'), true, 'ganz auf der Karte'); assert.equal(await p.shown('home'), false, 'der Ausschnitt bleibt');
  await p.wait(450); await knock(); await p.until(p.$('q') + '.hidden', 'nochmals tippen: weg'); await p.wait(450); await knock(); await p.wait(60); await knock(); await p.rest(); assert.equal(await p.shown('home'), true, 'doppelt: größer'); assert.equal(await p.shown('q'), false);
  assert.deepEqual(p.errors, []); await p.close();
});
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
test('Orte zum Wandern und Biken: je Land in einer Zeile zum Aufklappen, Suche öffnet sie, gewählter Ort steht offen da', opt, async () => {
  const p = await visit(), open = '[...document.querySelectorAll("#place-list details")].map(d => d.open)', n = '[...document.querySelectorAll("#place-list .chip")].filter(b => !b.closest("details:not([open])")).length';
  const look = q => p.eval('(() => { const i = document.getElementById("place-search"); i.value = ' + JSON.stringify(q) + '; i.dispatchEvent(new Event("input")); return [...document.querySelectorAll("#place-list .chip")].filter(b => !b.closest("details:not([open])")).map(b => b.dataset.id); })()');
  await p.goto(base); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte von heute'); await p.eval('document.getElementById("place-btn").click()');
  assert.deepEqual(await p.eval(open), [false, false, false, false, false]); assert.equal(await p.eval(n), PLACES.filter(x => x.kind === 'ort').length, 'sichtbar sind nur die Orte wie bisher');
  assert.match(await p.eval('document.querySelector("#place-list summary").textContent'), /^Wandern und Biken\d+ Orte: /);
  for(const q of ['Bödele', 'boedele', 'bodele']) assert.deepEqual(await look(q), ['boedele'], q); assert.equal((await look('biken')).length, PLACES.filter(x => x.kind !== 'ort').length); assert.ok(!(await look('')).includes('boedele'));
  for(const [q, id] of [['dornbirn', 'dornbirn'], ['Bludenz', 'bludenz'], ['karren', 'karren'], ['wien', 'wien'], ['säntis', 'saentis'], ['Zürich', 'zuerich'], ['bern', 'bern']]) assert.equal((await look(q))[0], id, 'der beste Treffer steht ganz oben: ' + q);
  assert.ok((await look('dornbirn')).includes('karren'), 'der Berg bei Dornbirn wird weiter gefunden');
  await look('bödele'); await p.eval('document.querySelector(\'#place-list [data-id="boedele"]\').click()'); await p.until('document.getElementById("place-label").textContent === "Bödele"', 'Bödele gewählt');
  await p.eval('document.getElementById("place-btn").click()'); assert.deepEqual(await p.eval(open), [true, false, false, false, false]); assert.ok(await p.eval('(() => { const l = document.getElementById("place-list").getBoundingClientRect(), b = document.querySelector(\'#place-list [aria-pressed="true"]\').getBoundingClientRect(); return b.top >= l.top && b.bottom <= l.bottom; })()'), 'der gewählte Ort ist zu sehen');
  assert.deepEqual(p.errors, []); await p.close();
});
test('Automatischer Standort: im Tal gilt der Ort im Tal, am Berg der Berg', opt, async () => {
  for(const [lat, lon, name] of [[47.3965, 9.7553, 'Bei Dornbirn'], [47.4232, 9.8088, 'Bei Bödele'], [47.0129, 10.2905, 'Bei Ischgl']]){
    const p = await visit(); await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: PHONE.replace('latitude: 47.5031, longitude: 9.7471', 'latitude: ' + lat + ', longitude: ' + lon) });
    await p.goto(base + 'app.html'); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte von heute'); await p.eval('document.getElementById("place-btn").click()'); await p.eval('document.getElementById("locate-now").click()');
    await p.until('document.getElementById("place-label").textContent === ' + JSON.stringify(name), name); assert.deepEqual(p.errors, []); await p.close();
  }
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
test('Standort: Der Ort geht mit, ein selbst gewählter Ort gilt vorerst, ohne Standort bleibt der letzte', opt, async () => {
  const p = await visit(); await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: PHONE.replace('({ coords: { latitude: 47.5031, longitude: 9.7471 } })', '{ window.looks = (window.looks || 0) + 1; if(window.pos === null) throw new Error("location unavailable"); const [latitude, longitude] = window.pos || [47.4125, 9.7417]; return { coords: { latitude, longitude, accuracy: 500 } }; }') });
  const label = name => p.until('document.getElementById("place-label").textContent === "' + name + '"', name), tap = q => p.eval('document.querySelector(\'' + q + '\').click()'), stand = () => p.text('hero-date'), live = () => p.asked.filter(x => x.startsWith('chem')).length;
  const back = async min => { await p.eval('(() => { const see = v => { Object.defineProperty(document, "visibilityState", { value: v, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, d = Date.now; see("hidden"); Date.now = () => d() + ' + min + ' * 6e4; see("visible"); })()'); await new Promise(r => setTimeout(r, 400)); };
  await p.goto(base + 'app.html'); await p.until('document.getElementById("aqi-val").textContent === "47"', 'Werte'); await tap('#place-btn'); await tap('#locate-now'); await p.until('document.querySelector("#auto-status .ask")', 'Frage nach der Automatik'); assert.equal(await p.eval('localStorage.getItem("aw-auto")'), null, 'ohne Antwort keine Automatik');
  await tap('#auto-status .btn'); assert.equal(await p.eval('document.getElementById("picker").hidden && document.getElementById("auto-loc").checked'), true); await label('Bei Dornbirn'); assert.match(await stand(), /automatisch$/);
  let n = live(), k = await p.eval('looks'); await back(5); assert.equal(await p.eval('looks'), k, 'nach 5 Minuten nicht schon wieder suchen'); await back(12); assert.equal(await p.eval('looks'), k + 1); assert.equal(live(), n, 'noch am selben Ort: nichts laden');
  await p.eval('window.pos = [47.5031, 9.7471]'); await back(20); await label('Bei Bregenz'); assert.ok(live() > n); assert.match(await stand(), /automatisch$/);
  await tap('#place-btn'); await tap('#place-list [data-id="feldkirch"]'); await label('Feldkirch'); assert.match(await stand(), /selbst gewählt$/); await back(20); await label('Feldkirch'); assert.equal(await p.eval('document.getElementById("auto-loc").checked'), true); await back(40); await label('Bei Bregenz');
  await p.eval('window.pos = null'); await back(20); await p.until('/Standort nicht gefunden$/.test(document.getElementById("hero-date").textContent)', 'ehrlicher Hinweis'); await label('Bei Bregenz'); assert.equal(await p.eval('localStorage.getItem("aw-auto")'), '1', 'das Häkchen bleibt');
  await p.eval('window.pos = [47.4125, 9.7417]'); await back(20); await label('Bei Dornbirn'); assert.match(await stand(), /automatisch$/); assert.deepEqual(p.errors, []); await p.close();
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
  const p = await phone(); p.web.app = APP.slice(0, APP.length >> 1); await p.open(); await p.values(); for(let i = 0; i < 200 && !p.web.asked.includes('app.html'); i++) await new Promise(r => setTimeout(r, 50));
  assert.ok(p.web.asked.includes('app.html')); await new Promise(r => setTimeout(r, 700));      // so lange braucht die Prüfung der geladenen Datei höchstens assert.equal(await p.eval('localStorage.getItem("aw-bundle-v")'), null, 'halbe Datei nicht gespeichert'); assert.equal(await p.bar(), '');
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
