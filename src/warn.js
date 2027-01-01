/* Atemwetter – amtliche Wetterwarnungen: zusammenfassen und in Worte fassen, ohne Bildschirmzugriff.
   Die Warnungen selbst kommen fertig von den Wetterdiensten (Edge Function supabase/functions/warnings). Die App rechnet nichts davon selbst und lässt nichts weg.
   Aufbau einer Warnung: { k: Art, l: Stufe 1 bis 4, from, till (Zeitpunkte, till 0 = Ende offen), t: Wortlaut, d: Empfehlung im Wortlaut, at: ausgegeben, up: gilt erst ab dieser Seehöhe (weiter oben als der Ort) } */
const HOUR = 3600e3, MIN = 60e3;
/** Herausgeber je Land und Seite zum Nachlesen. Meteoalarm verlangt den Namen des Wetterdienstes, die Ausgabezeit, einen Verweis und den Hinweis zur Verzögerung (Wortlaut im Impressum). */
export const SOURCES = { at: ['GeoSphere Austria', 'https://warnungen.zamg.at/'], de: ['Deutscher Wetterdienst', 'https://www.dwd.de/warnungen'], ch: ['MeteoSchweiz, über Meteoalarm', 'https://www.meteoalarm.org/'] };
export const LEVELS = { 1: 'Gelb', 2: 'Orange', 3: 'Rot', 4: 'Violett' };
/** Art: [Name, was jetzt hilft]. Die Ratschläge sind unsere, sie ersetzen die amtlichen Empfehlungen nicht. */
export const KINDS = {
  wind: ['Sturm', 'Meide Wälder und hohe Bäume. Räum lose Dinge vom Balkon und aus dem Garten.'],
  thunder: ['Gewitter', 'Geh ins Haus oder ins Auto. Meide Wasser, freie Flächen und einzelne Bäume.'],
  rain: ['Starker Regen', 'Bleib weg von Bächen und Flüssen. Geh bei viel Wasser nicht in den Keller.'],
  flood: ['Hochwasser', 'Bleib weg von Bächen und Flüssen. Geh nicht in den Keller. Folge den Anweisungen der Behörden.'],
  snow: ['Schnee', 'Plane mehr Zeit ein. Fahr nur mit Winterreifen und nur, wenn es sein muss.'],
  ice: ['Glätte', 'Geh und fahr langsam. Bleib zu Hause, wenn du nicht hinaus musst.'],
  avalanche: ['Lawinen', 'Bleib auf gesicherten Wegen und Pisten. Lies vorher den Lawinenbericht.'],
  heat: ['Hitze', 'Trink viel und bleib im Schatten. Streng dich erst am Abend an.'],
  cold: ['Kälte', 'Zieh dich warm an. Atme draußen durch die Nase oder durch einen Schal.'],
  frost: ['Frost', 'Nimm empfindliche Pflanzen hinein. Auf nassen Wegen kann es glatt werden.'],
  thaw: ['Tauwetter', 'Bleib weg von Bächen und Flüssen. Achte auf Schnee, der vom Dach rutscht.'],
  uv: ['Starke UV-Strahlung', 'Bleib zu Mittag im Schatten. Nimm Hut, Sonnenbrille und Sonnencreme.'],
  fog: ['Nebel', 'Fahr langsam und halte mehr Abstand.'],
  fire: ['Waldbrand-Gefahr', 'Mach im Wald und in der Nähe kein Feuer. Wirf keine Zigaretten weg.'],
  other: ['Wetter-Gefahr', 'Lies den Wortlaut der Warnung.'] };
/** Bei gelbem Wind ist es noch kein Sturm. */
export const nameOf = w => (w.l < 2 && w.k === 'wind' ? 'Starker Wind' : (KINDS[w.k] || KINDS.other)[0]) + (w.up ? ' ab ' + w.up.toLocaleString('de-DE') + '\u00a0m Höhe' : '');
export const adviceOf = w => (KINDS[w.k] || KINDS.other)[1];
const end = w => w.till || Infinity;

/** Abgelaufenes fällt weg. Warnungen der gleichen Art, die aneinander anschließen, werden eine Zeile (höchste Stufe zählt, peak = Zeit dieser Stufe). Stärkste zuerst; was nur weiter oben am Berg gilt, steht getrennt und am Ende. */
export function sum(list, now){
  const out = [];
  for(const w of (list || []).filter(w => w && w.l > 0 && end(w) > now).sort((a, b) => a.from - b.from)){
    const g = out.find(x => x.k === w.k && (x.up || 0) === (w.up || 0) && w.from <= end(x) + HOUR);
    if(!g){ out.push({ k: w.k, l: w.l, from: w.from, till: w.till, ...(w.up && { up: w.up }), parts: [w] }); continue; }
    g.parts.push(w); g.l = Math.max(g.l, w.l); g.till = end(w) === Infinity || end(g) === Infinity ? 0 : Math.max(g.till, w.till);
  }
  for(const g of out){
    const top = g.parts.filter(w => w.l === g.l), from = Math.min(...top.map(w => w.from)), till = Math.max(...top.map(end));
    g.peak = from > g.from || till < end(g) ? { from, till: till === Infinity ? 0 : till } : null;
  }
  return out.sort((a, b) => !!a.up - !!b.up || b.l - a.l || a.from - b.from);
}

/** Gelesen? r = { l, till }, gemerkt beim Antippen von „Gelesen“. Wird es stärker oder kommt später eine neue Warnung der gleichen Art, gilt sie als ungelesen. */
export const known = (r, w) => !!r && w.l <= r.l && w.from <= end(r) + HOUR;
export const mark = (r, w) => ({ l: Math.max(w.l, r ? r.l : 0), till: r && end(r) === Infinity || end(w) === Infinity ? 0 : Math.max(w.till, r ? r.till : 0) });

const TZ = 'Europe/Vienna', dayOf = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: TZ });
/** „heute, 18 Uhr“, „morgen, 6:30 Uhr“, „Sonntag, 6 Uhr“. 0 Uhr gehört als Ende noch zum Tag davor, 23:59 heißt Mitternacht. */
function point(t, now, last){
  if(last && t % HOUR === 59 * MIN) t += MIN;
  const [h, m] = new Date(t).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).split(':').map(Number), night = last && !h && !m, d = dayOf(night ? t - MIN : t);
  const day = d === dayOf(now) ? 'heute' : d === dayOf(now + 24 * HOUR) ? 'morgen' : new Date(d + 'T12:00:00').toLocaleDateString('de-AT', { weekday: 'long' });
  return { day, text: night ? 'Mitternacht' : h + (m ? ':' + String(m).padStart(2, '0') : '') + '\u00a0Uhr' };
}
/** Zeitraum in Worten: „jetzt bis morgen, 6 Uhr“, „heute, 18 bis 23 Uhr“ */
export function when({ from, till }, now){
  const a = point(from, now), b = till ? point(till, now, true) : null, run = from <= now;
  if(!b) return (run ? 'jetzt' : 'ab ' + a.day + ', ' + a.text) + ', Ende noch offen';
  if(run) return 'jetzt bis ' + (b.day === 'heute' ? '' : b.day + ', ') + b.text;
  if(a.day === b.day && b.text === 'Mitternacht' && a.text === '0\u00a0Uhr') return a.day + ', den ganzen Tag';
  return a.day + ', ' + (a.day === b.day ? a.text.replace('\u00a0Uhr', b.text === 'Mitternacht' ? '\u00a0Uhr' : '') + ' bis ' + b.text : a.text + ' bis ' + b.day + ', ' + b.text);
}
/** Was das für Bewegung im Freien heißt (Werte wie rough() in weather.js): nur, was heute bis zum Abend noch gilt. */
export function hazard(list, now){
  const hit = (list || []).filter(w => !w.up && end(w) > now && w.from < now + 12 * HOUR && dayOf(w.from) <= dayOf(now)), has = (k, l) => hit.some(w => k.includes(w.k) && w.l >= l);
  return has(['wind', 'thunder'], 2) ? 'storm' : has(['ice'], 1) ? 'ice' : has(['heat'], 1) ? 'heat' : '';
}
