/* Atemwetter – Regenradar: Regen der nächsten 12 Stunden rund um den Ort (GeoSphere Austria, CC BY 4.0).
   - bis 3 Stunden: „nowcast-v1-15min-1km“, aus Radar und Messstationen weitergerechnet, alle 15 Minuten
   - danach: „ensemble-v2-1h-1km“, viele Rechenläufe, stündlich; daraus kommt die Wahrscheinlichkeit
   Farbe = Regenmenge. Voll = wahrscheinlich (über 50 %), gestreift = möglich (10 bis 50 %).
   Wird erst geladen, wenn man die Karte sieht (Radar 65 bis 120 KB, Vorhersage 110 bis 300 KB je nach Wetter), die Vorhersage höchstens alle 2 Stunden.
   Kein Kartendienst nötig: Grenzen und Seen liegen in src/map.js. */
import { File } from 'jsfive';
import { BORDERS, LAKES } from './map.js';
import { getData, slot, DRY } from './weather.js';

const GRID = 'https://dataset.api.hub.geosphere.at/v1/grid/forecast/', HOUR = 3600000;
const VIEW = 96, NN = VIEW + 2;                          // Kartenbreite in km; Raster 1 km mit etwas Rand
const NOW = { la1: 45.5, la2: 49.47, lo1: 8.1, lo2: 17.74 }, FC = { la1: 43.01, la2: 51.49, lo1: 5.04, lo2: 22.56 };
export const STEPS = [DRY, 0.5, 2, 5, 15];               // mm pro Stunde, Untergrenze je Farbstufe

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
const unpack = l => { const o = []; let x = 0, y = 0; for(let i = 0; i < l.length; i += 2){ x += l[i]; y += l[i + 1]; o.push(project(y / 1000, x / 1000)); } return o; };
let shapes = null;

/* ---------- Laden ---------- */
const mem = {}, run = {};                                // je Datensatz nur der letzte Stand, im Arbeitsspeicher
function once(kind, key, job){                           // gleichzeitige Aufrufe teilen sich einen Abruf
  if(mem[kind] && mem[kind].key === key) return Promise.resolve(mem[kind].d);
  if(run[kind] && run[kind].key === key) return run[kind].p;
  const p = job().then(d => { mem[kind] = { key, d }; return d; }).finally(() => { if(run[kind] && run[kind].p === p) delete run[kind]; });
  run[kind] = { key, p }; return p;
}
async function grid(set, params, la, lo, a, extra){
  const c = (v, x, y) => Math.min(y, Math.max(x, v)).toFixed(2), dLa = 0.46, dLo = 0.46 / Math.cos(rad(la));
  const box = [c(la - dLa, a.la1, a.la2), c(lo - dLo, a.lo1, a.lo2), c(la + dLa, a.la1, a.la2), c(lo + dLo, a.lo1, a.lo2)];
  const h = new File(await getData(GRID + set + '?parameters=' + params + '&bbox=' + box.join(',') + (extra || '') + '&output_format=netcdf', 'arrayBuffer'), set);
  const tv = h.get('time'), unit = /(minutes|hours|seconds) since (\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/.exec(tv.attrs.units);
  if(!unit) throw new Error('Zeitangabe unbekannt');
  const t0 = Date.parse(unit[2] + 'T' + unit[3] + ':00Z'), ms = { minutes: 60000, hours: HOUR, seconds: 1000 }[unit[1]];
  return { h, t: Array.from(tv.value, v => t0 + Number(v) * ms) };
}
/** Liefert alle Zeitschritte der Karte: erst Viertelstunden aus dem Radar, dann Stunden aus der Vorhersage. */
export async function loadRadar(p, noNow){
  const la = Number(p.lat.toFixed(2)), lo = Number(p.lon.toFixed(2)), at = la + ',' + lo, hour0 = Math.floor(Date.now() / HOUR) * HOUR;
  const [cx, cy] = project(la, lo), cell = (r, c) => [cx - NN / 2 + 0.5 + c, cy + NN / 2 - 0.5 - r];           // Zeile 0 ist Norden
  const jobs = [
    noNow ? Promise.resolve(null) : once('now', at + ',' + slot(), async () => {
      const { h, t } = await grid('nowcast-v1-15min-1km', 'rr', la, lo, NOW), v = h.get('rr'), [, ny, nx] = v.shape, x = h.get('x').value, y = h.get('y').value, dy = (y[ny - 1] - y[0]) / (ny - 1);
      return { t, k: 0.04, v: v.value, size: nx * ny, i: index((X, Y) => { const c = Math.round(X - x[0] / 1000), r = Math.round((Y * 1000 - y[0]) / dy); return c < 0 || r < 0 || c >= nx || r >= ny ? -1 : r * nx + c; }, cell) };   // 0,01 mm je 15 Minuten → mm pro Stunde
    }),
    once('ens', at + ',' + Math.floor(Date.now() / (2 * HOUR)), async () => {
      const iso = t => new Date(t).toISOString().slice(0, 13) + ':00';
      const { h, t } = await grid('ensemble-v2-1h-1km', 'tp_p50,tp_p90', la, lo, FC, '&start=' + iso(hour0 + HOUR) + '&end=' + iso(hour0 + 14 * HOUR)), v = h.get('tp_p50'), [, ny, nx] = v.shape;
      const La = h.get('lat').value, Lo = h.get('lon').value, dA = (La[ny - 1] - La[0]) / (ny - 1), dO = (Lo[nx - 1] - Lo[0]) / (nx - 1);
      const scale = Number([].concat(v.attrs.scale_factor || 0.001)[0]) || 0.001;
      return { t, k: scale, v: v.value, v90: h.get('tp_p90').value, size: nx * ny, i: index((X, Y) => { const [a, o] = unproject(X, Y), r = Math.round((a - La[0]) / dA), c = Math.round((o - Lo[0]) / dO); return c < 0 || r < 0 || c >= nx || r >= ny ? -1 : r * nx + c; }, cell) };
    })];
  const [now, ens] = (await Promise.allSettled(jobs)).map(x => x.status === 'fulfilled' ? x.value : null);
  if(!now && !ens) throw new Error('keine Daten');
  return compose(now, ens, [cx, cy]);
}
function index(f, cell){ const o = new Int32Array(NN * NN); for(let r = 0; r < NN; r++) for(let c = 0; c < NN; c++){ const [x, y] = cell(r, c); o[r * NN + c] = f(x, y); } return o; }

/** kind je Punkt: 0 trocken, 1 möglich, 2 wahrscheinlich, 255 keine Daten. mm = Regen pro Stunde. */
function compose(now, ens, center){
  const frames = [], start = Date.now() - 5 * 60000;
  const add = (t, live, step, e) => {
    const mm = new Float32Array(NN * NN), kind = new Uint8Array(NN * NN); let wet = false, any = false;
    for(let j = 0; j < mm.length; j++){
      const a = live ? now.i[j] : -1, raw = a < 0 ? -999 : now.v[step * now.size + a];
      const b = e < 0 ? -1 : ens.i[j], p50 = b < 0 ? -1 : ens.v[e * ens.size + b] * ens.k, p90 = b < 0 ? -1 : ens.v90[e * ens.size + b] * ens.k;
      if(raw > -900 && raw * now.k >= DRY){ mm[j] = raw * now.k; kind[j] = 2; }
      else if(raw > -900 && (t < Date.now() + HOUR || p90 < DRY)) kind[j] = 0;                                 // die nächste Stunde zeigt nur das Radar
      else if(p90 < 0 && raw <= -900){ kind[j] = 255; continue; }
      else if(raw <= -900 && p50 >= DRY){ mm[j] = p50; kind[j] = 2; }
      else if(p90 >= DRY){ mm[j] = p90; kind[j] = 1; }
      any = true; if(kind[j]) wet = true;
    }
    if(any) frames.push({ t, live, mm, kind, wet });
  };
  const eOf = t => ens ? ens.t.indexOf(Math.ceil(t / HOUR) * HOUR) : -1;
  if(now) now.t.forEach((t, s) => { if(t > start) add(t, true, s, eOf(t)); });
  const last = frames.length ? frames[frames.length - 1].t : Date.now();
  if(ens) ens.t.forEach((t, e) => { if(t > last && t <= Math.ceil(Date.now() / HOUR) * HOUR + 11 * HOUR) add(t, false, 0, e); });
  if(!frames.length) throw new Error('keine Zeitschritte');
  return { frames, center };
}

/* ---------- Zeichnen ---------- */
const css = (el, k) => getComputedStyle(el).getPropertyValue(k).trim();
const rgb = c => { const m = /^#(..)(..)(..)$/.exec(c); return m ? m.slice(1).map(x => parseInt(x, 16)) : [47, 93, 138]; };
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; };

/** Zeichnet einen Zeitschritt. Nur auf Anforderung, keine laufende Animation. */
export function drawRadar(cv, d, i, place, places){
  const W = cv.clientWidth || 320, dpr = Math.min(2, window.devicePixelRatio || 1), k = W / VIEW, px = Math.round(W * dpr), f = d.frames[i];
  if(cv.width !== px) cv.width = cv.height = px;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const col = n => css(cv, n), X = x => (x - d.center[0]) * k + W / 2, Y = y => W / 2 - (y - d.center[1]) * k;
  g.fillStyle = col('--bg'); g.fillRect(0, 0, W, W);
  shapes = shapes || { b: BORDERS.map(unpack), l: LAKES.map(unpack) };
  const path = (pts, close) => { g.beginPath(); pts.forEach((p, j) => j ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); if(close) g.closePath(); };
  g.fillStyle = col('--lake'); shapes.l.forEach(p => { path(p, true); g.fill(); });
  // Drei Bilder (1 Punkt = 1 km), weich vergrößert: wahrscheinlich, möglich, keine Daten
  const cls = [1, 2, 3, 4, 5].map(n => rgb(col('--rain' + n))), none = rgb(col('--line'));
  const layer = (want, paint) => {
    const im = new ImageData(NN, NN); let used = false;
    for(let j = 0; j < f.kind.length; j++) if(f.kind[j] === want){ const q = paint(j); im.data.set([q[0], q[1], q[2], want === 255 ? 255 : 225], j * 4); used = true; }
    if(!used) return null;
    const s = sheet(NN); s.getContext('2d').putImageData(im, 0, 0);
    const o = sheet(px), x = o.getContext('2d'); x.imageSmoothingEnabled = true; const e = px / VIEW; x.drawImage(s, -e, -e, NN * e, NN * e); return o;
  };
  const shade = j => { let s = 0; while(s < 4 && f.mm[j] >= STEPS[s + 1]) s++; return cls[s]; };
  const put = o => { if(o) g.drawImage(o, 0, 0, W, W); };
  put(layer(255, () => none));
  const maybe = layer(1, shade);
  if(maybe){                                            // schräge Streifen ausschneiden
    const x = maybe.getContext('2d'), st = 7 * dpr; x.globalCompositeOperation = 'destination-out'; x.lineWidth = st * 0.5; x.beginPath();
    for(let a = -px; a < px; a += st){ x.moveTo(a, px); x.lineTo(a + px, 0); } x.stroke(); put(maybe);
  }
  put(layer(2, shade));
  g.strokeStyle = col('--muted'); g.lineWidth = 1.2; g.lineJoin = 'round'; shapes.b.forEach(p => { path(p); g.stroke(); });
  // Orte: der gewählte zuerst, weitere nur mit genug Abstand
  g.font = '700 12px "Atkinson Hyperlegible",sans-serif'; g.textBaseline = 'middle';
  const used = [], ink = col('--ink'), halo = col('--surface');
  const mark = (p, main) => {
    const q = main ? d.center : project(p.lat, p.lon), x = X(q[0]), y = Y(q[1]), tw = g.measureText(p.name).width;
    if(x < 6 || y < 12 || x > W - 6 || y > W - 12) return;
    const left = x + tw + 12 > W, b = [left ? x - tw - 10 : x - 6, y - 12, left ? x + 6 : x + tw + 10, y + 12];
    if(b[0] < 0 || (!main && used.some(u => b[0] < u[2] + 6 && b[2] > u[0] - 6 && b[1] < u[3] + 10 && b[3] > u[1] - 10))) return;
    used.push(b); g.beginPath(); g.arc(x, y, main ? 5 : 2.5, 0, 7); g.fillStyle = ink; g.fill();
    if(main){ g.lineWidth = 2; g.strokeStyle = halo; g.stroke(); }
    g.lineWidth = 3; g.strokeStyle = halo; g.textAlign = left ? 'right' : 'left'; const tx = left ? x - 8 : x + 8;
    g.strokeText(p.name, tx, y); g.fillText(p.name, tx, y);
  };
  mark(place, true); places.forEach(p => { if(p.id !== place.id && p.id !== 'gps' && used.length < 9) mark(p, false); });
  const s = 20 * k; g.fillStyle = ink; g.fillRect(10, W - 12, s, 2); g.textAlign = 'left'; g.lineWidth = 3; g.strokeStyle = halo; g.strokeText('20 km', 10, W - 22); g.fillText('20 km', 10, W - 22);
}
