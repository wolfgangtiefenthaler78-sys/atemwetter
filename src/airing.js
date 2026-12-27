/* Atemwetter – die beste Zeit zum Lüften. Reine Rechnung ohne Abruf und ohne Bildschirmzugriff:
   Luftindex und Pollen je Stunde kommen aus den Tageswerten, Temperatur, Regen und Böen aus der Vorhersage (build() in weather.js). Alles liegt schon am Gerät.
   Jede Stunde bekommt Minuspunkte für das, was beim Lüften stört. Die zwei Stunden mit den wenigsten sind die beste Zeit. Fehlt ein Wert, zählt die Stunde nicht mit. */
import { pollenLevel } from './pollen.js';
import { STORM } from './weather.js';
const FROM = 6, TILL = 22, LEN = 2, MOST = 4;              // zwischen 6 und 22 Uhr, mindestens 2 und höchstens 4 Stunden
const NEAR = 0.4, SAME = 0.3, EASY = 0.6;                  // Unterschied in Punkten: „jetzt“ ist fast so gut · Nachbarstunde ist gleich gut · der ganze Tag passt
const WINDY = 40 / 3.6;                                    // Böen in m/s
const max = (a, f) => Math.max(...a.map(f)), mean = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length;

function cost(h){
  return (h.aqi <= 20 ? 0 : h.aqi <= 40 ? (h.aqi - 20) / 20 : 1 + (h.aqi - 40) / 8)
    + [0, 0.5, 3, 6][h.pollen] + h.share + (h.wet >= 0.5 ? 1.5 : h.wet ? 0.6 : 0)
    + (h.temp < 12 ? (12 - h.temp) / 8 : h.temp > 23 ? (h.temp - 23) / 3 : 0) + (h.gust > STORM ? 5 : h.gust > WINDY ? 1 : 0);
}

/**
 * @param hours  Stunden ab jetzt aus build(): {t, date, hour, temp, gust, wind, rain, prob}
 * @param days   Tageswerte ab heute: {date, aqi_hourly, pollen_hourly}
 * @param kinds  Pollenarten, die zählen
 * @param from   Bei trüber Luft im Tal ist es vor dieser Stunde schlechter (sonst 0)
 * @returns null, wenn Werte fehlen, sonst {tomorrow, now, from, to, poor (Gründe, warum es kaum passt), clean (Luft den ganzen Tag sauber), easy (jede Stunde passt), list, best, temp}
 */
export function airing(hours, days, kinds, from = 0){
  if(!hours.length || !days.length) return null;
  const first = hours[0], tomorrow = first.hour >= TILL - LEN + 1, date = tomorrow ? (hours.find(h => h.date > first.date) || {}).date : first.date, day = days.find(d => d.date === date);
  if(!day) return null;
  const count = h => kinds.reduce((s, k) => s + (((day.pollen_hourly || {})[k] || [])[h] || 0), 0), most = Math.max(...Array.from({ length: 24 }, (_, h) => count(h)));   // gleiche Stufe: lieber die Stunde mit weniger Pollen
  const list = hours.filter(h => h.date === date && h.hour >= FROM && h.hour < TILL).map(h => {
    const wet = h.rain >= 0.1 && h.prob !== 10 ? h.rain : 0, x = { hour: h.hour, temp: h.temp, gust: h.gust == null ? h.wind : h.gust, wet, maybe: h.rain >= 0.1 && h.prob === 10, aqi: (day.aqi_hourly || [])[h.hour],
      pollen: Math.max(0, ...kinds.map(k => pollenLevel(k, ((day.pollen_hourly || {})[k] || [])[h.hour]).i)) };
    x.share = x.pollen >= 2 ? 2 * count(h.hour) / most : 0; x.cost = x.aqi == null || x.temp == null ? null : cost(x) + (!tomorrow && x.hour < from ? 1 : 0); return x;
  });
  const spans = []; for(let i = 0; i + LEN <= list.length; i++){ const a = list.slice(i, i + LEN); if(a.every(x => x.cost != null)) spans.push({ i, cost: mean(a, x => x.cost) }); }
  if(!spans.length) return null;
  const top = spans.reduce((m, x) => x.cost < m.cost - 1e-9 ? x : m), now = !tomorrow && list[0].hour === first.hour && spans[0].i === 0 && spans[0].cost <= top.cost + NEAR, pick = now ? spans[0] : top;
  let a = pick.i, b = pick.i + LEN; const fits = x => x && x.cost != null && x.cost <= pick.cost + SAME;
  while(b - a < MOST && fits(list[b])) b++;
  while(!now && b - a < MOST && fits(list[a - 1])) a--;
  const best = list.slice(a, b), poor = [max(best, x => x.aqi) > 40 && 'air', max(best, x => x.pollen) >= 2 && 'pollen', best.every(x => x.wet >= 0.5) && 'rain', max(best, x => x.gust || 0) > STORM && 'storm'].filter(Boolean);
  return { tomorrow, now, from: best[0].hour, to: best[best.length - 1].hour + 1, poor, clean: day.aqi_hourly.every(x => x == null || x <= 40), easy: !poor.length && list.every(x => x.cost != null && x.cost <= pick.cost + EASY), list, best, temp: mean(best, x => x.temp) };
}

export const span = r => r.now ? 'jetzt bis ' + r.to + ' Uhr' : r.from + ' bis ' + r.to + ' Uhr';
/** Die eine Zeile auf der Karte. */
export const airingLine = r => r.poor.length ? (r.tomorrow ? 'Morgen' : 'Heute') + ' nur kurz lüften' : (r.tomorrow ? 'Morgen am besten lüften: ' : 'Am besten lüften: ') + span(r);

/** Begründung in einfachen Sätzen. Verglichen wird nur mit den übrigen Stunden des Tages. said: Dass die Luft sauber ist, steht schon darüber. */
export function airingWhy(r, said){
  const day = r.tomorrow ? 'morgen' : 'heute', rest = r.list.filter(x => !r.best.includes(x) && x.cost != null), out = [];
  if(r.poor.length){
    if(r.poor.includes('air')) out.push('Die Luft ist ' + day + ' belastet.');
    if(r.poor.includes('pollen')) out.push('Es fliegen ' + (max(r.best, x => x.pollen) > 2 ? 'viele' : 'spürbar') + ' Pollen.');
    if(r.poor.includes('storm')) out.push('Es ist stürmisch.');
    if(r.poor.includes('rain')) out.push('Es regnet lange.');
    out.push('Am ehesten passt es ' + (r.now ? '' : 'von ') + span(r) + '.', 'Öffne das Fenster ganz, aber nur rund 5 Minuten.');
    return out.join(' ');
  }
  const lead = r.now ? 'Bis dahin' : 'Dann', is = [], temps = r.list.map(x => x.temp).filter(x => x != null), hi = Math.max(...temps), lo = Math.min(...temps);
  if(rest.length){
    if(max(rest, x => x.aqi) > 40) out.push(lead + ' ist die Luft am saubersten.');
    if(max(rest, x => x.pollen) >= 2) out.push(lead + ' fliegen am wenigsten Pollen.');
    if(rest.some(x => x.wet) && !r.best.some(x => x.wet)) is.push(r.best.some(x => x.maybe) ? 'wahrscheinlich trocken' : 'trocken');
    if(hi > 24){ if(hi - lo >= 3 && Math.min(...r.best.map(x => x.temp)) <= lo + 0.5) is.push('am kühlsten'); }
    else if(r.temp >= mean(rest, x => x.temp) + 1 && max(r.best, x => x.temp) >= hi - 0.5) is.push('am mildesten');
    if(is.length) out.push((out.length ? 'Außerdem' : lead) + ' ist es ' + is.join(' und ') + '.');
  }
  if(r.clean && !said) out.unshift('Die Luft ist ' + day + ' sauber.');
  if(r.easy && rest.length) out.push('Auch die anderen Stunden passen gut.');
  out.push('Öffne das Fenster ganz: ' + (r.temp < 6 ? '5 Minuten reichen.' : r.temp < 16 ? '5 bis 10 Minuten.' : '10 bis 15 Minuten.'));
  return out.join(' ');
}
