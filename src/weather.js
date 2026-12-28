/* Atemwetter – Wetterdaten, Regen-Kurzfrist und UV-Index für einen Ort (GeoSphere Austria, CC BY 4.0). Ohne Bildschirmzugriff.
   Fünf kleine Abrufe je Ort, zusammen etwa 10 KB:
   - Messwerte „tawes-v1-10min“: nächste Messstation, alle 10 Minuten (nur Österreich und direkt daneben)
   - Kurzfrist „nowcast-v1-15min-1km“: Regen, Temperatur, Wind alle 15 Minuten für rund 3 Stunden (Österreich und Umgebung)
   - Vorhersage „nwp-v2-1h-1km“: stündlich für rund 2,5 Tage (bis ca. 51,5° N)
   - Wahrscheinlichkeit „ensemble-v2-1h-1km“: Regen aus vielen Rechenläufen; 10 %, 50 % und 90 % der Läufe liegen unter p10, p50, p90
   - die Tage danach: stündlich für rund 10 Tage vom Deutschen Wetterdienst, über unseren Server (supabase/functions/weather-days), 1,5 KB
   Stromsparen: Neu geladen wird nur bei sichtbarer App und erst, wenn es neue Werte geben kann
   (Kurzfrist je Viertelstunde einmal, Vorhersage alle 2 Stunden); dazwischen gilt der Stand auf dem Gerät. */
import { STATIONS } from './stations.js';
import { HUB, getData } from './geo.js';
import { local, exchange } from './air.js';
import { enabled, farHours } from './data.js';
export { local };

const PEAK = 2000;                                       // Seehöhe in m
const BASE = HUB + 'timeseries/forecast/', ST = HUB + 'station/current/tawes-v1-10min';
const NOW = 'nowcast-v1-15min-1km', FC = 'nwp-v2-1h-1km', ENS = 'ensemble-v2-1h-1km';
const MIN = 60000, HOUR = 3600000, KEY = 'aw-wx2';
const FC_MS = 2 * HOUR, FAR_MS = 3 * HOUR, ASKED_MS = 30 * MIN, RETRY_MS = 2 * MIN, KEEP = 4;
export const DRY = 0.1;                      // mm pro Stunde: darunter gilt es als trocken
export const STORM = 60 / 3.6, HEAT = 30;    // Böen in m/s: ab hier gilt es als stürmisch; ab so viel Grad als heiß
export const FULL = 21;                      // reicht die Vorhersage bis zu dieser Stunde, gilt ein Tag als ganz
const NEAR = 5;                              // bis zu dieser Entfernung in km gilt der Wind einer Station auch im Ort
const DAYS = 9, OLD = 48 * HOUR, FADE = 12;   // so viele Tage; so alt darf die Vorhersage für die späteren Tage sein; Übergang in Stunden

/** Sturm, Glätte durch gefrierenden Regen oder Hitze in den Stunden, die heute noch kommen (H: Stunden ab jetzt). Dann wäre „ein guter Tag für Bewegung im Freien“ ein falscher Rat. */
export const rough = (H, date) => { const T = (H || []).filter(h => h.date === date && h.hour > 5 && h.hour < 21); return T.some(h => h.gust >= STORM) ? 'storm' : T.some(icy) ? 'ice' : T.some(h => h.temp >= HEAT) ? 'heat' : ''; };

/* ---------- Sonne und UV-Index ---------- */
const rad = d => d * Math.PI / 180;
/** Sonnenhöhe (Sinus) und Abstand Erde–Sonne, Näherung des Astronomical Almanac (Fehler unter 0,02°). */
export function sun(t, lat, lon){
  const n = t / 86400000 - 10957.5;          // Tage seit 1.1.2000, 12 Uhr UTC
  const g = rad((357.528 + 0.9856003 * n) % 360), l = rad((280.46 + 0.9856474 * n) % 360 + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)), e = rad(23.439 - 4e-7 * n);
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ha = rad(((18.697374558 + 24.06570982441908 * n) % 24) * 15 + lon) - ra, f = rad(lat);
  return { mu: Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(ha), r: 1.00014 - 0.01671 * Math.cos(g) };
}
/** Übliche Ozonmenge je Breite und Jahreszeit in Dobson (nach Van Heuklon 1979, vereinfacht). */
function ozone(t, lat){
  const doy = (t - Date.UTC(new Date(t).getUTCFullYear(), 0, 0)) / 86400000;
  return 235 + (150 + 40 * Math.sin(rad(0.9865 * (doy - 30)))) * Math.sin(rad(1.28 * lat)) ** 2;
}
/** UV-Index bei klarem Himmel (Madronich 2007: 12,5 · mu^2,42 · (Ozon/300)^-1,23), mit Höhenzuschlag. */
export function uvClear(t, lat, lon, elev){
  const s = sun(t, lat, lon);
  return s.mu <= 0 ? 0 : 12.5 * s.mu ** 2.42 * (ozone(t, lat) / 300) ** -1.23 / s.r ** 2 * (1 + 0.00006 * (elev || 0));
}
/** UV-Index für die Stunde bis t. Wolken: aus der vorhergesagten Sonnenstrahlung im Vergleich zu klarem Himmel (Haurwitz). */
export function uvHour(t, lat, lon, elev, ssrd){
  const clear = uvClear(t - HOUR / 2, lat, lon, elev), k = sunShare(t, lat, lon, ssrd);
  return ssrd == null ? clear : clear * Math.sqrt(k || 0);   // UV geht durch Wolken besser als Licht (an 1.900 Stunden geprüft)
}
/** Anteil der Sonnenstrahlung, der in der Stunde bis t durch die Wolken kommt (0 bis 1). Bei Nacht und ganz tiefer Sonne (unter rund 6°) null:
    Dort ist die Formel für klaren Himmel zu ungenau, auch bei dichten Wolken käme „fast alles durch“ (geprüft an 40 Orten, 27.12.2026). */
export function sunShare(t, lat, lon, ssrd){
  if(ssrd == null) return null;
  let g = 0; for(let m = 5; m < 60; m += 10){ const mu = sun(t - m * MIN, lat, lon).mu; if(mu > 0) g += 1098 * mu * Math.exp(-0.057 / mu) / 6; }
  return g < 60 ? null : Math.min(1, Math.max(0, ssrd) / g);
}

/* ---------- Laden und Merken ---------- */
function nearest(p, km, fits){
  let best = null, bd = km;
  for(const s of STATIONS){
    const d = Math.hypot((s[2] - p.lat) * 111.2, (s[3] - p.lon) * 111.2 * Math.cos(rad(p.lat)));
    if(d < bd && fits(s[4], s[0])){ bd = d; best = s; }
  }
  return best && { id: best[0], name: best[1], elev: best[4], km: bd };
}
/** Nächste Messstation: höchstens 12 km entfernt und auf ähnlicher Seehöhe, sonst passen die Werte nicht zum Ort. */
export const station = p => nearest(p, 12, h => Math.abs(h - (p.elev || h)) <= 150);
/** Zweite Station im Tal, wenn im Ort selbst keine steht (Götzis: Feldkirch 7 km, Dornbirn 13 km): Bläst es dort, ist die Luft meist auch hier gemischt. */
export const beside = p => { const s = station(p); return p.elev && !(s && s.km <= NEAR) ? nearest(p, 15, (h, id) => Math.abs(h - p.elev) <= 150 && !(s && s.id === id)) : null; };
/** Nächste Messstation am Hang darüber (250 bis 1000 m höher): Der Vergleich der Temperatur zeigt, ob die Luft im Tal liegen bleibt. */
export const slope = p => p.elev ? nearest(p, 25, h => h - p.elev >= 250 && h - p.elev <= 1000) : null;
let mem = null;                                           // einmal lesen, dann aus dem Arbeitsspeicher
const store = {
  all(){ if(!mem){ try { mem = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch(e){ mem = {}; } } return mem; },
  get(k){ return store.all()[k] || {}; },
  set(k, v){ const a = store.all(); a[k] = Object.assign({}, a[k], v, { used: Date.now() });
    Object.keys(a).sort((x, y) => a[y].used - a[x].used).slice(KEEP).forEach(x => delete a[x]);   // nur die letzten Orte behalten
    try { localStorage.setItem(KEY, JSON.stringify(a)); } catch(e){} }
};
async function series(set, params, ll, start){
  const d = await getData(BASE + set + '?parameters=' + params + '&lat_lon=' + ll + (start ? '&start=' + start : '') + '&output_format=geojson');
  const P = d.features[0].properties.parameters, out = { ref: Date.parse(d.reference_time), t: d.timestamps.map(x => Date.parse(x)) };
  for(const k in P) out[k] = P[k].data;
  return out;
}
// Neue Kurzfrist-Werte gibt es zu jeder Viertelstunde; der Dienst ist direkt danach überlastet, darum erst 2 Minuten später neu laden
export const slot = () => Math.floor((Date.now() - 2 * MIN) / (15 * MIN));
// Datenschutz: wie bei den Luftwerten nur auf 0,01° (rund 1 km) gerundet
const iso = t => new Date(t).toISOString().slice(0, 13) + ':00';
const stSlot = () => Math.floor((Date.now() - 4 * MIN) / (10 * MIN));   // Messwerte sind etwa 4 Minuten nach der vollen Zehn da
const llOf = p => p.lat.toFixed(2) + ',' + p.lon.toFixed(2);
const busy = {};
let notify = () => {};
/** Meldet, sobald einer der beiden Abrufe da ist (der andere kann noch laufen). */
export const onPart = f => { notify = f; };

/** Zuletzt gespeicherte Werte ohne Abruf. */
export const cached = p => store.get(llOf(p));

/** Holt nur, was fehlt oder veraltet ist. Gleichzeitige Aufrufe für denselben Ort teilen sich einen Abruf.
    retry: ausdrücklich verlangt (Knopf oder Herunterziehen). Dann zählt eine Vorhersage schon nach einer halben Stunde als alt. */
export function load(p, retry){
  const ll = llOf(p);
  if(retry) store.set(ll, { nowErr: 0, fcErr: 0, ensErr: 0, stErr: 0, farErr: 0 });
  return busy[ll] || (busy[ll] = refresh(p, ll, retry ? ASKED_MS : Infinity).finally(() => { delete busy[ll]; }));
}
async function refresh(p, ll, most){
  const c = store.get(ll), jobs = [], now = Date.now();
  const young = (at, ms) => !!at && now >= at && now - at < ms, again = k => !young(c[k + 'Err'], RETRY_MS), AWAY = 30 * 24 * HOUR;   // AWAY: so lange gilt „außerhalb des Gebiets“
  const nowOld = !(c.now && c.now.slot === slot()) && !young(c.nowOut, AWAY);
  const fcOld = !young(c.fc && c.fc.at, Math.min(FC_MS, most)) && !young(c.fcOut, AWAY);
  if(nowOld && again('now')) jobs.push(series(NOW, 'rr,pt,t2m,ff,fx,rh2m', ll)
    .then(d => store.set(ll, { now: Object.assign(d, { slot: slot(), at: Date.now() }), nowErr: 0 }), e => store.set(ll, e.outside ? { nowOut: Date.now() } : { nowErr: Date.now() })));
  if(fcOld && again('fc')){
    // ab heute 0 Uhr anfragen (die Schnittstelle beginnt frühestens beim letzten Rechenlauf); frühere Stunden von heute bleiben erhalten
    const l = local(now), start = iso(now - l.hour * HOUR);
    jobs.push(series(FC, '2t,2r,10u,10v,10fg,tp,sf,pt,snowlmt,tcc,ssrd', ll, start).then(d => {
      const o = c.fc, keep = o ? o.t.map((t, i) => i).filter(i => o.t[i] < d.t[0] && local(o.t[i]).date === l.date) : [];
      if(keep.length) for(const k in d) if(Array.isArray(d[k])) d[k] = keep.map(i => o[k] ? o[k][i] : null).concat(d[k]);     // fehlt eine Reihe im alten Stand, bleiben die Stunden trotzdem richtig zugeordnet
      store.set(ll, { fc: Object.assign(d, { at: Date.now() }), fcErr: 0 });
    }).catch(e => store.set(ll, e.outside ? { fcOut: Date.now() } : { fcErr: Date.now() })));
  }
  if(!young(c.ens && c.ens.at, Math.min(FC_MS, most)) && !young(c.fcOut, AWAY) && again('ens')) jobs.push(series(ENS, 'tp_p10,tp_p50,tp_p90', ll, iso(now))
    .then(d => store.set(ll, { ens: Object.assign(d, { at: Date.now() }), ensErr: 0 }), () => store.set(ll, { ensErr: Date.now() })));
  const far = p.id === 'gps' ? p.farId : p.id;            // am genauen Standort gelten die späteren Tage des nächsten Ortes (höchstens 40 km entfernt)
  if(enabled && far && !(c.far && c.far.id === far && c.far.temp && young(c.far.got, Math.min(FAR_MS, most))) && again('far')) jobs.push(farHours(far)
    .then(r => store.set(ll, { far: Object.assign(r, { id: far, got: Date.now() }), farErr: 0 }), () => store.set(ll, { farErr: Date.now() })));
  const s = station(p), up = slope(p), side = beside(p), ids = [s, up, side].filter(Boolean).map(x => x.id).join(',');     // Tal, Hang und Nachbarort in einer Abfrage
  if(ids && !(c.st && c.st.ids === ids && c.st.slot === stSlot()) && again('st')) jobs.push(getData(ST + '?parameters=TL,RF,FF,FFX,RR,RRM,SO&station_ids=' + ids + '&output_format=geojson').then(d => {
    const P = x => (d.features.find(f => x && f.properties.station === x.id) || { properties: { parameters: {} } }).properties.parameters;
    const z = d.timestamps.length - 1;                                                                                  // Schweigt eine der Stationen, steht vorne ihre alte Zeit und bei den anderen „leer“: Es gilt die letzte Spalte.
    const o = Object.assign({ ids, slot: stSlot(), t: Date.parse(d.timestamps[z]) }, s), a = P(s), b = P(up), g = P(side);
    for(const k in a) o[k] = a[k].data[z];
    if(up && b.TL) o.up = { name: up.name, elev: up.elev, TL: b.TL.data[z] };
    if(side && g.FFX) o.side = { name: side.name, FFX: g.FFX.data[z] };
    store.set(ll, { st: o, stErr: 0 });
  }).catch(() => store.set(ll, { stErr: Date.now() })));
  await Promise.all(jobs.map(j => j.then(() => notify())));
  return store.get(ll);
}

/* ---------- Auswerten ---------- */
/** Wetterlage in einem Wort: Art für das Symbol, Text und Stärke (n = 1 bis 3 Tropfen). mm = Regen pro Stunde. */
export function sky(o){
  const mm = o.mm || 0;
  if(mm >= DRY) return Object.assign({ n: mm < 0.5 ? 1 : mm < 2.5 ? 2 : 3 }, wetSky(o, mm));
  const c = o.tcc;
  if(c == null) return { icon: 'none', text: 'Kein Regen' };
  if(c < 20) return o.day ? { icon: 'sun', text: 'Sonnig' } : { icon: 'moon', text: 'Klar' };
  if(c < 60) return { icon: o.day ? 'sun-cloud' : 'moon-cloud', text: 'Leicht bewölkt' };
  return { icon: 'cloud', text: c < 90 ? 'Bewölkt' : 'Bedeckt' };
}
function wetSky(o, mm){
  const w = mm < 2.5 ? 'leichter ' : mm < 10 ? '' : 'starker ', cap = s => s[0].toUpperCase() + s.slice(1);
  if(o.type === 'ice') return { icon: 'rain', text: 'Gefrierender Regen' };
  if(o.type === 'snow') return { icon: 'snow', text: cap(w + 'Schneefall') };
  if(o.type === 'mix') return { icon: 'snow', text: 'Schneeregen' };
  return { icon: 'rain', text: cap(w + 'Regen') };
}
const PT = { 1: 'rain', 3: 'ice', 5: 'snow', 7: 'mix' };
/** Kann der Regen dieser Stunde am Boden gefrieren? Gilt auch, wenn der Regen nur möglich ist: Schon ganz wenig macht Wege glatt. */
export const icy = h => h.type === 'ice' && h.rain >= DRY;
const num = x => typeof x === 'number' && x > -900 ? x : null;

/* Zusammenfassen: Ein Tag hat vier Teile zu je sechs Stunden (ab 0, 6, 12 und 18 Uhr). */
const PARTS = ['Nacht', 'Vormittag', 'Nachmittag', 'Abend'];
const likely = h => h.rain >= DRY && h.prob !== 10, total = (a, f) => a.reduce((s, x) => s + f(x), 0), mean = a => a.length ? total(a, x => x) / a.length : null;
/** Fasst Stunden zu einer Wetterlage zusammen. least: ab so viel mm gilt es als Regen. share: Anteil heller Stunden, ab dem die Sonne statt des Mondes erscheint.
    Ergebnis: sure = Regen erwartet, maybe = Regen möglich (dann ist mm die Obergrenze), slick = Regen kann gefrieren, drops = in mindestens einer Stunde ist Regen möglich, what = Wort für den Niederschlag, dazu alles aus sky(). */
function summary(a, least, share){
  const wet = a.filter(likely), mm = wet.length ? total(a, h => h.far ? h.mm : likely(h) ? h.rain : 0) : 0, most = Math.max(total(a, h => h.mm), ...a.map(h => h.rain || 0)), slick = a.some(icy), light = a.filter(h => h.day), day = light.length >= Math.max(1, share * a.length);
  const sure = mm >= least, maybe = !sure && (wet.length > 0 || slick || most >= Math.min(0.5, 2 * least) && a.some(h => h.rain >= DRY)), any = mm ? wet : a.filter(h => h.rain >= DRY);
  const white = any.length ? total(any, h => h.rain * (h.type === 'snow' ? 1 : h.type === 'mix' ? 0.5 : 0)) / total(any, h => h.rain) : 0, type = slick && total(any.filter(icy), h => h.rain) > total(any, h => h.rain) / 2 ? 'ice' : white > 0.8 ? 'snow' : white > 0.2 ? 'mix' : 'rain';
  const tcc = mean((day ? light : a).map(h => h.tcc).filter(x => x != null)), what = { snow: 'Schnee', mix: sure ? 'Regen und Schnee' : 'Regen oder Schnee', ice: 'Gefrierender Regen' }[type] || 'Regen';
  const o = Object.assign({ sure, maybe, mm: sure ? mm : maybe ? most : 0, type, slick, drops: a.some(h => h.rain >= DRY), what, tcc, day, wind: Math.max(...a.map(h => h.wind || 0)), gust: Math.max(...a.map(h => h.gust || 0)) }, sky({ mm: sure ? Math.max(DRY, ...wet.map(h => h.rain)) : 0, type, tcc, day }));
  if(sure && type === 'mix') o.text = what;
  if(sure && slick && type !== 'ice') o.text += ', teils gefrierend';
  return o;
}

/** Vier Stunden der Grafik als Symbol. */
export const block = a => summary(a, DRY, 0.5);

/** Luftaustausch jetzt: Wind und Böen am Ort aus Messung und Kurzfrist (jetzt und in 15 Minuten), dazu die Temperatur im Tal und am Hang.
    Eine Station gilt dafür nur bis 5 km: Der Wind ist schon im Nachbarort oft ganz anders. Fehlt beides, gelten die weitere Station oder die Vorhersage.
    Böen im Nachbarort zählen mit, aber nur eine Stufe: Ab 8 m/s war die Luft nebenan in 55 bis 72 von 100 Stunden gut gemischt, sonst in rund 40 (Feldkirch und Dornbirn, Okt. bis Dez. 2026). */
function airNow(p, m, q, H, { up, side }, at){
  const st = m && { wind: num(m.FF), gust: num(m.FFX), rh: num(m.RF), rain: (num(m.RR) || 0) * 6, temp: m.TL, elev: m.elev }, near = !!m && m.km <= NEAR;
  const vals = (a, k) => a.map(x => x[k]).filter(x => x != null), max = a => a.length ? Math.max(...a) : null, soon = q.length >= 3 ? q.slice(0, 2) : [];
  const fc = soon.length ? [{ wind: mean(vals(soon, 'wind')), gust: max(vals(soon, 'gust')), rh: mean(vals(soon, 'rh')), rain: mean(vals(soon, 'mm')) }] : [];
  let a = near ? [st, ...fc] : fc, live = true;
  if(!vals(a, 'wind').length && st) a = [st];
  if(!vals(a, 'wind').length){ live = false; a = H.filter(h => h.t > at - HOUR).slice(0, 2).map(h => ({ wind: h.wind, gust: h.gust, rh: h.rh, rain: h.mm })); }
  const wind = mean(vals(a, 'wind')); if(wind == null) return null;
  const low = near ? st : soon.length && soon[0].temp != null ? { temp: soon[0].temp, elev: p.elev } : st, high = up && num(up.TL) != null && low && low.elev && up.elev - low.elev >= 200 ? up : null;
  const o = { wind, gust: max(vals(a, 'gust')), rh: mean(vals(a, 'rh')), rain: mean(vals(a, 'rain')), grad: high ? (high.TL - low.temp) / (high.elev - low.elev) * 100 : null };
  const far = side && num(side.FFX) >= 5 && num(side.FFX) > (o.gust || 0) ? side : null;
  return Object.assign(o, { level: exchange(far ? { ...o, gust: Math.max(o.gust || 0, Math.min(far.FFX, 7.9)) } : o), far: far && { name: far.name, gust: far.FFX }, live, low: high && low.temp, high: high && high.TL, at: high && high.name });
}

/** Baut aus den gespeicherten Werten alles, was die Oberfläche zeigt. */
export function build(p, c, at){
  at = at || Date.now();
  const out = { hours: [], days: [], rain: null, now: null, uv: null, at: 0, outNow: !!c.nowOut, outFc: !!c.fcOut };

  const w = c.far && c.far.temp && at - c.far.at < OLD ? c.far : null;
  // Hoch oben ist die Kurzfrist viel zu warm (über 2.500 m im Schnitt 6°, 28.12.2026): Dort gilt für die Temperatur der Deutsche Wetterdienst, umgerechnet auf die Seehöhe.
  const peak = w && p.id !== 'gps' && p.elev >= PEAK ? t => w.temp[Math.floor((t - w.t0) / HOUR)] : () => null;

  // Kurzfrist: Viertelstunden, die noch nicht vorbei sind (Regen gilt für die 15 Minuten bis zum Zeitpunkt)
  const n = c.now, q = [];
  if(n) n.t.forEach((t, i) => { if(t > at - 5 * MIN) q.push({ t, mm: Math.max(0, num(n.rr[i]) || 0) * 4, type: PT[n.pt[i]] || 'rain', temp: peak(t) ?? num(n.t2m[i]), wind: num(n.ff[i]), gust: num(n.fx[i]), rh: num(n.rh2m[i]) }); });
  if(q.length >= 3){ out.rain = q; out.at = n.at; }

  // Vorhersage: Eintrag je Stunde h bis h+1. Summen und Strahlung stehen am Ende der Stunde.
  const f = c.fc, H = [];
  if(f) for(let i = 0; i < f.t.length - 1; i++){
    const t = f.t[i], j = i + 1; if(f.t[j] - t !== HOUR) continue;
    const mm = Math.max(0, num(f.tp[j]) || 0), sf = Math.max(0, num(f.sf[j]) || 0), l = local(t);
    const cold = Math.min(...[f['2t'][i], f['2t'][j]].filter(x => num(x) != null)), ice = f.pt && (f.pt[j] === 3 || f.pt[j] === 12) && cold < 1;     // gefrierender Regen oder Sprühregen, und es ist kalt genug dafür
    // Ist der Hauptlauf trocken und Niederschlag nur möglich, kennt er keine Art. Dann zählt die Schneefallgrenze: 100 m darüber Schnee, dazwischen beides, darunter Regen (geprüft an 1.232 nassen Stunden); bei Frost gefriert er am Boden.
    const lim = num((f.snowlmt || [])[j]), over = lim == null || !p.elev ? null : p.elev - lim, dry = over == null ? (cold <= 0 ? 'snow' : 'rain') : over > 100 ? 'snow' : over > -100 ? 'mix' : cold < 0 ? 'ice' : 'rain';
    H.push({ t, date: l.date, hour: l.hour, temp: peak(t) ?? num(f['2t'][i]), rh: num(f['2r'][i]), wind: Math.hypot(f['10u'][i] || 0, f['10v'][i] || 0), gust: num(f['10fg'][j]),
      mm, type: !mm ? dry : sf > mm * 0.7 ? 'snow' : ice ? 'ice' : sf > mm * 0.2 ? 'mix' : 'rain', tcc: num(f.tcc[j]), sun: sunShare(f.t[j], p.lat, p.lon, num(f.ssrd[j])), day: sun(t + HOUR / 2, p.lat, p.lon).mu > 0, uv: uvHour(f.t[j], p.lat, p.lon, p.elev, num(f.ssrd[j])) });
  }
  // Danach, und wenn GeoSphere fehlt, weiter mit dem Deutschen Wetterdienst. Der Unterschied an der Nahtstelle klingt über 12 Stunden aus.
  if(w){
    const last = H[H.length - 1], from = last ? Math.round((last.t + HOUR - w.t0) / HOUR) : 0, gap = last && last.temp != null && w.temp[from - 1] != null ? last.temp - w.temp[from - 1] : 0;
    for(let i = Math.max(0, from); i < w.temp.length; i++){
      const t = w.t0 + i * HOUR, l = local(t), k = i - from + 1, prob = w.p[i], mm = w.mm[i] || 0;
      H.push({ t, date: l.date, hour: l.hour, temp: w.temp[i] == null ? null : w.temp[i] + (k < FADE ? gap * (1 - k / FADE) : 0), rh: null, wind: w.wind[i], gust: w.gust[i], mm, type: ['rain', 'mix', 'snow', 'ice'][w.type[i]] || 'rain', tcc: w.tcc[i],
        sun: sunShare(t + HOUR, p.lat, p.lon, w.rad[i]), day: sun(t + HOUR / 2, p.lat, p.lon).mu > 0, uv: uvHour(t + HOUR, p.lat, p.lon, p.elev, w.rad[i]), far: true, prob, rain: prob ? mm : 0, most: prob ? mm : 0 });
    }
  }
  // Messwerte der nächsten Station, sonst die Kurzfrist: Der Unterschied zur Vorhersage klingt über 8 Stunden aus (kein Sprung).
  const m = c.st && at - c.st.t < 40 * MIN && num(c.st.TL) != null ? c.st : null;
  const t0 = m ? m.TL : q.length >= 3 ? q[0].temp : null, h0 = H.find(h => h.t <= at && h.t + HOUR > at);
  if(t0 != null && h0 && h0.temp != null){ const d = t0 - h0.temp; H.forEach(h => { const k = (h.t - h0.t) / HOUR; if(k >= 0 && k < 8 && h.temp != null) h.temp += d * (1 - k / 8); }); }
  // Dünne hohe Wolken zählen kaum: Bei Tag gilt, wie viel Sonne trotz Wolken durchkommt. Steht sie dafür zu tief, gilt das Verhältnis der Stunde daneben.
  H.forEach(h => { h.thin = h.sun == null || !h.tcc ? null : Math.min(1, 120 * (1 - h.sun) / h.tcc); });
  H.forEach((h, i) => { const x = h.day && h.tcc != null && [h, H[i + 1], H[i - 1], H[i + 2], H[i - 2]].find(y => y && y.thin != null); if(x) h.tcc *= x.thin; });
  if(n) for(const h of H) if(!h.far){
    const four = [1, 2, 3, 4].map(k => n.t.indexOf(h.t + k * 15 * MIN)).filter(k => k >= 0);
    if(four.length === 4 || (four.length && h.t <= at && h.t + HOUR > at)){ h.near = true; h.mm = four.reduce((s, k) => s + Math.max(0, num(n.rr[k]) || 0), 0); const w = four.filter(k => n.rr[k] > 0); if(w.length) h.type = w.some(k => n.pt[k] === 3) ? 'ice' : PT[n.pt[w[0]]] || h.type; }
  }
  // Menge und Wahrscheinlichkeit: die ersten 3 Stunden aus Radar und Messung, danach aus vielen Rechenläufen
  const e = c.ens;
  for(const h of H) if(!h.far){
    const i = e ? e.t.indexOf(h.t + HOUR) : -1, p10 = i < 0 ? null : num(e.tp_p10[i]), p50 = i < 0 ? null : num(e.tp_p50[i]), p90 = i < 0 ? null : num(e.tp_p90[i]);
    // Fehlen die Wahrscheinlichkeiten von GeoSphere, warnt in sonst trockenen Stunden wenigstens der Deutsche Wetterdienst vor möglichem Regen
    const soon = h.t < at + HOUR / 2, k = w && p90 == null && h.mm < DRY ? Math.round((h.t - w.t0) / HOUR) : -1, top = w && w.p[k] ? Math.max(DRY, w.mm[k] || 0) : p90;
    if(h.near) h.prob = h.mm >= DRY ? (p10 >= DRY ? 90 : 50) : top >= DRY && !soon ? 10 : 0;
    else h.prob = top == null ? null : p10 >= DRY ? 90 : p50 >= DRY ? 50 : top >= DRY ? 10 : 0;
    h.rain = h.prob === 0 ? 0 : h.prob === 10 ? top : h.near || h.prob == null ? h.mm : p50;      // bei „möglich“: so viel höchstens
    h.most = Math.max(h.rain, h.prob && !h.near ? top || 0 : 0);
  }
  out.hours = H.filter(h => h.t > at - HOUR);
  if(f && out.hours.length) out.at = out.at || f.at;

  // Jetzt
  const cur = out.hours[0], q0 = q.length >= 3 ? q[0] : null;
  if(cur || q0){
    const o = { mm: q0 ? q0.mm : cur.mm, type: q0 ? q0.type : cur.type, tcc: cur ? cur.tcc : null, day: sun(at, p.lat, p.lon).mu > 0 };
    const pick = k => q0 && q0[k] != null ? q0[k] : cur ? cur[k] : null;
    out.now = { temp: pick('temp'), wind: pick('wind'), gust: pick('gust'), rh: pick('rh') };
    if(m){                                              // echte Messwerte gehen vor
      out.now = { temp: m.TL, wind: num(m.FF), gust: num(m.FFX), rh: num(m.RF), rr: num(m.RR), st: m.name, t: m.t };
      if(num(m.RR) != null){ const wet = m.RR > 0 || num(m.RRM) > 1; if(wet && o.mm < DRY) o.type = m.TL > 2 ? 'rain' : m.TL > 0.5 ? 'mix' : 'snow'; o.mm = wet ? Math.max(DRY, m.RR * 6) : 0; }      // sagt das Radar nichts, gilt die Temperatur
      if(num(m.SO) != null && sun(at, p.lat, p.lon).mu > 0.1) o.tcc = m.SO >= 480 ? 10 : m.SO >= 90 ? 40 : Math.max(75, o.tcc || 0);   // gemessene Sonnenscheindauer in 10 Minuten
    }
    Object.assign(out.now, { tcc: o.tcc, day: o.day, type: o.type }, sky(o));
  }

  out.air = airNow(p, m, q, H, c.st && at - c.st.t < 40 * MIN ? c.st : {}, at);

  // Tage: Temperatur vom ganzen Tag, Himmel und Regen von heute nur für die Stunden, die noch kommen
  const by = {}, low = (a, b) => { const T = H.filter(h => h.t >= a && h.t < b && h.temp != null).map(h => h.temp); return T.length >= 12 ? Math.min(...T) : null; }; H.forEach(h => (by[h.date] = by[h.date] || []).push(h));
  const today = local(at).date;
  for(const d of Object.keys(by).sort()){
    if(d < today) continue;
    const a = by[d], rest = d === today ? a.filter(h => h.t > at - HOUR) : a, T = a.map(h => h.temp).filter(x => x != null);
    if(!rest.length || !T.length || (a.length < 6 && d !== today)) continue;
    const parts = [0, 1, 2, 3].map(k => rest.filter(h => Math.floor(h.hour / 6) === k)).map((x, k) => x.length < 3 ? null : Object.assign({ name: PARTS[k] }, summary(x, 0.3, 0.5))).filter(Boolean);
    const end = a[a.length - 1].t + HOUR, till = a[a.length - 1].hour + 1;
    if(w && till < FULL) continue;                         // der angebrochene letzte Tag
    const o = summary(rest, 0.5, 0); o.n = o.mm < 2 ? 1 : o.mm < 10 ? 2 : 3;      // Tropfen im Symbol: nach der Menge des ganzen Tages
    out.days.push(Object.assign(o, { date: d, till, far: a.some(h => h.far), min: Math.min(...T), max: Math.max(...T), night: till < FULL ? null : low(end - 6 * HOUR, end + 9 * HOUR), uv: Math.round(Math.max(...a.map(h => h.uv))), parts }));
  }
  out.days = out.days.slice(0, DAYS);
  // Stunden für die Grafik: heute die nächsten 24 Stunden, sonst der ganze Tag; dazu die Stunde danach als Ende der Linie
  out.span = i => { const d = out.days[i], a = i ? H.findIndex(h => d && h.date === d.date) : H.findIndex(h => h.t > at - HOUR), n = i && d ? by[d.date].length : 24; return a < 0 ? [] : H.slice(a, a + n + 1); };

  // UV: Stunden des Tages. Ohne Vorhersage (weit im Norden) gilt der Wert für klaren Himmel.
  const uvDay = d => {
    if(by[d]) return { clear: false, h: by[d].map(h => ({ hour: h.hour, uv: h.uv, past: h.t + HOUR <= at })) };
    const l = local(at), t0 = Math.floor(at / HOUR) * HOUR - l.hour * HOUR + (d === today ? 0 : 24 * HOUR);
    return { clear: true, h: Array.from({ length: 24 }, (_, i) => ({ hour: i, uv: uvHour(t0 + (i + 1) * HOUR, p.lat, p.lon, p.elev), past: t0 + (i + 1) * HOUR <= at })) };
  };
  const next = local(at + 24 * HOUR).date, u = uvDay(today), tm = uvDay(next), mx = a => Math.max(0, ...a.map(h => h.uv));
  const rest = u.h.filter(h => !h.past), need = rest.filter(h => Math.round(h.uv) >= 3);
  out.uv = { clear: u.clear, hours: u.h, max: Math.round(mx(u.h)), rest: Math.round(mx(rest)), now: Math.round((rest[0] || { uv: 0 }).uv), tomorrow: Math.round(mx(tm.h)),
    from: need.length ? need[0].hour : null, till: need.length ? need[need.length - 1].hour + 1 : null };
  return out;
}

/** Himmel einer Stunde als Wort, aus Bewölkung und durchkommender Sonne. */
const skyWord = h => h.tcc == null ? null : h.tcc >= 60 ? 'bewölkt' : h.day ? (h.tcc < 20 ? 'sonnig' : 'teils sonnig') : (h.tcc < 20 ? 'klar' : 'leicht bewölkt');
/** Fasst die Stunden zu höchstens drei Abschnitten zusammen; kurze Wechsel gehen im längeren Nachbarn auf. */
function skyRuns(words){
  let r = []; words.forEach((w, i) => { const l = r[r.length - 1]; if(l && l.w === w) l.n++; else r.push({ w, i, n: 1 }); });
  while(r.length > 1){
    const k = r.reduce((m, x, i) => x.n < r[m].n ? i : m, 0); if(r[k].n >= 2 && r.length <= 3) break;
    const a = r[k - 1], b = r[k + 1], to = !a ? b : !b ? a : a.n >= b.n ? a : b; to.n += r[k].n; to.i = Math.min(to.i, r[k].i); r.splice(k, 1);
    r = r.reduce((o, x) => { const l = o[o.length - 1]; if(l && l.w === x.w) l.n += x.n; else o.push(x); return o; }, []);
  }
  return r;
}
/** Wie wird das Wetter in den nächsten n Stunden? Ein bis zwei kurze Sätze, nur aus den Werten der Stundenreihe. */
export function outlook(w, n0 = 12){
  const h = w.hours.slice(0, n0); if(!h.length) return '';
  const next = t => { const l = local(t); return l.date === h[0].date ? '' : l.hour ? 'morgen ' : 24; }, hr = t => { const m = next(t); return m === 24 ? '24 Uhr' : m + local(t).hour + ' Uhr'; }, end = hr(h[h.length - 1].t + HOUR), big = s => s[0].toUpperCase() + s.slice(1);
  const mmT = x => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x)).toLocaleString('de-AT') + ' mm';
  const T = h.map(x => x.temp).filter(x => x != null).map(x => Math.round(x) || 0), lo = Math.min(...T), hi = Math.max(...T), n = x => String(x).replace('-', '−');
  const temp = T.length ? (lo === hi ? 'Um ' + n(lo) : n(lo) + ' bis ' + n(hi)) + ' Grad' : '';
  const parts = [], ice = h.findIndex(icy), m = h.findIndex(x => x.prob === 10);      // zusammenhängende Regenzeiten
  // Steht schon „morgen“ da, gehört „heute“ dazu. some(): Etwas Regen oder Schnee ist möglich
  const from = (t, said) => (/morgen/.test(said) && next(t) !== 'morgen ' ? 'heute ab ' : 'ab ') + hr(t), slip = said => ice < 0 ? '' : ' Vorsicht, ' + (ice ? from(h[ice].t, said) + ' kann es glatt sein.' : 'es kann glatt sein.');
  const some = a => (a = a.filter(x => x.prob === 10), 'etwas ' + (a.every(x => x.type === 'snow') ? 'Schnee' : a.some(x => x.type === 'snow' || x.type === 'mix') ? 'Regen oder Schnee' : 'Regen'));
  h.forEach((x, i) => { if(!likely(x)) return; const l = parts[parts.length - 1]; if(l && l[1] === i - 1) l[1] = i; else parts.push([i, i]); });
  if(parts.length){
    const names = { snow: 'Schnee', mix: 'Schneeregen', ice: 'Gefrierender Regen' }, kinds = [...new Set(h.filter(likely).map(x => names[x.type] || 'Regen'))];
    const wet = kinds.filter(k => k !== names.ice), name = !wet.length ? names.ice : (wet.length > 1 ? 'Regen oder Schnee' : wet[0]) + (wet.length < kinds.length ? ', teils gefrierend,' : ''), sum = h.reduce((s, x) => s + (likely(x) ? x.rain : 0), 0);
    const when = ([a, b]) => a === 0 ? (b === h.length - 1 ? 'die nächsten ' + h.length + ' Stunden' : 'bis etwa ' + hr(h[b].t + HOUR)) : b === h.length - 1 ? 'ab ' + hr(h[a].t) : next(h[a].t) === 'morgen ' ? 'morgen von ' + local(h[a].t).hour + ' bis ' + local(h[b].t + HOUR).hour + ' Uhr' : 'von ' + (local(h[a].t).hour || next(h[a].t) || 0) + ' bis ' + hr(h[b].t + HOUR);
    const text = parts.length < 3 ? parts.map(when).join(' und ') : 'mit Pausen ' + (parts[0][0] ? 'ab ' + hr(h[parts[0][0]].t) : 'bis ' + hr(h[parts[parts.length - 1][1]].t + HOUR));
    const count = {}; h.filter(x => !likely(x)).map(skyWord).filter(Boolean).forEach(x => { count[x] = (count[x] || 0) + 1; });
    const rest = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    // Schon mindestens zwei Stunden davor oder noch drei Stunden danach ist Regen möglich (helle Balken in der Grafik): Sonst liest man heraus, dass es so lange trocken ist
    const first = parts[0][0], tail = h.slice(parts[parts.length - 1][1] + 1), more = m >= 0 && first - m >= 2 ? ' Schon ' + (m ? from(h[m].t, text) : 'jetzt') + ' ist ' + some(h.slice(0, first)) + ' möglich.' : tail.filter(x => x.prob === 10).length > 2 ? ' Auch danach ist ' + some(tail) + ' möglich.' : '';
    return name + ' ' + text + '. Zusammen etwa ' + mmT(sum) + '.' + more + (rest && count[rest] >= 2 ? ' Sonst meist ' + rest + ', ' + (lo === hi ? 'um ' + n(lo) : n(lo) + ' bis ' + n(hi)) + ' Grad.' : temp ? ' ' + temp + '.' : '')
      + slip(text);
  }
  const dry = m >= 0 ? big(some(h)) + ' ist ' + (m ? 'ab ' + hr(h[m].t) : 'jetzt') + ' möglich.' + slip('') : 'Trocken bis ' + end + (temp ? ', ' + (lo === hi ? 'um ' + n(lo) + ' Grad' : temp) : '') + '.';
  const words = h.map(skyWord); if(words.some(x => !x)) return dry;
  // Gemessen geht vor Vorhersage: Was jetzt am Himmel ist, steht am Anfang.
  const seen = w.now && w.now.st && { Sonnig: 'sonnig', 'Leicht bewölkt': h[0].day ? 'teils sonnig' : 'leicht bewölkt', 'Bewölkt': 'bewölkt', 'Bedeckt': 'bewölkt', Klar: 'klar' }[w.now.text];
  if(seen) words[0] = seen;
  let r = skyRuns(words); const all = r.flatMap(x => Array(x.n).fill(x.w)), hit = words.filter((x, i) => x === all[i]).length / words.length;
  if(hit < 0.7) return 'Die nächsten ' + h.length + ' Stunden wechselnd bewölkt. ' + dry;
  if(seen && r[0].w !== seen) return 'Jetzt ' + seen + ', ' + (r.length === 1 ? 'danach meist ' + r[0].w : 'dann ' + r[0].w + ', ab ' + hr(h[r[1].i].t) + ' ' + r[1].w) + '. ' + dry;
  const at = i => hr(h[i].t), sunny = { sonnig: 'Sonnenschein', 'teils sonnig': 'Sonne und Wolken', klar: 'klarer Himmel' };
  const text = r.length === 1 ? 'Die nächsten ' + h.length + ' Stunden ' + (sunny[r[0].w] || r[0].w) : r.length === 2 ? 'Bis ' + at(r[1].i) + ' ' + r[0].w + ', danach ' + r[1].w
    : 'Bis ' + at(r[1].i) + ' ' + r[0].w + ', dann ' + r[1].w + ', ab ' + at(r[2].i) + ' ' + r[2].w;
  return big(text) + '. ' + dry;
}

/** Das Wichtigste davon in einem Satz, für die Startseite. Ist Regen nur möglich, kann es glatt sein oder kommt Sturm, bleibt auch das stehen. */
export function brief(w){
  const gust = Math.max((w.now && w.now.gust) || 0, ...w.hours.slice(0, 12).map(h => h.gust || 0));
  return ((outlook(w).match(/[^.]+\./g) || []).filter((x, i) => !i || /möglich|Vorsicht/.test(x)).join('') + (gust >= STORM ? ' Stürmisch, Böen bis ' + Math.round(gust * 3.6) + ' km/h.' : '')).trim();
}

/** Ein Tag in zwei bis drei kurzen Sätzen, aus seinen vier Teilen. */
export function dayText(d){
  const P = d.parts, when = { Nacht: 'in der Nacht', Vormittag: 'am Vormittag', Nachmittag: 'am Nachmittag', Abend: 'am Abend' }, big = s => s[0].toUpperCase() + s.slice(1), n = x => String(Math.round(x) || 0).replace('-', '−');
  const times = a => a.length === P.length && a.length > 2 ? 'den ganzen Tag' : a.length === 3 && P.indexOf(a[2]) - P.indexOf(a[0]) === 2 ? (a[0].name === 'Nacht' ? 'von der Nacht' : 'vom ' + a[0].name) + ' bis zum ' + a[2].name : a.map(x => when[x.name]).join(', ').replace(/, ([^,]*)$/, ' und $1');
  const wet = P.filter(x => x.sure), maybe = [P.filter(x => x.maybe || x.sure), P.filter(x => x.drops)].find(a => a.length) || [], dry = P.filter(x => !x.sure && x.day), light = dry.length ? dry : P.filter(x => !x.sure);
  const c = mean(light.map(x => x.tcc).filter(x => x != null)), sun = c == null ? '' : c < 20 ? 'meist sonnig' : c < 60 ? 'teils sonnig' : 'meist bewölkt', temp = Math.round(d.min) === Math.round(d.max) ? 'Um ' + n(d.min) + ' Grad.' : n(d.min) + ' bis ' + n(d.max) + ' Grad.';
  const mm = 'Zusammen etwa ' + Math.max(1, Math.round(d.mm)) + ' mm.', some = d.what.replace('Gef', 'gef'), out = [];
  if(d.sure){
    out.push(wet.length ? d.what + ' ' + times(wet) + '.' : 'Etwas ' + some + '.', mm);
    if(sun && wet.length && wet.length < P.length) out.push('Sonst ' + sun + '.');
  } else out.push(sun ? big(sun) + (d.maybe ? '.' : ' und trocken.') : d.maybe ? '' : 'Trocken.', d.maybe ? big(maybe.length ? times(maybe) : 'es') + ' ist etwas ' + some + ' möglich.' : '');
  if(d.slick){ const t = times(P.filter(x => x.slick)); out.push('Vorsicht, ' + (!t || t === times(d.sure ? wet : maybe) ? 'es kann' : t + ' kann es') + ' glatt sein.'); }
  return out.concat(temp).filter(Boolean).join(' ');
}

/** Stufen und Schutz nach der Weltgesundheitsorganisation (WHO). */
export const UV = [
  { max: 2, name: 'niedrig', color: 'var(--q1)', text: 'Du brauchst keinen besonderen Schutz.' },
  { max: 5, name: 'mittel', color: 'var(--q3)', text: 'Schütze dich: Hut, Sonnenbrille und Sonnencreme. Bleib zu Mittag im Schatten.' },
  { max: 7, name: 'hoch', color: 'var(--q4)', text: 'Schutz ist nötig: Hemd, Hut, Sonnenbrille und Sonnencreme. Bleib zu Mittag im Schatten.' },
  { max: 10, name: 'sehr hoch', color: 'var(--q5)', text: 'Bleib zu Mittag möglichst drinnen. Im Freien: Schatten, Hemd, Hut, Sonnenbrille und Sonnencreme.' },
  { max: 99, name: 'extrem', color: 'var(--q6)', text: 'Bleib zu Mittag drinnen. Im Freien brauchst du unbedingt Schatten, Hemd, Hut und Sonnencreme.' }];
export const uvBand = v => UV.find(b => v <= b.max);
