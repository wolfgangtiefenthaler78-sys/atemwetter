// Atemwetter – Vorhersage je Stunde für rund 10 Tage (GeoSphere Austria reicht nur 2,5 Tage weit).
// Aufruf durch die App: GET …/functions/v1/weather-days?ort=dornbirn (ohne Anmeldung, „verify_jwt“ aus). Antwort: Reihe je Stunde, siehe mosmix.js.
// Zweiter Aufruf, nur für den Morgenlauf „daily-air“ als Ersatz für GeoSphere: …/weather-days?morgen=dornbirn,bregenz (höchstens 25 Orte) → Luftaustausch je Ort und Tag.
// Quelle: Deutscher Wetterdienst, MOSMIX_L (opendata.dwd.de), Lizenz CC BY 4.0. Der Dienst erlaubt Geräten keinen direkten Abruf (kein CORS), darum dieser Umweg.
// Braucht keine eigene Tabelle: Jede Datei bleibt eine halbe Stunde im Arbeitsspeicher, die App behält die Antwort drei Stunden auf dem Gerät.
// Nur Orte aus der Tabelle „places“ sind erlaubt. Der DWD sieht nur unseren Server, nicht die Nutzer.
import { blend, morning, pick, read } from "./mosmix.js";

const FILE = (id: string) => `https://opendata.dwd.de/weather/local_forecasts/mos/MOSMIX_L/single_stations/${id}/kml/MOSMIX_L_LATEST_${id}.kmz`;
const FRESH = 30 * 60e3, OLD = 12 * 3600e3, LIMIT = 6000;     // so lange gilt eine Datei als neu; so lange hilft sie bei einer Störung noch aus; Wartezeit je Abruf
type Place = { id: string; lat: number; lon: number; elev: number | null };
// deno-lint-ignore no-explicit-any
type Entry = { t: number; d?: any; job?: Promise<any> };
const files = new Map<string, Entry>();
let places: { t: number; list: Place[] } = { t: 0, list: [] };

async function get(url: string, headers = {}) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(LIMIT) });
  if (!r.ok) throw new Error(`HTTP ${r.status} von ${new URL(url).host}`);
  return r;
}
async function place(id: string) {
  if (!(Date.now() - places.t < FRESH) || !places.list.some((p) => p.id === id) && Date.now() - places.t > 60e3) {
    const key = Deno.env.get("SUPABASE_ANON_KEY")!;
    const r = await get(Deno.env.get("SUPABASE_URL") + "/rest/v1/places?select=id,lat,lon,elev&active=eq.true", { apikey: key });
    places = { t: Date.now(), list: await r.json() };
  }
  return places.list.find((p) => p.id === id);
}
/** Werte eines Vorhersagepunkts. Gleichzeitige Anfragen teilen sich einen Abruf; bei einer Störung gilt der letzte Stand. */
function station(id: string) {
  const e = files.get(id) || { t: 0 };
  files.set(id, e);
  if (e.d && Date.now() - e.t < FRESH) return Promise.resolve(e.d);
  return e.job ||= get(FILE(id)).then(async (r) => { e.d = await read(await r.arrayBuffer()); e.t = Date.now(); return e.d; })
    .catch((x) => { if (e.d && Date.now() - e.t < OLD) return e.d; throw x; }).finally(() => { e.job = undefined; });
}

/** Werte der passenden Punkte eines Orts. Fällt einer der Punkte aus, reichen die anderen. */
const parts = async (p: Place) => (await Promise.all(pick(p).map(([s, w, h]) => station(s).then((d) => [d, w, h], (e) => { console.warn(s + ": " + e); return null; })))).filter(Boolean);

const MANY = 25, LANES = 3;                                   // Orte je Aufruf; so viele gleichzeitig: Der DWD liefert uns rund 5 Dateien pro Sekunde, 30 auf einmal laufen ins Zeitlimit
async function mornings(ids: string[]) {
  const list: Place[] = [], out: Record<string, unknown> = {};
  for (const id of ids) { const p = await place(id); if (p) list.push(p); }          // der Reihe nach: Die Ortsliste kommt so nur einmal
  await Promise.all(Array.from({ length: LANES }, async () => { for (let p; (p = list.shift());) { const got = await parts(p); if (got.length) out[p.id] = morning(p, got); } }));
  return out;
}

const HEAD = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
const answer = (body: unknown, status = 200, more = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEAD, ...more } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...HEAD, "Access-Control-Allow-Headers": "*" } });
  if (req.method !== "GET") return answer({ error: "nur GET" }, 405);
  const q = new URL(req.url).searchParams, id = q.get("ort") || "", NAME = /^[a-z0-9-]{2,40}$/;
  try {
    if (q.has("morgen")) {
      const ids = [...new Set(q.get("morgen")!.split(","))];
      if (ids.length > MANY || !ids.every((x) => NAME.test(x))) return answer({ error: "höchstens " + MANY + " Orte" }, 400);
      return answer(await mornings(ids), 200, { "Cache-Control": "public, max-age=1800" });
    }
    const p = NAME.test(id) ? await place(id) : undefined;
    if (!p) return answer({ error: "Ort unbekannt" }, 404);
    const got = await parts(p);
    if (!got.length) return answer({ error: "Vorhersage gerade nicht erreichbar" }, 502);
    return answer(blend(p, got), 200, { "Cache-Control": "public, max-age=1800" });
  } catch (e) {
    console.error(String(e));
    return answer({ error: "Störung" }, 502);
  }
});
