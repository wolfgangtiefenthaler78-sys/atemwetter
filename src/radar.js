/* Atemwetter – Regenradar: Regen der nächsten 12 Stunden rund um den Ort (GeoSphere Austria, CC BY 4.0).
   - bis 3 Stunden: „nowcast-v1-15min-1km“, aus Radar und Messstationen weitergerechnet, alle 15 Minuten
   - danach: „ensemble-v2-1h-1km“, viele Rechenläufe, stündlich; daraus kommt die Wahrscheinlichkeit
   Farbe = Regenmenge. Voll = wahrscheinlich (über 50 %), gestreift = möglich (10 bis 50 %).
   Geladen werden zuerst 96 km rund um den Ort (Radar 65 bis 120 KB, Vorhersage 110 bis 370 KB je nach Wetter), die Vorhersage höchstens alle 2 Stunden.
   Erst wer verkleinert oder über den Rand hinaus schiebt, lädt den Umkreis von 300 km nach: das Radar in voller Schärfe (250 bis 650 KB),
   die Vorhersage nur alle 19 km (150 KB statt bis zu 2,5 MB; am 24.12.2026 verglichen: zu rund 90 % gleiche Einstufung, das Bild ist nur ruhiger).
   Kein Kartendienst nötig: Grenzen, Seen und Städte liegen in src/map.js. */
import { File } from 'jsfive';
import { BORDERS, LAKES, TOWNS } from './map.js';
import { HUB, getData } from './geo.js';
import { slot, DRY } from './weather.js';
import { drawRelief } from './relief.js';

const HOUR = 3600000, ENS = 'ensemble-v2-1h-1km?parameters=tp_p50,tp_p90';
export const VIEW = 96, WIDE = 300;                      // Kartenbreite in km: normal und größter Ausschnitt
const NN = VIEW + 2, NF = WIDE + 2, SIDE = 17, GAP = WIDE / (SIDE - 1);          // Raster 1 km mit etwas Rand; im Umkreis 17 × 17 Punkte der Vorhersage
const NOW = { la1: 45.5, la2: 49.47, lo1: 8.1, lo2: 17.74 }, FC = { la1: 43.01, la2: 51.49, lo1: 5.04, lo2: 22.56 };
export const STEPS = [DRY, 0.5, 2.5, 5, 10, 25];         // mm pro Stunde, Untergrenze je Farbstufe. Deutscher Wetterdienst: leicht unter 2,5, mäßig bis 10, stark darüber

/* Österreichische Lambert-Projektion (EPSG:31287), in Kilometern */
const E = Math.sqrt(2 / 299.1528128 - 1 / 299.1528128 ** 2), rad = d => d * Math.PI / 180;
const M = f => Math.cos(f) / Math.sqrt(1 - (E * Math.sin(f)) ** 2), C = f => ((1 - E * Math.sin(f)) / (1 + E * Math.sin(f))) ** (E / 2), T = f => Math.tan(Math.PI / 4 - f / 2) / C(f);
const N = Math.log(M(rad(49)) / M(rad(46))) / Math.log(T(rad(49)) / T(rad(46))), F = M(rad(49)) / (N * T(rad(49)) ** N), A = 6377.397155, R0 = A * F * T(rad(47.5)) ** N;
export function project(lat, lon){
  const r = A * F * T(rad(lat)) ** N, w = N * rad(lon - 40 / 3);
  return [400 + r * Math.sin(w), 400 + R0 - r * Math.cos(w)];
}
export function unproject(x, y){
  const dx = x - 400, dy = 400 + R0 - y, t = (Math.hypot(dx, dy) / (A * F)) ** (1 / N);
  let f = Math.PI / 2 - 2 * Math.atan(t); for(let i = 0; i < 4; i++) f = Math.PI / 2 - 2 * Math.atan(t * C(f));
  return [f * 180 / Math.PI, Math.atan2(dx, dy) / N * 180 / Math.PI + 40 / 3];
}

/* ---------- Laden ---------- */
const mem = {}, run = {};                                // je Datensatz nur der letzte Stand, im Arbeitsspeicher
function once(kind, key, job){                           // gleichzeitige Aufrufe teilen sich einen Abruf
  if(mem[kind] && mem[kind].key === key) return Promise.resolve(mem[kind].d);
  if(run[kind] && run[kind].key === key) return run[kind].p;
  const p = job().then(d => { mem[kind] = { key, d }; return d; }).finally(() => { if(run[kind] && run[kind].p === p) delete run[kind]; });
  run[kind] = { key, p }; return p;
}
/** Breiten- und Längengrade, die ein Quadrat von „size“ km um die Mitte ganz einschließen, begrenzt auf das Gebiet des Dienstes. */
export function bbox([cx, cy], size, a){
  const h = size / 2 + 2, q = [[-h, -h], [-h, 0], [-h, h], [0, h], [h, h], [h, 0], [h, -h], [0, -h]].map(([x, y]) => unproject(cx + x, cy + y)), la = q.map(p => p[0]), lo = q.map(p => p[1]);
  const b = [Math.max(a.la1, Math.min(...la)), Math.max(a.lo1, Math.min(...lo)), Math.min(a.la2, Math.max(...la)), Math.min(a.lo2, Math.max(...lo))];
  if(b[0] >= b[2] || b[1] >= b[3]) throw new Error('außerhalb des Gebiets');
  return b.map(x => x.toFixed(2)).join(',');
}
/* Die Karte rund um den Ort bleibt am Gerät, je Datensatz nur die letzte: Wer die App bald wieder öffnet, sieht sie sofort und lädt nichts doppelt. */
const KEPT = 'karte-1', shelf = async f => { try { return await f(await caches.open(KEPT)); } catch(e){ return null; } };      // ältere Geräte ohne diesen Speicher laden wie bisher
const saved = url => shelf(async c => { const r = await c.match(url); return r ? r.arrayBuffer() : null; });
const save = (url, b) => shelf(async c => { const all = await c.keys(), kind = url.split('?')[0] + '?'; for(const r of all) if(r.url.includes(kind)) await c.delete(r); await c.put(url, new Response(b)); });
/** keep: unter diesem Namen am Gerät aufheben */
async function grid(query, box, extra = '', keep = ''){
  const old = keep && await saved(keep), b = old || await getData(HUB + 'grid/forecast/' + query + '&bbox=' + box + extra + '&output_format=netcdf', 'arrayBuffer'), h = new File(b, 'karte');
  if(keep && !old) save(keep, b);
  const tv = h.get('time'), unit = /(minutes|hours|seconds) since (\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/.exec(tv.attrs.units);
  if(!unit) throw new Error('Zeitangabe unbekannt');
  const t0 = Date.parse(unit[2] + 'T' + unit[3] + ':00Z'), ms = { minutes: 60000, hours: HOUR, seconds: 1000 }[unit[1]];
  return { h, t: Array.from(tv.value, v => t0 + Number(v) * ms) };
}
/** Für jeden Punkt unseres Rasters (Zeile 0 ist Norden) die passende Stelle in den geladenen Daten, −1 = keine. */
function index(n, [cx, cy], f){ const o = new Int32Array(n * n); for(let r = 0; r < n; r++) for(let c = 0; c < n; c++) o[r * n + c] = f(cx - n / 2 + 0.5 + c, cy + n / 2 - 0.5 - r); return o; }
async function nowcast(at, size, key){
  const { h, t } = await grid('nowcast-v1-15min-1km?parameters=rr', bbox(at, size, NOW), '', key && '/karte/now?' + key), v = h.get('rr'), [, ny, nx] = v.shape, x = h.get('x').value, y = h.get('y').value, dy = (y[ny - 1] - y[0]) / (ny - 1);
  return { t, k: 0.04, v: Int16Array.from(v.value), size: nx * ny, i: index(size + 2, at, (X, Y) => { const c = Math.round(X - x[0] / 1000), r = Math.round((Y * 1000 - y[0]) / dy); return c < 0 || r < 0 || c >= nx || r >= ny ? -1 : r * nx + c; }) };   // 0,01 mm je 15 Minuten → mm pro Stunde
}
const hours = from => { const iso = h => new Date(from + h * HOUR).toISOString().slice(0, 13) + ':00'; return '&start=' + iso(1) + '&end=' + iso(14); };
async function ensemble(at, hour0, key){
  const { h, t } = await grid(ENS, bbox(at, VIEW, FC), hours(hour0), '/karte/ens?' + key), v = h.get('tp_p50'), [, ny, nx] = v.shape;
  const La = h.get('lat').value, Lo = h.get('lon').value, dA = (La[ny - 1] - La[0]) / (ny - 1), dO = (Lo[nx - 1] - Lo[0]) / (nx - 1);
  const scale = Number([].concat(v.attrs.scale_factor || 0.001)[0]) || 0.001;
  return { t, k: scale, v: v.value, v90: h.get('tp_p90').value, size: nx * ny, i: index(NN, at, (X, Y) => { const [a, o] = unproject(X, Y), r = Math.round((a - La[0]) / dA), c = Math.round((o - Lo[0]) / dO); return c < 0 || r < 0 || c >= nx || r >= ny ? -1 : r * nx + c; }) };
}
/** Vorhersage für den Umkreis: 17 × 17 Punkte, auf drei Abfragen verteilt. Punkte außerhalb des Gebiets bleiben leer. */
async function points([cx, cy], hour0){
  const q = [];
  for(let r = 0; r < SIDE; r++) for(let c = 0; c < SIDE; c++){ const [a, o] = unproject(cx + c * GAP - WIDE / 2, cy + WIDE / 2 - r * GAP); if(a > FC.la1 && a < FC.la2 && o > FC.lo1 && o < FC.lo2) q.push([r * SIDE + c, a.toFixed(2) + ',' + o.toFixed(2)]); }
  const per = Math.ceil(q.length / 3), packs = [0, 1, 2].map(i => q.slice(i * per, (i + 1) * per)).filter(p => p.length);
  const got = await Promise.all(packs.map(p => getData(HUB + 'timeseries/forecast/' + ENS + p.map(x => '&lat_lon=' + x[1]).join('') + hours(hour0) + '&output_format=geojson', 'json', 30000, 9000)));
  const t = got[0].timestamps.map(x => Date.parse(x)), field = k => t.map((_, e) => { const f = new Float32Array(SIDE * SIDE).fill(-1); packs.forEach((p, i) => p.forEach(([j], n) => { const x = got[i].features[n].properties.parameters[k].data[e]; if(x != null) f[j] = x; })); return f; });
  return { t, p50: field('tp_p50'), p90: field('tp_p90') };
}
const two = async jobs => (await Promise.allSettled(jobs)).map(x => x.status === 'fulfilled' ? x.value : null);
const spot = p => { const la = Number(p.lat.toFixed(2)), lo = Number(p.lon.toFixed(2)); return { key: la + ',' + lo, at: project(la, lo), hour0: Math.floor(Date.now() / HOUR) * HOUR }; };

/** Liefert alle Zeitschritte der Karte: erst Viertelstunden aus dem Radar, dann Stunden aus der Vorhersage.
    GeoSphere antwortet oft auf eine der beiden Abfragen sofort, auf die andere erst nach 10 bis 20 Sekunden (gemessen am 1.1.2027).
    Darum bekommt „part“ gleich die Karte mit dem, was da ist. Ihr Feld „wait“ sagt, was noch fehlt: now = Radar, ens = Vorhersage. */
export async function loadRadar(p, noNow, part){
  const { key, at, hour0 } = spot(p), nowKey = key + ',' + slot(), ensKey = key + ',' + Math.floor(Date.now() / (2 * HOUR));
  const a = noNow ? null : once('now', nowKey, () => nowcast(at, VIEW, nowKey)), b = once('ens', ensKey, () => ensemble(at, hour0, ensKey)), all = two([a, b]);
  let done = false; all.then(() => { done = true; });
  const early = (job, wait) => job.then(d => setTimeout(() => { if(!done) try { part(Object.assign(wait === 'ens' ? compose(d, null, at) : compose(null, d, at), { wait })); } catch(e){} }, 120), () => {});      // kommen beide fast gleichzeitig, nur einmal zeichnen
  if(a && part){ early(a, 'ens'); early(b, 'now'); }
  const [now, ens] = await all;
  if(!now && !ens) throw new Error('keine Daten');
  return compose(now, ens, at);
}
/** Wie viele Kilometer reicht der Ausschnitt über die 96 km rund um den Ort (und 1 km Rand) hinaus? 0 oder weniger: gar nicht. */
export const beyond = (d, v) => Math.max(Math.abs(v.x - d.center[0]), Math.abs(v.y - d.center[1])) + v.w / 2 - NN / 2;
/** Lädt den Umkreis von 300 km dazu. Was zuerst da ist, zeigt die Karte sofort (part). Fehlt am Ende etwas, holt der nächste Versuch nur diesen Teil. */
export async function loadWide(p, noNow, d, part){
  const { key, at, hour0 } = spot(p), take = k => x => { d.wide = { now: null, ens: null, ...d.wide, [k]: x, i: -1, o: null }; d.pic = null; part(); };
  const jobs = noNow ? [] : [once('nowW', key + ',' + slot(), () => nowcast(at, WIDE)).then(take('now'))];
  jobs.push(once('ensW', key + ',' + Math.floor(Date.now() / (2 * HOUR)), () => points(at, hour0)).then(take('ens')));
  const bad = (await Promise.allSettled(jobs)).find(x => x.status === 'rejected'); if(bad) throw bad.reason;
  d.full = true;
}

/* ---------- Bilder berechnen ---------- */
/** Ein Punkt. raw = Radar in mm pro Stunde, p50 und p90 = Vorhersage; unter 0 heißt: keine Angabe.
    kind: 0 trocken, 1 möglich, 2 wahrscheinlich, 255 keine Daten. mm = Regen pro Stunde. */
function rate(o, j, raw, p50, p90, soon){
  if(raw >= DRY){ o.mm[j] = raw; o.kind[j] = 2; }
  else if(raw >= 0 && (soon || p90 < DRY)) o.kind[j] = 0;                                                       // die nächste Stunde zeigt nur das Radar
  else if(p90 < 0) o.kind[j] = 255;
  else if(raw < 0 && p50 >= DRY){ o.mm[j] = p50; o.kind[j] = 2; }
  else if(p90 >= DRY){ o.mm[j] = p90; o.kind[j] = 1; }
}
const blank = n => ({ n, mm: new Float32Array(n * n), kind: new Uint8Array(n * n) });
const rawAt = (now, s, j) => { const a = now && s >= 0 ? now.i[j] : -1, v = a < 0 ? -999 : now.v[s * now.size + a]; return v < -900 ? -1 : Math.max(0, v * now.k); };
/** Welche Stunde der Vorhersage gilt für diesen Zeitpunkt? −1 = keine. In den ersten Minuten einer Stunde beginnt sie schon mit der nächsten: Dann gilt die erste. */
const hourOf = t => Math.ceil(t / HOUR) * HOUR, hourIn = (f, t) => !f ? -1 : hourOf(t) < f.t[0] ? 0 : f.t.indexOf(hourOf(t));

function compose(now, ens, center){
  const frames = [], start = Date.now() - 5 * 60000;
  const add = (t, live, s, e) => {
    const o = blank(NN), soon = t < Date.now() + HOUR;
    for(let j = 0; j < o.mm.length; j++){ const b = e < 0 ? -1 : ens.i[j], q = b < 0 ? 0 : e * ens.size + b; rate(o, j, rawAt(now, s, j), b < 0 ? -1 : ens.v[q] * ens.k, b < 0 ? -1 : ens.v90[q] * ens.k, soon); }
    if(o.kind.some(k => k !== 255)) frames.push({ t, live, s, e, o, wet: o.kind.some(k => k === 1 || k === 2) });
  };
  if(now) now.t.forEach((t, s) => { if(t > start) add(t, true, s, hourIn(ens, t)); });
  const last = frames.length ? frames[frames.length - 1].t : Date.now();
  if(ens) ens.t.forEach((t, e) => { if(t > last && t <= hourOf(Date.now()) + 11 * HOUR) add(t, false, -1, e); });
  if(!frames.length) throw new Error('keine Zeitschritte');
  return { frames, center, now, ens, wide: null, full: false, pic: null };
}
/** Bild des Umkreises, erst wenn man es sieht. Rund um den Ort gelten die genauen Werte, zum Rand hin gehen sie weich in die gröberen über. */
export function wideFrame(d, i){
  const W = d.wide; if(W.i === i) return W.o;
  const f = d.frames[i], o = blank(NF), off = (NF - NN) / 2, soon = f.t < Date.now() + HOUR, s = f.live && W.now ? W.now.t.indexOf(f.t) : -1, e = hourIn(W.ens, f.t);
  const at = (F, r, c) => { // vier Nachbarpunkte mischen; fehlt einer, fehlt der Wert
    const y = Math.min(SIDE - 1.001, Math.max(0, (r - 0.5) / GAP)), x = Math.min(SIDE - 1.001, Math.max(0, (c - 0.5) / GAP)), r0 = y | 0, c0 = x | 0, u = y - r0, v = x - c0, q = r0 * SIDE + c0, a = F[q], b = F[q + 1], g = F[q + SIDE], h = F[q + SIDE + 1];
    return a < 0 || b < 0 || g < 0 || h < 0 ? -1 : (a * (1 - v) + b * v) * (1 - u) + (g * (1 - v) + h * v) * u; };
  for(let r = 0, j = 0; r < NF; r++) for(let c = 0; c < NF; c++, j++){
    const y = r - off, x = c - off, inner = Math.min(y, x, NN - 1 - y, NN - 1 - x), k = inner < 0 ? -1 : y * NN + x;
    let p50 = e < 0 ? -1 : at(W.ens.p50[e], r, c), p90 = e < 0 ? -1 : at(W.ens.p90[e], r, c);
    const b = k < 0 || f.e < 0 ? -1 : d.ens.i[k];
    if(b >= 0){ const q = f.e * d.ens.size + b, g = p90 < 0 ? 1 : Math.min(1, inner / 10); p50 = d.ens.v[q] * d.ens.k * g + Math.max(0, p50) * (1 - g); p90 = d.ens.v90[q] * d.ens.k * g + Math.max(0, p90) * (1 - g); }
    let raw = rawAt(W.now, s, j); if(raw < 0 && k >= 0) raw = rawAt(d.now, f.s, k);
    rate(o, j, raw, p50, p90, soon);
  }
  W.i = i; W.o = o; return o;
}

/* ---------- Zeichnen ---------- */
const rgb = c => { const m = /^#(..)(..)(..)$/.exec(c); return m ? m.slice(1).map(x => parseInt(x, 16)) : [47, 93, 138]; };
const sheet = n => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
let shapes = null, spare = null;
/** Umrisse mit ihrem Rahmen (damit nur gezeichnet wird, was zu sehen ist) und Städte, einmal umgerechnet. */
function outline(){
  const line = l => { const p = []; let x = 0, y = 0, a = 1e9, b = 1e9, c = -1e9, e = -1e9; for(let i = 0; i < l.length; i += 2){ x += l[i]; y += l[i + 1]; const q = project(y / 1000, x / 1000); p.push(q); a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[0]); e = Math.max(e, q[1]); } return { p, box: [a, b, c, e] }; };
  return { b: BORDERS.map(line), l: LAKES.map(line), t: TOWNS.split(';').map(s => { const [name, la, lo] = s.split(','); return { name, q: project(la / 1000, lo / 1000) }; }) };
}
/** Farbstufe einer Regenmenge, dazwischen fließend: 1 = erste Farbe, 1,5 = halber Weg zur zweiten … */
const span = s => (s < 5 ? STEPS[s + 1] : 200) - STEPS[s], level = mm => { let s = 0; while(s < 5 && mm >= STEPS[s + 1]) s++; return s + 1 + Math.min(0.99, Math.max(0, (mm - STEPS[s]) / span(s))); };
const soft = t => t * (0.6 + t * (1.2 - 0.8 * t));                    // weicher Übergang von Feldmitte zu Feldmitte: Einzelne Felder werden rund statt eckig
/** Regenbild, S Bildpunkte je km (ungerade). Zuerst wird die Regenmenge zwischen den Nachbarfeldern gemischt, dann eingefärbt:
    So bleiben die Farben rein (kein Mischton zwischen Gelb und Blau) und die Ränder rund. In der Mitte jedes Feldes steht genau sein Wert.
    Liefert je Punkt 0 = nichts, 1 bis 6 = Regen wahrscheinlich, 11 bis 16 = Regen möglich, 255 = keine Daten. */
export function smooth({ n, mm, kind }, S){
  const N = n * S, out = new Uint8Array(N * N), z = new Float32Array(n * n), m = (S - 1) / 2, W = new Float64Array(S * S * 4);
  for(let j = 0; j < z.length; j++) if(kind[j] === 1 || kind[j] === 2) z[j] = level(mm[j]);
  for(let a = 0, i = 0; a < S; a++) for(let b = 0; b < S; b++){ const v = soft(a / S), u = soft(b / S); W[i++] = (1 - v) * (1 - u); W[i++] = (1 - v) * u; W[i++] = v * (1 - u); W[i++] = v * u; }
  for(let r = -1; r < n; r++) for(let c = -1; c < n; c++){                                                     // Flächen zwischen vier Feldmitten
    const r0 = Math.max(0, r) * n, r1 = Math.min(n - 1, r + 1) * n, c0 = Math.max(0, c), c1 = Math.min(n - 1, c + 1), k0 = kind[r0 + c0], k1 = kind[r0 + c1], k2 = kind[r1 + c0], k3 = kind[r1 + c1];
    if(!(k0 | k1 | k2 | k3)) continue;                                                                         // ringsum trocken: der häufigste Fall
    const z0 = z[r0 + c0], z1 = z[r0 + c1], z2 = z[r1 + c0], z3 = z[r1 + c1], same = k0 === k1 && k0 === k2 && k0 === k3, add = k0 === 1 ? 10 : 0;
    for(let a = 0, i = 0; a < S; a++) for(let b = 0; b < S; b++, i += 4){
      const y = r * S + m + a, x = c * S + m + b; if(y < 0 || x < 0 || y >= N || x >= N) continue;
      const w0 = W[i], w1 = W[i + 1], w2 = W[i + 2], w3 = W[i + 3];
      if(same){ out[y * N + x] = k0 === 255 ? 255 : add + ((w0 * z0 + w1 * z1 + w2 * z2 + w3 * z3) / (w0 + w1 + w2 + w3) | 0); continue; }
      let sure = 0, may = 0, none = 0, zs = 0, zm = 0;
      if(k0 === 2){ sure += w0; zs += w0 * z0; } else if(k0 === 1){ may += w0; zm += w0 * z0; } else if(k0) none += w0;
      if(k1 === 2){ sure += w1; zs += w1 * z1; } else if(k1 === 1){ may += w1; zm += w1 * z1; } else if(k1) none += w1;
      if(k2 === 2){ sure += w2; zs += w2 * z2; } else if(k2 === 1){ may += w2; zm += w2 * z2; } else if(k2) none += w2;
      if(k3 === 2){ sure += w3; zs += w3 * z3; } else if(k3 === 1){ may += w3; zm += w3 * z3; } else if(k3) none += w3;
      out[y * N + x] = none >= 0.5 ? 255 : sure >= 0.5 ? zs / sure | 0 : sure + may >= 0.5 ? 10 + (may ? zm / may | 0 : zs / sure | 0) : 0;
    }
  }
  return out;
}
/** Regen an einer Stelle, dx und dy in km von der Mitte (Osten und Norden positiv). Gleich gemischt wie im Bild.
    Liefert { kind: 0 trocken, 1 möglich, 2 wahrscheinlich, 255 keine Daten; s: Farbstufe 1 bis 6; mm pro Stunde }. */
export function rainAt({ n, mm, kind }, dx, dy){
  const x = n / 2 + dx - 0.5, y = n / 2 - dy - 0.5, c = Math.floor(x), r = Math.floor(y); if(!(x >= -0.5 && y >= -0.5 && x <= n - 0.5 && y <= n - 0.5)) return { kind: 255, s: 0, mm: 0 };
  const u = soft(x - c), v = soft(y - r), sum = { 0: 0, 1: 0, 2: 0, 255: 0 }, z = { 1: 0, 2: 0 };
  for(const [a, b, w] of [[r, c, (1 - v) * (1 - u)], [r, c + 1, (1 - v) * u], [r + 1, c, v * (1 - u)], [r + 1, c + 1, v * u]]){
    const j = Math.min(n - 1, Math.max(0, a)) * n + Math.min(n - 1, Math.max(0, b)), k = kind[j]; sum[k] += w; if(k === 1 || k === 2) z[k] += w * level(mm[j]);
  }
  const k = sum[255] >= 0.5 ? 255 : sum[2] >= 0.5 ? 2 : sum[1] + sum[2] >= 0.5 ? 1 : 0; if(k !== 1 && k !== 2) return { kind: k, s: 0, mm: 0 };
  const from = sum[k] ? k : 2, l = z[from] / sum[from], s = l | 0; return { kind: k, s, mm: STEPS[s - 1] + (l - s) * span(s - 1) };
}
/** Regen in Worten, Einteilung nach dem Deutschen Wetterdienst. type: Regen, Schnee … (nur für den eigenen Ort bekannt) */
export function rainText({ kind, s, mm }, type){
  if(kind !== 1 && kind !== 2) return kind ? 'keine Daten' : 'trocken';
  const what = ['leichter', 'mäßiger', 'starker'][(s - 1) >> 1] + ' ' + ({ snow: 'Schneefall', mix: 'Schneeregen', ice: 'gefrierender Regen' }[type] || 'Regen');
  return kind === 1 ? what + ' möglich' : what + ', ' + (mm < 10 ? mm.toFixed(1).replace('.', ',').replace(',0', '') : Math.round(mm)) + ' mm pro Stunde';
}
/** Je Art ein Bild. Bleibt gemerkt, bis ein anderer Zeitschritt dran ist: So geht Verschieben und Vergrößern flüssig. */
function pictures(d, i, wide, S, col){
  const cls = [1, 2, 3, 4, 5, 6].map(n => col('--rain' + n)), key = [i, wide, S, cls, col('--line')].join(); if(d.pic && d.pic.key === key) return d.pic;
  const o = wide ? wideFrame(d, i) : d.frames[i].o, N = o.n * S, p = smooth(o, S), ink = new Uint32Array(256), used = new Uint8Array(256), one = (hex, a) => new Uint32Array(new Uint8Array([...rgb(hex), a]).buffer)[0];
  cls.forEach((c, n) => { ink[n + 1] = ink[n + 11] = one(c, 230); }); ink[255] = one(col('--line'), 153); for(let j = 0; j < p.length; j++) used[p[j]] = 1;
  const make = (from, to) => {
    if(!used.subarray(from, to + 1).includes(1)) return null; const im = new ImageData(N, N), px = new Uint32Array(im.data.buffer);
    for(let j = 0; j < p.length; j++){ const c = p[j]; if(c >= from && c <= to) px[j] = ink[c]; }
    const s = sheet(N); s.getContext('2d').putImageData(im, 0, 0); return s;
  };
  return d.pic = { key, n: o.n, kind: o.kind, none: make(255, 255), maybe: make(11, 16), sure: make(1, 6) };
}
/** Kommt diese Art (kind) im Ausschnitt vor? */
function shows({ n, kind }, [cx, cy], v, want){
  const c0 = Math.max(0, Math.floor(v.x - v.w / 2 - cx + n / 2)), c1 = Math.min(n, Math.ceil(v.x + v.w / 2 - cx + n / 2)), r0 = Math.max(0, Math.floor(cy + n / 2 - v.y - v.w / 2)), r1 = Math.min(n, Math.ceil(cy + n / 2 - v.y + v.w / 2));
  for(let r = r0; r < r1; r++) for(let c = c0; c < c1; c++) if(kind[r * n + c] === want) return true;
  return false;
}

/** Regenbild eines Zeitschritts an einer Stelle der Karte (km). Außerhalb der ersten 96 km aus dem Umkreis, sobald er da ist. */
export function sample(d, i, x, y){
  const dx = x - d.center[0], dy = y - d.center[1], near = rainAt(d.frames[i].o, dx, dy); return near.kind === 255 && d.wide ? rainAt(wideFrame(d, i), dx, dy) : near;
}
/** Zeichnet einen Zeitschritt im Ausschnitt v = { x, y, w } (Mitte und Breite in km). Nur auf Anforderung, keine laufende Animation.
    keep: Flächen unter den Knöpfen, dort steht kein Ortsname. Liefert true, wenn ein Teil ohne Daten zu sehen ist. */
export function drawRadar(cv, d, i, v, place, { keep = [], again = () => {} } = {}){
  const W = cv.clientWidth || 320, dpr = Math.min(2, window.devicePixelRatio || 1), k = W / v.w, px = Math.round(W * dpr), style = getComputedStyle(cv), col = n => style.getPropertyValue(n).trim();
  if(cv.width !== px) cv.width = cv.height = px;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = true;
  const X = x => (x - v.x) * k + W / 2, Y = y => W / 2 - (y - v.y) * k, [cx, cy] = d.center;
  const seen = b => X(b[2]) > 0 && X(b[0]) < W && Y(b[1]) > 0 && Y(b[3]) < W;
  g.fillStyle = col('--land'); g.fillRect(0, 0, W, W);
  g.setTransform(1, 0, 0, 1, 0, 0); const night = drawRelief(g, v, px, again) && col('--night'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if(night){ g.globalCompositeOperation = 'multiply'; g.fillStyle = night; g.fillRect(0, 0, W, W); g.globalCompositeOperation = 'source-over'; }      // Dunkelmodus: dasselbe Gelände bei Nacht
  shapes = shapes || outline();
  // Ufer abgerundet: Die Vorlage hat nur alle 2 km einen Punkt
  g.fillStyle = col('--lake'); g.strokeStyle = col('--shore'); g.lineWidth = 1; shapes.l.forEach(({ p, box }) => { if(!seen(box)) return; g.beginPath(); p.forEach((a, j) => { const b = p[(j + 1) % p.length], x = X((a[0] + b[0]) / 2), y = Y((a[1] + b[1]) / 2); j ? g.quadraticCurveTo(X(a[0]), Y(a[1]), x, y) : g.moveTo(x, y); }); g.quadraticCurveTo(X(p[0][0]), Y(p[0][1]), X((p[0][0] + p[1][0]) / 2), Y((p[0][1] + p[1][1]) / 2)); g.fill(); g.stroke(); });
  // Drei Bilder, weich vergrößert: keine Daten, möglich, wahrscheinlich
  const out = beyond(d, v) > 0, far = !!(out && d.wide), pic = pictures(d, i, far, far ? 3 : v.w < 60 ? 9 : 5, col), side = pic.n * k, left = X(cx - pic.n / 2), top = Y(cy + pic.n / 2), on = kind => shows(pic, d.center, v, kind), none = !!pic.none && on(255);
  if(none) g.drawImage(pic.none, left, top, side, side);
  if(out && !d.wide){ g.beginPath(); g.rect(0, 0, W, W); g.rect(X(cx - NN / 2), Y(cy + NN / 2), NN * k, NN * k); g.globalAlpha = 0.6; g.fillStyle = col('--line'); g.fill('evenodd'); g.globalAlpha = 1; }   // Umkreis noch nicht geladen: grauer Schleier
  if(pic.maybe && on(1)){                                        // schräge Streifen ausschneiden; sie wandern mit der Karte mit
    if(!spare || spare.width !== px) spare = sheet(px);
    const x = spare.getContext('2d'), st = 7 * dpr, o = ((X(cx) + Y(cy)) * dpr % st + st) % st; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, px, px); x.drawImage(pic.maybe, left * dpr, top * dpr, side * dpr, side * dpr);
    x.globalCompositeOperation = 'destination-out'; x.lineWidth = st * 0.5; x.beginPath(); for(let a = o - px - st; a < px; a += st){ x.moveTo(a, px); x.lineTo(a + px, 0); } x.stroke(); g.drawImage(spare, 0, 0, W, W);
  }
  if(pic.sure && on(2)) g.drawImage(pic.sure, left, top, side, side);
  g.strokeStyle = col('--border'); g.lineWidth = 1.4; g.lineJoin = 'round'; shapes.b.forEach(({ p, box }) => { if(!seen(box)) return; g.beginPath(); p.forEach((q, j) => j ? g.lineTo(X(q[0]), Y(q[1])) : g.moveTo(X(q[0]), Y(q[1]))); g.stroke(); });
  // Orte: der eigene zuerst, dann die wichtigsten Städte, soweit Platz ist. Beim Vergrößern kommen kleinere dazu.
  const fz = parseFloat(style.fontSize) || 12; g.textBaseline = 'middle';                 // wächst mit der Schriftgröße am Handy
  const used = keep.map(b => ({ b, gap: 0 })), ink = col('--ink'), halo = col('--surface'), many = keep.length + Math.round(W / fz / 2.1);
  const font = px => { g.font = '700 ' + px + 'px "Atkinson Hyperlegible",sans-serif'; };
  /** Der eigene Ort: Schild in umgekehrten Farben. Das runde Fenster darin liegt genau am Ort und zeigt, ob es dort regnet.
      Passt der Name weder rechts noch links davon hin, steht er darunter. */
  const own = () => {
    const x = X(cx), y = Y(cy); if(x < 0 || y < 0 || x > W || y > W) return;
    const name = place.name.replace(/ \(.*/, ''), size = () => g.measureText(name).width + f * 2.5; let f = fz * 1.15; font(f); f *= Math.min(1, (W - 6) / size()); font(f);
    const w = size(), h = f * 1.8, r = h / 2, eye = h * 0.28, right = x - r + w < W - 3, left = !right && x + r - w > 3, side = right || left;
    const a = right ? x - r : left ? x + r - w : Math.max(3, Math.min(W - 3 - w, x - w / 2)), t = side ? y - r : y + h * 0.35, full = new Path2D(), hole = new Path2D();
    full.arc(a + r, t + r, r, Math.PI / 2, Math.PI * 1.5); full.arc(a + w - r, t + r, r, -Math.PI / 2, Math.PI / 2); full.closePath(); if(!side){ full.moveTo(x + r, y); full.arc(x, y, r, 0, 7); }
    hole.rect(0, 0, W, W); hole.moveTo(x + eye, y); hole.arc(x, y, eye, 0, 7);
    g.save(); g.clip(hole, 'evenodd'); g.lineWidth = 5; g.strokeStyle = halo; g.stroke(full); g.fillStyle = ink; g.fill(full); g.restore();
    g.beginPath(); g.arc(x, y, eye, 0, 7); g.lineWidth = 2; g.strokeStyle = halo; g.stroke(); g.beginPath(); g.arc(x, y, eye * 0.36, 0, 7); g.stroke(); g.fillStyle = ink; g.fill();
    g.fillStyle = halo; g.textAlign = side ? 'left' : 'center'; g.fillText(name, right ? x + h * 0.44 : left ? a + h * 0.46 : a + w / 2, t + r + f * 0.04);
    used.push({ b: [Math.min(a, x - r) - 3, y - r - 3, Math.max(a + w, x + r) + 3, t + h + 3], gap: 2 }); font(fz);
  };
  const mark = (name, q) => {
    const x = X(q[0]), y = Y(q[1]); if(x < 6 || y < fz || x > W - 6 || y > W - fz) return;
    const tw = g.measureText(name).width, flip = x + tw + 12 > W, b = [flip ? x - tw - 10 : x - 6, y - fz, flip ? x + 6 : x + tw + 10, y + fz];
    if(b[0] < 0 || used.some(u => b[0] < u.b[2] + 6 && b[2] > u.b[0] - 6 && b[1] < u.b[3] + u.gap && b[3] > u.b[1] - u.gap)) return;
    used.push({ b, gap: 10 }); g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fillStyle = ink; g.fill();
    g.lineWidth = 3; g.strokeStyle = halo; g.textAlign = flip ? 'right' : 'left'; const tx = flip ? x - 8 : x + 8;
    g.strokeText(name, tx, y); g.fillText(name, tx, y);
  };
  // Maßstab unten links: Dort steht auch kein Ortsname
  const km = [100, 50, 20, 10, 5].find(n => n <= v.w * 0.3) || 5; used.push({ b: [0, W - 20 - fz, 14 + km * k, W], gap: 0 });
  font(fz); g.fillStyle = ink; g.fillRect(10, W - 12, km * k, 2); g.textAlign = 'left'; g.lineWidth = 3; g.strokeStyle = halo; g.strokeText(km + ' km', 10, W - 15 - fz / 2); g.fillText(km + ' km', 10, W - 15 - fz / 2);
  own(); for(const t of shapes.t){ if(used.length > many) break; if(place.id === 'gps' || Math.hypot(t.q[0] - cx, t.q[1] - cy) > 2.5) mark(t.name, t.q); }
  return none || (out && !d.wide);
}
