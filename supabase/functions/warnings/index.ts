// Atemwetter – amtliche Wetterwarnungen für einen Ort.
// Aufruf durch die App: GET …/functions/v1/warnings?ort=dornbirn (ohne Anmeldung, „verify_jwt“ aus). Quellen, Lizenzen und Aufbau: warnings.js. Antwort:
//   { by: "at" | "de" | "ch", list: [Warnungen] }. Fällt die Quelle aus, kommt Fehler 502, nie eine leere Liste: Leer heißt „keine Warnung“.
// Braucht keine Tabelle und keinen Zeitgeber. Jede Quelle wird höchstens alle 3 Minuten gefragt; bei einer Störung gilt der letzte Stand noch 10 Minuten (Vorgabe von Meteoalarm).
import { atUrl, austria, CAP, CH, deUrl, germany, hits, regions, sourceOf, swiss } from "./warnings.js";

const MIN = 60e3, FRESH = 3 * MIN, KEEP = 10 * MIN;
type Place = { id: string; region?: string; lat: number; lon: number; elev?: number };
// deno-lint-ignore no-explicit-any
type Any = any;
type Entry = { t: number; bad: number; d?: Any; job?: Promise<Any> };
const box = new Map<string, Entry>();
let places: { t: number; list: Place[] } = { t: 0, list: [] };

async function get(url: string, { headers = {}, limit = 20000, text = false } = {}): Promise<Any> {
  const r = await fetch(url, { headers: { "User-Agent": "weather-warnings/1.0", ...headers }, signal: AbortSignal.timeout(limit) });
  if (!r.ok) throw new Error(`HTTP ${r.status} von ${new URL(url).host}`);
  return text ? r.text() : r.json();
}
async function place(id: string) {
  if (!(Date.now() - places.t < 30 * MIN) || !places.list.some((p) => p.id === id) && Date.now() - places.t > MIN) {
    places = { list: await get(Deno.env.get("SUPABASE_URL") + "/rest/v1/places?select=id,region,lat,lon,elev&active=eq.true", { headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")! } }), t: Date.now() };
  }
  return places.list.find((p) => p.id === id);
}
/** Gleichzeitige Anfragen teilen sich einen Abruf; nach einer Störung hat die Quelle eine halbe Minute Ruhe. */
function keep(key: string, ms: number, ask: () => Promise<Any>): Promise<Any> {
  const now = Date.now(); if (box.size > 400) for (const [k, v] of box) if (!v.job && now - v.t > KEEP) box.delete(k);
  const e = box.get(key) || { t: 0, bad: 0 }, old = e.d !== undefined && now - e.t < Math.max(ms, KEEP); box.set(key, e);
  if (e.d !== undefined && now - e.t < ms) return Promise.resolve(e.d);
  if (now - e.bad < MIN / 2) return old ? Promise.resolve(e.d) : Promise.reject(new Error(key + ": kurz davor gestört"));
  return e.job ||= ask().then((d) => { e.d = d; e.t = Date.now(); return d; }).catch((x) => { e.bad = Date.now(); console.warn(key + ": " + x); if (old) return e.d; throw x; }).finally(() => { e.job = undefined; });
}
const ASK: Record<string, (p: Place) => Promise<Any[]>> = {
  at: (p) => keep("at:" + p.id, FRESH, async () => austria(await get(atUrl(p)))),
  de: (p) => keep("de:" + p.id, FRESH, async () => germany(await get(deUrl(p)), p.elev || 0)),
  ch: async (p) => {
    const now = Date.now(), R = await keep("ch", FRESH, async () => regions(await get(CH, { text: true }), now));
    const one = (id: string) => keep("ch:" + id, 24 * 60 * MIN, () => get(CAP + id, { text: true }));        // eine ausgegebene Warnung ändert sich nicht mehr, Änderungen bekommen eine neue Nummer
    return (await Promise.all(hits(R, p, now).map(async (h: Any) => swiss(await one(h.id), p.elev || 0)))).filter(Boolean);
  },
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
    const by = sourceOf(p), now = Date.now(), list = (await ASK[by](p)).filter((w) => !w.till || w.till > now);
    return answer({ by, list }, 200, { "Cache-Control": "public, max-age=60" });
  } catch (e) {
    console.error(String(e));
    return answer({ error: "Warnungen gerade nicht erreichbar" }, 502);
  }
});
