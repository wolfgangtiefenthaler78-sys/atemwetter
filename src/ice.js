/* Atemwetter – Eisbad und Kaltwasserschwimmen: Richtwerte, Phasen, beste Zeit am Tag und Texte. Ohne Abruf und ohne Bildschirmzugriff.
   Alle Studien stehen in PubMed, die DOI sind geprüft (27.12.2026). Die Richtwerte für die Dauer sind Vorsicht, keine Studie: Eine beste Dauer ist nicht bekannt. */

/* ---------- Dauer ---------- */
export const LEVELS = [{ id: 'neu', name: 'Neu dabei' }, { id: 'oft', name: 'Geübt' }];
export const STEPS = [30, 60, 90, 120, 180, 240, 300, 420, 600];          // wählbare Dauer in Sekunden
export const PREP = 20;                                                   // Sekunden zum Hineingehen
// Anhaltspunkte: 3 Minuten bei 15° für Ungeübte (Tipton 1998), 2 bis 10 Minuten bei 2 bis 7° für Geübte (in Knechtle 2020). Darunter bewusst kürzer.
const MOST = { neu: [[5, 30], [10, 60], [15, 120], [99, 180]], oft: [[5, 120], [10, 180], [15, 300], [99, 600]] };
/** Höchstens so lange, in Sekunden */
export const limit = (temp, level) => MOST[level].find(x => temp < x[0])[1];
export const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s) % 60).padStart(2, '0');
export const long = s => s < 60 ? s + ' Sekunden' : s === 60 ? '1 Minute' : s % 60 ? clock(s) + ' Minuten' : s / 60 + ' Minuten';

/** Was gerade geschieht. s: Sekunden seit dem Hineingehen, dur: gewählte Dauer. */
export function stage(s, dur){
  if(s < 0) return ['Gleich geht es los', 'Geh langsam hinein, zuerst nur mit den Füßen. Dann Stück für Stück tiefer.'];
  if(s >= dur) return ['Geh jetzt heraus', 'Komm langsam aus dem Wasser und halte dich fest.'];
  if(s < 40) return ['Kälteschock', 'Lang ausatmen. Der Schock lässt gleich nach.'];
  if(s < 180) return ['Der Atem wird ruhiger', 'Ruhig weiteratmen. Lass den Kopf über Wasser.'];
  return ['Hände und Füße werden steif', 'Bleib am Rand. Geh heraus, wenn du unsicher wirst.'];
}

/* ---------- Beste Zeit am Tag ---------- */
/** So kalt fühlt sich die Luft im Wind an (Formel der Wetterdienste, wind in m/s) */
export function felt(temp, wind){
  const v = Math.pow(wind * 3.6, 0.16);
  return temp <= 10 && wind * 3.6 >= 5 ? Math.min(temp, 13.12 + 0.6215 * temp - 11.37 * v + 0.3965 * temp * v) : temp;
}
const cost = h => Math.max(0, 12 - h.felt) / 6 + (h.gust >= 60 || h.ice ? 8 : h.gust >= 40 ? 2 : 0) + (h.wet >= 1 ? 2 : h.wet ? 1 : h.maybe ? 0.1 : 0);
/**
 * @param hours  Stunden ab jetzt aus build() in weather.js
 * @param murky  Ist die Luft heute belastet?
 * @returns null ohne Vorhersage, sonst { level: 'gut' | 'kurz' | 'nein', tomorrow, title, text, from, to }
 */
export function fit(hours, murky){
  // Nur Stunden, die ganz vor Sonnenuntergang liegen
  const light = hours.filter((h, i) => h.day && h.temp != null && h.wind != null && !(hours[i + 1] && !hours[i + 1].day)), date = light.length && light[0].date;
  if(!date) return null;
  const L = light.filter(h => h.date === date).map(h => { const x = { hour: h.hour, temp: h.temp, gust: (h.gust == null ? h.wind * 1.6 : h.gust) * 3.6, wet: h.rain >= 0.1 && h.prob !== 10 ? h.rain : 0, maybe: h.rain >= 0.1 && h.prob === 10, snow: h.type === 'snow', ice: h.rain >= 0.1 && h.type === 'ice', felt: felt(h.temp, h.wind) }; x.cost = cost(x); return x; });
  // Die zwei besten Stunden, dazu gleich gute Nachbarn (höchstens vier). „Jetzt“ geht vor, wenn es fast so gut ist.
  const n = Math.min(2, L.length), at = i => L.slice(i, i + n).reduce((s, x) => s + x.cost, 0) / n; let a = 0;
  for(let i = 1; i + n <= L.length; i++) if(at(i) < at(a) - 1e-9) a = i;
  const tomorrow = date !== hours[0].date, now = !tomorrow && L[0].hour === hours[0].hour && at(0) <= at(a) + 0.3; if(now) a = 0;
  let b = a + n; const most = at(a) + 0.25;
  while(b - a < 4 && L[b] && L[b].cost <= most) b++;
  while(!now && b - a < 4 && L[a - 1] && L[a - 1].cost <= most) a--;
  const best = L.slice(a, b), mean = k => best.reduce((s, x) => s + x[k], 0) / best.length, gust = Math.max(...best.map(x => x.gust)), wet = best.filter(x => x.wet), ice = best.some(x => x.ice), T = Math.round(mean('temp')) || 0, F = Math.round(mean('felt')) || 0;
  const day = tomorrow ? 'Morgen' : 'Heute', to = best[best.length - 1].hour + 1, when = now ? 'jetzt bis ' + to + ' Uhr' : best[0].hour + ' bis ' + to + ' Uhr';
  const level = gust >= 60 || ice || F < -15 ? 'nein' : gust >= 40 || F < -5 || best.every(x => x.wet >= 1) || (murky && !tomorrow) ? 'kurz' : 'gut';
  const air = 'Die Luft hat dann rund ' + deg(T) + '. ', wind = gust < 20 ? 'fast windstill' : gust < 40 ? 'etwas windig' : gust < 60 ? 'windig' : 'stürmisch';
  const text = level === 'nein' ? (gust >= 60 ? 'Es ist stürmisch. ' : ice ? 'Der Regen kann gefrieren, dann sind die Wege glatt. ' : 'Es ist sehr kalt und windig. ') + 'Bleib dem offenen Wasser fern. Eine kalte Dusche daheim geht immer.'
    : 'Am besten ' + when + '. ' + air + (wet.length ? wet.every(x => x.snow) ? 'Es schneit und ist ' : 'Es ist nass und ' : 'Es ist ' + (best.some(x => x.maybe) ? 'wahrscheinlich ' : '') + 'trocken und ') + wind + '.' + (T - F >= 2 ? ' Im Wind fühlt es sich an wie ' + deg(F) + '.' : '')
      + (hours.some(h => h.date === date && h.hour < to && h.type === 'ice' && h.rain >= 0.1) ? ' Vorsicht, es kann glatt sein.' : '') + (murky && !tomorrow ? ' Die Luft ist heute belastet, bleib daher nur kurz.' : '');
  return { level, tomorrow, title: day + { gut: ' passt das Wetter', kurz: ' nur kurz', nein: ' besser nicht' }[level], text, from: best[0].hour, to };
}
export const deg = (x, d = 0) => (x < 0 ? '−' : '') + Math.abs(x).toLocaleString('de-AT', { minimumFractionDigits: d, maximumFractionDigits: d }) + '°';

/* ---------- Eigene Angaben ---------- */
/** Hinweis je Angabe: [Name, Text]. Gezeigt wird nur, was in der App eingeschaltet ist. */
export const CARE = {
  asthma: ['Asthma', 'Kälte kann deine Atemwege in wenigen Minuten verengen. Geh nur hinein, wenn es deine Praxis erlaubt. Leg dein Notfallspray griffbereit ans Ufer.'],
  copd: ['COPD', 'Kalte Luft kann die Atemnot verstärken. Geh nur hinein, wenn es deine Praxis erlaubt.'],
  allergy: ['Allergie', 'Bekommst du durch Kälte juckende Schwellungen (Quaddeln)? Das kann eine Kälte-Allergie sein. Im kalten Wasser wird sie lebensgefährlich. Geh dann nicht hinein und lass es ärztlich abklären.'] };

/* ---------- Texte: [Überschrift, Kurzfassung, Text, Art der Studie, [Quelle, DOI] …] ---------- */
const KNECHTLE = ['Knechtle 2020', '10.3390/ijerph17238984'], CAIN = ['Cain 2025', '10.1371/journal.pone.0317615'], TIPTON = ['Tipton 1998', '10.1007/s004210050416'];
export const BODY = [
  ['0–30 Sekunden|Kälteschock', 'Der gefährlichste Moment', 'Du schnappst nach Luft und atmest sehr schnell. Dein Herz rast.', 'Übersicht', KNECHTLE],
  ['nach 2 Minuten|Der Schock lässt nach', 'Du kannst wieder ruhig atmen', 'Der Schock lässt nach rund 2 Minuten nach. Dann beruhigt sich auch der Atem.', 'Übersicht', KNECHTLE],
  ['3–30 Minuten|Die Kraft lässt nach', 'Finger und Beine gehorchen schlechter', 'Haut, Muskeln und Nerven kühlen aus, etwa von der 3. bis zur 30. Minute. Auch gute Schwimmer verlieren Kraft. In 10° kaltem Wasser hielten nur 5 von 10 Schwimmern 90 Minuten durch. Bei 25° waren es alle.', 'Versuch, 10 Menschen', ['Tipton 1999', '10.1016/S0140-6736(99)07273-6']],
  ['ab 30 Minuten|Unterkühlung', 'Der ganze Körper kühlt aus', 'Das beginnt nach rund 30 Minuten. In eiskaltem Wasser geht es schneller.', 'Übersicht', KNECHTLE],
  ['bis 1 Stunde|Nach dem Bad', 'Dir wird oft noch kälter', 'Ein geübter Eisschwimmer war erst 40 bis 56 Minuten danach am kältesten.', 'Bericht über einen Menschen', ['Knechtle 2015', '10.1186/s40064-015-1197-y']]];
export const DOSE = [
  ['30–90 Sekunden|Kalt duschen', 'Weniger Fehltage, aber nicht weniger krank', 'Wer das 30 Tage lang tat, fehlte 29 Prozent weniger in der Arbeit. Krank waren sie aber gleich viele Tage.', 'Studie mit Zufalls-Gruppen, 3.018 Menschen', ['Buijze 2016', '10.1371/journal.pone.0161749']],
  ['3 Minuten|Sechs Mal bei 15°', 'Der Kälteschock wird schwächer', 'Danach war der Kälteschock deutlich schwächer, sogar in 10° kaltem Wasser.', 'Versuch, 13 Männer', TIPTON],
  ['10–15 Minuten|Bei 11 bis 15°', 'Hilft nach dem Sport gegen Muskelkater', 'Nach dem Sport half das am besten gegen Muskelkater. Direkt nach dem Krafttraining bremst es aber den Aufbau der Muskeln.', 'Übersicht mit 55 Studien, Versuch mit 21 Männern', ['Wang 2025', '10.3389/fphys.2025.1525726'], ['Roberts 2015', '10.1113/JP270570']],
  ['1 Stunde|Bei 14°', 'Nur ein Versuch. Nicht nachmachen', 'Der Körper verbrauchte viereinhalb Mal so viel Energie. Ein Botenstoff, der wach macht, stieg auf das Sechsfache. Das war ein Versuch unter Aufsicht. Mach das nicht nach.', 'Versuch, junge Männer', ['Šrámek 2000', '10.1007/s004210050065']]];
export const USE = [
  ['Stress', 'Vielleicht: zwölf Stunden später weniger', 'Zwölf Stunden nach dem Bad waren Menschen weniger gestresst. Gleich danach und am nächsten Tag war kein Unterschied da.', 'Übersicht, 11 Studien, 3.177 Menschen', CAIN],
  ['Schlaf und Wohlbefinden', 'Vielleicht: erst wenige kleine Studien', 'Es gibt erste gute Hinweise, aber nur aus wenigen kleinen Studien. Winterschwimmer fühlten sich nach vier Monaten tatkräftiger. Das kann auch an der Bewegung im Freien liegen.', 'Übersicht und Vergleich ohne Zufalls-Gruppen', CAIN, ['Huttunen 2004', '10.3402/ijch.v63i2.17700']],
  ['Stimmung', 'Nicht belegt', 'Die Studien reichen dafür nicht aus. Kaltes Wasser ersetzt keine Behandlung bei einer Depression.', 'Übersicht, 13 Studien, 4.105 Menschen', ['Ngandeu Schepanski 2026', '10.3389/fphys.2026.1926423']],
  ['Abwehrkräfte', 'Nicht belegt', 'Ein klarer Nutzen war nicht zu sehen. In der ersten Stunde nach dem Bad stiegen die Entzündungswerte sogar.', 'Übersicht, 11 Studien, 3.177 Menschen', CAIN],
  ['Abnehmen', 'Nicht belegt', 'Geübte Winterschwimmer erzeugen in der Kälte mehr Wärme. Dass man dadurch abnimmt, hat die Studie nicht gezeigt.', 'Vergleich, junge Männer', ['Søberg 2021', '10.1016/j.xcrm.2021.100408']],
  ['Asthma und COPD', 'Nicht untersucht', 'Wir haben nur den Bericht über eine Frau gefunden. Ihr Asthma verschwand, als sie regelmäßig im Freien schwamm. Ein einzelner Fall ist kein Beweis. Kalte Luft kann die Atemwege verengen.', 'Bericht über einen Menschen und Übersicht zu kalter Luft', ['Greenfield 2023', '10.3389/fmed.2023.1169639'], ['Millqvist 2015', '10.1080/23328940.2015.1012979']]];
export const HABIT = [
  'Beginne daheim: 30 Sekunden kalt duschen.',
  'Dann Wasser mit rund 15°, höchstens 3 Minuten.',
  'Stell dich zuerst nur mit den Füßen hinein. Geh dann Stück für Stück tiefer: Unterschenkel, Knie, Oberschenkel, Hüfte, Bauch.',
  'Warte jedes Mal, bis du ruhig atmest. Du musst nicht ganz hinein. Auch nur die Füße sind ein guter Anfang.',
  'Nach vier bis sechs Bädern ist der Kälteschock deutlich schwächer. Erst dann wird es kälter.',
  'Geh nur, wenn du dich sicher fühlst. Angst bremst die Gewöhnung.'];
export const HABIT_FACTS = [
  ['Stück für Stück ist sanfter', 'Ein Drittel weniger heftiges Atmen im ersten Schreck', 'Im Versuch gingen Menschen auf zwei Arten ins kalte Wasser. Einmal gleich bis zum Hals, einmal zuerst 30 Sekunden nur bis zur Hüfte. Mit der Pause atmeten sie im ersten Schreck rund ein Drittel weniger heftig.', 'Versuch', ['Hayward 1989', '', '2604671']]];
export const HABIT_SRC = [TIPTON, ['Barwood 2024', '10.1016/j.jtherbio.2023.103775'], ['Barwood 2017', '10.1016/j.physbeh.2017.02.026']];
export const WARM = [
  'Nasses ausziehen, abtrocknen, trocken anziehen. Haube und Handschuhe zuerst bereitlegen.',
  'Aus dem Wind gehen. Ein winddichter Umhang wärmt besser als ein Handtuch.',
  'Warm trinken und zittern lassen: Zittern wärmt.',
  'Nicht gleich loslaufen. Bei Bewegung sank die Körpertemperatur im Versuch noch weiter.',
  'Bleib eine Stunde lang nicht allein.',
  'Fahr nicht gleich Auto. Warte eine Stunde und so lange, bis du nicht mehr zitterst. Kalte Hände sind langsam und ungeschickt.'];
export const WARM_SRC = [['Read 2024', '10.1136/bmjsem-2024-001934'], ['Giesbrecht 1998', '', '9451529'], ['Cheung 2003', '', '14503680']];
export const SAFE_SRC = [['Tipton 2017', '10.1113/EP086283'], ['Shattock 2012', '10.1113/jphysiol.2012.229864'], ['Lindholm 2009', '10.1152/japplphysiol.90991.2008'], ['Hårdstedt 2020', '10.1016/j.chest.2020.04.028'], ['Leuci 2026', '10.1152/japplphysiol.00578.2026']];
export const CARE_FACTS = [
  ['Asthma und COPD', 'Kälte kann die Atemwege verengen', 'Kalte Luft kann die Atemwege in wenigen Minuten verengen. Das kann schon geschehen, wenn nur die Haut oder die Nase kalt wird. In einem Versuch fuhren 14 Menschen mit COPD bei −20° Rad. Sie hatten mehr Atemnot als im warmen Raum.', 'Übersicht und Versuch', ['Koskela 2007', '10.3402/ijch.v66i2.18237'], ['Koskela 1998', '10.1378/chest.113.6.1560']],
  ['Kälte-Allergie', 'Kaltes Wasser löst oft schwere Reaktionen aus', 'Von 412 Betroffenen hatten 37 Prozent schon eine schwere Reaktion im ganzen Körper. Der häufigste Auslöser war das Eintauchen in kaltes Wasser.', 'Beobachtungs-Studie aus 32 Zentren', ['Bizjak 2022', '10.1111/all.15194']]];
