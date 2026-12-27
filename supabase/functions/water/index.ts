// Atemwetter – Gewässer in der Nähe (Ansicht „Eisbad“).
// Aufruf durch die App: GET …/functions/v1/water?ort=dornbirn (ohne Anmeldung, „verify_jwt“ aus). Quellen und Aufbau der Werte: water.js. Antwort:
//   { near: [Gewässer mit Temperatur, Wassermenge, Wasserführung], bath: [Badeplätze], lake und rows: nur für Apps bis 2.0.28 }
// Braucht keine Tabelle und keinen Zeitgeber: Abgerufen wird nur, wenn jemand die Ansicht öffnet, und nur, was für den Ort zählt.
// Messwerte bleiben 10 Minuten im Arbeitsspeicher, der See 3 Stunden, die Badeplätze 12 Stunden. Die Quellen sehen nur unseren Server, nicht die Nutzer.
import { around, austria, austriaUrl, bathing, baths, bregenz, germany, germanyUrl, lakeKm, lakeNow, lakeUrl, LAKE, near, QUERY, sources, stations, tirol, vorarlberg } from "./water.js";

const LIMIT = 6500, AGAIN = 2000, MIN = 60e3, HOUR = 3600e3;
type Place = { id: string; region?: string; lat: number; lon: number };
// deno-lint-ignore no-explicit-any
type Any = any;
type Entry = { t: number; bad: number; d?: Any; job?: Promise<Any> };
const box: Record<string, Entry> = {};
let places: { t: number; list: Place[] } = { t: 0, list: [] };

/** charset: Die Antwort ist Text in diesem Zeichensatz, sonst JSON. */
async function get(url: string, { headers = {}, limit = LIMIT, charset = "" } = {}): Promise<Any> {
  const r = await fetch(url, { headers: { "User-Agent": "water-temperature/1.0", ...headers }, signal: AbortSignal.timeout(limit) });
  if (!r.ok) throw new Error(`HTTP ${r.status} von ${new URL(url).host}`);
  return charset ? new TextDecoder(charset).decode(await r.arrayBuffer()) : r.json();
}
async function place(id: string) {
  if (!(Date.now() - places.t < 30 * MIN) || !places.list.some((p) => p.id === id) && Date.now() - places.t > MIN) {
    places = { list: await get(Deno.env.get("SUPABASE_URL") + "/rest/v1/places?select=id,region,lat,lon&active=eq.true", { headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")! } }), t: Date.now() };
  }
  return places.list.find((p) => p.id === id);
}
/** Gleichzeitige Anfragen teilen sich einen Abruf. Bei einer Störung gilt der letzte Stand (ob er noch jung genug ist, prüft water.js),
    und die Quelle hat eine Minute Ruhe, damit niemand auf sie warten muss. */
function keep(key: string, ms: number, ask: () => Promise<Any>): Promise<Any> {
  const e = box[key] ||= { t: 0, bad: 0 }, now = Date.now();
  if (e.d && now - e.t < ms) return Promise.resolve(e.d);
  if (now - e.bad < MIN) return e.d ? Promise.resolve(e.d) : Promise.reject(new Error(key + ": kurz davor gestört"));
  return e.job ||= ask().then((d) => { e.d = d; e.t = Date.now(); return d; }).catch((x) => { e.bad = Date.now(); console.warn(key + ": " + x); if (e.d) return e.d; throw x; }).finally(() => { e.job = undefined; });
}
/** Kommt gar nichts mehr heraus, hat sich der Aufbau der Quelle geändert: als Störung melden. */
const some = (l: Any[]) => { if (!l.length) throw new Error("keine Werte gelesen"); return l; };

const ASK: Record<string, (p: Place) => Promise<Any>> = {
  ch: () => keep("ch", 10 * MIN, async () => some(stations(await get("https://lindas.admin.ch/query?query=" + encodeURIComponent(QUERY), { headers: { Accept: "application/sparql-results+json" } })))),
  v: () => keep("v", 10 * MIN, async () => some(vorarlberg(await get("https://vowis.vorarlberg.at/stationsInfo/tbl_Abflussstationen.aspx", { charset: "utf-8" })))),
  see: () => keep("see", 10 * MIN, async () => some(bregenz(await get("https://vowis.vorarlberg.at/stationswrapper/bodensee", { charset: "utf-8" })))),
  t: () => keep("t", 10 * MIN, async () => some(tirol(await get("https://hydro.tirol.gv.at/ogd/OGD_WT.csv", { charset: "windows-1252" })))),
  at: (p) => keep("at:" + p.id, 10 * MIN, async () => austria(await get(austriaUrl(p)))),
  de: (p) => keep("de:" + p.id, 10 * MIN, async () => germany(await get(germanyUrl(p)))),
  bath: () => keep("bath", 12 * HOUR, async () => some(bathing(await get("https://www.ages.at/typo3temp/badegewaesser_db.json")))),
  /** Der Dienst antwortet meist in einer Sekunde, manchmal gar nicht: Nach 2 Sekunden fragt ein zweiter Versuch, die schnellere Antwort gilt. */
  lake: () => keep("lake", 3 * HOUR, () => {
    const url = lakeUrl(Date.now()), first = get(url); let t = 0;
    const second = new Promise((yes, no) => { t = setTimeout(() => get(url, { limit: LIMIT - AGAIN }).then(yes, no), AGAIN); first.catch(() => {}); });
    return Promise.any([first, second]).finally(() => clearTimeout(t));
  }),
};

const HEAD = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
const answer = (body: unknown, status = 200, more = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEAD, ...more } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...HEAD, "Access-Control-Allow-Headers": "*" } });
  if (req.method !== "GET") return answer({ error: "nur GET" }, 405);
  const id = new URL(req.url).searchParams.get("ort") || "";
  try {
    const p = /^[a-z0-9-]{2,40}$/.test(id) ? await place(id) : undefined;
    if (!p) return answer({ error: "Ort unbekannt" }, 404);
    const now = Date.now(), want = Object.entries(sources(p, now)).filter((x) => x[1]).map((x) => x[0]), got: Record<string, Any> = {}, down: string[] = [];
    await Promise.all(want.map((k) => ASK[k](p).then((d) => { got[k] = d; }, () => { down.push(k); })));
    if (want.length && down.length === want.length) return answer({ error: "Messwerte gerade nicht erreichbar" }, 502);
    // Fehlt eine Quelle mit Temperaturen, fragt die App früher wieder nach. Badeplätze und Einstufung sind nur Zugabe.
    const late = down.some((k) => k !== "bath" && k !== "at"), v = got.lake ? lakeNow(got.lake, now) : null, lake = v && { w: LAKE.name, km: lakeKm(p), ...v }, list = ["see", "ch", "v", "t", "at", "de"].flatMap((k) => got[k] || []);
    return answer({ near: around(list, p, now, lake && { by: "calc", d: 1, ...lake }), bath: baths(got.bath || [], p, now), lake, rows: near(got.ch || [], p, now), ...(late && { late }) }, 200, { "Cache-Control": late ? "no-store" : "public, max-age=600" });
  } catch (e) {
    console.error(String(e));
    return answer({ error: "Störung" }, 502);
  }
});
