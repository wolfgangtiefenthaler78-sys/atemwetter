/* Atemwetter – Grafiken zum Antippen (role="slider"): Finger oder Maus zeigt die Werte einer Stunde, Pfeiltasten gehen Stunde für Stunde.
   Senkrecht wischen scrollt die Seite wie gewohnt. */

/** @param n    () => Anzahl der Stunden, 0 = nichts zu wählen
 *  @param mark  (Stunde oder null) => zeigt sie an und merkt sie sich in box.dataset.k (leer = keine) */
export function scrub(box, n, mark){
  const to = k => mark(Math.max(0, Math.min(n() - 1, k)));
  const spot = e => { const r = box.getBoundingClientRect(); if(n()) to(Math.floor((e.clientX - r.left) / r.width * n())); };
  box.addEventListener('click', spot);
  box.addEventListener('pointermove', e => { if(e.pointerType === 'mouse' || e.buttons) spot(e); });
  box.addEventListener('pointerleave', e => { if(e.pointerType === 'mouse') mark(null); });
  box.addEventListener('keydown', e => {
    const k = +box.dataset.k, up = box.dataset.k ? k + 1 : 0, go = { ArrowRight: up, ArrowUp: up, ArrowLeft: k - 1, ArrowDown: k - 1, Home: 0, End: n() - 1 }[e.key];
    if(go == null || !n()) return; e.preventDefault(); to(go);
  });
}
