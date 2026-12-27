// Kopie von src/air.js – nicht hier bearbeiten, sondern dort (scripts/sync_shared.mjs kopiert sie).
/* Atemwetter – Luftwerte aus den Rohdaten von GeoSphere Austria berechnen. Reine Rechnung: kein Abruf, kein Bildschirmzugriff.
   Gemeinsam für die App (src/live.js) und die Edge Function „daily-air“ (Kopie, siehe scripts/sync_shared.mjs).
   scripts/fetch_air.py rechnet gleich; tests/air.test.mjs vergleicht beide mit denselben Rohdaten.
   Grundregel: Fehlt ein Wert, bleibt er leer (null). Eine Lücke darf nie als „0“ oder „gut“ erscheinen. */
const TZ = 'Europe/Vienna';
// EEA-Bänder (Revision 2024, Stundenwerte), Obergrenzen je Kategorie in µg/m³
export const BANDS = { pm25: [5, 15, 50, 90, 140, 800], pm10: [15, 45, 120, 195, 270, 1200], no2: [10, 25, 60, 100, 150, 1000], o3: [60, 100, 120, 160, 180, 800] };
export const CHEM = 'pm25surf,pm10surf,no2surf,o3surf', NWP = '2t,2r,10u,10v,10fg,tp';

// Datum, Stunde und Uhrzeit in Wiener Zeit. Ein Formatierer für alles, jeder Zeitpunkt nur einmal (spart Rechenzeit am Handy und am Server).
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const SEEN = new Map();
export function local(ts){
  let v = SEEN.get(ts);
  if(!v){
    const p = {}; for(const x of FMT.formatToParts(new Date(ts))) p[x.type] = x.value;
    v = { date: p.year + '-' + p.month + '-' + p.day, hour: Number(p.hour) % 24, time: p.hour + ':' + p.minute };
    if(SEEN.size > 800) SEEN.clear();
    SEEN.set(ts, v);
  }
  return v;
}
/** Eine volle Stunde von heute (Wiener Zeit) als UTC-Zeitpunkt „JJJJ-MM-TTThh:mm“. */
export function todayAt(hour, now = new Date()){
  const d = local(now.toISOString()).date;
  for(let h = hour - 3; h <= hour + 1; h++){
    const c = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), h)), l = local(c.toISOString());
    if(l.date === d && l.hour === hour) return c.toISOString().slice(0, 16);
  }
  return d + 'T' + String(hour).padStart(2, '0') + ':00';
}

/** Schadstoffmenge → Indexwert (je Stufe 20 Punkte, dazwischen gleichmäßig). */
export function subIndex(k, c){
  if(c == null) return null;
  let lo = 0; const b = BANDS[k];
  for(let i = 0; i < b.length; i++){ const hi = b[i]; if(c <= hi || i === b.length - 1) return Math.round(i * 20 + 20 * Math.min(1, (c - lo) / (hi - lo))); lo = hi; }
}
const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
const r1 = x => x == null ? null : Math.round(x * 10) / 10;
const known = xs => xs.filter(x => x != null);

/** Stunden des Wettermodells nach Tag ordnen: {Datum: {Stunde: {wind, rh, t2m, gust, rain}}}. Böen und Regen gelten für die Stunde davor und können fehlen. */
export function weatherHours(nwp, into = {}){
  if(!nwp) return into;
  const N = nwp.P, u = N['10u'].data, v = N['10v'].data, rh = N['2r'].data, t2 = N['2t'].data, fg = (N['10fg'] || {}).data || [], tp = (N.tp || {}).data || [];
  nwp.t.forEach((ts, i) => { const t = local(ts), day = into[t.date] = into[t.date] || {};
    if(!day[t.hour]) day[t.hour] = { wind: u[i] == null || v[i] == null ? null : Math.hypot(u[i], v[i]), rh: rh[i], t2m: t2[i], gust: fg[i] ?? null, rain: tp[i] ?? null }; });
  return into;
}
/**
 * Wie gut wird die Luft ausgetauscht? „stark“ = kaum, „leicht“ = wenig, „keine“ = gut (Namen wie in der Datenbank).
 * Am sichersten zeigt es der Temperaturunterschied zwischen Hang und Tal (grad, in Grad je 100 Höhenmeter): Ist es oben wärmer, bleibt die Luft im Tal liegen.
 * Ohne ihn zählen Wind und Feuchte. Das allein irrt öfter: An 73 Morgen im Rheintal (Okt. bis Dez. 2026) war die Luft in Dornbirn in jedem dritten Fall von „kaum“ gut gemischt.
 * Kräftiger Wind, Böen und (ohne Hangwert) Regen mischen die Luft. Wind und Böen in m/s, Regen in mm pro Stunde.
 */
export function exchange({ wind, gust, rh, rain, grad }){
  if(wind >= 3 || gust >= 8) return 'keine';
  const slope = grad != null, windy = gust >= 5;
  let n = slope ? (grad >= 0 ? 2 : grad > -0.4 ? 1 : 0) : wind < 1.5 && rh >= 88 ? 2 : wind < 2.5 ? 1 : 0;
  if(n && (windy || (slope ? wind >= 1.8 : rain >= 0.1))) n--;
  return ['keine', 'leicht', 'stark'][n];
}
/** Luftaustausch am Morgen (6 bis 10 Uhr) aus der Vorhersage. Braucht mindestens 4 der 5 Stunden, sonst keine Angabe. */
export function morningAir(day){
  const m = [6, 7, 8, 9, 10].map(h => (day || {})[h]).filter(x => x && x.wind != null && x.rh != null);
  if(m.length < 4) return null;
  const wind = mean(m.map(x => x.wind)), rh = mean(m.map(x => x.rh)), gusts = known(m.map(x => x.gust)), gust = gusts.length ? Math.max(...gusts) : null, rain = mean(known(m.map(x => x.rain)));
  return { level: exchange({ wind, gust, rh, rain }), wind: r1(wind), gust: r1(gust), rh: Math.round(rh), t2m: (day[7] || m[0]).t2m };
}

/**
 * Tageswerte (höchstens 3 Tage) aus den Rohdaten eines Ortes.
 * @param chem  {t: Zeitpunkte, P: Schadstoffe} aus chem-v2
 * @param met   Wetterstunden aus weatherHours()
 */
export function daysFrom(chem, met = {}){
  const P = chem.P, hours = {};
  chem.t.forEach((ts, i) => { const t = local(ts); (hours[t.date] = hours[t.date] || {})[t.hour] = { pm25: P.pm25surf.data[i], pm10: P.pm10surf.data[i], no2: P.no2surf.data[i], o3: P.o3surf.data[i] }; });
  return Object.keys(hours).sort().slice(0, 3).map(date => {
    const hh = hours[date], vals = Object.values(hh), avg = k => r1(mean(known(vals.map(h => h[k]))));
    const aqi = Array.from({ length: 24 }, (_, h) => { const s = hh[h] ? known(Object.keys(BANDS).map(k => subIndex(k, hh[h][k]))) : []; return s.length ? Math.max(...s) : null; });
    const all = known(aqi), o3 = known(vals.map(h => h.o3));
    return { date, aqi_max: all.length ? Math.max(...all) : null, pm25: avg('pm25'), pm10: avg('pm10'), no2: avg('no2'), o3_max: o3.length ? r1(Math.max(...o3)) : null,
      inversion: morningAir(met[date]), aqi_hourly: aqi };
  });
}
