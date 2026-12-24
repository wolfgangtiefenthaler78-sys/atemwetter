// Atemwetter – tägliche Luftwerte direkt aus der Datenbank holen (ohne GitHub).
// Läuft als Supabase Edge Function, aufgerufen von pg_cron über trigger_daily_data()
// (Migration 20261119190000_daily_air_function.sql), sobald am Morgen noch keine Daten von heute da sind.
// GeoSphere Austria (CC BY 4.0): Luft chem-v2-1h-3km bzw. -9km, Wetter nwp-v2-1h-1km (bis ca. 51,5° N).
// Gleiche Rechnung wie in der App: air.js ist eine Kopie aus src/ (scripts/sync_shared.mjs).
// Schreibt nur Luftspalten. Pollen kommen aus dem GitHub-Lauf mit Copernicus; nur den dritten Tag, den dieser Lauf
// schon gestern mitgeliefert hat (app_secrets.pollen_ahead), setzt die Funktion ein, solange er noch leer ist.
// Schutz: Aufruf nur mit dem Kopf „x-cron-key“ (app_secrets.cron_key).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { CHEM, daysFrom, NWP, todayAt, weatherHours } from "./air.js";

const BASE = "https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/";
const NWP_BOX = { latMin: 43.0, latMax: 51.49, lonMin: 5.04, lonMax: 22.56 };   // nwp-v2-1h-1km (EPSG:4326)
const CHEM3_LAT_MAX = 53.6;                                                      // darüber gleich das 9-km-Modell
type Place = { id: string; name: string; lat: number; lon: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
class OutOfBounds extends Error {}

async function get(url: string) {
  let last = "";
  for (const wait of [3000, 10000, 20000, 0]) {
    try {
      const r = await fetch(url);
      const body = await r.text();
      await sleep(250);   // GeoSphere: höchstens 5 Anfragen pro Sekunde
      if (r.ok) return JSON.parse(body);
      if ((r.status === 400 || r.status === 422) && body.includes("outside")) throw new OutOfBounds(body.slice(0, 200));
      last = `HTTP ${r.status} ${body.slice(0, 120)}`;
    } catch (e) {
      if (e instanceof OutOfBounds) throw e;
      last = String(e);
    }
    if (wait) await sleep(wait);
  }
  throw new Error("Abruf fehlgeschlagen: " + last);
}

// Liefert je Ort [feature, timestamps] oder null (außerhalb des Modellgebiets)
async function features(dataset: string, params: string, pts: Place[], start: string) {
  const one = async (batch: Place[]) => {
    const ll = batch.map((p) => `lat_lon=${p.lat},${p.lon}`).join("&");
    const url = `${BASE}${dataset}?parameters=${params}&${ll}&output_format=geojson`;
    let j;
    try { j = await get(url + "&start=" + start); }
    catch (e) { if (e instanceof OutOfBounds) throw e; j = await get(url); }   // Lauf beginnt erst nach Mitternacht
    return j.features.map((f: unknown) => [f, j.timestamps] as [any, string[]]);
  };
  try { return await one(pts); }
  catch (e) {
    if (!(e instanceof OutOfBounds)) throw e;
    const out: ([any, string[]] | null)[] = [];
    for (const p of pts) { try { out.push(...await one([p])); } catch (e2) { if (e2 instanceof OutOfBounds) out.push(null); else throw e2; } }
    return out;
  }
}

// deno-lint-ignore no-explicit-any
const raw = (x: [any, string[]] | null) => x && { t: x[1], P: x[0].properties.parameters };
// deno-lint-ignore no-explicit-any
function build(place: Place, chem: [any, string[]], nwp: [any, string[]] | null, updated: string) {
  return daysFrom(raw(chem), weatherHours(raw(nwp))).map((d: Record<string, unknown>) => ({ place_id: place.id, ...d, updated_at: updated }));
}

/** Pollen für den dritten Tag einsetzen, die der gestrige Copernicus-Lauf schon kannte. Vorhandene Werte bleiben. */
async function addPollen(sb: ReturnType<typeof createClient>) {
  const { data } = await sb.from("app_secrets").select("value").eq("name", "pollen_ahead").maybeSingle();
  const a = data?.value ? JSON.parse(data.value) : null;
  if (!a?.date || !a.places) return 0;
  const { data: open, error } = await sb.from("air_days").select("place_id").eq("date", a.date).is("pollen", null);
  if (error) throw new Error(error.message);
  const rows = (open || []).filter((r) => a.places[r.place_id])
    .map((r) => ({ place_id: r.place_id, date: a.date, pollen: a.places[r.place_id].pollen, pollen_hourly: a.places[r.place_id].pollen_hourly || {} }));
  if (rows.length) {
    const { error: e } = await sb.from("air_days").upsert(rows, { onConflict: "place_id,date" });
    if (e) throw new Error(e.message);
  }
  return rows.length;
}

async function run(sb: ReturnType<typeof createClient>) {
  const { data: places, error } = await sb.from("places").select("id,name,lat,lon").eq("active", true).order("sort");
  if (error || !places) throw new Error("Orte nicht lesbar: " + error?.message);
  const start = todayAt(0), updated = new Date().toISOString();
  const rows: Record<string, unknown>[] = [];
  let ok = 0, skipped = 0;
  const near = places.filter((p) => p.lat <= CHEM3_LAT_MAX), far = places.filter((p) => p.lat > CHEM3_LAT_MAX);
  for (const [group, chemSet] of [[near, "chem-v2-1h-3km"], [far, "chem-v2-1h-9km"]] as [Place[], string][]) {
    for (let s = 0; s < group.length; s += 10) {
      const batch = group.slice(s, s + 10);
      let chem = await features(chemSet, CHEM, batch, start);
      if (chemSet.endsWith("3km") && chem.some((c) => c == null)) {   // Randgebiet: Einzelne über das 9-km-Modell
        const miss = batch.filter((_, i) => chem[i] == null);
        const wide = await features("chem-v2-1h-9km", CHEM, miss, start);
        let k = 0; chem = chem.map((c) => c ?? wide[k++]);
      }
      const inBox = batch.filter((p) => p.lat >= NWP_BOX.latMin && p.lat <= NWP_BOX.latMax && p.lon >= NWP_BOX.lonMin && p.lon <= NWP_BOX.lonMax);
      const nwpList = inBox.length ? await features("nwp-v2-1h-1km", NWP, inBox, start) : [];
      batch.forEach((p, i) => {
        const c = chem[i];
        if (!c) { skipped++; return; }
        const j = inBox.indexOf(p);
        rows.push(...build(p, c, j >= 0 ? nwpList[j] : null, updated)); ok++;
      });
    }
  }
  // Fehlt der Luftaustausch, bleibt die Spalte ganz weg: So überschreibt eine Lücke nie einen vorhandenen Wert
  const full = rows.filter((r) => r.inversion), bare = rows.filter((r) => !r.inversion).map(({ inversion: _, ...r }) => r);
  for (const list of [full, bare]) {
    for (let i = 0; i < list.length; i += 200) {
      const { error: e } = await sb.from("air_days").upsert(list.slice(i, i + 200), { onConflict: "place_id,date" });
      if (e) throw new Error("Schreiben fehlgeschlagen: " + e.message);
    }
  }
  await sb.rpc("cleanup_air_days", { keep_days: 7 });
  const pollen = await addPollen(sb).catch((e) => String(e).slice(0, 80));   // Pollen sind Beiwerk: Ein Fehler hier darf die Luftwerte nicht aufhalten
  return { ok, skipped, rows: rows.length, pollen };
}

Deno.serve(async (req: Request) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: sec } = await sb.from("app_secrets").select("value").eq("name", "cron_key").maybeSingle();
  if (!sec?.value || req.headers.get("x-cron-key") !== sec.value) return new Response(JSON.stringify({ error: "nicht erlaubt" }), { status: 401 });
  const job = run(sb)
    .then((r) => sb.from("app_secrets").upsert({ name: "daily_air_result", value: new Date().toISOString() + " ok " + JSON.stringify(r) }))
    .catch((e) => sb.from("app_secrets").upsert({ name: "daily_air_result", value: new Date().toISOString() + " Fehler " + String(e).slice(0, 300) }));
  // Antwort sofort, Arbeit läuft im Hintergrund weiter
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil(job);
  if (!(globalThis as any).EdgeRuntime) await job;
  return new Response(JSON.stringify({ started: true }), { status: 202, headers: { "Content-Type": "application/json" } });
});
