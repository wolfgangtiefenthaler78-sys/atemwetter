// Atemwetter – Testpreise, Aktionen und Öffnungszeiten von der Website mayoka.at, damit in der App nie ein alter Preis steht.
// Aufruf durch die App: GET …/functions/v1/mayoka (ohne Anmeldung, „verify_jwt“ aus). Lesen der Seiten: site.js.
// Antwort: { trials: { salz: { now, was }, kammer: … }, campaigns: [{ title, from, to, now, was, url }], hours: { days, sat }, at }
// Braucht keine Tabelle und keinen Zeitgeber. Jede Seite bleibt eine Stunde im Arbeitsspeicher. Ist die Website länger als einen Tag nicht erreichbar, fehlen die Angaben.
import { campaigns, hours, trials } from "./site.js";

const HOUR = 3600e3, PAGES = { offers: "https://mayoka.at/angebote-aktionen/", contact: "https://mayoka.at/kontakt/" };
type Page = { t: number; bad: number; html?: string; job?: Promise<string | null> };
const box: Record<string, Page> = {};

async function load(url: string): Promise<string> {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; site-reader/1.0)", Accept: "text/html" }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const html = await r.text(); if (html.length < 5000) throw new Error("Seite unvollständig");
  return html;
}
/** Gleichzeitige Anfragen teilen sich einen Abruf. Nach einer Störung hat die Website fünf Minuten Ruhe. */
function page(key: keyof typeof PAGES): Promise<string | null> {
  const e = box[key] ||= { t: 0, bad: 0 }, now = Date.now(), last = () => e.html && Date.now() - e.t < 24 * HOUR ? e.html : null;
  if (e.html && now - e.t < HOUR || now - e.bad < 5 * 60e3) return Promise.resolve(last());
  return e.job ||= load(PAGES[key]).then((h) => { e.html = h; e.t = Date.now(); return h; }).catch((x) => { e.bad = Date.now(); console.warn(PAGES[key] + ": " + x); return last(); }).finally(() => { e.job = undefined; });
}

const HEAD = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...HEAD, "Access-Control-Allow-Headers": "*" } });
  if (req.method !== "GET") return new Response(JSON.stringify({ error: "nur GET" }), { status: 405, headers: HEAD });
  const [offers, contact] = await Promise.all([page("offers"), page("contact")]);
  if (!offers && !contact) return new Response(JSON.stringify({ error: "Website gerade nicht erreichbar" }), { status: 502, headers: HEAD });
  const body = { trials: offers ? trials(offers) : {}, campaigns: offers ? campaigns(offers) : [], hours: contact ? hours(contact) : null, at: new Date(box.offers?.t || box.contact.t).toISOString() };
  if (!Object.keys(body.trials).length) console.warn("Keine Testpreise gefunden: Aufbau der Website geändert?");
  return new Response(JSON.stringify(body), { headers: { ...HEAD, "Cache-Control": offers && contact ? "public, max-age=1800" : "no-store" } });
});
