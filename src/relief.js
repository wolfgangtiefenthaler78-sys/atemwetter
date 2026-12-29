/* Atemwetter – Gelände unter der Regenkarte: Berge und Täler als kleine Bilder, in zwei Feinheiten.
   Übersicht: 100 × 100 km je Bild (rund um Dornbirn vier Stück, zusammen 25 KB). Nah: 25 × 25 km je Bild, achtmal so fein; lädt erst, wenn jemand die Karte vergrößert.
   Erzeugt von scripts/make_relief.py aus Höhendaten (Copernicus DEM). Geladen wird nur, was gerade zu sehen ist, und jedes Bild nur einmal.
   Fehlt eines (kein Netz), bleibt dort die Übersicht oder der einfache Grund; die Regenkarte funktioniert auch ohne. */
import { SITE_URL } from './config.js';

const SIDE = 100, EDGE = 1, X = [-4, 7], Y = [0, 10];    // Übersicht: je 100 km in der Rechnung der Karte, dazu 1 km Rand, damit keine Fugen zu sehen sind
export const NEAR = 50;                                  // km: Bis zu dieser Kartenbreite gelten die feinen Bilder
const FAR = { dir: 'berge1/', side: SIDE, edge: EDGE, x: X, y: Y }, FINE = { dir: 'berge-nah1/', side: SIDE / 4, edge: 2 / 16, x: [X[0] * 4, X[1] * 4 + 3], y: [Y[0] * 4, Y[1] * 4 + 3] };
const BASE = (import.meta.env && import.meta.env.MODE === 'single' ? SITE_URL : './') + 'assets/';     // die Apps sind eine einzige Datei: Bilder von der Website
const have = new Map();                                  // Kennung → Bild; fehlt eines, wird es beim nächsten Öffnen der App neu versucht

/** Zeichnet das Gelände für den Ausschnitt v = { x, y, w } (km). px: Breite in Bildschirmpunkten. ready() ruft neu zu zeichnen auf, sobald ein Bild da ist. */
export function drawRelief(g, v, px, ready){
  const k = px / v.w, h = v.w / 2, sx = x => (x - v.x + h) * k, sy = y => (v.y + h - y) * k;
  let any = false;
  for(const { dir, side, edge, x: [x0, x1], y: [y0, y1] } of v.w <= NEAR ? [FAR, FINE] : [FAR]){       // die Übersicht liegt darunter, bis die feinen Bilder da sind
    for(let i = Math.max(x0, Math.floor((v.x - h) / side)); i <= Math.min(x1, Math.floor((v.x + h) / side)); i++) for(let j = Math.max(y0, Math.floor((v.y - h) / side)); j <= Math.min(y1, Math.floor((v.y + h) / side)); j++){
      const id = dir + i + '_' + j; let im = have.get(id);
      if(!im){ im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async'; im.onload = ready; im.src = BASE + id + '.webp'; have.set(id, im); }
      if(im.complete && im.naturalWidth){ const x = sx(i * side - edge), y = sy((j + 1) * side + edge); g.drawImage(im, x, y, sx((i + 1) * side + edge) - x, sy(j * side - edge) - y); any = true; }
    }
  }
  return any;
}
