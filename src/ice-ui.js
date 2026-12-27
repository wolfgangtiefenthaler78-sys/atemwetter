/* Atemwetter – Ansicht „Eisbad“: passt es heute, Zeitgeber, Sicherheit, Einzelheiten zum Aufklappen. Rechnung, Texte und Belege: src/ice.js.
   Eigener Programmteil, geladen beim ersten Öffnen. Stromsparen: Zeitgeber, Ton und wacher Bildschirm nur, solange ein Bad läuft; Wassertemperaturen höchstens alle 30 Minuten. */
import { BODY, clock, deg, DOSE, fit, HABIT, HABIT_SRC, LEVELS, limit, long, PREP, SAFE_SRC, stage, STEPS, USE, WARM, WARM_SRC } from './ice.js';

const OFFICIAL = 'https://vowis.vorarlberg.at/stationswrapper/bodensee', OVER = 600, KEY = 'aw-ice';
const hm = t => new Date(t).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });
const link = s => s[1] ? '<a target="_blank" rel="noopener" href="https://doi.org/' + s[1] + '">doi.org/' + s[1] + '</a>' : '<a target="_blank" rel="noopener" href="https://pubmed.ncbi.nlm.nih.gov/' + s[2] + '/">PubMed ' + s[2] + '</a>';
const src = (list, kind) => '<p class="src">' + (kind ? kind + '. ' : '') + (list.length > 1 ? 'Quellen: ' : 'Quelle: ') + list.map(s => s[0] + ', ' + link(s)).join('; ') + '</p>';
const facts = list => '<dl class="how">' + list.map(([h, t, kind, ...s]) => '<div><dt>' + h + '</dt><dd>' + t + src(s, kind) + '</dd></div>').join('') + '</dl>';
const bullets = list => '<ul class="al-tips">' + list.map(x => '<li>' + x + '</li>').join('') + '</ul>';

/** @param ctx { esc, fold, goRow, hint, hours, murky, place, profile, water } aus app.js */
export function initIce({ esc, fold, goRow, hint, hours, murky, place, profile, water }){
const $ = id => document.getElementById(id), today = () => new Date().toLocaleDateString('sv-SE');
let set = {}; try { set = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch(e){}
let level = set.level === 'oft' ? 'oft' : 'neu', temp = null, mine = false, dur = 60, W = null, forPlace = '', looked = 0;          // mine: selbst eingestellt
if(set.day === today() && set.temp >= 0){ temp = set.temp; mine = true; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(mine ? { level, temp, day: today() } : { level })); } catch(e){} };
const step = (id, name, less, more) => '<div class="ice-step" role="group" aria-label="' + name + '"><span>' + name + '<small id="ice-' + id + '-s"></small></span><button type="button" data-s="' + id + '-" aria-label="' + less + '">−</button><b class="num" id="ice-' + id + '" aria-live="polite"></b><button type="button" data-s="' + id + '+" aria-label="' + more + '">+</button></div>';

$('v-eis').innerHTML = '<section class="hero"><div class="eyebrow" id="ice-date"></div><div class="verdict"><h1 id="ice-verdict"></h1></div><p class="lede" id="ice-lede"></p><p class="ice-own" id="ice-own" hidden></p></section>'
  + '<div class="ice-grid"><section class="block" aria-labelledby="h-ice"><h2 id="h-ice">Dein Bad</h2>'
  + '<div class="block" id="ice-set"><div class="seg" id="ice-level" role="group" aria-label="Wie geübt bist du?">' + LEVELS.map(l => '<button type="button" data-id="' + l.id + '">' + l.name + '</button>').join('') + '</div>'
  + '<div>' + step('temp', 'Wasser', 'Wasser ist kälter', 'Wasser ist wärmer') + step('dur', 'Dauer', 'kürzer', 'länger') + '</div><p class="small" id="ice-max"></p></div>'
  + '<div class="ice-run" id="ice-run" hidden><b class="eyebrow" id="ice-stage" aria-live="assertive"></b><span class="num" id="ice-clock"></span><p id="ice-say"></p></div>'
  + '<button class="btn" id="ice-go" type="button"></button><p class="small muted" id="ice-tip">Lege das Handy trocken in Sichtweite und schalte den Ton ein. Nach dem Start hast du ' + PREP + ' Sekunden zum Hineingehen.</p></section>'
  + '<section class="note inv-stark" id="ice-safe" aria-labelledby="h-ice-safe"><h2 id="h-ice-safe">Sicher ins kalte Wasser</h2>'
  + bullets(['<b>Nie allein.</b> Jemand schaut vom Ufer aus zu.', '<b>Langsam hinein, nie springen.</b> Der Kopf bleibt über Wasser.', '<b>Kein Alkohol</b> davor.', '<b>Nicht absichtlich schnell atmen</b> und nicht die Luft anhalten. Du könntest ohnmächtig werden.', '<b>Bleib am Rand,</b> wo du stehen kannst. Meide Strömung, Eis und Gewitter.'])
  + '<p><b>Frag zuerst deine Ärztin oder deinen Arzt bei:</b></p>' + bullets(['Herzkrankheit, hohem Blutdruck oder schlechter Durchblutung,', 'Asthma oder COPD,', 'Epilepsie, Kälte-Allergie oder in der Schwangerschaft.'])
  + '<p><b>Sofort heraus und Notruf 144 (Deutschland: 112)</b> bei Brustschmerz, starker Atemnot, blutigem Husten oder Verwirrtheit.</p></section></div>'
  + '<div class="ice-folds">' + fold('ice-water', 'Wassertemperaturen in der Nähe', '<span id="ice-water-s"></span>', '<div id="ice-water-b"></div>')
  + fold('ice-dose', 'Welche Dauer was bewirkt', 'Von 30 Sekunden bis 1 Stunde', '<p>Welche Dauer am besten ist, weiß die Forschung nicht. Länger ist nicht besser. Das wurde untersucht:</p>' + facts(DOSE))
  + fold('ice-body', 'Was im Körper geschieht', 'Vom ersten Moment bis nach dem Bad', facts(BODY))
  + fold('ice-use', 'Was es bringt und was nicht', 'Stress, Schlaf, Abwehrkräfte, Abnehmen', facts(USE))
  + fold('ice-habit', 'So gewöhnst du dich daran', 'In vier Schritten', bullets(HABIT) + src(HABIT_SRC, 'Versuche mit 13 bis 16 Menschen und eine Übersicht'))
  + fold('ice-warm', 'Danach richtig aufwärmen', 'Dir kann noch kälter werden', bullets(WARM) + src(WARM_SRC, 'Versuche mit 15 und 6 Menschen'))
  + fold('ice-src', 'Woher die Sicherheitsregeln kommen', 'Übersichten und eine große Beobachtung', '<p>Die Regeln stützen sich auf Übersichten zu Unfällen im kalten Wasser. Beim Schwimmen im Freien hatten 166 von 17.904 Menschen Atemprobleme.</p>' + src(SAFE_SRC)) + '</div>'
  + '<div class="go-list">' + goRow('ex', 'ruhig', 'Vorher zur Ruhe kommen', 'Ruhige Atmung, 3 Minuten, noch an Land') + '</div>'
  + '<p class="muted small">Eisbaden ist kein Heilmittel und ersetzt keine ärztliche Behandlung. Die Höchstdauer ist ein vorsichtiger Richtwert von Atemwetter.</p><div class="hint" id="hint-eis" hidden></div>';

/* ---------- Heute ---------- */
function day(){
  if(Date.now() - looked > (W && !W.late ? 30 : 2) * 6e4) look();      // offene App: neue Messwerte, wenn auch das Wetter neu kommt
  const H = hours(), r = H && H.length ? fit(H, murky()) : null, p = profile(), own = [p.asthma && 'Asthma', p.copd && 'COPD'].filter(Boolean);
  $('ice-date').textContent = 'Eisbaden · ' + place().name;
  $('ice-verdict').textContent = r ? r.title : 'Eisbaden'; $('ice-lede').textContent = r ? r.text : H ? 'Die Vorhersage ist gerade nicht erreichbar. Ob das Wetter passt, kann die App daher nicht sagen.' : 'Die Vorhersage wird geladen …';
  $('ice-own').hidden = !own.length; $('ice-own').textContent = 'Du hast ' + own.join(' und ') + ' angegeben. Kälte kann deine Atemwege verengen. Geh nur ins kalte Wasser, wenn es deine Praxis erlaubt.';
}

/* ---------- Wassertemperaturen ---------- */
function waters(){
  const rows = W ? W.rows : [], l = W && W.lake, s = [l && l.w + ' ' + deg(l.t, 1) + ' (berechnet)', ...rows.slice(0, l ? 1 : 2).map(r => r.w + ' ' + deg(r.t, 1))].filter(Boolean), near = l || rows.some(r => /Rhein/.test(r.w) && r.km < 40);
  $('ice-water-s').textContent = s.join(', ') || (W ? 'Keine Messwerte in deiner Gegend' : W === null ? 'Werden geladen …' : 'Gerade nicht erreichbar');
  $('ice-water-b').innerHTML = (s.length ? '<dl class="how">'
    + (l ? '<div><dt>' + esc(l.w) + ': ' + deg(l.t, 1) + '</dt><dd>Berechnet, nicht gemessen, für 1 Meter Tiefe. Im Vergleich mit Bregenz lag der Wert im Winter 2025 höchstens rund 1° daneben.</dd></div>' : '')
    + rows.map(r => '<div><dt>' + esc(r.w) + (r.s === r.w ? '' : ' bei ' + esc(r.s)) + ': ' + deg(r.t, 1) + '</dt><dd>Gemessen um ' + hm(r.at) + ' Uhr, ' + r.km + ' km entfernt</dd></div>').join('') + '</dl>'
    + (rows.length ? '<p><b>Bade nicht in Flüssen und Kanälen.</b> Die Strömung ist gefährlich. Die Werte zeigen nur, wie kalt das Wasser gerade ist.</p>' : '')
    : '<p>' + (W ? 'Für deine Gegend gibt es keine frei nutzbaren Messwerte.' : 'Die Wassertemperaturen sind gerade nicht da.') + '</p>')
    + '<p>Miss am besten selbst, mit einem Badethermometer. Seichtes Wasser am Ufer kann kälter sein.</p>'
    + (near ? '<p><a target="_blank" rel="noopener" href="' + OFFICIAL + '">Amtlicher Messwert für den Bodensee in Bregenz</a> (Land Vorarlberg)</p>' : '')
    + (s.length ? '<p class="src">Quellen: ' + [rows.length && 'Bundesamt für Umwelt BAFU, Schweiz (gemessen)', l && 'Eawag, Alplakes, CC BY 4.0 (berechnet)'].filter(Boolean).join('; ') + '</p>' : '');
  if(on()) return;                                       // ein laufendes Bad behält seine Dauer
  if(!mine) temp = null;
  if(temp === null){ const t = l ? l.t : rows.length ? rows[0].t : null; temp = t === null ? 10 : Math.max(0, Math.min(20, Math.ceil(t - 0.5))); dur = limit(temp, level); }
  form();
}
async function look(){
  looked = Date.now();
  const id = place().nearId || place().id; if(forPlace !== id){ forPlace = id; W = null; waters(); }
  let n; try { n = await water(id); } catch(e){}
  if(forPlace === id){ W = n && n.rows ? n : W || undefined; waters(); }
}

/* ---------- Einstellen ---------- */
function form(){
  const most = limit(temp, level), l = W && W.lake, r = W && W.rows[0];
  $('ice-level').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === level)));
  $('ice-temp').textContent = deg(temp); $('ice-dur').textContent = clock(dur);
  $('ice-temp-s').textContent = mine ? 'Selbst eingestellt' : l ? l.w + ', berechnet' : r ? r.w + ', gemessen' : 'Bitte messen und einstellen'; $('ice-dur-s').textContent = 'Minuten';
  document.querySelector('[data-s="temp-"]').disabled = temp <= 0; document.querySelector('[data-s="temp+"]').disabled = temp >= 20;
  document.querySelector('[data-s="dur-"]').disabled = dur <= STEPS[0]; document.querySelector('[data-s="dur+"]').disabled = dur >= STEPS[STEPS.length - 1];
  const m = $('ice-max'); m.classList.toggle('ice-over', dur > most);
  m.textContent = (dur > most ? 'Das ist zu lang. ' : '') + 'Bei ' + deg(temp) + ' raten wir zu höchstens ' + long(most) + '.' + (level === 'neu' && temp < 10 ? ' Für den Anfang ist das sehr kalt. Beginne besser mit rund 15° oder einer kalten Dusche.' : '');
}
$('ice-level').addEventListener('click', e => { const b = e.target.closest('button'); if(!b) return; level = b.dataset.id; dur = limit(temp, level); save(); form(); });
$('ice-set').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if(!b) return; const up = b.dataset.s.endsWith('+') ? 1 : -1;
  if(b.dataset.s.startsWith('temp')){ temp = Math.max(0, Math.min(20, temp + up)); mine = true; dur = limit(temp, level); save(); } else dur = STEPS[Math.max(0, Math.min(STEPS.length - 1, STEPS.indexOf(dur) + up))];
  form(); });

/* ---------- Zeitgeber ---------- */
let t0 = 0, timer = null, lock = null, sound = null, last = -1e9, was = '';
const on = () => t0 > 0;
function awake(){ try { navigator.wakeLock && navigator.wakeLock.request('screen').then(l => { if(on()) lock = l; else l.release(); }).catch(() => {}); } catch(e){} }
/** Kurze Töne. Der Tonteil schläft dazwischen, damit er keinen Strom braucht. */
function beep(n){
  try { navigator.vibrate && navigator.vibrate(Array.from({ length: n * 2 - 1 }, (_, i) => i % 2 ? 150 : 350)); } catch(e){}
  if(!sound) return; const c = sound;
  c.resume().then(() => { for(let i = 0; i < n; i++){ const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.45; o.frequency.value = 880; g.gain.setValueAtTime(0.35, t); g.gain.setValueAtTime(0, t + 0.28); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.3); if(i === n - 1) o.onended = () => { if(c.state === 'running') c.suspend().catch(() => {}); }; } }).catch(() => {});
}
function tick(){
  if(!on()) return;
  const s = Math.floor((Date.now() - t0) / 1000), end = s >= dur, [name, say] = stage(s, dur);
  if(s >= dur + OVER) return finish(s);
  if(s >= 0 && last < 0) beep(1);
  if(end && (last < dur || (s - dur < 60 && Math.floor((s - dur) / 10) > Math.floor((last - dur) / 10)))) beep(3);      // Ende: drei Töne, eine Minute lang alle 10 Sekunden
  last = s; $('ice-clock').textContent = s < 0 ? String(-s) : end ? '+' + clock(s - dur) : clock(dur - s);
  if(was !== name){ was = name; $('ice-stage').textContent = name; $('ice-say').textContent = say; $('ice-run').classList.toggle('end', end); $('ice-go').textContent = s < 0 ? 'Abbrechen' : 'Ich bin draußen'; }
  const ms = (Date.now() - t0) % 1000; timer = setTimeout(tick, (ms < 0 ? 0 : 1000) - ms + 5);      // bis zur nächsten vollen Sekunde; vor dem Hineingehen ist die Zeit negativ
}
function quiet(){ clearTimeout(timer); t0 = 0; if(lock){ lock.release().catch(() => {}); lock = null; } if(sound){ sound.close().catch(() => {}); sound = null; } }
function reset(){ if(on()) quiet(); was = ''; $('ice-set').hidden = $('ice-tip').hidden = false; $('ice-run').hidden = true; $('ice-go').textContent = 'Starten'; hint(); }
/** Nach dem Bad: Zeit im Wasser und was jetzt zählt. */
function finish(s){
  quiet(); if(s < 0) return reset();
  was = 'fertig'; $('ice-run').classList.remove('end'); $('ice-stage').textContent = 'Im Wasser'; $('ice-clock').textContent = clock(s);
  $('ice-say').innerHTML = '<b>Jetzt aufwärmen.</b> Trocken anziehen, aus dem Wind, warm trinken. Dir kann in der nächsten Stunde noch kälter werden. Bleib nicht allein.'; $('ice-go').textContent = 'Fertig';
}
$('ice-go').addEventListener('click', () => {
  if(on()) return finish(Math.floor((Date.now() - t0) / 1000));
  if(was === 'fertig') return reset();
  try { const A = window.AudioContext || window.webkitAudioContext; sound = A ? new A() : null; if(sound) sound.resume().then(() => sound && last < 0 && sound.suspend()).catch(() => {}); } catch(e){ sound = null; }      // nur ein Fingertipp darf den Ton freischalten
  t0 = Date.now() + PREP * 1000; last = -1e9; was = ''; $('hint-eis').hidden = $('ice-set').hidden = $('ice-tip').hidden = true; $('ice-run').hidden = false; awake(); tick();
  $('ice-run').scrollIntoView({ block: 'center' });
});

waters(); reset();
return { render(){ day(); if(!on()){ if(was !== 'fertig') hint(); if(forPlace !== (place().nearId || place().id)) look(); } }, day, awake, running: on, stop(){ if(on() || was) reset(); } };
}
