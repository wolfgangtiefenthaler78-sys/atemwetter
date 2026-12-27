/* Atemwetter – Gelände unter der Regenkarte: Berge und Täler als kleine Bilder von 100 × 100 km (rund um Dornbirn vier Stück, zusammen 25 KB).
   Erzeugt von scripts/make_relief.py aus Höhendaten (Copernicus DEM). Geladen wird nur, was gerade zu sehen ist, und jedes Bild nur einmal.
   Fehlt eines (kein Netz), bleibt dort der einfache Grund; die Regenkarte funktioniert auch ohne. */
import { SITE_URL } from './config.js';

const SIDE = 100, EDGE = 1, X = [-4, 7], Y = [0, 10];    // Kacheln: je 100 km in der Rechnung der Karte, dazu 1 km Rand, damit keine Fugen zu sehen sind
const BASE = (import.meta.env && import.meta.env.MODE === 'single' ? SITE_URL : './') + 'assets/berge1/';     // die Apps sind eine einzige Datei: Bilder von der Website
const have = new Map();                                  // Kennung → Bild; fehlt eines, wird es beim nächsten Öffnen der App neu versucht

/** Zeichnet das Gelände für den Ausschnitt v = { x, y, w } (km). px: Breite in Bildschirmpunkten. ready() ruft neu zu zeichnen auf, sobald ein Bild da ist. */
export function drawRelief(g, v, px, ready){
  const k = px / v.w, h = v.w / 2, sx = x => (x - v.x + h) * k, sy = y => (v.y + h - y) * k;
  let any = false;
  for(let i = Math.max(X[0], Math.floor((v.x - h) / SIDE)); i <= Math.min(X[1], Math.floor((v.x + h) / SIDE)); i++) for(let j = Math.max(Y[0], Math.floor((v.y - h) / SIDE)); j <= Math.min(Y[1], Math.floor((v.y + h) / SIDE)); j++){
    const id = i + '_' + j; let im = have.get(id);
    if(!im){ im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async'; im.onload = ready; im.src = BASE + id + '.webp'; have.set(id, im); }
    if(im.complete && im.naturalWidth){ const x = sx(i * SIDE - EDGE), y = sy((j + 1) * SIDE + EDGE); g.drawImage(im, x, y, sx((i + 1) * SIDE + EDGE) - x, sy(j * SIDE - EDGE) - y); any = true; }
  }
  return any;
}
