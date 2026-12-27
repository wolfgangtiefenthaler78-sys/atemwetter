// Atemwetter – Tipp der Woche für jeden Ort, einmal pro Woche (am Montag) erstellt.
// Aufgerufen von pg_cron über trigger_weekly_tip() (Migration 20261221090000_weekly_tips.sql),
// sobald es für die laufende Woche noch keinen Tipp gibt und die Luftwerte von heute da sind.
// Gleiche Rechnung wie in der App: tips.js und pollen.js sind Kopien aus src/ (scripts/sync_shared.mjs).
// Schreibt in weekly_tips (week, place_id, title, text). Schutz: Kopf „x-cron-key“ (app_secrets.cron_key).
// Mit ?force=1 werden die Tipps der laufenden Woche neu berechnet und überschrieben.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { weeklyTip, isoWeek, viennaToday } from "./tips.js";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: sec } = await sb.from("app_secrets").select("value").eq("name", "cron_key").maybeSingle();
  if (!sec?.value || req.headers.get("x-cron-key") !== sec.value) return json({ error: "nicht erlaubt" }, 401);

  const force = new URL(req.url).searchParams.get("force") === "1";
  const today = viennaToday();
  const week = isoWeek(new Date(today + "T12:00:00"));
  const [pl, dy] = await Promise.all([
    sb.from("places").select("id,name").eq("active", true),
    sb.from("air_days").select("place_id,date,aqi_max,pm25,pm10,no2,o3_max,inversion").gte("date", today).order("date"),
  ]);
  if (pl.error || dy.error) return json({ error: String((pl.error || dy.error)?.message) }, 500);

  const byPlace: Record<string, unknown[]> = {};
  for (const d of dy.data) (byPlace[d.place_id] ||= []).push(d);
  const rows = pl.data.map((p) => ({ week, place_id: p.id, ...weeklyTip(byPlace[p.id] || [], p.name, week, today) }));
  const { error } = await sb.from("weekly_tips").upsert(rows, { onConflict: "week,place_id", ignoreDuplicates: !force });
  if (error) return json({ error: error.message }, 500);
  return json({ week, today, places: rows.length, forced: force });
});
