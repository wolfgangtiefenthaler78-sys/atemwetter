/* Atemwetter – Luftqualität eines Tages als Grafik: der Index je Stunde als Linie, dahinter die Stufen von „gut“ aufwärts, jede gleich hoch.
   Alles in Prozent und rem wie in weather-chart.js: passt sich ohne Nachmessen an Breite und Schriftgröße an, kein Zeitgeber. */
import { curve } from './weather-chart.js';

const STEP = 20;                                          // so viele Punkte umfasst eine Stufe
/** Wie viele Stufen zu sehen sind: mindestens drei, sonst bis knapp über den höchsten Wert. So bleiben die Tage vergleichbar. */
export const levels = (...values) => Math.max(3, Math.ceil((Math.max(...values) + 2) / STEP));
/** Lage einer Stunde in Prozent: von links, von oben. */
export const spot = (h, x, n) => [(h + .5) / 24 * 100, 100 - x / (n * STEP) * 100];

/** @param v Index je Stunde (null = fehlt)  @param n Anzahl der Stufen (levels)  @param B Stufen { name, color } */
export function drawAir(v, n, B){
  const P = v.map((x, h) => x == null ? null : spot(h, x, n)).filter(Boolean); if(P.length < 2) return '';
  const all = [[0, P[0][1]], ...P, [100, P[P.length - 1][1]]], line = curve(all), rows = Array.from({ length: n }, (_, i) => B[Math.min(i, B.length - 1)]);
  const early = P.slice(0, 7).map(p => (100 - p[1]) / 100 * n);                                                 // Höhe der Linie am linken Rand, in Stufen
  return '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><linearGradient id="aq-g" gradientUnits="userSpaceOnUse" x1="0" y1="100" x2="0" y2="0">'
    + rows.map((b, i) => [i, i + 1].map(k => '<stop offset="' + (k / n).toFixed(3) + '" style="stop-color:' + b.color + '"/>').join('')).join('') + '</linearGradient>'
    + '<path class="a" fill="url(#aq-g)" d="' + line + 'V100H0Z"/><path class="g" d="' + rows.slice(1).map((_, i) => 'M0 ' + ((i + 1) / n * 100).toFixed(2) + 'H100').join('') + '"/><path class="t" d="' + line + '"/></svg>'
    + rows.map((b, i) => { const mid = early.filter(x => x > i && x < i + 1), low = mid.length && mid.reduce((a, x) => a + x - i, 0) / mid.length > .5;      // Name der Stufe dort, wo die Linie nicht ist
      return '<i class="b" style="bottom:' + i / n * 100 + '%;height:' + 100 / n + '%;background:' + b.color + '"></i>' + (i < B.length ? '<small style="' + (low ? 'bottom:' + i / n * 100 : 'top:' + (n - i - 1) / n * 100) + '%">' + b.name.toLowerCase() + '</small>' : ''); }).join('')
    + '<span class="x"></span><i class="p"></i>';
}
