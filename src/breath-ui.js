/* Atemwetter – Ansicht „Atmen“: Auswahl, Kreis, Taktgeber, Einschlaf-Modus. Texte, Takt und Belege: src/breath.js.
   Eigener Programmteil, geladen beim ersten Öffnen. Stromsparen: Zeitgeber, Bewegung und wacher Bildschirm nur, solange eine Übung läuft. */
import { EX, GOALS, exById, goalOf, plan, timesOf, tuned } from './breath.js';
import { exerciseFor } from './tips.js';

/** @param ctx { go, goRow, calm, picture, profile, hint, video } aus app.js */
export function initBreath({ goRow, calm, picture, profile, hint, video }){
const $ = id => document.getElementById(id);
// Vorgewählt ist, was zu den Angaben beim Tagestipp passt
let cur = null, chosen = false, timer = null, tick = null, endAt = 0, total = 1, running = false;
const KEY = 'aw-breath';      // eigene Atemzeiten je Übung, nur auf dem Gerät
let own = {}; try { own = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch(e){}
const ring = (box, list, on, attr) => { if(box.dataset.k !== list.map(x => x.id).join()){ box.dataset.k = list.map(x => x.id).join(); box.innerHTML = list.map(x => '<button class="'+attr+'" type="button" data-id="'+x.id+'">'+(x.short || x.name)+'</button>').join(''); }
  box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === on))); };

function render(){
  if(!running && !chosen){ const id = exerciseFor(profile()).id; if(!cur || cur.id !== id) load(id); }      // Vorschlag passend zu den Angaben, bis man selbst eine Übung wählt
  const goal = goalOf(cur.id);
  ring($('ex-goals'), GOALS, goal.id, 'seg-b'); ring($('ex-chips'), goal.ex.map(exById), cur.id, 'chip'); $('ex-chips').hidden = goal.ex.length < 2;
  $('ex-name').textContent = cur.name; $('ex-desc').textContent = cur.desc;
  $('ex-steps').innerHTML = cur.steps.map(s=>'<li>'+s+'</li>').join('');
  $('ex-gain').hidden = !cur.gain; $('ex-gain').innerHTML = (cur.gain || []).map(([a, b]) => '<li><b>'+a+'</b><span>'+b+'</span></li>').join('');
  fit();
  $('ex-warn').hidden = !cur.warn; $('ex-warn').textContent = cur.warn || '';
  $('ex-level').textContent = cur.level; $('ex-ev').textContent = cur.ev;
  $('ex-src').innerHTML = (cur.src.length > 1 ? 'Quellen: ' : 'Quelle: ')+cur.src.map(s=>s[0]+', <a target="_blank" rel="noopener" href="https://doi.org/'+s[1]+'">doi.org/'+s[1]+'</a>').join('; ');
  if(!running) hint();
  $('ex-view').innerHTML = video(cur.id) + (goal.view ? goRow('go', goal.view, { asthma: 'Asthma', copd: 'COPD', allergie: 'Allergie' }[goal.view], goal.more) : '');
}
/** Atemzeiten einstellen, jede Übung mit ihrem eigenen Rahmen. Nicht, während die Übung läuft. */
function fit(){
  const { set, tell } = cur.fit, t = timesOf(cur), std = timesOf(exById(cur.id)), mine = String(t) !== String(std);
  $('ex-fit-s').textContent = (mine ? 'Deine Zeiten: ' : 'Empfohlen: ') + t.map((n, i) => n+' '+set[i].word).join(', ');
  if($('ex-times').dataset.k !== cur.id){ $('ex-times').dataset.k = cur.id;
    $('ex-times').innerHTML = set.map(({ name: n, min, max, unit }, i) => '<div class="ice-step" role="group" aria-label="'+n+'"><span>'+n+'<small>'+min+' bis '+max+' '+unit+'</small></span><button type="button" data-i="'+i+'" data-d="-1" aria-label="'+n+' kürzer">−</button><b class="num" aria-live="polite"></b><button type="button" data-i="'+i+'" data-d="1" aria-label="'+n+' länger">+</button></div>').join(''); }
  $('ex-times').querySelectorAll('b').forEach((b, i) => { b.textContent = t[i]; });
  $('ex-times').querySelectorAll('button').forEach(b => { b.disabled = turn(b)[b.dataset.i] === t[b.dataset.i]; });      // am Rand des Rahmens, oder das Ausatmen wäre zu kurz
  $('ex-fit-t').textContent = tell(cur); $('ex-std').hidden = !mine;
}
/** Die Zeiten nach einem Tipp auf Plus oder Minus. */
function turn(b){ const t = timesOf(cur); t[b.dataset.i] += Number(b.dataset.d); return timesOf(tuned(exById(cur.id), t)); }
function setTimes(t){ if(t) own[cur.id] = t; else delete own[cur.id]; try { localStorage.setItem(KEY, JSON.stringify(own)); } catch(e){} cur = tuned(exById(cur.id), t); render(); }
$('ex-times').addEventListener('click', e => { const b = e.target.closest('button'); if(!b || running) return; setTimes(turn(b)); });
$('ex-std').addEventListener('click', () => { setTimes(null); $('ex-fit').querySelector('summary').focus({ preventScroll: true }); });
function pick(id){ chosen = true; load(id); }
function load(id){ if(running) stopBreath(); cur = exById(id) || EX[0]; cur = tuned(cur, own[cur.id]); $('dur').value = String(cur.dur || 180); $('ex-more').open = $('ex-fit').open = false; $('phase').textContent = 'Bereit'; $('remain').textContent = ''; $('ex-pic').hidden = true; }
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
  $('ex-fit').hidden = false; hint();
  if(done && !isNight()) picture($('ex-pic'), { kind: 'atmen', s: total, name: cur.name, quiet: /asthma|copd/.test(goalOf(cur.id).id) });      // der Name einer Übung bei Asthma oder COPD bleibt weg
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
  running = true; $('hint-atmen').hidden = $('ex-fit').hidden = $('ex-pic').hidden = true; total = plan(cur, Number($('dur').value)); endAt = Date.now() + total*1000; $('start').textContent = 'Beenden';
  night(!!cur.night); keepAwake(); runPhase(0);
});
return { render, pick, awake: keepAwake, running: () => running, stop(){ if(running || isNight()) stopBreath(); } };
}
