/* Atemwetter – Herunterziehen am Seitenanfang holt neue Werte (für die Website, die Apps und den Home-Bildschirm gleich).
   Stromsparen: In Ruhe hört nur ein einziger Fingertipp-Lauscher zu; alles andere gibt es nur, solange gezogen oder geladen wird. Der Kreis dreht sich höchstens MAX. */
const START = 12, NEED = 60, FAR = 92, MIN = 600, MAX = 9000, SHOW = 2200;      // Bildpunkte bis zum Zeigen, Auslösen und Anschlag; Zeiten in ms
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="a" d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5M19.8 3.4v4.2h-4.2"/><path class="k" d="M5.5 12.6l4.3 4.3 8.7-9.4"/></svg>';
const wait = ms => new Promise(r => setTimeout(r, ms));

/** @param ctx { ready(): darf gerade geladen werden?, load(): lädt und liefert den Satz für die Anzeige als { ok, text } } */
export function initPull({ ready, load }){
  let box = null, x0 = 0, y0 = 0, d = 0, on = false, busy = false, hide = 0;
  const say = t => { box.lastChild.textContent = t; };
  function make(){
    if(box) return; box = document.createElement('div'); box.id = 'pull'; box.innerHTML = '<i>' + ARROW + '</i><span role="status"></span>'; document.body.append(box);
  }
  function move(e){
    const t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if(e.touches.length > 1 || scrollY > 0) return stop();
    if(!on){ if(dy < -4 || Math.abs(dx) > Math.max(8, dy)) return stop(); if(dy < START) return; on = true; make(); clearTimeout(hide); box.className = 'pull'; say(''); }
    d = Math.max(0, Math.min(FAR, (dy - START) * 0.5));                    // geht schwerer als der Finger, wie gewohnt
    box.style.setProperty('--y', d + 'px'); box.style.setProperty('--r', d * 3.6 + 'deg'); box.style.opacity = Math.min(1, d / 30);
    if(box.classList.toggle('far', d >= NEED) !== (box.lastChild.textContent === 'Loslassen')) say(d >= NEED ? 'Loslassen' : '');
  }
  function stop(){ listen(false); if(on){ on = false; if(!busy) away(); } }
  function away(){ box.className = ''; box.style.opacity = 0; box.style.setProperty('--y', '0px'); say(''); }
  function end(){ const go = on && d >= NEED; on = false; listen(false); if(go) run(); else if(box && !busy && d) away(); d = 0; }
  function listen(v){ const f = v ? 'addEventListener' : 'removeEventListener'; document[f]('touchmove', move, { passive: true }); document[f]('touchend', end); document[f]('touchcancel', stop); }
  async function run(){
    busy = true; box.className = 'go'; box.style.opacity = 1; box.style.setProperty('--y', NEED + 'px'); say('Wird aktualisiert …');
    const job = load().catch(() => null), r = await Promise.race([Promise.all([job, wait(MIN)]).then(x => x[0]), wait(MAX).then(() => ({ text: 'Lädt im Hintergrund weiter' }))]) || { text: 'Das hat nicht geklappt' };
    box.className = r.ok ? 'done' : 'end'; say(r.text); busy = false;
    hide = setTimeout(away, r.ok ? SHOW : SHOW * 2);
  }
  document.addEventListener('touchstart', e => {
    if(busy || scrollY > 0 || e.touches.length > 1 || e.target.closest('input,select,textarea,canvas,dialog') || !ready()) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; d = 0; on = false; listen(true);
  }, { passive: true });
}
