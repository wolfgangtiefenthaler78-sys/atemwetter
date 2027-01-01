// Atemwetter – amtliche Wetterwarnungen: Antworten der Wetterdienste lesen und auf einen Aufbau bringen. Ohne Netz, darum leicht zu testen (tests/warnings.test.mjs).
// Quellen:
//   Österreich: GeoSphere Austria, „Wetterwarnungen für Österreich“ (CC BY 4.0), je Gemeinde
//   Deutschland: Deutscher Wetterdienst, Warnungen je Gemeinde über den Geodienst maps.dwd.de (CC BY 4.0)
//   Schweiz und Liechtenstein: MeteoSchweiz über Meteoalarm, den Warndienst der europäischen Wetterdienste. Dessen Bedingungen:
//     Quelle und Ausgabezeit nennen, auf www.meteoalarm.org verweisen, der Hinweis zur Verzögerung im Wortlaut, höchstens 10 Minuten später als dort.
// Eine Warnung: { k: Art (src/warn.js), l: Stufe 1 gelb bis 4 violett, from, till (Millisekunden, till 0 = Ende offen), t: Wortlaut, d: Empfehlung im Wortlaut, at: ausgegeben, up: gilt erst ab dieser Seehöhe }
export const AT = "https://warnungen.zamg.at/wsapp/api/getWarningsForCoords", DE = "https://maps.dwd.de/geoserver/dwd/ows", CH = "https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-switzerland", CAP = "https://feeds.meteoalarm.org/api/v1/warnings/feeds-switzerland/";
export const sourceOf = (p) => p.region === "Deutschland" ? "de" : p.region === "Schweiz" || p.region === "Liechtenstein" ? "ch" : "at";
export const atUrl = (p) => `${AT}?lon=${p.lon}&lat=${p.lat}&lang=de`;
const FIELDS = "EVENT,SEVERITY,SENT,ONSET,EXPIRES,HEADLINE,DESCRIPTION,INSTRUCTION,ALTITUDE,STATUS,MSGTYPE,LANGUAGE";
export const deUrl = (p) => `${DE}?service=WFS&version=2.0.0&request=GetFeature&typeName=dwd:Warnungen_Gemeinden&outputFormat=application/json&propertyName=${FIELDS}&cql_filter=` + encodeURIComponent(`INTERSECTS(THE_GEOM,SRID=4326;POINT(${p.lon} ${p.lat}))`);
const time = (s) => { const t = Date.parse(s || ""); return Number.isFinite(t) ? t : 0; };
const lines = (...a) => a.filter(Boolean).map((s) => String(s).trim()).filter((s, i, all) => s && all.indexOf(s) === i).join("\n");

/* ---------- Österreich ---------- */
const AT_KIND = { 1: "wind", 2: "rain", 3: "snow", 4: "ice", 5: "thunder", 6: "heat", 7: "cold" };
/** Der Dienst schreibt „create“ einmal mit, einmal ohne Minuten in der Zeitzone („+00“). */
const atTime = (s) => time(String(s || "").replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
export function austria(j) {
  if (!j || !j.properties || !Array.isArray(j.properties.warnings)) throw new Error("GeoSphere: unbekannter Aufbau");
  return j.properties.warnings.map((w) => w.properties).map((w) => ({ k: AT_KIND[w.warntypid] || "other", l: w.warnstufeid, from: Number(w.rawinfo.start) * 1000, till: Number(w.rawinfo.end) * 1000,
    t: lines(w.text, w.meteotext, w.auswirkungen), d: lines(w.empfehlungen), at: atTime(w.create) }));
}

/* ---------- Deutschland ---------- */
const DE_LEVEL = { Minor: 1, Moderate: 2, Severe: 3, Extreme: 4 };
// Reihenfolge zählt: „SCHWERES GEWITTER mit ORKANBÖEN“ ist ein Gewitter, „FROST“ kommt nach „GLATTEIS“
const WORDS = [["thunder", /gewitter/i], ["ice", /gl(ä|a)tte|glatteis|eisregen|vereis/i], ["avalanche", /lawine/i], ["snow", /schnee/i], ["thaw", /tauwetter/i], ["flood", /hochwasser|überschwemm|überflut/i], ["rain", /regen|niederschl/i], ["heat", /hitze|w(ä|a)rmebelast/i],
  ["frost", /frost/i], ["cold", /k(ä|a)lte/i], ["fog", /nebel/i], ["uv", /uv/i], ["fire", /brand/i], ["wind", /sturm|wind|böe|orkan|föhn|bise/i]];
export const kindOf = (s) => (WORDS.find((w) => w[1].test(s)) || ["other"])[0];
export function germany(j, elev = 0) {
  if (!j || !Array.isArray(j.features)) throw new Error("DWD: unbekannter Aufbau");
  return j.features.map((f) => f.properties).filter((p) => p.STATUS === "Actual" && p.MSGTYPE !== "Cancel" && /^de/i.test(p.LANGUAGE || "de")).map((p) => ({ k: kindOf(p.EVENT), l: DE_LEVEL[p.SEVERITY] || 1, from: time(p.ONSET), till: time(p.EXPIRES),
    t: lines(p.HEADLINE, p.DESCRIPTION), d: lines(p.INSTRUCTION), at: time(p.SENT), ...above(Math.round((p.ALTITUDE || 0) * 0.3048), elev) }));       // der DWD gibt die Höhe in Fuß an
}
/** Gilt die Warnung erst weiter oben, bleibt sie in der Liste, aber mit der Höhe dazu. */
// MeteoSchweiz nennt auch eine obere Grenze (Glätte „bis 800 m“). Liegt der Ort klar darüber, betrifft ihn die Warnung nicht.
const above = (from, elev) => from > elev + 50 ? { up: Math.round(from / 50) * 50 } : {};

/* ---------- Schweiz und Liechtenstein ---------- */
const plain = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
const tag = (x, n) => { const m = x.match(new RegExp(`<(?:cap:)?${n}>([^]*?)</(?:cap:)?${n}>`)); return m ? plain(m[1].trim()) : ""; };
/** Liste aller Warngebiete (rund 2,7 MB). Behalten wird nur, was noch gilt: Nummer, Ende, Umrisse mit Rahmen. */
export function regions(xml, now) {
  if (!/<feed[\s>]/.test(xml)) throw new Error("Meteoalarm: unbekannter Aufbau");
  const out = [];
  for (const e of xml.split("<entry>").slice(1)) {
    const id = (e.match(/feeds-switzerland\/([0-9a-f-]{36})/) || [])[1], till = time(tag(e, "expires")); if (!id || till <= now || tag(e, "status") !== "Actual" || tag(e, "message_type") === "Cancel") continue;
    const rings = [...e.matchAll(/<cap:polygon>([^<]+)<\/cap:polygon>/g)].map((m) => { const r = m[1].trim().split(/\s+/).map((q) => q.split(",").map(Number)), a = r.map((q) => q[0]), b = r.map((q) => q[1]); return { r, box: [Math.min(...a), Math.max(...a), Math.min(...b), Math.max(...b)] }; });
    out.push({ id, till, rings });
  }
  return out;
}
export function inside(lat, lon, { r, box }) {
  if (lat < box[0] || lat > box[1] || lon < box[2] || lon > box[3]) return false;
  let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [x, y] = r[j]; if (a > lat !== x > lat && lon < (y - b) * (lat - a) / (x - a) + b) c = !c; }
  return c;
}
export const hits = (R, p, now) => R.filter((e) => e.till > now && e.rings.some((g) => inside(p.lat, p.lon, g)));
/** Eine einzelne Warnung im Wortlaut auf Deutsch. Grün heißt aufgehoben: null, ebenso, wenn sie nur weiter unten gilt. */
export function swiss(xml, elev = 0) {
  const i = xml.split("<info>").slice(1).find((x) => /<language>de/.test(x)); if (!i) throw new Error("Meteoalarm: kein deutscher Text");
  const val = (n) => { const m = i.match(new RegExp(`<valueName>${n}</valueName>\\s*<value>([^<]*)</value>`)); return m ? m[1] : ""; }, l = Number(val("awareness_level")[0]) - 1, by = { 1: "wind", 2: "snow", 3: "thunder", 4: "fog", 5: "heat", 6: "cold", 7: "flood", 8: "fire", 9: "avalanche", 10: "rain", 12: "flood", 13: "flood" }, type = kindOf(tag(i, "event"));
  const top = Number(tag(i, "ceiling")) || 0;
  if (!(l > 0) || top && top < 3000 && elev > top + 50) return null;
  const d = tag(i, "instruction"), t = tag(i, "description").split("\n").filter((x) => !d || !x.includes(d.slice(0, 60))).join("\n");      // die Empfehlung steht beim Original zweimal
  return { k: type === "other" ? by[parseInt(val("awareness_type"), 10)] || "other" : type, l, from: time(tag(i, "onset")), till: time(tag(i, "expires")), t: lines(tag(i, "headline"), t, val("impacts")), d, at: time(tag(xml, "sent")), ...above(Number(tag(i, "altitude")) || 0, elev) };
}
