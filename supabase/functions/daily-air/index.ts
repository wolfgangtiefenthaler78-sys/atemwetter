// Atemwetter – tägliche Luftwerte direkt aus der Datenbank holen (ohne GitHub).
// Läuft als Supabase Edge Function, aufgerufen von pg_cron über trigger_daily_data()
// (Migration 20261119190000_daily_air_function.sql), sobald am Morgen noch keine Daten von heute da sind.
// GeoSphere Austria (CC BY 4.0): Luft chem-v2-1h-3km bzw. -9km, Wetter nwp-v2-1h-1km (bis ca. 51,5° N).
// Gleiche Rechnung und gleicher Abruf wie in der App: air.js und geo.js sind Kopien aus src/ (scripts/sync_shared.mjs).
// Antwortet das Wettermodell nicht, kommt der Luftaustausch vom Deutschen Wetterdienst (Edge Function „weather-days“).
// Schreibt nur Luftspalten. Pollen kommen aus dem GitHub-Lauf mit Copernicus; nur den dritten Tag, den dieser Lauf
// schon gestern mitgeliefert hat (app_secrets.pollen_ahead), setzt die Funktion ein, solange er noch leer ist.
// Schutz: Aufruf nur mit dem Kopf „x-cron-key“ (app_secrets.cron_key).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { CHEM, daysFrom, local, NWP, todayAt, weatherHours } from "./air.js";
import { getData, HUB } from "./geo.js";

const BASE = HUB + "timeseries/forecast/";
const NWP_BOX = { latMin: 43.0, latMax: 51.49, lonMin: 5.04, lonMax: 22.56 };   // nwp-v2-1h-1km (EPSG:4326)
const CHEM3_LAT_MAX = 53.6;                                                      // darüber gleich das 9-km-Modell
const PACK = 20, LANES = 6;                                                      // Orte je Abfrage; so viele Abfragen laufen gleichzeitig
// Supabase beendet eine Funktion nach 150 s. Luftwerte gehen vor und kommen zuerst; auf das Wetter (für den Luftaustausch) wartet sie höchstens 90 s.
const WAIT_MET = 90000, WAIT_ALL = 130000;
// Fehlt das Wetter nach 40 s noch, fragt sie nebenher den Ersatz: ein Paket nach dem anderen, alle Orte brauchen rund 60 s (gemessen am 29.12.2026).
const WAIT_SPARE = 40000, END_SPARE = 115000, SPARE = 10;
const SLOW = 8000;                                                               // Pakete brauchen normal 2 bis 5 s: erst danach ein zweites Mal fragen
type Place = { id: string; name: string; lat: number; lon: number };
// deno-lint-ignore no-explicit-any
type Series = { t: string[]; P: any; ref: string } | null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Abruf mit Geduld bis zum Zeitpunkt „until“. geo.js hält die Grenze von GeoSphere ein und fragt bei langsamer Antwort ein zweites Mal. */
async function get(url: string, until: number) {
  for (let wait = 3000; ; wait *= 2) {
    try { return await getData(url, "json", Math.min(40000, Math.max(1, until - Date.now())), SLOW); }
    catch (e) {
      const { status } = e as { status?: number };        // 4xx: Ein neuer Versuch ändert nichts
      if ((status && status < 500) || Date.now() + wait >= until) throw e;
      await sleep(wait);
    }
  }
}

/** Liefert je Ort die Reihe oder null (außerhalb des Modellgebiets). */
async function features(set: string, params: string, pts: Place[], start: string, until: number): Promise<Series[]> {
  const one = async (batch: Place[]) => {
    const j = await get(`${BASE}${set}?parameters=${params}&${batch.map((p) => `lat_lon=${p.lat},${p.lon}`).join("&")}&output_format=geojson&start=${start}`, until);
    // deno-lint-ignore no-explicit-any
    return j.features.map((f: any) => ({ t: j.timestamps, P: f.properties.parameters, ref: j.reference_time })) as Series[];
  };
  const outside = (e: unknown) => { if ((e as { outside?: boolean }).outside) return null; throw e; };
  try { return await one(pts); }
  catch (e) { outside(e); return Promise.all(pts.map((p) => one([p]).then((x) => x[0], outside))); }   // einer liegt außerhalb: einzeln fragen
}

/** Luft für ein Paket Orte. Im Randgebiet gilt für Einzelne das 9-km-Modell. */
async function air(batch: Place[], set: string, start: string, until: number) {
  const list = await features(set, CHEM, batch, start, until), miss = batch.filter((_, i) => !list[i]);
  if (!miss.length || !set.endsWith("3km")) return list;
  const wide = await features("chem-v2-1h-9km", CHEM, miss, start, until);
  let k = 0;
  return list.map((c) => c ?? wide[k++]);
}

const inBox = (p: Place) => p.lat >= NWP_BOX.latMin && p.lat <= NWP_BOX.latMax && p.lon >= NWP_BOX.lonMin && p.lon <= NWP_BOX.lonMax;
/** Wetter für ein Paket Orte. Fehlt es, fehlt nur der Luftaustausch. */
async function weather(batch: Place[], start: string, until: number): Promise<Series[]> {
  const pts = batch.filter(inBox);
  const list = pts.length ? await features("nwp-v2-1h-1km", NWP, pts, start, until).catch((e) => { console.warn("Wetter fehlt: " + e); return []; }) : [];
  return batch.map((p) => list[pts.indexOf(p)] ?? null);
}

/** Ersatz für den Luftaustausch, wenn das Wettermodell von GeoSphere ausfällt: Deutscher Wetterdienst über die Edge Function „weather-days“. Fehlt auch er, bleibt die Angabe leer. */
type Backup = Record<string, Record<string, unknown>>;
async function backup(open: () => string[], until: number): Promise<Backup> {
  const out: Backup = {}, tries = new Map<string, number>();
  while (Date.now() < until) {
    const list = open().filter((id) => !out[id] && (tries.get(id) || 0) < 2).sort((a, b) => (tries.get(a) || 0) - (tries.get(b) || 0)).slice(0, SPARE);   // was fehlt, bekommt am Ende einen zweiten Versuch
    if (!list.length) break;
    for (const id of list) tries.set(id, (tries.get(id) || 0) + 1);
    try {
      const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/weather-days?morgen=${list.join(",")}`, { signal: AbortSignal.timeout(Math.max(1, Math.min(20000, until - Date.now()))) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      Object.assign(out, await r.json());
    } catch (e) { console.warn("Ersatz fehlt: " + e); }
  }
  return out;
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
  const start = todayAt(0), updated = new Date().toISOString(), t0 = Date.now();
  const packs: [Place[], string][] = [], chem: Series[][] = [], met: Series[][] = [];
  for (const [group, set] of [[places.filter((p) => p.lat <= CHEM3_LAT_MAX), "chem-v2-1h-3km"], [places.filter((p) => p.lat > CHEM3_LAT_MAX), "chem-v2-1h-9km"]] as [Place[], string][]) {
    for (let i = 0; i < group.length; i += PACK) packs.push([group.slice(i, i + PACK), set]);
  }
  const todo = [
    ...packs.map(([batch, set], i) => async () => { chem[i] = await air(batch, set, start, t0 + WAIT_ALL); }),
    ...packs.map(([batch], i) => async () => { met[i] = await weather(batch, start, t0 + WAIT_MET); }),
  ];
  const lanes = Promise.all(Array.from({ length: LANES }, async () => { for (let job; (job = todo.shift());) await job(); }));
  const need = () => packs.flatMap(([batch], i) => batch.filter((p, k) => (!chem[i] || chem[i][k]) && inBox(p) && !met[i]?.[k]).map((p) => p.id));   // kommt das Wetter doch noch, fällt der Ort hier weg
  const extra = Promise.race([lanes, sleep(WAIT_SPARE)]).then(() => backup(need, t0 + END_SPARE), () => ({} as Backup));
  await lanes;
  // Das Luftmodell rechnet einmal am Tag. Käme der neue Lauf verspätet, stammen die Werte noch von gestern: Dann steht auch der Stand von gestern dabei,
  // und trigger_daily_data() fragt in der nächsten Stunde noch einmal.
  const runs = chem.flat().filter((c) => c?.ref).map((c) => c!.ref).sort(), late = runs.length > 0 && local(runs[0]).date < local(updated).date;
  const stand = late ? new Date(runs[0]).toISOString() : updated;
  const rows: Record<string, unknown>[] = [];
  let ok = 0, skipped = 0, noMet = 0, helped = 0;
  const spare = await extra;
  packs.forEach(([batch], i) => batch.forEach((p, k) => {
    if (!chem[i][k]) { skipped++; return; }
    ok++; if (inBox(p) && !met[i][k]) { if (spare[p.id]) helped++; else noMet++; }
    for (const d of daysFrom(chem[i][k], weatherHours(met[i][k]))) rows.push({ place_id: p.id, ...d, inversion: d.inversion ?? spare[p.id]?.[d.date] ?? null, updated_at: stand });
  }));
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
  return { ok, skipped, rows: rows.length, ohneWetter: noMet, ersatz: helped, lauf: runs[0] ?? null, pollen, sekunden: Math.round((Date.now() - t0) / 1000) };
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
