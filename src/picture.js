/* Atemwetter – Bild zum Teilen nach dem Eisbad oder einer Atemübung (Hochformat für Story und Status).
   Entsteht am Gerät und verlässt es nur, wenn jemand auf „Bild teilen“ tippt. Eigener Programmteil, lädt erst auf Wunsch.
   Auf dem Bild steht nie etwas über Krankheiten. Der Ort kommt nur mit Häkchen dazu. Lange Bäder zeigt es ohne Zeit: Niemand soll für ein Bild länger im Wasser bleiben. */
const W = 1080, H = 1920, clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s) % 60).padStart(2, '0');
/** Was auf dem Bild steht. s: Sekunden, temp: Wasser in Grad, ok: Zeit und Temperatur im empfohlenen Rahmen, quiet: Übung bei Asthma oder COPD (der Name bleibt weg) */
export function words({ kind, s, temp, ok, name, quiet }){
  if(kind === 'eis') return ok ? { top: 'Eisbad', big: s < 60 ? String(s) : clock(s), sub: (s < 60 ? 'Sekunden' : 'Minuten') + ' bei ' + temp + '°', foot: 'Nie allein ins kalte Wasser.' } : { top: 'Eisbad', big: 'Geschafft', sub: 'Jetzt wieder aufwärmen', foot: 'Nie allein ins kalte Wasser.' };
  const min = Math.max(1, Math.round(s / 60));
  return { top: quiet || !name ? 'Atempause' : name, big: String(min), sub: (min === 1 ? 'Minute' : 'Minuten') + ' bewusst geatmet', foot: 'Und wann machst du Pause?' };
}
/** Berge am See, gezeichnet aus wenigen Flächen. Eisbad: kalte Farben, Atmen: Abendlicht. */
function paint(g, t, place, handle, cold){
  const C = cold ? ['#0d3a52', '#3f8fae', '#cfe9ef', '#6d9fb4', '#3d7690', '#1f5269', '#123c50', '#0b2a3a'] : ['#233457', '#8a6f93', '#f6c9a0', '#8d7f9c', '#5d5c82', '#3b4468', '#2b3554', '#1a2440'];
  const down = (y0, y1, ...c) => { const f = g.createLinearGradient(0, y0, 0, y1); c.forEach((x, i) => f.addColorStop(i / (c.length - 1), x)); return f; };
  g.fillStyle = down(0, 1300, C[0], C[1], C[2]); g.fillRect(0, 0, W, H);
  g.fillStyle = cold ? 'rgba(255,255,255,.85)' : '#fff1d8'; g.beginPath(); g.arc(800, 1010, 62, 0, 7); g.fill();
  // drei Bergketten: feste Punkte, dazwischen gerade Kanten
  [[C[3], [1130, 1040, 1100, 985, 1080, 1010, 1120, 1050, 1140]], [C[4], [1210, 1150, 1090, 1170, 1120, 1190, 1130, 1080, 1160]], [C[5], [1230, 1260, 1200, 1250, 1215, 1265, 1235, 1190, 1225]]].forEach(([f, ys]) => {
    g.fillStyle = f; g.beginPath(); g.moveTo(0, 1320); ys.forEach((y, i) => g.lineTo(i * W / (ys.length - 1), y)); g.lineTo(W, 1320); g.fill(); });
  g.fillStyle = down(1290, H, C[5], C[6], C[7]); g.fillRect(0, 1290, W, H - 1290);
  g.strokeStyle = cold ? 'rgba(255,255,255,.3)' : 'rgba(255,226,180,.34)'; g.lineWidth = 6; g.lineCap = 'round';      // die Sonne spiegelt sich im See
  [150, 96, 128, 70, 104, 52, 76, 36, 48, 22].forEach((w, i) => { const y = 1326 + i * 25, x = 800 + [0, 14, -10, 20, -16, 8, -6, 12, -10, 4][i]; g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y); g.stroke(); });
  g.textAlign = 'center'; g.fillStyle = '#fff';
  const line = (s, y, font, size, max = W - 140) => { g.font = font.replace('$', size); const w = g.measureText(s).width; if(w > max) g.font = font.replace('$', Math.floor(size * max / w)); g.fillText(s, W / 2, y); };
  const T = '700 $px "Familjen Grotesk", sans-serif', B = '400 $px "Atkinson Hyperlegible", sans-serif';
  line(t.top, 400, T, 64); line(t.big, 660, T, t.big.length > 6 ? 180 : 270); line(t.sub, 770, B, 58);
  if(place) line(place, 850, B, 46);
  line(t.foot, 1640, B, 44); line('Atemwetter', 1750, T, 62); line('kostenlos, von MAYOKA · ' + handle, 1812, B, 38);
}
/** @param box Feld für Vorschau und Knöpfe
    @param o { kind, s, temp, ok, name, quiet, place, handle, url, native } */
export async function openPicture(box, o){
  const t = words(o), el = (tag, cls, text) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text) e.textContent = text; if(tag === 'button') e.type = 'button'; return e; };
  const c = el('canvas'), lab = el('label', 'check'), tick = el('input'), say = el('p', 'small'), row = el('div', 'pic-go'), send = el('button', 'btn small', 'Bild teilen'), save = el('button', 'btn ghost small', 'Bild speichern');
  c.width = W; c.height = H; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Vorschau: ' + [t.top, t.big, t.sub].join(', ')); tick.type = 'checkbox'; say.setAttribute('role', 'status');
  lab.append(tick, el('span', '', 'Ort zeigen (' + o.place + ')')); row.append(send, save); row.hidden = true; box.replaceChildren(c, lab, row, say);
  const text = 'Mit Atemwetter, der kostenlosen App für Luft, Wetter und Atemübungen: ' + o.url; let file = null;
  // Geteilt wird immer genau das Bild, das man sieht: Beim Umschalten ist die Datei kurz ungültig, Teilen und Speichern warten darauf (job)
  let job; const draw = () => (file = null, job = make()), make = async () => { paint(c.getContext('2d'), t, tick.checked && o.place, o.handle, o.kind === 'eis'); const on = tick.checked, b = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)); if(on === tick.checked) file = new File([b], 'atemwetter.jpg', { type: 'image/jpeg' }); };
  try { await Promise.all(['700 64px "Familjen Grotesk"', '400 44px "Atkinson Hyperlegible"'].map(f => document.fonts.load(f))); } catch(e){}
  tick.addEventListener('change', draw); draw(); while(!file) await job;
  const web = !o.native && navigator.canShare && navigator.canShare({ files: [file] }), app = o.native && o.native.canPicture;
  send.hidden = !web && !app; save.hidden = !!o.native; row.hidden = false;      // erst jetzt ist das Bild fertig
  if(o.native && !app){ say.textContent = 'Zum Teilen braucht dein Handy die neueste App-Version. Bis dahin hilft ein Bildschirmfoto.'; row.hidden = true; }
  send.addEventListener('click', async () => {
    say.textContent = ''; while(!file) await job;
    try { if(app) await o.native.sharePicture(c.toDataURL('image/jpeg', .9), text); else await navigator.share({ files: [file], text }); }
    catch(e){ if(!/abort|cancel/i.test((e && (e.name + ' ' + e.message)) || '')) say.textContent = 'Das Teilen hat nicht geklappt. Mach stattdessen ein Bildschirmfoto.'; }      // abgebrochen: nichts sagen
  });
  save.addEventListener('click', async () => { while(!file) await job; const a = el('a'), u = URL.createObjectURL(file); a.href = u; a.download = 'atemwetter.jpg'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1e4); say.textContent = 'Das Bild liegt in deinen Downloads.'; });
}
