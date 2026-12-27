// Atemwetter – Wassertemperaturen in der Nähe eines Ortes. Reine Rechnung, ohne Abruf (den macht index.ts), damit sie sich prüfen lässt.
// Gemessen: Flüsse und Kanäle der Schweiz und Liechtensteins, Bundesamt für Umwelt BAFU (Linked Data des Bundes, lindas.admin.ch), alle 10 Minuten.
// Berechnet: Bodensee, Wasserforschungsinstitut Eawag, Modell Simstrat (alplakes.eawag.ch, CC BY 4.0), Wert in 1 m Tiefe.
//   Verglichen mit den Messwerten in Bregenz, 365 Tage 2025: Oktober bis Februar im Monatsmittel 0,3 bis 0,7° daneben, März bis Juni 2 bis 4°.
//   Darum gibt es den Wert nur von Oktober bis Februar. Er heißt überall „berechnet“.
export const FAR = 40, YOUNG = 3 * 3600e3;                  // so weit (km) und so alt darf ein Wert sein
const MONTHS = [10, 11, 12, 1, 2];
// Punkte am Ufer: Bregenz, Lindau, Rorschach, Romanshorn, Friedrichshafen, Konstanz, Überlingen
export const LAKE = { id: 'upperconstance', name: 'Bodensee', shore: [[47.505, 9.745], [47.544, 9.683], [47.48, 9.492], [47.566, 9.378], [47.65, 9.48], [47.66, 9.178], [47.765, 9.16]] };

export const QUERY = `PREFIX h: <https://environment.ld.admin.ch/foen/hydro/dimension/>
PREFIX s: <http://schema.org/>
PREFIX g: <http://www.opengis.net/ont/geosparql#>
SELECT ?n ?w ?t ?m ?p WHERE { ?o h:waterTemperature ?t ; h:measurementTime ?m ; h:station ?st . ?st s:name ?n ; g:hasGeometry/g:asWKT ?p ; s:containedInPlace/s:name ?w }`;

export function km(a, b, c, d){
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
const one = x => Math.round(x * 10) / 10;

/** Antwort des Bundes → [{w: Gewässer, s: Ort, t, at, lat, lon}], ohne unmögliche Werte */
export function stations(json){
  return ((json.results || {}).bindings || []).map(b => {
    const m = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)/i.exec(b.p.value), t = Number(b.t.value), at = Date.parse(b.m.value);
    return m && t > -1 && t < 32 && at > 0 ? { w: b.w.value, s: b.n.value.split(',')[0].replace(/\.(?=\S)/g, '. '), t: one(t), at, lat: +m[2], lon: +m[1] } : null;
  }).filter(Boolean);
}
/** Die nächsten vier Messstellen, jedes Gewässer nur einmal. */
export function near(list, p, now){
  const seen = new Set();
  return list.filter(x => now - x.at < YOUNG).map(x => ({ w: x.w, s: x.s, t: x.t, at: x.at, km: Math.round(km(p.lat, p.lon, x.lat, x.lon)) })).filter(x => x.km <= FAR)
    .sort((a, b) => a.km - b.km).filter(x => !seen.has(x.w) && seen.add(x.w)).slice(0, 4);
}
/** Liegen Messstellen des Bundes überhaupt in Reichweite? */
export const swiss = p => p.lat < 48.2 && p.lon < 11;

export const lakeKm = p => Math.round(Math.min(...LAKE.shore.map(s => km(p.lat, p.lon, s[0], s[1]))));
export const lakeOn = (p, now) => lakeKm(p) <= FAR && MONTHS.includes(new Date(now).getUTCMonth() + 1);
const stamp = t => new Date(t).toISOString().replace(/\D/g, '').slice(0, 12);
/** Die Rechnung reicht einige Tage voraus: Mit zwei Tagen Vorrat hilft der letzte Abruf auch bei einer Störung noch aus. */
export const lakeUrl = now => `https://alplakes-api.eawag.ch/simulations/1d/point/simstrat/${LAKE.id}/${stamp(now - 4 * 3600e3)}/${stamp(now + 48 * 3600e3)}/1?variables=T`;
/** Berechneter Wert, der dem Zeitpunkt am nächsten liegt */
export function lakeNow(json, now){
  const v = json.variables.T.data; let best = null;
  json.time.forEach((s, i) => { const at = Date.parse(s); if(v[i] != null && v[i] > -1 && v[i] < 32 && Math.abs(at - now) < YOUNG && (!best || Math.abs(at - now) < Math.abs(best.at - now))) best = { t: one(v[i]), at }; });
  return best;
}
