// Atemwetter – Gewässer in der Nähe eines Ortes. Reine Rechnung, ohne Abruf (den macht index.ts), damit sie sich prüfen lässt.
// Gemessen, alle 10 bis 15 Minuten, überall nur frei nutzbare Daten:
//   ch  Schweiz und Liechtenstein: Bundesamt für Umwelt BAFU (Linked Data des Bundes, lindas.admin.ch). Temperatur, Wassermenge, Gefahrenstufe
//   v   Vorarlberg: Messdaten Hydrographie des Landes (vowis.vorarlberg.at, CC BY 4.0). Temperatur, Wassermenge, Vergleich mit dem Jahresschnitt
//   see Bodensee in Bregenz, gleiche Quelle: zwei Fühler in 0,5 und 2,5 m Tiefe. Der obere fällt manchmal aus der Reihe (26. und 27.12.2026: 10 bis 12°,
//       am Tag davor 6,7°). Weichen sie um mehr als 2° ab, gilt der untere.
//   t   Tirol: Hydrographischer Dienst (hydro.tirol.gv.at, CC BY 4.0). Temperatur
//   at  ganz Österreich: „Pegel aktuell“ (ehyd.gv.at, CC BY 4.0). Wassermenge und amtliche Einstufung, keine Temperatur
//   de  Deutschland: Wasserstraßen- und Schifffahrtsverwaltung (pegelonline.wsv.de, frei). Temperatur, Wassermenge, an wenigen Stellen Strömung
// Badeplätze: AGES (ages.at, CC BY 3.0 AT). Wasserqualität; Temperatur nur in der Badesaison.
// Am Alten Rhein misst keine Stelle laufend. Er steht darum bei den Badeplätzen.
// Berechnet: Bodensee, Wasserforschungsinstitut Eawag, Modell Simstrat (alplakes.eawag.ch, CC BY 4.0), Wert in 1 m Tiefe.
//   Verglichen mit den Messwerten in Bregenz, 365 Tage 2025: Oktober bis Februar im Monatsmittel 0,3 bis 0,7° daneben, März bis Juni 2 bis 4°.
//   Darum gibt es den Wert nur von Oktober bis Februar und nur, wo Bregenz weiter als 40 km weg ist oder gerade nichts meldet. Er heißt überall „berechnet“.
export const FAR = 40, YOUNG = 3 * 3600e3;                  // so weit (km) und so alt darf ein Wert sein
const BATH_FAR = 25, BATH_DAYS = 21, MONTHS = [10, 11, 12, 1, 2];
// Punkte am Ufer: Bregenz, Lindau, Rorschach, Romanshorn, Friedrichshafen, Konstanz, Überlingen
export const LAKE = { id: 'upperconstance', name: 'Bodensee', shore: [[47.505, 9.745], [47.544, 9.683], [47.48, 9.492], [47.566, 9.378], [47.65, 9.48], [47.66, 9.178], [47.765, 9.16]] };
// Lage der Vorarlberger Stellen mit Temperatur (aus ehyd.gv.at, die Tabelle des Landes nennt sie nicht)
const VBG = { 200196: [47.452, 9.663], 200147: [47.26, 9.579], 200048: [47.08, 9.914], 200329: [47.476, 9.775], 200261: [47.355, 9.881], 200246: [47.285, 10.048], 200493: [47.371, 9.896], 200584: [47.472, 10.022], 200287: [47.386, 10.041], 200311: [47.528, 9.874], 200410: [47.463, 9.682], 200204: [47.397, 9.762], 200220: [47.435, 9.696], 200642: [47.29, 9.628], 200352: [47.537, 9.736], 200675: [47.479, 9.696], 200345: [47.536, 9.745], 200378: [47.208, 10.141] };
const BREGENZ = [47.505, 9.745];
// Gebiete, in denen die Stellen mit Temperatur liegen: Süd, Nord, West, Ost (Tirol: Nord- und Osttirol)
const AREA = { ch: [[45.97, 47.69, 5.97, 10.46]], t: [[46.85, 47.67, 10.29, 12.5], [46.74, 47.05, 12.3, 12.77]] };

export const QUERY = `PREFIX h: <https://environment.ld.admin.ch/foen/hydro/dimension/>
PREFIX s: <http://schema.org/>
PREFIX g: <http://www.opengis.net/ont/geosparql#>
SELECT ?n ?w ?t ?m ?p ?q ?d WHERE { ?o h:waterTemperature ?t ; h:measurementTime ?m ; h:station ?st . ?st s:name ?n ; g:hasGeometry/g:asWKT ?p ; s:containedInPlace/s:name ?w OPTIONAL { ?o h:discharge ?q } OPTIONAL { ?o h:dangerLevel ?d } }`;

const R = Math.PI / 180;
export function km(a, b, c, d){
  const x = Math.sin((c - a) * R / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin((d - b) * R / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
const one = x => Math.round(x * 10) / 10, warm = t => t > -1 && t < 32 ? one(t) : undefined;
/** Wassermenge in m³ pro Sekunde, auf drei Stellen gerundet */
const flow = q => q > 0 && q < 2e4 ? Number(q.toPrecision(3)) : undefined;
/** „Lustenau (Höchster Brücke)“ → „Lustenau“, „St.Margrethen“ → „St. Margrethen“ */
const town = s => s.split(',')[0].replace(/\s*\(.*?\)/g, '').replace(/\.(?=[A-ZÄÖÜ])/g, '. ').trim();
/** „KÖLN“ → „Köln“ */
const small = s => s.toLowerCase().replace(/(^|[\s\-/(])([a-zäöü])/g, (m, a, b) => a + b.toUpperCase());

/* ---------- Antworten der Quellen lesen ----------
   Ergebnis je Stelle: { by, id, w Gewässer, s Ort, t °C, q m³/s, f Wasserführung, v Strömung m/s, at, lat, lon }.
   f: 1 sehr wenig, 2 eher wenig, 3 normal, 4 eher viel, 5 Hochwasser. Fehlt eine Angabe, bleibt sie weg. */
/** Schweiz. Der Rietholzbach wird in Litern gemeldet, alle anderen in Kubikmetern. */
export function stations(json){
  return ((json.results || {}).bindings || []).map(b => {
    const m = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)/i.exec(b.p.value), t = warm(Number(b.t.value)), at = Date.parse(b.m.value), w = b.w.value.trim();
    return m && t !== undefined && at > 0 ? { by: 'ch', w, s: town(b.n.value), t, q: b.q ? flow(Number(b.q.value) / (/Rietholz/.test(w) ? 1000 : 1)) : undefined, f: b.d && Number(b.d.value) >= 2 ? 5 : undefined, at, lat: +m[2], lon: +m[1] } : null;
  }).filter(Boolean);
}
/** Vorarlberg: Tabelle mit „Station, Nummer / Gewässer“, Zeit (immer Winterzeit), Wassermenge, Wasserstand, Temperatur, Vergleich mit den langjährigen Werten */
export function vorarlberg(html){
  const num = s => /^\d+(,\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(r => {
    const c = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => x[1].replace(/<[^>]+>/g, '').replace(/&le;/g, '≤').trim());
    const a = /^(.*), (\d{6}) \/ (.+)$/.exec(c[0] || ''), z = /^(\d\d)\.(\d\d)\.(\d\d) (\d\d):(\d\d)$/.exec(c[1] || ''), t = warm(num(c[4] || '')), at = a && VBG[a[2]];
    if(!z || !at || t === undefined) return null;
    return { by: 'v', id: a[2], w: town(a[3]), s: town(a[1]), t, q: flow(num(c[2])), f: /^HQ/.test(c[5]) ? 5 : /^MQ/.test(c[5]) ? 4 : /^MJNQ/.test(c[5]) ? 2 : /^≤/.test(c[5]) ? 1 : undefined, at: Date.parse(`20${z[3]}-${z[2]}-${z[1]}T${z[4]}:${z[5]}:00+01:00`), lat: at[0], lon: at[1] };
  }).filter(Boolean);
}
/** Bodensee in Bregenz: Zeile „Aktueller Wert“ mit Zeit (Winterzeit), Wasserstand, Temperatur in 0,5 m und in 2,5 m Tiefe */
export function bregenz(html){
  const row = /Aktueller Wert([\s\S]*?)<\/tr>/.exec(html), z = row && /(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d)/.exec(row[1]), [up, low] = row ? [...row[1].matchAll(/>\s*(-?\d+(?:,\d+)?) °C/g)].map(x => warm(Number(x[1].replace(',', '.')))) : [];
  if(!z || low === undefined) return [];
  const top = up !== undefined && Math.abs(up - low) <= 2;
  return [{ by: 'v', w: LAKE.name, s: 'Bregenz', t: top ? up : low, d: top ? 0.5 : 2.5, at: Date.parse(`${z[3]}-${z[2]}-${z[1]}T${z[4]}:${z[5]}:00+01:00`), lat: BREGENZ[0], lon: BREGENZ[1] }];
}
/** Österreichische Landeskarte (Gauß-Krüger, Streifen 10° 20′) → Breite und Länge, auf 250 m genau */
export function gauss(y, x){
  const a = 6377397.155, f = 1 / 299.1528128, e2 = 2 * f - f * f, n = f / (2 - f), mu = (x + 5e6) / (a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64));
  const p = mu + (3 * n / 2 - 27 * n ** 3 / 32) * Math.sin(2 * mu) + (21 * n * n / 16 - 55 * n ** 4 / 32) * Math.sin(4 * mu) + 151 * n ** 3 / 96 * Math.sin(6 * mu);
  const ep = e2 / (1 - e2), C = ep * Math.cos(p) ** 2, T = Math.tan(p) ** 2, g = 1 - e2 * Math.sin(p) ** 2, N = a / Math.sqrt(g), M = a * (1 - e2) / g ** 1.5, D = (y - 15e4) / N;
  return [(p - N * Math.tan(p) / M * (D * D / 2 - (5 + 3 * T + 10 * C - 4 * C * C - 9 * ep) * D ** 4 / 24)) / R, 31 / 3 + (D - (1 + 2 * T + C) * D ** 3 / 6) / Math.cos(p) / R];
}
/** Tirol: Tabelle mit den letzten 24 Stunden, je Stelle gilt die letzte Zeile */
export function tirol(csv){
  const [head, ...rows] = csv.split(/\r?\n/), at = Object.fromEntries(head.split(';').map((h, i) => [h.split(' ')[0], i])), last = new Map();
  for(const r of rows){ const c = r.split(';'); if(c.length > 9 && c[at.Wert] !== '') last.set(c[at.Stationsnummer], c); }
  return [...last.values()].map(c => { const t = warm(Number(c[at.Wert])), [lat, lon] = gauss(Number(c[at.Rechtswert]), Number(c[at.Hochwert]));
    return t === undefined || !(lat > 46 && lat < 48 && lon > 9 && lon < 14) ? null : { by: 't', id: c[at.Stationsnummer], w: town(c[at['Gewässer']]), s: town(c[at.Stationsname]), t, at: Date.parse(c[at.Zeitstempel].replace(/([+-]\d\d)(\d\d)$/, '$1:$2')), lat, lon }; }).filter(Boolean);
}
/** Ganz Österreich: Wassermenge mit amtlicher Einstufung. gesamtcode: 1. Ziffer Wasserführung (4 bis 6 Hochwasser), 3. Ziffer 1 = älter als 24 Stunden */
export function austria(json){
  return (json.features || []).map(({ geometry, properties: p }) => { const c = String(p.gesamtcode), q = p.einheit === 'm³/s' && p.wert !== null ? flow(p.wert) : undefined;
    return q === undefined || c[2] === '1' ? null : { by: 'at', id: String(p.hzbnr), w: town(p.gewaesser), s: town(p.messstelle), q, f: { 1: 2, 2: 3, 3: 4, 4: 5, 5: 5, 6: 5 }[c[0]], at: Date.parse(p.zeitpunkt), lat: geometry.coordinates[1], lon: geometry.coordinates[0] }; }).filter(x => x && x.at > 0);
}
/** Deutschland. Genau 0,0° meldet dort ein gestörter Fühler (Hofkirchen am 27.12.2026, die Nachbarn hatten 6,9°). */
export function germany(json){
  return (Array.isArray(json) ? json : []).map(x => { const v = Object.fromEntries((x.timeseries || []).filter(s => s.currentMeasurement).map(s => [s.shortname, { u: s.unit, ...s.currentMeasurement }]));
    if(!v.WT || !v.WT.value || x.latitude === undefined) return null;
    const t = warm(v.WT.value), hoch = (v.W || {}).stateMnwMhw, w = small(x.water.longname);
    return t === undefined ? null : { by: 'de', w, s: small(x.longname).replace(/ (Up|Op|Uw|Ow)$/, '').replace(' ' + w, ''), t, q: v.Q && v.Q.u === 'm³/s' ? flow(v.Q.value) : undefined, f: { low: 1, normal: 3, high: 5 }[hoch], v: v.VA && v.VA.u === 'm/s' && v.VA.value >= 0 ? one(v.VA.value) : undefined, at: Date.parse(v.WT.timestamp), lat: x.latitude, lon: x.longitude }; }).filter(Boolean);
}
/** Badeplätze: Name vor dem Beistrich = Gewässer. Güte der letzten bewerteten Saison: A ausgezeichnet, B gut, C ausreichend, D mangelhaft */
export function bathing(json){
  return (json.BUNDESLAENDER || []).flatMap(l => l.BADEGEWAESSER || []).map(g => {
    const [w, ...r] = g.BADEGEWAESSERNAME.split(',').map(x => x.trim()), s = r.join(', '), year = Object.keys(g).filter(k => /^QUALITAET_\d{4}$/.test(k) && /^[A-D]$/.test(g[k])).sort().pop(), m = (g.MESSWERTE || [])[0] || {}, d = /^(\d\d)\.(\d\d)\.(\d{4})$/.exec(m.D || '');
    return { w, s: !s || /^(nord|süd|ost|west|mitte)/i.test(s) ? g.GEMEINDE.trim() : s, a: year && g[year], y: year && Number(year.slice(-4)), t: d ? warm(Number(m.W)) : undefined, at: d ? Date.parse(`${d[3]}-${d[2]}-${d[1]}T12:00:00Z`) : undefined, shut: String(g.TGESPERRT) === '1' || undefined, lat: Number(g.LATITUDE), lon: Number(g.LONGITUDE) };
  }).filter(x => x.lat > 40 && x.lon > 5);
}

/* ---------- Auswahl für einen Ort ---------- */
const key = w => w.toLowerCase().replace(/[^a-zäöüß]/g, '');
const once = list => { const seen = new Set(); return list.filter(x => !seen.has(key(x.w)) && seen.add(key(x.w))); };
const away = (list, p, far) => list.map(x => ({ ...x, km: Math.round(km(p.lat, p.lon, x.lat, x.lon)) })).filter(x => x.km <= far).sort((a, b) => a.km - b.km);
const fresh = now => x => now - x.at < YOUNG && x.at - now < 3600e3;
/** Die nächsten vier Messstellen der Schweiz, jedes Gewässer nur einmal: So fragen Apps bis 2.0.28. */
export const near = (list, p, now) => once(away(list.filter(fresh(now)), p, FAR)).slice(0, 4).map(x => ({ w: x.w, s: x.s, t: x.t, at: x.at, km: x.km }));
/** Alle Gewässer der Umgebung, jedes einmal mit der nächsten Stelle. Zuerst der See, dann die nahen und die großen Flüsse: Der Rhein in 7 km kommt vor dem Kanal in 4 km, aber nach der Ache im Ort.
    Entwässerungskanäle zählen, als wären sie 10 km weiter weg: Gefragt sind Flüsse wie die Bregenzerach (Rückmeldung aus der Praxis, 28.12.2026).
    Stellen ohne Temperatur nur, wenn es keine einzige mit Temperatur gibt. Die Einstufung aus ganz Österreich ergänzt die Tiroler Stellen (gleiche Nummer).
    lake: berechneter Wert für den Bodensee, gilt nur ohne Messwert. d: Tiefe der Messung in Metern. */
export function around(list, p, now, lake){
  const all = away(list.filter(fresh(now)), p, FAR), more = new Map(all.filter(x => x.by === 'at').map(x => [x.id, x])), t = all.filter(x => x.t !== undefined), see = t.find(x => x.d) || lake;
  const size = x => x.km - 2 * Math.log10(Math.max(x.q || 1, 0.1)) + (/kanal/i.test(x.w) ? 10 : 0), river = (t.length ? t : lake ? [] : all).filter(x => !x.d);
  const near = once(river).map(x => x.by === 't' && more.has(x.id) ? { ...x, q: more.get(x.id).q, f: more.get(x.id).f } : x).sort((a, b) => size(a) - size(b));
  return [see, ...near].filter(Boolean).slice(0, t.length ? 10 : 3).map(({ by, w, s, km, at, t, d, q, f, v }) => ({ by, w, s, km, at, t, d, q, f, v }));
}
export const baths = (list, p, now) => once(away(list, p, BATH_FAR)).slice(0, 6).map(({ w, s, km, a, y, t, at, shut }) => ({ w, s, km, a, y, shut, ...(t !== undefined && now - at < BATH_DAYS * 864e5 && { t, at }) }));

/** Welche Quellen lohnen sich für diesen Ort? Jede unnötige Abfrage kostet Zeit und Strom. */
export function sources(p, now){
  const [ch, t] = ['ch', 't'].map(k => Math.min(...AREA[k].map(([a, b, c, d]) => km(p.lat, p.lon, Math.min(b, Math.max(a, p.lat)), Math.min(d, Math.max(c, p.lon))))));
  const v = Math.min(...Object.values(VBG).map(x => km(p.lat, p.lon, x[0], x[1]))), tyrol = t <= FAR && v > 15, land = p.region === 'Österreich';
  return { ch: ch <= FAR, v: v <= FAR, see: km(p.lat, p.lon, ...BREGENZ) <= FAR, t: tyrol, at: land || tyrol, de: p.region === 'Deutschland' && p.lat > 47.9, bath: land || v <= BATH_FAR || t <= BATH_FAR, lake: lakeOn(p, now) };
}

/** Abfragen für die Umgebung eines Ortes */
export const austriaUrl = p => `https://gis.lfrz.gv.at/api/geodata/i000501/ogc/features/v1/collections/i000501:pegel_aktuell/items?limit=300&bbox=${[p.lon - 0.55, p.lat - 0.37, p.lon + 0.55, p.lat + 0.37].map(x => x.toFixed(2))}&f=application%2Fjson`;
export const germanyUrl = p => `https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations.json?latitude=${p.lat}&longitude=${p.lon}&radius=${FAR}&includeTimeseries=true&includeCurrentMeasurement=true`;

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
