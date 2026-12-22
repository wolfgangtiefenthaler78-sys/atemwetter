/* Atemwetter – Regenkarte: Regen der nächsten 3 Stunden rund um den Ort (GeoSphere Austria, „nowcast-v1-15min-1km“, CC BY 4.0).
   Wird erst geladen, wenn man die Karte sieht: ein Abruf von rund 60 bis 90 KB enthält alle Zeitschritte.
   Kein Kartendienst nötig: Grenzen und Seen liegen in src/map.js. */
import { File } from 'jsfive';
import { BORDERS, LAKES } from './map.js';
import { getData, slot } from './weather.js';

const URL_ = 'https://dataset.api.hub.geosphere.at/v1/grid/forecast/nowcast-v1-15min-1km';
const VIEW = 96;                                        // Kartenbreite in km
const AREA = { la1: 45.5, la2: 49.47, lo1: 8.1, lo2: 17.74 };
export const STEPS = [0.1, 0.5, 2, 5, 15];              // mm pro Stunde, Untergrenze je Farbstufe

/* Österreichische Lambert-Projektion (EPSG:31287), Ergebnis in Kilometern – das Gitter der Daten ist darin rechtwinklig. */
const E = Math.sqrt(2 / 299.1528128 - 1 / 299.1528128 ** 2), rad = d => d * Math.PI / 180;
const M = f => Math.cos(f) / Math.sqrt(1 - (E * Math.sin(f)) ** 2), T = f => Math.tan(Math.PI / 4 - f / 2) / ((1 - E * Math.sin(f)) / (1 + E * Math.sin(f))) ** (E / 2);
const N = Math.log(M(rad(49)) / M(rad(46))) / Math.log(T(rad(49)) / T(rad(46))), F = M(rad(49)) / (N * T(rad(49)) ** N), A = 6377.397155, R0 = A * F * T(rad(47.5)) ** N;
export function project(lat, lon){
  const r = A * F * T(rad(lat)) ** N, w = N * rad(lon - 40 / 3);
  return [400 + r * Math.sin(w), 400 + R0 - r * Math.cos(w)];
}
const unpack = l => { const o = []; let x = 0, y = 0; for(let i = 0; i < l.length; i += 2){ x += l[i]; y += l[i + 1]; o.push(project(y / 1000, x / 1000)); } return o; };
let shapes = null;

let run = null, mem = null;                                          // nur die zuletzt gezeigte Karte im Arbeitsspeicher
/** Lädt alle Zeitschritte für das Gebiet um den Ort. Innerhalb derselben Viertelstunde kein zweiter Abruf. */
export function loadRadar(p){
  const la = Number(p.lat.toFixed(2)), lo = Number(p.lon.toFixed(2)), key = la + ',' + lo + ',' + slot();
  if(mem && mem.key === key) return Promise.resolve(mem);
  if(run && run.key === key) return run.job;            // läuft schon: kein zweiter Abruf
  const job = fetchRadar(key, la, lo).finally(() => { if(run && run.job === job) run = null; });
  run = { key, job };
  return job;
}
async function fetchRadar(key, la, lo){
  const c = (v, a, b) => Math.min(b, Math.max(a, v)).toFixed(2), dLa = 0.45, dLo = 0.45 / Math.cos(rad(la));
  const box = [c(la - dLa, AREA.la1, AREA.la2), c(lo - dLo, AREA.lo1, AREA.lo2), c(la + dLa, AREA.la1, AREA.la2), c(lo + dLo, AREA.lo1, AREA.lo2)];
  const h = new File(await getData(URL_ + '?parameters=rr&bbox=' + box.join(',') + '&output_format=netcdf', 'arrayBuffer'), 'rr');
  const rr = h.get('rr'), [n, ny, nx] = rr.shape, x = h.get('x').value, y = h.get('y').value, tv = h.get('time');
  const unit = /(minutes|hours|seconds) since (\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/.exec(tv.attrs.units);
  if(!unit) throw new Error('Zeitangabe unbekannt');
  const t0 = Date.parse(unit[2] + 'T' + unit[3] + ':00Z'), ms = { minutes: 60000, hours: 3600000, seconds: 1000 }[unit[1]];
  const all = Array.from(tv.value, v => t0 + Number(v) * ms), from = Math.min(n - 1, Math.max(0, all.findIndex(t => t > Date.now() - 300000)));
  mem = { key, nx, ny, x0: x[0] / 1000, y0: y[0] / 1000, up: y[ny - 1] > y[0], times: all.slice(from), rr: rr.value.slice(from * nx * ny), center: project(la, lo) };
  return mem;
}
/** Regnet es irgendwo im Kartenausschnitt? */
export const anyRain = d => { for(let i = 0; i < d.rr.length; i++) if(d.rr[i] * 0.04 >= STEPS[0]) return true; return false; };

const css = (el, k) => getComputedStyle(el).getPropertyValue(k).trim();
const rgb = c => { const m = /^#(..)(..)(..)$/.exec(c); return m ? m.slice(1).map(x => parseInt(x, 16)) : [47, 93, 138]; };

/** Zeichnet einen Zeitschritt. Nur auf Anforderung, keine laufende Animation. */
export function drawRadar(cv, d, i, place, places){
  const W = cv.clientWidth || 320, dpr = Math.min(2, window.devicePixelRatio || 1), k = W / VIEW;
  if(cv.width !== Math.round(W * dpr)){ cv.width = cv.height = Math.round(W * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const col = n => css(cv, n), X = x => (x - d.center[0]) * k + W / 2, Y = y => W / 2 - (y - d.center[1]) * k;
  g.fillStyle = col('--line'); g.fillRect(0, 0, W, W);                                                         // grau: keine Daten
  const x1 = X(d.x0 - 0.5), y1 = Y(d.y0 - 0.5 + (d.up ? d.ny : 1)), w = d.nx * k, h = d.ny * k;
  g.fillStyle = col('--bg'); g.fillRect(x1, y1, w, h);
  shapes = shapes || { b: BORDERS.map(unpack), l: LAKES.map(unpack) };
  const path = (pts, close) => { g.beginPath(); pts.forEach((p, j) => j ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))); if(close) g.closePath(); };
  g.fillStyle = col('--lake'); shapes.l.forEach(p => { path(p, true); g.fill(); });
  // Regen als kleines Bild (1 Punkt = 1 km), weich vergrößert
  const cls = [1, 2, 3, 4, 5].map(n => rgb(col('--rain' + n))), im = new ImageData(d.nx, d.ny), off = i * d.nx * d.ny;
  for(let r = 0; r < d.ny; r++) for(let c = 0; c < d.nx; c++){
    const mm = d.rr[off + r * d.nx + c] * 0.04, o = ((d.up ? d.ny - 1 - r : r) * d.nx + c) * 4;                 // Rohwert in 0,01 mm je 15 Minuten → mm pro Stunde
    let s = -1; while(s < 4 && mm >= STEPS[s + 1]) s++;
    const q = cls[Math.max(0, s)]; im.data[o] = q[0]; im.data[o + 1] = q[1]; im.data[o + 2] = q[2]; im.data[o + 3] = s < 0 ? 0 : 215;
  }
  const t = document.createElement('canvas'); t.width = d.nx; t.height = d.ny; t.getContext('2d').putImageData(im, 0, 0);
  g.imageSmoothingEnabled = true; g.drawImage(t, x1, y1, w, h);
  g.strokeStyle = col('--muted'); g.lineWidth = 1.2; g.lineJoin = 'round'; shapes.b.forEach(p => { path(p); g.stroke(); });
  // Orte: der gewählte zuerst, weitere nur mit genug Abstand
  g.font = '700 12px "Atkinson Hyperlegible",sans-serif'; g.textBaseline = 'middle';
  const used = [], ink = col('--ink'), halo = col('--surface');
  const mark = (p, main) => {
    const q = main ? d.center : project(p.lat, p.lon), px = X(q[0]), py = Y(q[1]), tw = g.measureText(p.name).width;
    if(px < 6 || py < 12 || px > W - 6 || py > W - 12) return;
    const left = px + tw + 12 > W, b = [left ? px - tw - 10 : px - 6, py - 12, left ? px + 6 : px + tw + 10, py + 12];
    if(b[0] < 0 || (!main && used.some(u => b[0] < u[2] + 6 && b[2] > u[0] - 6 && b[1] < u[3] + 10 && b[3] > u[1] - 10))) return;
    used.push(b); g.beginPath(); g.arc(px, py, main ? 5 : 2.5, 0, 7); g.fillStyle = ink; g.fill();
    if(main){ g.lineWidth = 2; g.strokeStyle = halo; g.stroke(); }
    g.lineWidth = 3; g.strokeStyle = halo; g.textAlign = left ? 'right' : 'left'; const tx = left ? px - 8 : px + 8;
    g.strokeText(p.name, tx, py); g.fillText(p.name, tx, py);
  };
  mark(place, true); places.forEach(p => { if(p.id !== place.id && p.id !== 'gps' && used.length < 9) mark(p, false); });
  // Maßstab 20 km
  const s = 20 * k; g.fillStyle = ink; g.fillRect(10, W - 12, s, 2); g.textAlign = 'left'; g.lineWidth = 3; g.strokeStyle = halo; g.strokeText('20 km', 10, W - 22); g.fillText('20 km', 10, W - 22);
}
