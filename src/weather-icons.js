/* Atemwetter – Wettersymbole (selbst gezeichnet) auf himmelblauem Feld. Farben: --sky, --sun, --cloud, --cloud-l, --drop, --drop2 in src/styles.css. */
const at = (x, y, k, s) => '<g transform="translate(' + x + ' ' + y + ') scale(' + k + ')">' + s + '</g>';
const SUN = '<g class="s"><circle r="8.5"/><path d="M0-12.5v-4M0 12.5v4M-12.5 0h-4M12.5 0h4M-8.8-8.8l-2.9-2.9M8.8 8.8l2.9 2.9M-8.8 8.8l-2.9 2.9M8.8-8.8l2.9-2.9"/></g>';
const MOON = '<path class="s" d="M9.5 4.5A11 11 0 0 1-4.5-9.5 11 11 0 1 0 9.5 4.5Z"/>';
const CLOUD = '<path class="c" d="M-10 9A6.8 6.8 0 0 1-9.6-4.6 10 10 0 0 1 9.4-3.4 6.4 6.4 0 0 1 10.6 9Z"/>', BACK = CLOUD.replace('"c"', '"c b"');
const DROP = '<path class="d" d="M1.6-4-1.6 4"/>', FLAKE = '<path class="d f" d="M0-3.8v7.6M-3.3-1.9l6.6 3.8M-3.3 1.9l6.6-3.8"/>';

/** Zeichnet die Wetterlage o (aus src/weather.js: icon, type, tcc, day, n = 1 bis 3 Tropfen, maybe = Regen nur möglich). */
export function pic(o){
  const star = o.day ? SUN : MOON, wet = o.icon === 'rain' || o.icon === 'snow', open = o.tcc != null && o.tcc < 70; let s;
  if(o.icon === 'sun' || o.icon === 'moon') s = at(24, 24, o.day ? 1.12 : 1.25, star);
  else if(wet || o.maybe){
    const n = wet ? o.n || 1 : 1, one = i => o.type === 'snow' || ((o.type === 'mix' || o.type === 'ice') && i % 2) ? FLAKE : DROP;
    s = (open ? at(o.day ? 32 : 33, 13, 0.72, star) : at(30, 15, 0.8, BACK)) + at(22, 20, 1.18, CLOUD) + '<g' + (wet ? '' : ' class="p"') + '>' + [[24], [18, 28], [13, 23, 33]][n - 1].map((x, i) => at(x, 40, 1, one(i))).join('') + '</g>';
  }
  else if(o.icon === 'cloud') s = at(32, 18, 0.85, BACK) + at(22, 28, 1.15, CLOUD);
  else if(o.icon === 'none') s = at(24, 25, 1.25, CLOUD);
  else s = at(o.day ? 18 : 19, 18, 0.95, star) + at(28, 30, 1.05, CLOUD);                       // leicht bewölkt
  return '<svg class="wx-ic" viewBox="0 0 48 48" aria-hidden="true">' + s + '</svg>';
}
