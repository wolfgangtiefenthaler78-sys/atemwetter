// Kopie von src/tips.js – nicht hier bearbeiten, sondern dort (scripts/sync_shared.mjs kopiert sie).
/* Atemwetter – Tagestipp und automatischer Tipp der Woche.
   Reine Logik ohne Bildschirmzugriff: wird von der App, vom Service Worker (Mitteilungen im Browser),
   von der Edge Function „weekly-tip“ (Kopie, siehe scripts/sync_shared.mjs)
   und für die geplanten Mitteilungen der Android- und iPhone-App verwendet.
   Persönliche Angaben (Profil, Allergien) bleiben auf dem Gerät; der Server kennt sie nicht. */
import { POLLEN_NAMES, pollenLevel, SEASON, SEASON_BY, MN, peakName } from './pollen.js';

const fmt = (n, d = 0) => Number(n).toLocaleString('de-AT', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '−');
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' und ' + a[a.length - 1];

/** Liegt etwas in der Luft, das sich bei wenig Wind am Boden sammelt? Maßstab sind die Tages-Richtwerte der WHO. Saubere Luft ist auch ohne Wind kein Grund zur Vorsicht. */
export const murky = d => !!d && (d.pm25 > 15 || d.pm10 > 45 || d.no2 > 25);

/** Ruhigste und stärkste Stunde zwischen from und to (Stundenwerte, null = kein Wert). null, wenn sich die Werte kaum unterscheiden: Dann gibt es keine „beste Zeit“. */
export function calmHour(v, from, to = 21){
  let lo = -1, hi = -1;
  for(let h = from; h <= to; h++){ if(v[h] == null) continue; if(lo < 0 || v[h] < v[lo]) lo = h; if(hi < 0 || v[h] > v[hi]) hi = h; }
  return lo < 0 || v[hi] - v[lo] < Math.max(1, v[hi] * 0.2) ? null : { lo, hi };
}

/** Übung, die zu den Angaben passt. */
export function exerciseFor(profile){
  const p = profile || {};
  return p.copd ? { id: 'lippen', name: 'Lippenbremse' } : p.asthma ? { id: 'bauch', name: 'Bauchatmung' } : { id: 'ruhig', name: 'Ruhige Atmung' };
}

/** Rat zur Bewegung im Freien bei guter Luft: nicht bei Sturm, Glätte oder Hitze. */
export const outdoors = rough => rough === 'storm' ? ' Es ist aber stürmisch. Beweg dich heute lieber drinnen.' : rough === 'ice' ? ' Der Regen kann aber gefrieren. Geh nur hinaus, wenn es nicht glatt ist.' : rough === 'heat' ? ' Es ist aber heiß. Beweg dich lieber, wenn es kühler ist.' : ' Ein guter Tag für Bewegung im Freien.';

/**
 * Persönlicher Tagestipp.
 * @param day   Tageswerte eines Ortes: {date, aqi_max, pm25, pm10, no2, o3_max, inversion:{level,t2m,gust}, pollen:{}, pollen_hourly:{}, rough: Sturm, Glätte oder Hitze (weather.js), wenn die App das Wetter kennt}
 * @param prefs {profile:{allergy,asthma,copd}, allergens:[Katalog-IDs]}. Ist „Allergie“ ausgeschaltet (false), zählen die gewählten Arten nicht.
 * @param hour  Stunde, für die der Tipp gilt: Empfohlen werden nur Zeiten, die noch kommen
 * @returns {title, text, level (1 ruhig, 2 achtsam, 3 Vorsicht), why (Hauptgrund: air, ozone, pollen, cold, good), ex:{id,name}}
 */
export function dailyTip(day, prefs, placeName, hour = 6){
  day = day || {}; prefs = prefs || {};
  const pr = prefs.profile || {}, sel = pr.allergy === false ? [] : (prefs.allergens || []).filter(k => SEASON_BY[k]);
  const sens = !!(pr.asthma || pr.copd);
  const allergic = !!(pr.allergy || sel.length || (pr.asthma && pr.allergy !== false));
  const m = day.date ? new Date(day.date + 'T12:00:00').getMonth() : new Date().getMonth();
  const inv = day.inversion || {}, items = [];
  const add = (w, head, text, why) => items.push({ w, head, text, why });

  // Pollen mit Tagesprognose (Copernicus)
  const keys = sel.length ? sel.filter(k => POLLEN_NAMES[k]) : (allergic ? Object.keys(POLLEN_NAMES) : []);
  let top = null;
  keys.forEach(k => { const v = (day.pollen || {})[k] || 0, L = pollenLevel(k, v); if(L.i >= 2 && (!top || L.i > top.i || (L.i === top.i && v > top.v))) top = { k, v, i: L.i }; });
  if(top){
    const P = SEASON_BY[top.k], best = calmHour((day.pollen_hourly || {})[top.k] || [], Math.max(6, hour));
    const low = best ? ' Am wenigsten fliegen gegen ' + best.lo + ' Uhr.' : '';
    add(top.i === 3 ? 9 : 6, P.pn + ' ' + (top.i === 3 ? 'hoch' : 'mäßig'),
      (top.i === 3 ? 'Heute fliegen viele ' : 'Heute fliegen spürbar ') + P.pn + '.' + low + (pr.asthma ? ' Notfallspray griffbereit halten.' : ''), 'pollen');
  }
  // Gewählte Arten ohne Tagesprognose: Blühkalender
  const cal = sel.map(k => SEASON_BY[k]).filter(P => !P.k && P.pk.includes(m));
  if(cal.length) add(cal.some(P => P.pot >= 2) ? 5 : 2, peakName(...cal) + ': ' + list(cal.map(P => P.n)),
    'Laut Kalender ist jetzt ' + peakName(...cal) + ': ' + list(cal.map(P => P.n)) + '. Dafür gibt es keine Tageswerte. Achte heute besonders auf Beschwerden.', 'pollen');

  // Luft. Kommt die mäßige Stufe vom Ozon, zählt die Tageszeit und nicht die Straße
  const ozone = !murky(day) && day.o3_max > 100;
  if(day.aqi_max > 60) add(sens ? 9 : 7, 'Belastete Luft', 'Die Luft ist heute schlecht (Index ' + day.aqi_max + '). Draußen nur kurz anstrengen.' + (sens ? ' Notfallspray mitnehmen.' : ''), ozone ? 'ozone' : 'air');
  else if(day.aqi_max > 40) add(sens ? 6 : 4, 'Mäßige Luft', 'Die Luft ist heute nur mäßig (Index ' + day.aqi_max + '). ' + (ozone ? 'Das liegt am Ozon. Sport draußen besser am Vormittag.' : 'Längere Wege lieber abseits großer Straßen.'), ozone ? 'ozone' : 'air');
  if(day.o3_max > 120) add(sens ? 7 : 4, 'Viel Ozon', 'Am Nachmittag viel Ozon (bis ' + fmt(day.o3_max) + ' µg/m³). Sport draußen besser am Vormittag.', 'ozone');
  if(inv.level === 'stark' && murky(day)) add(sens ? 6 : 4, 'Wenig Luftaustausch', 'Am Morgen kaum Wind. Schlechte Luft bleibt dann am Boden. Spaziergang und Lüften besser zu Mittag.', 'air');
  if(typeof inv.t2m === 'number'){
    if(inv.t2m < -5) add(sens ? 8 : 3, 'Eisige Luft', 'Früh ' + fmt(inv.t2m, 1) + ' °C. Schal locker vor Mund und Nase. Durch die Nase atmen und langsam starten.', 'cold');
    else if(inv.t2m < 2 && sens) add(4, 'Kalte Luft', 'Früh ' + fmt(inv.t2m, 1) + ' °C. Vor Bewegung draußen gut aufwärmen. Durch die Nase atmen.', 'cold');
  }
  if(!items.length) add(1, 'Gute Luft', 'Die Luft ist heute gut' + (placeName ? ' in ' + placeName : '') + '.' + outdoors(day.rough ?? (inv.gust >= 16.6 ? 'storm' : '')));     // Mitteilungen kennen nur die Böen am Morgen, in m/s

  items.sort((a, b) => b.w - a.w);
  const ex = exerciseFor(pr);
  return {
    title: items[0].head,
    text: items.slice(0, 2).map(i => i.text).join(' '),
    level: items[0].w >= 7 ? 3 : items[0].w >= 4 ? 2 : 1,
    why: items[0].why || 'good',
    ex
  };
}

/** Kalenderwoche nach ISO 8601, z. B. "2026-W45". */
export function isoWeek(d = new Date()){
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const n = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - n);
  const y = t.getUTCFullYear(), w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return y + '-W' + String(w).padStart(2, '0');
}

const GENERAL = [
  { title: 'Drei Minuten ruhig atmen', text: '4 Sekunden ein, 6 Sekunden aus. Langsam atmen und länger ausatmen: Das entspannt viele Menschen. Gut als kurze Pause. Die Anleitung findest du unter „Atmen“.' },
  { title: 'Richtig lüften', text: 'Mehrmals am Tag 5 bis 10 Minuten das Fenster ganz öffnen. Das bringt mehr frische Luft als ein gekipptes Fenster. Bei trüber Luft oder vielen Pollen: Die beste Zeit zeigt dir Atemwetter.' },
  { title: 'Durch die Nase atmen', text: 'Die Nase wärmt, befeuchtet und filtert die Luft. Atme deshalb bewusst durch die Nase. Das lohnt sich vor allem bei kühlem Wetter und beim gemütlichen Gehen.' },
  { title: 'Bewegung an der frischen Luft', text: 'Regelmäßige Bewegung im Freien tut Körper und Atmung gut. Noch angenehmer wird es abseits großer Straßen und zu Zeiten mit guter Luft.' },
  { title: 'Gute Luft in Innenräumen', text: 'Kochen, Kerzen und Rauch machen die Luft in der Wohnung schlechter. Nach dem Kochen kurz lüften. In der Wohnung nicht rauchen.' },
  { title: 'Eine bewusste Auszeit', text: 'Ein paar ruhige Atemzüge am offenen Fenster. Oder ein kurzer Spaziergang in der Mittagspause. Kleine Auszeiten im Alltag tun deiner Gesundheit gut.' }
];

// Allgemeine Tipps für die kalte Jahreszeit (November bis Februar), ohne feste Monatsnamen
const WINTER = [
  { title: 'Nebel im Tal, klare Luft am Berg', text: 'Im Winter liegt oft kalte Luft im Tal. Darüber ist es wärmer und sonnig. Dann bleiben Feinstaub und Abgase unten. Ein Ausflug in höhere Lagen tut gut. Lüfte kurz und kräftig, wenn sich der Nebel aufgelöst hat.' },
  { title: 'Trockene Heizungsluft', text: 'Heizungsluft ist oft sehr trocken. Das kann Nase und Hals reizen. Lüfte mehrmals am Tag kurz und kräftig. Trink über den Tag verteilt genug.' }
];

/** Heutiges Datum in Österreich als "JJJJ-MM-TT". */
export const viennaToday = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' });

/** Montag und Sonntag einer ISO-Woche ("2026-W52") als "JJJJ-MM-TT". */
export function weekRange(week){
  const y = +String(week).slice(0, 4), w = +String(week).slice(-2);
  const jan4 = new Date(Date.UTC(y, 0, 4)), mon = new Date(jan4);
  mon.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (w - 1) * 7);
  const sun = new Date(mon); sun.setUTCDate(mon.getUTCDate() + 6);
  return { monday: mon.toISOString().slice(0, 10), sunday: sun.toISOString().slice(0, 10) };
}
/** Woche zum Lesen, z. B. "21.–27. Dezember" oder "28. Dezember – 3. Jänner". */
export function weekLabel(week){
  const { monday, sunday } = weekRange(week);
  const d1 = +monday.slice(8), m1 = +monday.slice(5, 7) - 1, d2 = +sunday.slice(8), m2 = +sunday.slice(5, 7) - 1;
  return m1 === m2 ? d1 + '.–' + d2 + '. ' + MN[m2] : d1 + '. ' + MN[m1] + ' – ' + d2 + '. ' + MN[m2];
}

/**
 * Automatischer Tipp der Woche aus den Daten ab heute und der aktuellen Jahreszeit.
 * Wird am Montag einmal für die ganze Woche erstellt (Edge Function „weekly-tip“, Tabelle weekly_tips).
 * Die App rechnet nur selbst, wenn für ihren Ort noch kein Tipp gespeichert ist.
 * @param days   alle Tage eines Ortes (vergangene Tage werden übersprungen)
 * @param week   ISO-Woche (für die Abwechslung der allgemeinen Tipps)
 * @param today  Datum "JJJJ-MM-TT" (Standard: heute in Österreich)
 */
export function weeklyTip(days, placeName, week, today){
  today = today || viennaToday();
  const ahead = (days || []).filter(d => d && d.date >= today).slice(0, 7);
  return topicTip(ahead, placeName, week || isoWeek(new Date(today + 'T12:00:00')), new Date(today + 'T12:00:00').getMonth());
}

function topicTip(days, placeName, week, m){
  const inv = days.filter(d => d.inversion && d.inversion.level === 'stark' && murky(d)).length;
  const bad = days.filter(d => d.aqi_max > 40 && murky(d)).length;          // Feinstaub oder Abgase. Tage mit Ozon zählen hier nicht, dafür gibt es einen eigenen Tipp
  const cold = days.some(d => d.inversion && typeof d.inversion.t2m === 'number' && d.inversion.t2m < 0);
  const ozone = days.some(d => d.o3_max > 100);
  const where = placeName ? ' in ' + placeName : '';
  const peaks = SEASON.filter(P => P.pot === 3 && P.pk.includes(m) && P.g !== 3);
  const spores = SEASON.filter(P => P.g === 3 && P.pk.includes(m));
  if(inv >= 2) return { title: 'Trübe Luft im Tal: richtig lüften und bewegen', text: 'Diese Woche gibt es' + where + ' oft wenig Wind und mäßige Luft. Lüfte am besten zu Mittag. Geh auch zu Mittag ins Freie. Meide große Straßen. Die Werte für jeden Tag findest du unter „Heute“.' };
  if(bad >= 2) return { title: 'Belastete Luft: richtig lüften und bewegen', text: 'Diese Woche liegen' + where + ' an mehreren Tagen Feinstaub oder Abgase über dem Richtwert. Lüfte kurz und kräftig. Meide große Straßen. Die beste Zeit zum Lüften findest du unter „Heute“.' };
  if(peaks.length) return { title: 'Starke Blüte im ' + MN[m] + ': ' + list(peaks.map(P => P.n)), text: 'Jetzt ist meist Hauptblüte: ' + list(peaks.map(P => P.n)) + '. Mit Allergie: abends die Haare waschen. Kleidung nicht im Schlafzimmer ablegen. Lüften, wenn wenig Pollen fliegen. Wähle deine Arten im Allergie-Check. Dann passen deine Tagestipps genau.' };
  if(ozone) return { title: 'Sommerluft: Sport am Vormittag', text: 'An sonnigen Tagen steigt Ozon bis zum Nachmittag. Mach Sport draußen besser am Vormittag oder am Abend. Empfindliche Atemwege merken den Unterschied oft.' };
  if(cold) return { title: 'Kalte Luft: sanft starten', text: 'Diese Woche wird es' + where + ' am Morgen frostig. Kalte, trockene Luft reizt empfindliche Atemwege. Vielen hilft ein Schal vor Mund und Nase. Langsam aufwärmen und durch die Nase atmen.' };
  if(spores.length) return { title: 'Schimmelpilzsporen im Sommer', text: 'Im Hochsommer fliegen viele Schimmelpilz-Sporen, zum Beispiel Alternaria. Vor allem an warmen, trockenen und windigen Tagen. Mit Allergie: Ernte-Arbeit und frisch gemähte Wiesen meiden.' };
  const pool = [10, 11, 0, 1].includes(m) ? WINTER.concat(GENERAL) : GENERAL;
  const n = parseInt(String(week || isoWeek()).slice(-2), 10) || 0;
  return pool[n % pool.length];
}

/** Ein von Hand eingetragener Tipp gilt bis zum Sonntag der Woche, in der er gespeichert wurde. Ab Montag kommt wieder der automatische. */
export function manualTipUntil(tip){
  if(!tip || tip.auto || (!tip.title && !tip.text) || !/^\d{4}-\d{2}-\d{2}$/.test(tip.date || '')) return null;
  return weekRange(isoWeek(new Date(tip.date + 'T12:00:00'))).sunday;
}
export function manualTipActive(tip, today){
  const until = manualTipUntil(tip); today = today || viennaToday();
  return !!until && tip.date <= today && today <= until;
}

/**
 * Dezenter Partner-Hinweis zum Tagestipp (nur in der App, nie in Mitteilungen).
 * Nur an Tagen, an denen eine Auszeit drinnen naheliegt. Kein Heilversprechen; Raum immer als Ergänzung.
 * @returns Text oder null
 */
export function partnerLine(tip){
  if(!tip || tip.level < 2) return null;
  return ({
    air: 'Trübe Luft draußen? Gönn dir eine ruhige Auszeit drinnen, zum Beispiel im Sauerstoff-Sole-Raum von MAYOKA in Dornbirn.',
    ozone: 'Heißer Tag mit viel Ozon? Eine ruhige Auszeit drinnen tut gut, zum Beispiel im Sauerstoff-Sole-Raum von MAYOKA in Dornbirn.',
    pollen: 'Viele Pollen draußen? Gönn dir eine ruhige Auszeit drinnen, zum Beispiel im Sauerstoff-Sole-Raum von MAYOKA in Dornbirn.',
    cold: 'Eisig draußen? Eine warme, ruhige Auszeit tut gut, zum Beispiel im Sauerstoff-Sole-Raum von MAYOKA in Dornbirn.'
  })[tip.why] || null;
}
