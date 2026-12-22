/* Atemwetter – Wetterdaten, Regen-Kurzfrist und UV-Index für einen Ort (GeoSphere Austria, CC BY 4.0). Ohne Bildschirmzugriff.
   Vier kleine Abrufe je Ort, zusammen etwa 8 KB:
   - Messwerte „tawes-v1-10min“: nächste Messstation, alle 10 Minuten (nur Österreich und direkt daneben)
   - Kurzfrist „nowcast-v1-15min-1km“: Regen, Temperatur, Wind alle 15 Minuten für rund 3 Stunden (Österreich und Umgebung)
   - Vorhersage „nwp-v2-1h-1km“: stündlich für rund 2,5 Tage (bis ca. 51,5° N)
   - Wahrscheinlichkeit „ensemble-v2-1h-1km“: Regen aus vielen Rechenläufen; 10 %, 50 % und 90 % der Läufe liegen unter p10, p50, p90
   Stromsparen: kein Zeitgeber. Neu geladen wird nur bei sichtbarer App und erst, wenn es neue Werte geben kann
   (Kurzfrist je Viertelstunde einmal, Vorhersage alle 2 Stunden); dazwischen gilt der Stand auf dem Gerät. */
import { STATIONS } from './stations.js';

const BASE = 'https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/';
const NOW = 'nowcast-v1-15min-1km', FC = 'nwp-v2-1h-1km', ENS = 'ensemble-v2-1h-1km', ST = 'https://dataset.api.hub.geosphere.at/v1/station/current/tawes-v1-10min';
const TZ = 'Europe/Vienna', MIN = 60000, HOUR = 3600000, KEY = 'aw-wx2';
const FC_MS = 2 * HOUR, RETRY_MS = 2 * MIN, KEEP = 4;
export const DRY = 0.1;                      // mm pro Stunde: darunter gilt es als trocken

/* ---------- Zeit ---------- */
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function local(t){
  const p = Object.fromEntries(FMT.formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return { date: p.year + '-' + p.month + '-' + p.day, hour: Number(p.hour), time: p.hour + ':' + p.minute };
}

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
/** Anteil der Sonnenstrahlung, der in der Stunde bis t durch die Wolken kommt (0 bis 1). Bei Nacht und Dämmerung null. */
export function sunShare(t, lat, lon, ssrd){
  if(ssrd == null) return null;
  let g = 0; for(let m = 5; m < 60; m += 10){ const mu = sun(t - m * MIN, lat, lon).mu; if(mu > 0) g += 1098 * mu * Math.exp(-0.057 / mu) / 6; }
  return g < 5 ? null : Math.min(1, Math.max(0, ssrd) / g);
}

/* ---------- Laden und Merken ---------- */
try { localStorage.removeItem('aw-wx1'); } catch(e){}     // alter Zwischenspeicher
/** Nächste Messstation: höchstens 12 km entfernt und auf ähnlicher Seehöhe, sonst passen die Werte nicht zum Ort. */
export function station(p){
  let best = null, bd = 12;
  for(const s of STATIONS){
    const d = Math.hypot((s[2] - p.lat) * 111.2, (s[3] - p.lon) * 111.2 * Math.cos(rad(p.lat)));
    if(d < bd && Math.abs(s[4] - (p.elev || s[4])) <= 150){ bd = d; best = s; }
  }
  return best && { id: best[0], name: best[1] };
}
const store = {
  all(){ try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch(e){ return {}; } },
  get(k){ return store.all()[k] || {}; },
  set(k, v){ const a = store.all(); a[k] = Object.assign({}, a[k], v, { used: Date.now() });
    Object.keys(a).sort((x, y) => a[y].used - a[x].used).slice(KEEP).forEach(x => delete a[x]);   // nur die letzten Orte behalten
    try { localStorage.setItem(KEY, JSON.stringify(a)); } catch(e){} }
};
export async function getData(url, kind){
  const c = new AbortController(), timer = setTimeout(() => c.abort(), 30000);
  try {
    const r = await fetch(url, { signal: c.signal });
    if(r.status === 400 || r.status === 422){ const e = new Error('außerhalb'); e.outside = /outside|bounds/i.test(await r.text()); throw e; }
    if(!r.ok) throw new Error('HTTP ' + r.status);
    return await r[kind || 'json']();
  } finally { clearTimeout(timer); }
}
async function series(set, params, ll, start, end){
  const d = await getData(BASE + set + '?parameters=' + params + '&lat_lon=' + ll + (start ? '&start=' + start : '') + (end ? '&end=' + end : '') + '&output_format=geojson');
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

/** Holt nur, was fehlt oder veraltet ist. Gleichzeitige Aufrufe für denselben Ort teilen sich einen Abruf. */
export function load(p, retry){
  const ll = llOf(p);
  if(retry) store.set(ll, { nowErr: 0, fcErr: 0, ensErr: 0, stErr: 0 });
  return busy[ll] || (busy[ll] = refresh(p, ll).finally(() => { delete busy[ll]; }));
}
async function refresh(p, ll){
  const c = store.get(ll), jobs = [], now = Date.now();
  const again = k => !(c[k + 'Err'] && now - c[k + 'Err'] < RETRY_MS);
  const nowOld = !(c.now && c.now.slot === slot()) && !(c.nowOut && now - c.nowOut < 30 * 86400000);
  const fcOld = !(c.fc && now - c.fc.at < FC_MS) && !(c.fcOut && now - c.fcOut < 30 * 86400000);
  if(nowOld && again('now')) jobs.push(series(NOW, 'rr,pt,t2m,ff,fx,rh2m', ll)
    .then(d => store.set(ll, { now: Object.assign(d, { slot: slot(), at: Date.now() }), nowErr: 0 }), e => store.set(ll, e.outside ? { nowOut: Date.now() } : { nowErr: Date.now() })));
  if(fcOld && again('fc')){
    // ab heute 0 Uhr anfragen (die Schnittstelle beginnt frühestens beim letzten Rechenlauf); frühere Stunden von heute bleiben erhalten
    const l = local(now), start = iso(now - l.hour * HOUR);
    jobs.push(series(FC, '2t,2r,10u,10v,10fg,tp,sf,tcc,ssrd', ll, start).then(d => {
      const o = c.fc, keep = o ? o.t.map((t, i) => i).filter(i => o.t[i] < d.t[0] && local(o.t[i]).date === l.date) : [];
      if(keep.length) for(const k in d) if(Array.isArray(d[k]) && Array.isArray(o[k])) d[k] = keep.map(i => o[k][i]).concat(d[k]);
      store.set(ll, { fc: Object.assign(d, { at: Date.now() }), fcErr: 0 });
    }).catch(e => store.set(ll, e.outside ? { fcOut: Date.now() } : { fcErr: Date.now() })));
  }
  if(!(c.ens && now - c.ens.at < FC_MS) && !(c.fcOut && now - c.fcOut < 30 * 86400000) && again('ens')) jobs.push(series(ENS, 'tp_p10,tp_p50,tp_p90', ll, iso(now), iso(now + 16 * HOUR))
    .then(d => store.set(ll, { ens: Object.assign(d, { at: Date.now() }), ensErr: 0 }), () => store.set(ll, { ensErr: Date.now() })));
  const s = station(p);
  if(s && !(c.st && c.st.id === s.id && c.st.slot === stSlot()) && again('st')) jobs.push(getData(ST + '?parameters=TL,RF,FF,FFX,RR,RRM,SO&station_ids=' + s.id + '&output_format=geojson').then(d => {
    const P = d.features[0].properties.parameters, o = { id: s.id, name: s.name, t: Date.parse(d.timestamps[0]), slot: stSlot() };
    for(const k in P) o[k] = P[k].data[0];
    store.set(ll, { st: o, stErr: 0 });
  }).catch(() => store.set(ll, { stErr: Date.now() })));
  await Promise.all(jobs.map(j => j.then(() => notify())));
  return store.get(ll);
}

/* ---------- Auswerten ---------- */
/** Wetterlage in einem Wort: Art für das Symbol und Text. mm = Regen pro Stunde. */
export function sky(o){
  const mm = o.mm || 0;
  if(mm >= DRY){
    const w = mm < 2.5 ? 'leichter ' : mm < 10 ? '' : 'starker ', cap = s => s[0].toUpperCase() + s.slice(1);
    if(o.type === 'ice') return { icon: 'rain', text: 'Gefrierender Regen' };
    if(o.type === 'snow') return { icon: 'snow', text: cap(w + 'Schneefall') };
    if(o.type === 'mix') return { icon: 'snow', text: 'Schneeregen' };
    return { icon: 'rain', text: cap(w + 'Regen') };
  }
  const c = o.tcc;
  if(c == null) return { icon: 'none', text: 'Kein Regen' };
  if(c < 20) return o.day ? { icon: 'sun', text: 'Sonnig' } : { icon: 'moon', text: 'Klar' };
  if(c < 60) return { icon: o.day ? 'sun-cloud' : 'moon-cloud', text: 'Leicht bewölkt' };
  return { icon: 'cloud', text: c < 90 ? 'Bewölkt' : 'Bedeckt' };
}
const PT = { 1: 'rain', 3: 'ice', 5: 'snow', 7: 'mix' };
const num = x => typeof x === 'number' && x > -900 ? x : null;

/** Baut aus den gespeicherten Werten alles, was die Oberfläche zeigt. */
export function build(p, c, at){
  at = at || Date.now();
  const out = { hours: [], days: [], rain: null, now: null, uv: null, at: 0, outNow: !!c.nowOut, outFc: !!c.fcOut };

  // Kurzfrist: Viertelstunden, die noch nicht vorbei sind (Regen gilt für die 15 Minuten bis zum Zeitpunkt)
  const n = c.now, q = [];
  if(n) n.t.forEach((t, i) => { if(t > at - 5 * MIN) q.push({ t, mm: Math.max(0, num(n.rr[i]) || 0) * 4, type: PT[n.pt[i]] || 'rain', temp: num(n.t2m[i]), wind: num(n.ff[i]), gust: num(n.fx[i]), rh: num(n.rh2m[i]) }); });
  if(q.length >= 3){ out.rain = q; out.at = n.at; }

  // Vorhersage: Eintrag je Stunde h bis h+1. Summen und Strahlung stehen am Ende der Stunde.
  const f = c.fc, H = [];
  if(f) for(let i = 0; i < f.t.length - 1; i++){
    const t = f.t[i], j = i + 1; if(f.t[j] - t !== HOUR) continue;
    const mm = Math.max(0, num(f.tp[j]) || 0), sf = Math.max(0, num(f.sf[j]) || 0), l = local(t);
    H.push({ t, date: l.date, hour: l.hour, temp: num(f['2t'][i]), rh: num(f['2r'][i]), wind: Math.hypot(f['10u'][i] || 0, f['10v'][i] || 0), gust: num(f['10fg'][j]),
      mm, type: sf > mm * 0.7 ? 'snow' : sf > mm * 0.2 ? 'mix' : 'rain', tcc: num(f.tcc[j]), sun: sunShare(f.t[j], p.lat, p.lon, num(f.ssrd[j])), day: sun(t + HOUR / 2, p.lat, p.lon).mu > 0, uv: uvHour(f.t[j], p.lat, p.lon, p.elev, num(f.ssrd[j])) });
  }
  // Messwerte der nächsten Station, sonst die Kurzfrist: Der Unterschied zur Vorhersage klingt über 8 Stunden aus (kein Sprung).
  const m = c.st && at - c.st.t < 40 * MIN && num(c.st.TL) != null ? c.st : null;
  const t0 = m ? m.TL : q.length >= 3 ? q[0].temp : null, h0 = H.find(h => h.t <= at && h.t + HOUR > at);
  if(t0 != null && h0 && h0.temp != null){ const d = t0 - h0.temp; H.forEach(h => { const k = (h.t - h0.t) / HOUR; if(k >= 0 && k < 8 && h.temp != null) h.temp += d * (1 - k / 8); }); }
  // Dünne hohe Wolken zählen kaum: Bei Tag gilt, wie viel Sonne trotz Wolken durchkommt.
  for(const h of H) if(h.sun != null && h.tcc != null) h.tcc = Math.min(h.tcc, 120 * (1 - h.sun));
  if(n) for(const h of H){
    const four = [1, 2, 3, 4].map(k => n.t.indexOf(h.t + k * 15 * MIN)).filter(k => k >= 0);
    if(four.length === 4 || (four.length && h.t <= at && h.t + HOUR > at)){ h.near = true; h.mm = four.reduce((s, k) => s + Math.max(0, num(n.rr[k]) || 0), 0); const w = four.find(k => n.rr[k] > 0); if(w != null) h.type = PT[n.pt[w]] || h.type; }
  }
  // Menge und Wahrscheinlichkeit: die ersten 3 Stunden aus Radar und Messung, danach aus vielen Rechenläufen
  const e = c.ens;
  for(const h of H){
    const i = e ? e.t.indexOf(h.t + HOUR) : -1, p10 = i < 0 ? null : num(e.tp_p10[i]), p50 = i < 0 ? null : num(e.tp_p50[i]), p90 = i < 0 ? null : num(e.tp_p90[i]);
    const soon = h.t < at + HOUR / 2;
    if(h.near) h.prob = h.mm >= DRY ? (p10 >= DRY ? 90 : 50) : p90 >= DRY && !soon ? 10 : 0;
    else h.prob = p90 == null ? null : p10 >= DRY ? 90 : p50 >= DRY ? 50 : p90 >= DRY ? 10 : 0;
    h.rain = h.prob === 0 ? 0 : h.prob === 10 ? p90 : h.near || h.prob == null ? h.mm : p50;      // bei „möglich“: so viel höchstens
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
      if(num(m.RR) != null){ const wet = m.RR > 0 || num(m.RRM) > 1; o.mm = wet ? Math.max(DRY, m.RR * 6) : 0; }
      if(num(m.SO) != null && sun(at, p.lat, p.lon).mu > 0.1) o.tcc = m.SO >= 480 ? 10 : m.SO >= 90 ? 40 : Math.max(75, o.tcc || 0);   // gemessene Sonnenscheindauer in 10 Minuten
    }
    Object.assign(out.now, sky(o));
  }

  // Tage: Tiefst- und Höchstwert, Regen, UV
  const by = {}; H.forEach(h => (by[h.date] = by[h.date] || []).push(h));
  const today = local(at).date;
  for(const d of Object.keys(by).sort()){
    if(d < today) continue;
    const a = by[d], last = a[a.length - 1].hour; if(a.length < 6 && d !== today) continue;
    const T = a.map(h => h.temp).filter(x => x != null), light = a.filter(h => h.hour >= 7 && h.hour < 20), use = light.length ? light : a;
    const wet = a.reduce((s, h) => s + h.mm, 0), top = a.reduce((m, h) => h.mm > m.mm ? h : m, a[0]);
    const tcc = use.reduce((s, h) => s + (h.tcc == null ? 50 : h.tcc), 0) / use.length;
    out.days.push(Object.assign(sky({ mm: wet >= 0.5 ? Math.max(DRY, top.mm) : 0, type: top.type, tcc, day: true }), { date: d, from: a[0].hour, till: last + 1, min: Math.min(...T), max: Math.max(...T), mm: wet, uv: Math.max(...a.map(h => h.uv)) }));
  }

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
/** Wie wird das Wetter in den nächsten 12 Stunden? Ein bis zwei kurze Sätze, nur aus den Werten der Stundenreihe. */
export function outlook(w){
  const h = w.hours.slice(0, 12); if(!h.length) return '';
  const hr = t => local(t).hour + ' Uhr', end = hr(h[h.length - 1].t + HOUR), likely = x => x.rain >= DRY && x.prob !== 10, big = s => s[0].toUpperCase() + s.slice(1);
  const mmT = x => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x)).toLocaleString('de-AT') + ' mm';
  const T = h.map(x => x.temp).filter(x => x != null).map(x => Math.round(x) || 0), lo = Math.min(...T), hi = Math.max(...T), n = x => String(x).replace('-', '−');
  const temp = T.length ? (lo === hi ? 'Um ' + n(lo) : n(lo) + ' bis ' + n(hi)) + ' Grad' : '';
  const parts = [];                                      // zusammenhängende Regenzeiten
  h.forEach((x, i) => { if(!likely(x)) return; const l = parts[parts.length - 1]; if(l && l[1] === i - 1) l[1] = i; else parts.push([i, i]); });
  if(parts.length){
    const names = { snow: 'Schnee', mix: 'Schneeregen', ice: 'Gefrierender Regen' }, kinds = [...new Set(h.filter(likely).map(x => names[x.type] || 'Regen'))];
    const name = kinds.length > 1 ? 'Regen oder Schnee' : kinds[0], sum = h.reduce((s, x) => s + (likely(x) ? x.rain : 0), 0);
    const when = ([a, b]) => a === 0 ? (b === h.length - 1 ? 'bis nach ' : 'bis etwa ') + hr(h[b].t + HOUR) : b === h.length - 1 ? 'ab ' + hr(h[a].t) : 'von ' + local(h[a].t).hour + ' bis ' + hr(h[b].t + HOUR);
    const text = parts.length < 3 ? parts.map(when).join(' und ') : 'mit Pausen ' + (parts[0][0] ? 'ab ' + hr(h[parts[0][0]].t) : 'bis ' + hr(h[parts[parts.length - 1][1]].t + HOUR));
    const count = {}; h.filter(x => !likely(x)).map(skyWord).filter(Boolean).forEach(x => { count[x] = (count[x] || 0) + 1; });
    const rest = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    return name + ' ' + text + '. Zusammen etwa ' + mmT(sum) + '.' + (rest && count[rest] >= 2 ? ' Sonst meist ' + rest + ', ' + (lo === hi ? 'um ' + n(lo) : n(lo) + ' bis ' + n(hi)) + ' Grad.' : temp ? ' ' + temp + '.' : '')
      + (h.some(x => likely(x) && x.type === 'ice') ? ' Vorsicht, es kann glatt sein.' : '');
  }
  const m = h.findIndex(x => x.prob === 10), dry = m >= 0 ? 'Etwas Regen ist ' + (m ? 'ab ' + hr(h[m].t) : 'jetzt') + ' möglich.' : 'Trocken bis ' + end + (temp ? ', ' + (lo === hi ? 'um ' + n(lo) + ' Grad' : temp) : '') + '.';
  const words = h.map(skyWord); if(words.some(x => !x)) return dry;
  // Gemessen geht vor Vorhersage: Was jetzt am Himmel ist, steht am Anfang.
  const seen = w.now && w.now.st && { Sonnig: 'sonnig', 'Leicht bewölkt': h[0].day ? 'teils sonnig' : 'leicht bewölkt', 'Bewölkt': 'bewölkt', 'Bedeckt': 'bewölkt', Klar: 'klar' }[w.now.text];
  if(seen) words[0] = seen;
  let r = skyRuns(words); const all = r.flatMap(x => Array(x.n).fill(x.w)), hit = words.filter((x, i) => x === all[i]).length / words.length;
  if(hit < 0.7) return 'Die nächsten 12 Stunden wechselnd bewölkt. ' + dry;
  if(seen && r[0].w !== seen) return 'Jetzt ' + seen + ', ' + (r.length === 1 ? 'danach meist ' + r[0].w : 'dann ' + r[0].w + ', ab ' + hr(h[r[1].i].t) + ' ' + r[1].w) + '. ' + dry;
  const at = i => hr(h[i].t), sunny = { sonnig: 'Sonnenschein', 'teils sonnig': 'Sonne und Wolken', klar: 'klarer Himmel' };
  const text = r.length === 1 ? 'Die nächsten 12 Stunden ' + (sunny[r[0].w] || r[0].w) : r.length === 2 ? 'Bis ' + at(r[1].i) + ' ' + r[0].w + ', danach ' + r[1].w
    : 'Bis ' + at(r[1].i) + ' ' + r[0].w + ', dann ' + r[1].w + ', ab ' + at(r[2].i) + ' ' + r[2].w;
  return big(text) + '. ' + dry;
}

/** Stufen und Schutz nach der Weltgesundheitsorganisation (WHO). */
export const UV = [
  { max: 2, name: 'niedrig', color: 'var(--q1)', text: 'Du brauchst keinen besonderen Schutz.' },
  { max: 5, name: 'mittel', color: 'var(--q3)', text: 'Schütze dich: Hut, Sonnenbrille und Sonnencreme. Bleib zu Mittag im Schatten.' },
  { max: 7, name: 'hoch', color: 'var(--q4)', text: 'Schutz ist nötig: Hemd, Hut, Sonnenbrille und Sonnencreme. Bleib zu Mittag im Schatten.' },
  { max: 10, name: 'sehr hoch', color: 'var(--q5)', text: 'Bleib zu Mittag möglichst drinnen. Im Freien: Schatten, Hemd, Hut, Sonnenbrille und Sonnencreme.' },
  { max: 99, name: 'extrem', color: 'var(--q6)', text: 'Bleib zu Mittag drinnen. Im Freien brauchst du unbedingt Schatten, Hemd, Hut und Sonnencreme.' }];
export const uvBand = v => UV.find(b => v <= b.max);
