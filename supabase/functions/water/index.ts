// Atemwetter – Wassertemperaturen in der Nähe (Ansicht „Eisbad“).
// Aufruf durch die App: GET …/functions/v1/water?ort=dornbirn (ohne Anmeldung, „verify_jwt“ aus). Antwort: { rows: [gemessen], lake: berechnet oder null }, siehe water.js.
// Braucht keine Tabelle und keinen Zeitgeber: Abgerufen wird nur, wenn jemand die Ansicht öffnet. Messwerte bleiben 10 Minuten im Arbeitsspeicher, der See 3 Stunden.
// Nur Orte aus der Tabelle „places“ sind erlaubt. Die Quellen sehen nur unseren Server, nicht die Nutzer.
import { lakeKm, lakeNow, lakeOn, lakeUrl, LAKE, near, QUERY, stations, swiss } from "./water.js";

const LIMIT = 6500, AGAIN = 2000, HOUR = 3600e3, PLACES = 30 * 60e3;
type Place = { id: string; lat: number; lon: number };
// deno-lint-ignore no-explicit-any
type Entry = { t: number; d?: any; job?: Promise<any> };
const box: Record<string, Entry> = { rivers: { t: 0 }, lake: { t: 0 } };
let places: { t: number; list: Place[] } = { t: 0, list: [] };

// deno-lint-ignore no-explicit-any
async function get(url: string, headers = {}, limit = LIMIT): Promise<any> {
  const r = await fetch(url, { headers: { "User-Agent": "water-temperature/1.0", ...headers }, signal: AbortSignal.timeout(limit) });
  if (!r.ok) throw new Error(`HTTP ${r.status} von ${new URL(url).host}`);
  return r.json();
}
async function place(id: string) {
  if (!(Date.now() - places.t < PLACES) || !places.list.some((p) => p.id === id) && Date.now() - places.t > 60e3) {
    places = { list: await get(Deno.env.get("SUPABASE_URL") + "/rest/v1/places?select=id,lat,lon&active=eq.true", { apikey: Deno.env.get("SUPABASE_ANON_KEY")! }), t: Date.now() };
  }
  return places.list.find((p) => p.id === id);
}
/** Gleichzeitige Anfragen teilen sich einen Abruf. Bei einer Störung gilt der letzte Stand; ob er noch jung genug ist, prüft water.js. */
// deno-lint-ignore no-explicit-any
function keep(key: string, ms: number, ask: () => Promise<any>) {
  const e = box[key];
  if (e.d && Date.now() - e.t < ms) return Promise.resolve(e.d);
  return e.job ||= ask().then((d) => { e.d = d; e.t = Date.now(); return d; }).catch((x) => { console.warn(key + ": " + x); if (e.d) return e.d; throw x; }).finally(() => { e.job = undefined; });
}
const rivers = () => keep("rivers", 10 * 60e3, async () => {
  const l = stations(await get("https://lindas.admin.ch/query?query=" + encodeURIComponent(QUERY), { Accept: "application/sparql-results+json" }));
  if (!l.length) throw new Error("keine Messwerte");
  return l;
});
/** Der Dienst antwortet meist in einer Sekunde, manchmal gar nicht: Nach 2 Sekunden fragt ein zweiter Versuch, die schnellere Antwort gilt. */
const lake = () => keep("lake", 3 * HOUR, () => {
  const url = lakeUrl(Date.now()), first = get(url); let t = 0;
  const second = new Promise((yes, no) => { t = setTimeout(() => get(url, {}, LIMIT - AGAIN).then(yes, no), AGAIN); first.catch(() => {}); });
  return Promise.any([first, second]).finally(() => clearTimeout(t));
});

const HEAD = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
const answer = (body: unknown, status = 200, more = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEAD, ...more } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...HEAD, "Access-Control-Allow-Headers": "*" } });
  if (req.method !== "GET") return answer({ error: "nur GET" }, 405);
  const id = new URL(req.url).searchParams.get("ort") || "";
  try {
    const p = /^[a-z0-9-]{2,40}$/.test(id) ? await place(id) : undefined;
    if (!p) return answer({ error: "Ort unbekannt" }, 404);
    // Fällt eine der beiden Quellen aus, reicht die andere.
    const now = Date.now(), [r, l] = await Promise.allSettled([swiss(p) ? rivers() : [], lakeOn(p, now) ? lake() : null]);
    if (r.status === "rejected" && (l.status === "rejected" || !l.value)) return answer({ error: "Messwerte gerade nicht erreichbar" }, 502);
    const v = l.status === "fulfilled" && l.value ? lakeNow(l.value, now) : null;
    const late = r.status === "rejected" || l.status === "rejected";      // ein Teil fehlt: Die App fragt dann früher wieder nach
    return answer({ rows: r.status === "fulfilled" ? near(r.value, p, now) : [], lake: v && { w: LAKE.name, km: lakeKm(p), ...v }, ...(late && { late }) }, 200, { "Cache-Control": late ? "no-store" : "public, max-age=600" });
  } catch (e) {
    console.error(String(e));
    return answer({ error: "Störung" }, 502);
  }
});
