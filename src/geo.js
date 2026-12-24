/* Atemwetter – Abruf beim Data Hub von GeoSphere Austria (CC BY 4.0). Gemeinsam für Luft, Wetter und Regenkarte.
   Der Dienst erlaubt 5 Abfragen pro Sekunde: Hier gehen höchstens 4 pro Sekunde hinaus, der Rest wartet kurz. */
export const HUB = 'https://dataset.api.hub.geosphere.at/v1/';
const SPAN = 1100, MAX = 4, sent = [];
const wait = ms => new Promise(r => setTimeout(r, ms));

async function turn(){
  for(;;){
    const now = performance.now();                       // läuft immer vorwärts, auch wenn jemand die Uhr verstellt
    while(sent.length && now - sent[0] >= SPAN) sent.shift();
    if(sent.length < MAX){ sent.push(now); return; }
    await wait(SPAN - (now - sent[0]));
  }
}

/** Holt Daten. Liegt der Punkt außerhalb des Gebiets, hat der Fehler das Kennzeichen „outside“. */
export async function getData(url, kind, limit = 30000){
  for(let again = false; ; again = true){
    await turn();
    const c = new AbortController(), timer = setTimeout(() => c.abort(), limit);
    try {
      const r = await fetch(url, { signal: c.signal });
      if(r.status === 429 && !again){ await wait(1500); continue; }     // kurz zu viele Abfragen: einmal neu versuchen
      if(r.status === 400 || r.status === 422){ const e = new Error('außerhalb'); e.outside = /outside|bounds/i.test(await r.text()); throw e; }
      if(!r.ok) throw new Error('HTTP ' + r.status);
      return await r[kind || 'json']();
    } finally { clearTimeout(timer); }
  }
}
