/* Atemwetter – liest die Punktvorhersage „MOSMIX_L“ des Deutschen Wetterdienstes und rechnet sie auf unsere Orte um.
   Je Vorhersagepunkt eine gepackte Datei (rund 19 KB) mit gut 10 Tagen in Stundenschritten, neu alle 6 Stunden.
   Läuft in der Edge Function „weather-days“ und in den Tests (Deno und Node). */
import { local, morningAir } from './air.js';
import { STATIONS } from './stations.js';

const rad = d => d * Math.PI / 180;
/** „Aufwand“ bis zum Vorhersagepunkt: Kilometer, dazu 1 km je 20 m Höhenunterschied. */
export const cost = (p, s) => Math.hypot((s[1] - p.lat) * 111.2, (s[2] - p.lon) * 111.2 * Math.cos(rad(p.lat))) + (p.elev == null ? 0 : Math.abs(s[3] - p.elev) / 20);
/* Dornbirn hat keinen eigenen Punkt. Verglichen mit einem Jahr Messwerten passt 60 % Bregenz und 40 % Feldkirch am besten:
   Höchstwerte im Schnitt 0,5° daneben, Tiefstwerte 0,8° (nur Bregenz: 0,6° und 1,0°; am See kühlt es nachts weniger ab). */
const FIXED = { dornbirn: { 11101: 0.6, 11105: 0.4 } };

/** Die besten Punkte für einen Ort, mit Gewicht: [[Nummer, Gewicht, Seehöhe], …] */
export function pick(p, list = STATIONS){
  const f = FIXED[p.id]; if(f) return Object.keys(f).map(id => [id, f[id], list.find(s => s[0] === id)[3]]);
  const near = list.map(s => [s[0], 1 / Math.max(1, cost(p, s)) ** 2, s[3]]).sort((a, b) => b[1] - a[1]).slice(0, 3), sum = a => a.reduce((x, s) => x + s[1], 0);
  const keep = near.filter(s => s[1] / sum(near) >= 0.15), all = sum(keep); return keep.map(s => [s[0], s[1] / all, s[2]]);
}

/** Packt die KMZ-Datei aus (eine ZIP-Datei mit genau einem Eintrag). */
async function unzip(buf){
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength); let e = b.length - 22;
  while(e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if(e < 0) throw new Error('keine ZIP-Datei');
  const c = v.getUint32(e + 16, true), at = v.getUint32(c + 42, true), start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
  const data = b.subarray(start, start + v.getUint32(c + 20, true));
  if(v.getUint16(c + 10, true) === 0) return new TextDecoder('latin1').decode(data);
  return new TextDecoder('latin1').decode(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}
/** Werte eines Vorhersagepunkts: { at: Rechenlauf, t0: erste Stunde (ms), n: Anzahl, TTT: […], RR1c: […], … }; fehlende Werte sind null. */
export async function read(buf){
  const s = await unzip(buf), T = [...s.matchAll(/<dwd:TimeStep>(.*?)</g)].map(m => Date.parse(m[1])), at = s.match(/<dwd:IssueTime>(.*?)</), o = { at: at ? Date.parse(at[1]) : 0, t0: T[0], n: T.length };
  for(const k of ['TTT', 'Td', 'RR1c', 'RRS1c', 'R101', 'R602', 'Neff', 'FF', 'FX1', 'Rad1h', 'ww']){
    const m = s.match(new RegExp('elementName="' + k + '">\\s*<dwd:value>([^<]*)<')); o[k] = m ? m[1].trim().split(/\s+/).map(x => x === '-' ? null : +x) : [];
  }
  if(!(o.n > 24) || T[1] - T[0] !== 3600e3 || o.TTT.length !== o.n) throw new Error('unerwarteter Aufbau');
  return o;
}

/** Luftaustausch am Morgen (6 bis 10 Uhr) je Tag: {Datum: Angaben wie in air_days.inversion}. Ersatz, wenn das Wettermodell von GeoSphere ausfällt.
    Verglichen am 29. und 30.12.2026 an 119 Orten: in 58 von 100 Fällen gleiche Stufe, in 97 höchstens eine daneben. */
export function morning(p, parts){                        // parts wie bei blend()
  const t0 = Math.max(...parts.map(x => x[0].t0)), end = Math.min(...parts.map(x => x[0].t0 + x[0].n * 3600e3)), met = {}, out = {};
  const es = k => Math.exp(17.625 * (k - 273.15) / (k - 30.11));                                                     // Sättigungsdampfdruck: aus Taupunkt und Temperatur folgt die Luftfeuchte
  for(let t = t0; t < end; t += 3600e3){
    const l = local(t); if(l.hour < 6 || l.hour > 10) continue;
    const mix = f => { let s = 0, g = 0; for(const [d, w, h] of parts){ const v = f(d, (t - d.t0) / 3600e3, h); if(v != null){ s += w * v; g += w; } } return g ? s / g : null; };
    (met[l.date] = met[l.date] || {})[l.hour] = { wind: mix((d, i) => d.FF[i]), gust: mix((d, i) => d.FX1[i]), rain: mix((d, i) => d.RR1c[i]),
      rh: mix((d, i) => d.Td[i] == null || d.TTT[i] == null ? null : Math.min(100, 100 * es(d.Td[i]) / es(d.TTT[i]))),
      t2m: mix((d, i, h) => d.TTT[i] == null ? null : d.TTT[i] - 273.15 - (p.elev == null ? 0 : (p.elev - h) * 0.006)) };
  }
  for(const date in met){ const a = morningAir(met[date]); if(a) out[date] = { ...a, t2m: a.t2m == null ? null : Math.round(a.t2m * 10) / 10, src: 'dwd' }; }
  return out;
}

/** Mischt die Punkte und macht daraus die Reihe für die App, je Stunde i (ab t0 + i Stunden):
    temp °C am Anfang der Stunde, mm Regen, p Wahrscheinlichkeit als Klasse (0 trocken, 10 möglich, 50 erwartet, 90 fast sicher),
    type (0 Regen, 1 Schneeregen, 2 Schnee, 3 Eisregen), tcc Bewölkung %, wind und gust m/s, rad Sonnenstrahlung W/m² (DWD: kJ/m² je Stunde). */
export function blend(p, parts){                          // parts: [[Werte aus read(), Gewicht, Seehöhe des Punkts], …]
  const t0 = Math.max(...parts.map(x => x[0].t0)), end = Math.min(...parts.map(x => x[0].t0 + x[0].n * 3600e3)), n = (end - t0) / 3600e3;
  const mix = (k, i, f = x => x) => { let s = 0, g = 0; for(const [d, w, h] of parts){ const v = d[k][i + (t0 - d.t0) / 3600e3]; if(v != null){ s += w * f(v, h); g += w; } } return g ? s / g : null; };
  const r = (x, d = 1) => x == null ? null : Math.round(x * d) / d;
  const out = { at: Math.min(...parts.map(x => x[0].at)), t0, temp: [], mm: [], p: [], type: [], tcc: [], wind: [], gust: [], rad: [] };
  for(let i = 0; i < n - 1; i++){
    const j = i + 1, temp = mix('TTT', i, (x, h) => x - 273.15 - (p.elev == null ? 0 : (p.elev - h) * 0.006));                                  // 0,6° je 100 m Höhe
    const mm = mix('RR1c', j) || 0, one = mix('R101', j) || 0, six = mix('R602', j + (6 - new Date(t0 + j * 3600e3).getUTCHours() % 6) % 6) ?? one, wet = mm >= 0.1;
    const cls = wet && (six >= 50 || one >= 50) ? (one >= 90 ? 90 : 50) : (wet && six >= 10) || (six >= 30 && one >= 25) ? 10 : 0;
    const snow = mm > 0 ? (mix('RRS1c', j) || 0) / mm : 0, ice = parts.some(([d, w]) => w >= 0.4 && [56, 57, 66, 67].includes(d.ww[j + (t0 - d.t0) / 3600e3]));
    out.temp.push(r(temp, 10)); out.mm.push(cls ? Math.max(0.1, r(mm, 10)) : 0); out.p.push(cls);
    out.type.push(ice ? 3 : temp <= 0 || snow > 0.7 ? 2 : snow > 0.2 ? 1 : 0);
    out.tcc.push(r((mix('Neff', i) + mix('Neff', j)) / 2)); out.wind.push(r(mix('FF', i), 10)); out.gust.push(r(mix('FX1', j), 10)); out.rad.push(r(mix('Rad1h', j, x => x / 3.6)));
  }
  return out;
}
