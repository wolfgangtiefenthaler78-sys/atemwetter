/* Atemwetter – Daten für Besucherinnen und Besucher laden und auf dem Gerät merken.
   - Orte, Inhalte (Tipp, Partner-Box), Luft- und Pollentage kommen über die Web-Schnittstelle der Datenbank (Supabase REST),
     ohne Zusatzbibliothek. Geladen wird nur der gewählte Ort (rund 2 KB), andere Orte erst beim Auswählen.
   - Alles bleibt auf dem Gerät gespeichert: Die App zeigt sofort die Werte von heute und frischt im Hintergrund auf.
   - Fehlt etwas: Luftwerte direkt von GeoSphere Austria (src/live.js), Orte und Inhalte aus public/snapshot.json.
   Regel: Es werden nie Werte eines anderen Tages als „heute“ ausgegeben. Fehlen sie, sagt die App das ehrlich.
   Anmelden und Schreiben für die Verwaltung: src/admin.js (wird nur dort geladen). */
import { SUPABASE_URL, SUPABASE_ANON_KEY, DEFAULT_PLACE } from './config.js';
import { isoWeek, viennaToday } from './tips.js';
import { fetchDays } from './live.js';
import { CACHE_KEY as KEY, Q } from './queries.js';

const KEEP = 8, MIN = 60000, HOUR = 60 * MIN;
const TTL = { places: 24 * HOUR, state: 10 * MIN, days: HOUR, early: 10 * MIN, live: 3 * HOUR };
const START_MS = 3000, REST_MS = 8000;                    // erster Start: höchstens so lange auf die Datenbank warten; Abbruch einer Abfrage
export const enabled = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
const age = at => { const a = Date.now() - at; return a < 0 ? Infinity : a; };          // liegt der Zeitpunkt in der Zukunft, wurde die Uhr verstellt: als alt werten
export const weekNow = () => isoWeek(new Date(viennaToday() + 'T12:00:00'));
/** Die Werte von heute (Datum in Österreich) oder null. */
export function todayOf(p){ const t = viennaToday(); return (p && p.days || []).find(d => d.date === t && d.aqi_max != null) || null; }

/* ---------- Abruf ---------- */
// Beim ersten Besuch der Website hat die Seite diese Abfragen schon gestartet, während das Programm noch lädt (vite.config.js)
const EARLY = typeof window === 'object' && window.__AW_PRE || {};
async function rest(path, body, ms = REST_MS){
  const c = new AbortController(); let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => { c.abort(); no(new Error('Zeitüberschreitung')); }, ms); });
  const job = (async () => {
    const sent = EARLY[path]; delete EARLY[path];
    const own = path[0] === '/';                         // eigene Funktion statt Tabelle: ohne Schlüssel, so entfällt die Vorabfrage des Browsers
    const r = await (sent || fetch(SUPABASE_URL + (own ? path : '/rest/v1/' + path), body
      ? { method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: c.signal }
      : { headers: own ? {} : { apikey: SUPABASE_ANON_KEY }, signal: c.signal }));
    if(!r.ok) throw new Error('HTTP ' + r.status);
    const t = await r.text(); return t ? JSON.parse(t) : null;
  })();
  job.catch(() => {});                                    // nach einer Zeitüberschreitung zählt nur noch „late“
  try { return await Promise.race([job, late]); } finally { clearTimeout(timer); }
}
const enc = encodeURIComponent;
const ask = {
  places: () => rest(Q.places), state: () => rest(Q.state), days: p => rest(Q.days(enc(p), viennaToday())), tip: p => rest(Q.tip(enc(p)))
};
export function stateFromRow(row){
  row = row || {};
  return { tip: row.tip || {}, partner: row.partner || {}, appLink: row.app_link || '', storeUrl: row.store_url || '', pushKey: row.push_public_key || '' };
}
// Zuletzt gescheitert? Dann 20 Sekunden lang nicht wieder darauf warten, sondern gleich den Ersatzweg nehmen.
const net = { ok: true, at: 0 }, up = () => { net.ok = true; }, down = () => { net.ok = false; net.at = Date.now(); };
/** Hat die letzte Abfrage der Datenbank geklappt? */
export const reached = () => net.ok;
const skip = () => !net.ok && age(net.at) < 20000;

/* ---------- Speicher auf dem Gerät ---------- */
// { places: {at, rows}, state: {at, v}, days: { Ort: {at, used, updated, days, tip, live} } }
let C = null;
function cache(){
  if(C) return C;
  try { C = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch(e){}
  if(!C || typeof C !== 'object' || !C.days) C = { days: {} };
  return C;
}
function save(){
  const d = cache().days;
  Object.keys(d).sort((a, b) => d[b].used - d[a].used).slice(KEEP).forEach(k => delete d[k]);   // nur die zuletzt genutzten Orte
  try { localStorage.setItem(KEY, JSON.stringify(C)); } catch(e){}
}
/** Räumt Speicher früherer Programmversionen und alte Wochentipps weg. */
function tidy(){
  try {
    const week = weekNow();
    Object.keys(localStorage).filter(k => k === 'aw-cache-v1' || k === 'aw-wx1' || (k.startsWith('aw-live-') && k !== GPS) || (k.startsWith('aw-wtip2:') && !k.startsWith('aw-wtip2:' + week)))
      .forEach(k => localStorage.removeItem(k));
  } catch(e){}
}

/* ---------- Orte und Inhalte ---------- */
const plain = r => ({ id: r.id, name: r.name, region: r.region || '', lat: r.lat, lon: r.lon, elev: r.elev, kind: r.kind || 'ort' });     // kind: ort, ausflug (Wandern und Biken, im Tal) oder berg
export const placesNow = () => ((cache().places || {}).rows || []).map(plain);
export const stateNow = () => (cache().state || {}).v || null;
/** Nach dem Speichern in der Verwaltung: sofort auch auf diesem Gerät. */
export function rememberState(v){ cache().state = { at: Date.now(), v }; save(); }

let base = null;
/** Holt Orte und Inhalte, wenn sie fehlen oder alt sind. Liefert true, wenn sich etwas geändert hat. */
export function loadBase(force){ return base || (base = getBase(force).finally(() => { base = null; })); }
async function getBase(force){
  const c = cache(), sig = () => JSON.stringify([c.places && c.places.rows, c.state && c.state.v]), before = sig();
  const old = k => force || !c[k] || age(c[k].at) > TTL[k], jobs = [];
  if(enabled && (old('places') || !(c.places.rows[0] || {}).kind)) jobs.push(ask.places().then(r => { if(r && r.length) c.places = { at: Date.now(), rows: r }; up(); }).catch(down));
  if(enabled && old('state')) jobs.push(ask.state().then(r => { if(r && r[0]) c.state = { at: Date.now(), v: stateFromRow(r[0]) }; up(); }).catch(down));
  if(!jobs.length) return false;
  await Promise.all(jobs); save();
  return sig() !== before;
}
let snap = null;
const snapshot = () => snap || (snap = fetch(new URL('snapshot.json', document.baseURI)).then(r => r.ok ? r.json() : null).catch(() => null));

/* ---------- Tageswerte eines Ortes ---------- */
const busy = {};
// Stammen die Werte noch von gestern (vor dem Morgenlauf gegen 5:45 Uhr), wird alle 10 Minuten nachgesehen, sonst jede Stunde
const fresh = e => !!todayOf(e) && age(e.at) < (e.updated && viennaToday(new Date(e.updated)) === viennaToday() ? TTL.days : TTL.early);
/** Holt Tage und Wochentipp eines Ortes aus der Datenbank. Gleichzeitige Aufrufe teilen sich einen Abruf. */
function rows(p){
  return busy[p] || (busy[p] = getRows(p).then(r => { up(); return r; }, e => { down(); throw e; }).finally(() => { delete busy[p]; }));
}
async function getRows(p){
  const week = weekNow(), had = (cache().days[p] || {}).tip;
  const [r, tip] = await Promise.all([ask.days(p), had && had.week === week ? had
    : ask.tip(p).then(t => t && t[0] && t[0].week === week ? t[0] : null, () => null)]);
  let updated = null;
  const days = (r || []).map(d => { if(!updated || d.updated_at > updated) updated = d.updated_at;
    const o = Object.assign({}, d, { aqi_hourly: d.aqi_hourly || [], pollen_hourly: d.pollen_hourly || {} }); delete o.updated_at; return o; });
  return { at: Date.now(), used: Date.now(), updated, days, tip };
}
/** Pollen aus schon bekannten Tagen übernehmen (Luftwerte direkt von GeoSphere enthalten keine). */
export function withPollen(days, from){
  days.forEach(d => { const o = (from || []).find(x => x.date === d.date); if(o && o.pollen){ d.pollen = o.pollen; d.pollen_hourly = o.pollen_hourly || {}; } });
  return days;
}
const put = (p, e) => { p.days = e.days; p.updated = e.updated; p.at = e.at; p.tip = e.tip; return p; };      // at: zuletzt abgerufen, updated: vom Dienst berechnet

/**
 * Sorgt dafür, dass ein Ort Werte für heute hat. Reihenfolge: gespeichert → Datenbank → direkt von GeoSphere.
 * Liefert true, wenn sich die Werte geändert haben. Wirft einen Fehler, wenn es für heute gar nichts gibt.
 */
export async function loadPlace(p, force){
  const c = cache(), sig = () => JSON.stringify([p.days, p.tip]), before = sig();
  let e = c.days[p.id];
  if(force || !fresh(e)){
    if(enabled && (force || !skip())){ try { const n = await rows(p.id); if(todayOf(n) || !todayOf(e)) e = n; } catch(err){ console.warn('Datenbank nicht erreichbar', err); } }
    if(!todayOf(e) || (e.live && age(e.at) > TTL.live)){
      try { e = { at: Date.now(), updated: new Date().toISOString(), days: withPollen(await fetchDays(p.lat, p.lon), e && e.days), tip: e && e.tip, live: true }; }
      catch(err){ console.warn('GeoSphere nicht erreichbar', err); }
    }
    if(!todayOf(e)) throw new Error('keine Werte für heute');
    c.days[p.id] = e;
  }
  e.used = Date.now(); save(); put(p, e);
  return sig() !== before;
}

/* ---------- Genauer Standort (bleibt auf dem Gerät) ---------- */
const GPS = 'aw-live-gps';
const readGps = () => { try { return JSON.parse(localStorage.getItem(GPS) || 'null'); } catch(e){ return null; } };
/** Zuletzt gespeicherte Werte für den genauen Standort, wenn sie von heute sind. */
export function savedGps(){ const g = readGps(); return g && typeof g.lat === 'number' && todayOf(g) ? g : null; }
/** Werte für den genauen Standort: für denselben Punkt (auf rund 1 km) 3 Stunden auf dem Gerät gemerkt. */
export async function loadGps(lat, lon, near){        // near: nächster Ort, bestimmt mit dem genauen Punkt vor dem Runden
  // Datenschutz: nur auf 0,01° (rund 1 km) gerundet merken und weitergeben. Das Modell rechnet ohnehin mit 1 bis 9 km großen Feldern.
  lat = Number(lat.toFixed(2)); lon = Number(lon.toFixed(2));
  const ck = lat + ',' + lon, g = savedGps(), same = g && g.ck === ck;
  if(same) g.near = near;
  if(same && age(new Date(g.updated)) < TTL.live) return g;
  let days; try { days = await fetchDays(lat, lon); } catch(e){ if(same) return g; throw e; }
  const n = { ck, lat, lon, near, days, updated: new Date().toISOString() };
  if(!todayOf(n)) throw new Error('keine Werte für heute');
  try { localStorage.setItem(GPS, JSON.stringify(n)); } catch(e){}
  return n;
}

/* ---------- Start ---------- */
/**
 * Alles, was die Oberfläche zum Start braucht: { places, state, placeId }.
 * Was auf dem Gerät liegt, gilt sofort. Beim ersten Start wartet die App kurz auf die Datenbank und beginnt dann notfalls ohne Tageswerte;
 * die Oberfläche lädt sie nach (loadPlace) und bleibt so immer bedienbar.
 * @param want  gewünschter Ort (sonst der Standardort)
 */
export async function start(want){
  tidy();
  const c = cache(), p0 = want || DEFAULT_PLACE;
  if(!c.places || !c.state || !todayOf(c.days[p0])){
    const day = enabled && !todayOf(c.days[p0]) ? rows(p0).then(n => { if(todayOf(n)) c.days[p0] = n; }, () => {}) : null;
    await Promise.race([Promise.all([loadBase(), day]), new Promise(r => setTimeout(r, START_MS))]);
    if(!c.places || !c.state){                            // Datenbank nicht erreichbar und noch nichts gespeichert
      const s = await snapshot() || {}, list = s.places || (s.air && s.air.places);      // „air“: Aufbau in älteren Apps
      if(!c.places && list) c.places = { at: 0, rows: list.map(plain) };
      if(!c.state && s.state) c.state = { at: 0, v: s.state };
    }
    save();
  }
  const places = placesNow(); if(!places.length) throw new Error('Keine Orte verfügbar');
  places.forEach(p => { if(todayOf(c.days[p.id])) put(p, c.days[p.id]); });
  const p = places.find(x => x.id === p0) || places.find(x => x.id === DEFAULT_PLACE) || places[0];
  return { places, state: stateNow() || stateFromRow(), placeId: p.id };
}

/** Vorhersage je Stunde für die späteren Tage eines Ortes (Deutscher Wetterdienst), Aufbau: supabase/functions/weather-days/mosmix.js */
export const farHours = id => rest('/functions/v1/weather-days?ort=' + enc(id));

/** Morgen-Mitteilung im Browser an- bzw. abmelden (nur Empfangsadresse, Ort, Uhrzeit; abgesichert über Datenbankfunktionen). */
export const push = {
  enabled,
  save: (endpoint, p256dh, auth, placeId, hour) => rest('rpc/save_push_subscription', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_place: placeId, p_hour: hour }),
  remove: endpoint => rest('rpc/delete_push_subscription', { p_endpoint: endpoint })
};

/** Testpreise, Aktionen und Öffnungszeiten von mayoka.at (supabase/functions/mayoka). Wie oft gefragt wird, regelt src/promo.js. */
export const siteInfo = () => rest('/functions/v1/mayoka');
/** Amtliche Wetterwarnungen für einen Ort (supabase/functions/warnings). 5 Minuten auf dem Gerät gemerkt; scheitert der Abruf, gilt der letzte Stand bis zu 90 Minuten (warn-ui.js). Der Deutsche Wetterdienst braucht meist 4, manchmal über 10 Sekunden. */
export const keptWarnings = id => { let c = null; try { c = JSON.parse(localStorage.getItem('aw-warn') || 'null'); } catch(e){} return c && c.id === id && age(c.got) < 90 * MIN ? c : null; };
export async function warnings(id, force){
  const mine = keptWarnings(id); let c = mine; if(mine && age(c.got) < (force ? 1 : 5) * MIN) return c;
  try { const n = await rest('/functions/v1/warnings?ort=' + enc(id), null, 25000); if(!n || !Array.isArray(n.list)) throw new Error('unvollständig'); c = { ...n, id, got: Date.now() }; } catch(e){ if(mine) return c; throw e; }
  try { localStorage.setItem('aw-warn', JSON.stringify(c)); } catch(e){}
  return c;
}
/** Wassertemperaturen in der Nähe eines Ortes (Ansicht „Eisbad“), Aufbau: supabase/functions/water/water.js. Eine halbe Stunde auf dem Gerät gemerkt, bei einer Störung helfen Werte bis 3 Stunden aus. */
export async function waterTemps(id, force){
  const K = 'aw-water'; let c = null; try { c = JSON.parse(localStorage.getItem(K) || 'null'); } catch(e){}
  const mine = c && c.id === id && age(c.got) < 3 * HOUR; if(mine && age(c.got) < (c.late ? 2 : force ? 10 : 30) * MIN) return c;      // late: ein Teil der Werte fehlte
  try { c = Object.assign(await rest('/functions/v1/water?ort=' + enc(id)), { id, got: Date.now() }); } catch(e){ if(mine) return c; throw e; }
  try { localStorage.setItem(K, JSON.stringify(c)); } catch(e){}
  return c;
}
