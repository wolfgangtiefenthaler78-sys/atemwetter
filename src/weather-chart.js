/* Atemwetter – Verlauf eines Tages als Grafik: oben Symbole alle 4 Stunden, in der Mitte die Temperatur als Linie, unten Regen je Stunde.
   Alles in Prozent und rem: passt sich ohne Nachmessen an Breite und Schriftgröße an, kein Zeitgeber. */
import { sky, block, DRY } from './weather.js';
import { pic } from './weather-icons.js';

const deg = x => (String(Math.round(x) || 0)).replace('-', '−') + '°', mm = x => x.toLocaleString('de-AT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '\u00a0mm';
const TOP = 34, LOW = 66;                                 // Platz der Linie: von oben gemessen in Prozent der Höhe
const NAME = { snow: 'Schnee', mix: 'Schneeregen', ice: 'gefrierender Regen' };
/** Eine Stunde in Worten, für das Antippen und zum Vorlesen. */
export function hourText(h){
  const wet = h.rain >= DRY, sure = wet && h.prob !== 10, t = sky({ mm: sure ? h.rain : 0, type: h.type, tcc: h.tcc, day: h.day }).text;
  return h.hour + ' bis ' + (h.hour + 1) + '\u00a0Uhr: ' + (h.temp == null ? '' : deg(h.temp) + ', ') + (/^(Regen|Schnee)/.test(t) ? t : t[0].toLowerCase() + t.slice(1)) + (sure ? ', ' + mm(h.rain) : wet ? ', bis ' + mm(h.rain) + ' ' + (NAME[h.type] || 'Regen') + ' möglich' : '');
}
/** Weicher Linienzug durch alle Punkte (Catmull-Rom als Bézierkurve). */
export function curve(P){
  return P.map((p, i) => { if(!i) return 'M' + p; const a = P[i - 2] || P[i - 1], b = P[i - 1], d = P[i + 1] || p, f = x => x.toFixed(2);
    return 'C' + [b[0] + (p[0] - a[0]) / 6, b[1] + (p[1] - a[1]) / 6, p[0] - (d[0] - b[0]) / 6, p[1] - (d[1] - b[1]) / 6, p[0], p[1]].map(f).join(' '); }).join('');
}
/** Welche Punkte der Linie eine Zahl bekommen: höchster und tiefster Wert, dazu Anfang und Ende, wenn Platz ist. */
function marks(T){
  const k = T.length - 1, hi = T.indexOf(Math.max(...T)), lo = T.lastIndexOf(Math.min(...T)), out = [[hi, true]], free = i => out.every(x => Math.abs(x[0] - i) >= 4);
  if(free(lo)) out.push([lo, false]);
  if(free(0)) out.push([0, T[0] >= T[Math.min(3, k)]]);
  if(free(k)) out.push([k, T[k] >= T[Math.max(0, k - 3)]]);
  return out;
}

/** @param S Stunden des Tages, dazu die Stunde danach (build().span). Gibt das Innere der Grafik zurück. */
export function drawChart(S){
  const n = Math.min(24, S.length - 1); if(n < 3) return { html: '', times: '', wet: false };
  const L = S.slice(0, n + 1), T = L.map(h => h.temp), x = i => i / n * 100, ok = T.every(t => t != null);
  const flow = i => i && i < n ? (T[i - 1] + 2 * T[i] + T[i + 1]) / 4 : T[i];                                            // die Linie leicht geglättet, die Zahlen bleiben genau
  let html = '', times = '';
  for(let i = 2; i < n; i += 4){                          // Symbol in der Mitte von je 4 Stunden, darunter die Uhrzeit
    const b = block(L.slice(i - 2, Math.min(n, i + 2)));
    html += '<span class="wx-ch-s" style="left:' + x(i) + '%">' + pic(b) + '</span>'; times += '<span style="left:' + x(i) + '%">' + L[i].hour + '<i> Uhr</i></span>';
  }
  html += '<svg class="wx-ch-l" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="g" d="' + Array.from({ length: n - 1 }, (_, i) => (i + 1) % 4 === 2 ? 'M' + x(i + 1).toFixed(2) + ' 24V100' : '').join('') + '"/>';
  if(ok){
    const hi = Math.max(...T), lo = Math.min(...T), size = Math.max(6, hi - lo), mid = (hi + lo) / 2, y = t => (TOP + LOW) / 2 - (t - mid) / size * (LOW - TOP);      // kleine Unterschiede sehen auch klein aus
    html += '<path class="t" d="' + curve(T.map((t, i) => [x(i), y(flow(i))])) + '"/></svg>' + marks(T).map(([i, up]) => '<i class="wx-ch-p" style="left:' + x(i) + '%;top:' + y(flow(i)) + '%"></i><b class="wx-ch-t' + (i === 0 ? ' a' : i === n ? ' e' : '') + (up ? '' : ' u') + '" style="left:' + x(i) + '%;top:' + y(flow(i)) + '%">' + deg(T[i]) + '</b>').join('');
  } else html += '</svg>';
  const tall = v => v < DRY ? 0 : Math.max(9, Math.min(100, Math.sqrt(v / 5) * 100));                                     // immer derselbe Maßstab, so sind Tage vergleichbar: 5 mm je Stunde füllen das Feld
  html += '<span class="wx-ch-b">' + L.slice(0, n).map(h => '<span><i class="m" style="height:' + tall(h.most || 0) + '%"></i>' + (h.prob === 10 ? '' : '<i style="height:' + tall(h.rain) + '%"></i>') + '</span>').join('') + '</span><span class="wx-ch-x" hidden></span><span class="wx-ch-r" id="wx-ch-r" hidden></span>';
  return { html, times, n, wet: L.slice(0, n).some(h => h.rain >= DRY && h.prob !== 10), maybe: L.slice(0, n).some(h => (h.most || 0) >= DRY && (h.prob === 10 || h.most > h.rain)) };
}
