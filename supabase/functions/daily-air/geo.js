// Kopie von src/geo.js – nicht hier bearbeiten, sondern dort (scripts/sync_shared.mjs kopiert sie).
/* Atemwetter – Abruf beim Data Hub von GeoSphere Austria (CC BY 4.0). Gemeinsam für Luft, Wetter, Regenkarte und die Edge Function daily-air.
   Der Dienst erlaubt 5 Abfragen pro Sekunde: Hier gehen höchstens 4 pro Sekunde hinaus, der Rest wartet kurz.
   Manchmal antwortet er erst nach 10 bis 40 Sekunden, dieselbe Abfrage ein zweites Mal aber oft sofort (gemessen am 24.12.2026).
   Darum geht nach 3 Sekunden ohne Antwort dieselbe Abfrage noch einmal hinaus. Die schnellere Antwort gilt, die andere wird abgebrochen. */
export const HUB = 'https://dataset.api.hub.geosphere.at/v1/';
const SPAN = 1100, MAX = 4, SLOW = 3000, sent = [];
const wait = ms => new Promise(r => setTimeout(r, ms));

async function turn(){
  for(;;){
    const now = performance.now();                       // läuft immer vorwärts, auch wenn jemand die Uhr verstellt
    while(sent.length && now - sent[0] >= SPAN) sent.shift();
    if(sent.length < MAX){ sent.push(now); return; }
    await wait(SPAN - (now - sent[0]));
  }
}

/** Eine Abfrage. Zu viele auf einmal (429) oder kurze Störung (5xx): nach 1,5 Sekunden einmal neu versuchen. */
async function ask(url, signal){
  for(let again = false; ; again = true){
    const r = await fetch(url, { signal });
    if(r.status !== 429 && r.status < 500) return r;
    if(again) throw new Error('HTTP ' + r.status);
    await wait(1500); await turn();
  }
}

/** Erste Antwort von höchstens zwei gleichen Abfragen. „open“ sind die laufenden, zum Abbrechen. */
function first(url, open, timers, slow){
  return new Promise((ok, no) => {
    let done = false;
    const start = async () => {
      const c = new AbortController(); open.add(c);
      try {
        const r = await ask(url, c.signal);
        if(done) return;
        done = true; clearTimeout(timers.slow); for(const x of open) if(x !== c){ x.abort(); open.delete(x); }
        ok(r);
      } catch(e){ open.delete(c); if(!open.size && !done){ done = true; clearTimeout(timers.slow); no(e); } }   // läuft die zweite noch, zählt sie
    };
    timers.slow = setTimeout(async () => { await turn(); if(!done) start(); }, slow);
    start();
  });
}

/** Holt Daten, höchstens „limit“ Millisekunden lang; nach „slow“ Millisekunden ohne Antwort fragt sie ein zweites Mal.
    Liegt der Punkt außerhalb des Gebiets, hat der Fehler das Kennzeichen „outside“. */
export async function getData(url, kind = 'json', limit = 30000, slow = SLOW){
  await turn();
  const open = new Set(), timers = {}, end = setTimeout(() => { for(const c of open) c.abort(); }, limit);
  try {
    const r = await first(url, open, timers, slow);
    if(r.ok) return await r[kind]();
    const text = await r.text(), e = new Error('HTTP ' + r.status + ' ' + text.slice(0, 120)); e.status = r.status; e.outside = /outside|bounds/i.test(text); throw e;
  } finally { clearTimeout(end); }
}
