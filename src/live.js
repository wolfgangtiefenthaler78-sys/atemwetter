/* Atemwetter – Luftwerte direkt von GeoSphere Austria (CC BY 4.0) für einen beliebigen Punkt.
   Genutzt für „Meinen Standort verwenden“ und als Ersatz, wenn die Datenbank nicht erreichbar ist.
   Luft: chem-v2-1h-3km, außerhalb chem-v2-1h-9km (Europa); Wetter: nwp-v2-1h-1km (bis ca. 51,5° N). */
import { HUB, getData } from './geo.js';
import { CHEM, NWP, daysFrom, weatherHours, morningAir, todayAt, local } from './air.js';

const BASE = HUB + 'timeseries/forecast/', H3 = 3 * 3600000, PATIENCE = 6000;
const pack = d => ({ ref: Date.parse(d.reference_time), t: d.timestamps, P: d.features[0].properties.parameters });

/** Tageswerte für einen Punkt. Orte aus der Liste mit ihrer genauen Lage: So stimmen die Werte mit der Datenbank überein.
    Der Standort eines Nutzers kommt schon gerundet hier an (loadGps in src/data.js). */
export async function fetchDays(lat, lon){
  const ll = '&lat_lon=' + lat + ',' + lon + '&output_format=geojson', start = '&start=' + todayAt(0);
  const get = async (set, params, extra) => pack(await getData(BASE + set + '?parameters=' + params + ll + extra, 'json', 20000));
  // Luft: 3-km-Modell, außerhalb davon (z. B. Norddeutschland) das europaweite 9-km-Modell
  const chemJob = get('chem-v2-1h-3km', CHEM, start).catch(() => get('chem-v2-1h-9km', CHEM, start));
  // Wetter für den Luftaustausch: fehlt es, bleibt nur diese eine Angabe leer. Länger als 6 s wartet niemand darauf (bei Störungen wären es 20 s)
  let timer; const metJob = Promise.race([morning(get, start).catch(() => ({})), new Promise(ok => { timer = setTimeout(ok, PATIENCE, {}); })]).finally(() => clearTimeout(timer));
  const [chem, met] = await Promise.all([chemJob, metJob]);
  return daysFrom(chem, met).map(d => Object.assign(d, { pollen: null, pollen_hourly: {} }));
}

async function morning(get, start){
  const nwp = await get('nwp-v2-1h-1km', NWP, start), met = weatherHours(nwp), today = local(new Date().toISOString()).date;
  if(morningAir(met[today])) return met;
  // Ab Mittag beginnt der neueste Rechenlauf erst nach dem Morgen. Die Stunden von 6 bis 10 Uhr stehen in einem früheren Lauf (alle 3 Stunden, höchstens 5 zurück).
  const back = Math.ceil((nwp.ref - Date.parse(todayAt(6) + 'Z')) / H3);
  if(back < 1) return met;
  try { weatherHours(await get('nwp-v2-1h-1km', NWP, '&start=' + todayAt(6) + '&end=' + todayAt(10) + '&forecast_offset=' + Math.min(5, back)), met); } catch(e){}
  return met;
}

export function distKm(a, b, c, d){ const R = 6371, t = x => x * Math.PI / 180; const h = Math.sin(t(c - a) / 2) ** 2 + Math.cos(t(a)) * Math.cos(t(c)) * Math.sin(t(d - b) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
