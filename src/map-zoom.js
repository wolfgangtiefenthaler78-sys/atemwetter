/* Atemwetter – Kartenausschnitt der Regenkarte: vergrößern, verkleinern, verschieben. Ohne Zusatzbibliothek.
   Knöpfe + und −, zwei Finger, doppelt tippen, ziehen, Mausrad, Pfeiltasten auf den Knöpfen.
   Am Handy scrollt ein Finger auf der Karte wie gewohnt die Seite. Erst wenn die Karte vergrößert, verkleinert oder verschoben ist,
   verschiebt ein Finger die Karte. „Mein Ort“ stellt den normalen Ausschnitt wieder her. */

/**
 * @param el     { map: Zeichenfläche, plus, minus, home: Knöpfe }
 * @param steps  Breiten in km, die die Knöpfe ansteuern, kleinste zuerst; zugleich die Grenzen
 * @param base   Breite des normalen Ausschnitts in km
 * @param change wird vor jedem neuen Bild gerufen, höchstens einmal je Bildaufbau
 * @param tapped wird beim Antippen der Karte gerufen: Stelle in km (x, y). Ohne Angabe: Doppeltipp oder „Mein Ort“, die Stelle ist nicht mehr gemeint
 */
export function mapView({ map, plus, minus, home }, steps, base, change, tapped = () => {}){
  const min = steps[0], max = steps[steps.length - 1], calm = matchMedia('(prefers-reduced-motion: reduce)');
  let mid = { x: 0, y: 0 }, v = { x: 0, y: 0, w: base };     // Mitte des Ortes; Ausschnitt: Mitte und Breite in km
  let raf = 0, glide = 0, goal = null, wheel = false;        // goal: Ziel des laufenden Übergangs
  const width = w => Math.min(max, Math.max(min, w));
  const fit = n => { const w = width(n.w), r = (max - w) / 2, c = (a, m) => Math.min(m + r, Math.max(m - r, a)); return { x: c(n.x, mid.x), y: c(n.y, mid.y), w }; };   // nie weiter hinaus als der größte Ausschnitt
  const moved = () => Math.abs(v.w / base - 1) > 0.01 || Math.hypot(v.x - mid.x, v.y - mid.y) > v.w / 100;

  function state(){
    const free = moved(), off = (b, no) => b.setAttribute('aria-disabled', String(no));
    map.style.touchAction = free ? 'none' : 'pan-y';
    home.hidden = !free; off(plus, v.w <= min * 1.01); off(minus, v.w >= max / 1.01);
  }
  const set = n => { v = fit(n); if(!raf) raf = requestAnimationFrame(() => { raf = 0; state(); change(); }); };
  const halt = () => { cancelAnimationFrame(glide); goal = null; };
  /** Davon geht der nächste Schritt aus: bei einem laufenden Übergang von dessen Ziel. So zählt auch schnelles Tippen jedes Mal. */
  const at = () => goal || v;
  /** Neue Breite; der Punkt der Karte unter (fx, fy) bleibt, wo er ist. fx und fy von −0,5 bis 0,5, die Mitte ist 0. */
  const around = (w, fx = 0, fy = 0) => { const a = at(); w = width(w); return { x: a.x + fx * (a.w - w), y: a.y - fy * (a.w - w), w }; };
  /** Kurzer weicher Übergang, damit man sieht, wohin es geht. */
  function go(to){
    halt(); const from = v, end = fit(to), t0 = performance.now(), dw = Math.log(end.w / from.w);
    if(calm.matches) return set(end);
    goal = end;
    const step = t => {
      const q = Math.min(1, Math.max(0, (t - t0) / 200)), e = 1 - (1 - q) ** 3, w = from.w * Math.exp(dw * e), s = Math.abs(dw) > 0.01 ? (w - from.w) / (end.w - from.w) : e;
      set({ x: from.x + (end.x - from.x) * s, y: from.y + (end.y - from.y) * s, w }); if(q < 1) glide = requestAnimationFrame(step); else goal = null;
    };
    glide = requestAnimationFrame(step);
  }
  const closer = () => [...steps].reverse().find(s => s < at().w * 0.95) || min, further = () => steps.find(s => s > at().w * 1.05) || max;
  const reset = () => go({ ...mid, w: base });

  /* ---- Finger und Maus ---- */
  const on = new Map(); let from = null, tap = null, last = null;
  const place = p => { const r = map.getBoundingClientRect(); return [(p.x - r.left) / r.width - 0.5, (p.y - r.top) / r.height - 0.5]; };
  const hold = () => { from = { v, p: [...on.values()] }; };     // neuer Ausgangspunkt, sobald ein Finger dazukommt oder weggeht
  const gap = p => Math.max(20, Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)), half = p => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
  map.addEventListener('pointerdown', e => {
    if(e.button || on.size > 1) return;
    const p = { x: e.clientX, y: e.clientY }, to = goal; halt(); on.set(e.pointerId, p); if(e.pointerType === 'mouse') map.setPointerCapture(e.pointerId);
    tap = on.size > 1 ? null : { ...p, t: e.timeStamp, to }; wheel = true; hold();
  });
  map.addEventListener('pointermove', e => {
    if(!on.has(e.pointerId)) return;
    on.set(e.pointerId, { x: e.clientX, y: e.clientY }); const p = [...on.values()];
    if(tap && Math.hypot(p[0].x - tap.x, p[0].y - tap.y) > 8) tap = null;
    if(p.length > 1){                                         // zwei Finger: Abstand = Breite, Mitte = Lage
      const w = width(from.v.w * gap(from.p) / gap(p)), [ax, ay] = place(half(from.p)), [bx, by] = place(half(p));
      set({ x: from.v.x + ax * from.v.w - bx * w, y: from.v.y - ay * from.v.w + by * w, w });
    } else if(!tap && (e.pointerType === 'mouse' || moved())){
      const [ax, ay] = place(from.p[0]), [bx, by] = place(p[0]); set({ x: from.v.x + (ax - bx) * from.v.w, y: from.v.y - (ay - by) * from.v.w, w: v.w });
    }
  });
  const lift = e => { if(on.delete(e.pointerId)) hold(); };
  map.addEventListener('pointercancel', e => { tap = null; lift(e); });
  map.addEventListener('pointerup', e => {
    lift(e); if(!tap || e.timeStamp - tap.t > 300){ last = null; return; }
    goal = tap.to;                                            // nur getippt, nicht gezogen: Ein laufender Übergang geht weiter
    if(last && e.timeStamp - last.t < 400 && Math.hypot(tap.x - last.x, tap.y - last.y) < 40){ last = null; tapped(); go(around(closer(), ...place(tap))); }
    else { last = { x: tap.x, y: tap.y, t: e.timeStamp }; const [fx, fy] = place(tap); if(goal) go(goal); else tapped(v.x + fx * v.w, v.y - fy * v.w); }
  });
  // Zwei Finger gehören der Karte, nicht der Seite. Ein Finger nur, wenn der Ausschnitt verschoben ist.
  const mine = e => { if(e.cancelable && (e.touches.length > 1 || moved())) e.preventDefault(); };
  map.addEventListener('touchstart', e => { if(e.touches.length > 1) mine(e); }, { passive: false });
  map.addEventListener('touchmove', mine, { passive: false });
  // Mausrad: erst nach einem Klick auf die Karte, sonst bliebe man beim Scrollen hängen. Zwei Finger am Laptop (Strg + Rad) gehen immer.
  map.addEventListener('wheel', e => {
    if(!wheel && !e.ctrlKey) return;
    e.preventDefault(); const d = e.deltaY * (e.deltaMode ? 30 : 1) * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.02 : 0.004);
    halt(); set(around(v.w * 2 ** Math.max(-1, Math.min(1, d)), ...place({ x: e.clientX, y: e.clientY })));
  }, { passive: false });
  map.addEventListener('pointerleave', e => { if(e.pointerType === 'mouse') wheel = false; });

  /* ---- Knöpfe und Tasten ---- */
  const keys = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  plus.addEventListener('click', () => go(around(closer()))); minus.addEventListener('click', () => go(around(further())));
  home.addEventListener('click', () => { tapped(); reset(); if(document.activeElement === home) plus.focus({ preventScroll: true }); });   // der Knopf verschwindet: Tastatur-Fokus behalten
  for(const b of [plus, minus, home]) b.addEventListener('keydown', e => {
    if(e.key === '+' || e.key === '-'){ e.preventDefault(); return go(around(e.key === '+' ? closer() : further())); }
    const k = keys[e.key], { w } = at(), a = e.repeat ? v : at();   // gehaltene Taste: gleichmäßig weiter
    if(k && moved()){ e.preventDefault(); go({ x: a.x + k[0] * w / 4, y: a.y + k[1] * w / 4, w }); }
  });

  return {
    get now(){ return v; },
    /** Neuer Ort: normaler Ausschnitt rund um dessen Mitte (km). Gleicher Ort: Ausschnitt bleibt. */
    center([x, y]){ if(x === mid.x && y === mid.y) return; halt(); cancelAnimationFrame(raf); raf = 0; mid = { x, y }; v = { x, y, w: base }; state(); }
  };
}
