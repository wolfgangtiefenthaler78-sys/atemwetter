/* Atemwetter – Ansicht „Atmen“: Auswahl, Kreis, Taktgeber, Einschlaf-Modus. Texte, Takt und Belege: src/breath.js.
   Eigener Programmteil, geladen beim ersten Öffnen. Stromsparen: Zeitgeber, Bewegung und wacher Bildschirm nur, solange eine Übung läuft. */
import { EX, GOALS, exById, goalOf, plan } from './breath.js';
import { exerciseFor } from './tips.js';

/** @param ctx { go, goRow, calm, profile, hint } aus app.js */
export function initBreath({ goRow, calm, profile, hint }){
const $ = id => document.getElementById(id);
// Vorgewählt ist, was zu den Angaben beim Tagestipp passt
let cur = null, chosen = false, timer = null, tick = null, endAt = 0, total = 1, running = false;
const ring = (box, list, on, attr) => { if(box.dataset.k !== list.map(x => x.id).join()){ box.dataset.k = list.map(x => x.id).join(); box.innerHTML = list.map(x => '<button class="'+attr+'" type="button" data-id="'+x.id+'">'+(x.short || x.name)+'</button>').join(''); }
  box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === on))); };

function render(){
  if(!running && !chosen){ const id = exerciseFor(profile()).id; if(!cur || cur.id !== id) load(id); }      // Vorschlag passend zu den Angaben, bis man selbst eine Übung wählt
  const goal = goalOf(cur.id);
  ring($('ex-goals'), GOALS, goal.id, 'seg-b'); ring($('ex-chips'), goal.ex.map(exById), cur.id, 'chip'); $('ex-chips').hidden = goal.ex.length < 2;
  $('ex-name').textContent = cur.name; $('ex-desc').textContent = cur.desc;
  $('ex-steps').innerHTML = cur.steps.map(s=>'<li>'+s+'</li>').join('');
  $('ex-warn').hidden = !cur.warn; $('ex-warn').textContent = cur.warn || '';
  $('ex-level').textContent = cur.level; $('ex-ev').textContent = cur.ev;
  $('ex-src').innerHTML = (cur.src.length > 1 ? 'Quellen: ' : 'Quelle: ')+cur.src.map(s=>s[0]+', <a target="_blank" rel="noopener" href="https://doi.org/'+s[1]+'">doi.org/'+s[1]+'</a>').join('; ');
  if(!running) hint();
  $('ex-view').innerHTML = goal.view ? goRow('go', goal.view, { asthma: 'Asthma', copd: 'COPD', allergie: 'Allergie' }[goal.view], goal.more) : '';
}
function pick(id){ chosen = true; load(id); }
function load(id){ if(running) stopBreath(); cur = exById(id) || EX[0]; $('dur').value = String(cur.dur || 180); $('ex-more').open = false; $('phase').textContent = 'Bereit'; $('remain').textContent = ''; }
$('ex-goals').addEventListener('click', e => { const b = e.target.closest('button'); if(!b) return; pick(GOALS.find(g => g.id === b.dataset.id).ex[0]); render(); });
$('ex-chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if(!b) return; pick(b.dataset.id); render(); });

let wakeLock = null;   // hält den Bildschirm nur während der Übung an
function keepAwake(){ try{ navigator.wakeLock && navigator.wakeLock.request('screen').then(l=>{ if(running) wakeLock = l; else l.release(); }).catch(()=>{}); }catch(e){} }
function orb(scale, time){ const o = $('orb'); o.style.transitionDuration = calm() ? '0ms' : time; o.style.transform = 'scale('+scale+')'; }
/** Einschlaf-Atmung: schwarzer Bildschirm ohne Zahlen. Er bleibt am Ende dunkel, bis jemand „Schließen“ tippt; das Handy schaltet sich dann von selbst ab. */
const night = on => document.documentElement.classList.toggle('night', on);
const isNight = () => document.documentElement.classList.contains('night');
const leftText = () => { const r = Math.max(0, Math.round((endAt-Date.now())/1000)); round(100 - r/total*100); return 'noch '+Math.floor(r/60)+':'+String(r%60).padStart(2,'0')+' min'; };
const round = pct => { $('ex-ring').style.strokeDasharray = pct + ' 100'; };
function stopBreath(done){
  running = false; clearTimeout(timer); clearInterval(tick); if(!done) night(false);
  if(wakeLock){ wakeLock.release().catch(()=>{}); wakeLock = null; }
  $('start').textContent = isNight() ? 'Schließen' : 'Starten'; $('count').textContent = ''; orb(.55, '600ms'); round(done && !isNight() ? 100 : 0);
  $('phase').textContent = !done ? 'Bereit' : isNight() ? 'Gute Nacht' : 'Fertig'; $('remain').textContent = done && !isNight() ? 'Gut gemacht. Atme jetzt einfach normal weiter.' : '';
  hint();
}
function runPhase(i){
  if(!running) return;
  if(Date.now() >= endAt - 500 && i % cur.phases.length === 0) return stopBreath(true);
  const [label, sec, scale] = cur.phases[i % cur.phases.length]; let left = sec;
  $('phase').textContent = label; orb(scale, sec + 's'); clearInterval(tick);
  if(!cur.night){
    $('count').textContent = left; $('remain').textContent = leftText();
    tick = setInterval(()=>{ left--; if(left>0) $('count').textContent = left; $('remain').textContent = leftText(); }, 1000);
  }
  timer = setTimeout(()=>runPhase(i+1), sec*1000);
}
$('start').addEventListener('click', ()=>{
  if(running || isNight()) return stopBreath();
  running = true; $('hint-atmen').hidden = true; total = plan(cur, Number($('dur').value)); endAt = Date.now() + total*1000; $('start').textContent = 'Beenden';
  night(!!cur.night); keepAwake(); runPhase(0);
});
return { render, pick, awake: keepAwake, running: () => running, stop(){ if(running || isNight()) stopBreath(); } };
}
