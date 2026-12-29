/* Atemwetter – Ansicht „Eisbad“: passt es heute, Gewässer in der Nähe, Zeitgeber, Sicherheit, Einzelheiten zum Aufklappen. Rechnung, Texte und Belege: src/ice.js.
   Eigener Programmteil, geladen beim ersten Öffnen. Stromsparen: Zeitgeber, Ton und wacher Bildschirm nur, solange ein Bad läuft; Messwerte höchstens alle 30 Minuten. */
import { BODY, CARE, CARE_FACTS, clock, deg, DOSE, fit, HABIT, HABIT_FACTS, HABIT_SRC, LEVELS, limit, long, PREP, SAFE_SRC, stage, STEPS, USE, WARM, WARM_SRC } from './ice.js';

const OVER = 600, KEY = 'aw-ice', OPEN = 3;                               // OPEN: so viele Gewässer stehen offen da, die übrigen sind zugeklappt
// Quellen der Messwerte (Aufbau: supabase/functions/water/water.js)
const BY = { ch: ['Bundesamt für Umwelt BAFU, Schweiz', 'www.hydrodaten.admin.ch'], v: ['Land Vorarlberg, CC BY 4.0', 'vowis.vorarlberg.at'], t: ['Land Tirol, CC BY 4.0', 'hydro.tirol.gv.at'], at: ['ehyd.gv.at, CC BY 4.0', 'ehyd.gv.at'],
  de: ['Wasserstraßen- und Schifffahrtsverwaltung', 'www.pegelonline.wsv.de'], calc: ['Eawag, Alplakes, CC BY 4.0', 'www.alplakes.eawag.ch'] };
const FLOW = ['', 'sehr wenig Wasser', 'eher wenig Wasser', 'normal viel Wasser', 'viel Wasser', 'Hochwasser'], GRADE = { A: 'ausgezeichnet', B: 'gut', C: 'ausreichend', D: 'mangelhaft' };
const MORE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
/** 76,9 m³ → „77.000 Liter“, 2.940 m³ → „2,9 Millionen Liter“ */
const litres = q => { const l = Number((q * 1000).toPrecision(2)); return (l >= 1e6 ? (l / 1e6).toLocaleString('de-DE') + (l === 1e6 ? ' Million' : ' Millionen') : l.toLocaleString('de-DE')) + ' Liter'; };
const web = x => '<a target="_blank" rel="noopener" href="https://' + x[1] + '/">' + x[0] + '</a>';
const winter = () => { const m = new Date().getMonth(); return m > 8 || m < 3; };
const hm = t => new Date(t).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });
const link = s => s[1] ? '<a target="_blank" rel="noopener" href="https://doi.org/' + s[1] + '">doi.org/' + s[1] + '</a>' : '<a target="_blank" rel="noopener" href="https://pubmed.ncbi.nlm.nih.gov/' + s[2] + '/">PubMed ' + s[2] + '</a>';
const src = (list, kind) => '<p class="src">' + (kind ? kind + '. ' : '') + (list.length > 1 ? 'Quellen: ' : 'Quelle: ') + list.map(s => s[0] + ', ' + link(s)).join('; ') + '</p>';
/** Aussagen als kurze Zeilen: links die Zeit, daneben das Ergebnis in einem Satz. Text und Quelle erst nach dem Antippen. */
const facts = list => '<div class="facts">' + list.map(([h, brief, t, kind, ...s]) => { const [a, b] = h.split('|'), m = b && /^(.+) (\S+)$/.exec(a);
  return '<details class="fold fact-f"><summary>' + (m ? '<b class="num">' + m[1] + '<small>' + m[2] + '</small></b>' : '') + '<span>' + (b || a) + '<small>' + brief + '</small></span>' + MORE + '</summary><p>' + t + '</p>' + src(s, kind) + '</details>'; }).join('') + '</div>';
const bullets = list => '<ul class="al-tips">' + list.map(x => '<li>' + x + '</li>').join('') + '</ul>';

/** @param ctx { calm, esc, fold, goRow, hint, hours, markCare, murky, picture, place, pollen, profile, today, water } aus app.js */
export function initIce({ calm, esc, fold, goRow, hint, hours, markCare, murky, picture, place, pollen, profile, today, water }){
const $ = id => document.getElementById(id);
let set = {}; try { set = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch(e){}
// mine: Temperatur selbst eingestellt; pick: das Gewässer, mit dem „Dein Bad“ rechnet (gilt auch beim nächsten Mal, dann mit dem neuen Messwert)
let level = set.level === 'oft' ? 'oft' : 'neu', pick = set.water || '', temp = null, mine = false, dur = 60, W = null, forPlace = '', looked = 0;
if(set.day === today() && set.temp >= 0){ temp = set.temp; mine = true; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ level, ...(pick && { water: pick }), ...(mine && { temp, day: today() }) })); } catch(e){} };
const step = (id, name, less, more) => '<div class="ice-step" role="group" aria-label="' + name + '"><span>' + name + '<small id="ice-' + id + '-s"></small></span><button type="button" data-s="' + id + '-" aria-label="' + less + '">−</button><b class="num" id="ice-' + id + '" aria-live="polite"></b><button type="button" data-s="' + id + '+" aria-label="' + more + '">+</button></div>';

$('v-eis').innerHTML = '<section class="hero"><div class="eyebrow" id="ice-date"></div><div class="verdict"><h1 id="ice-verdict"></h1></div><p class="lede" id="ice-lede"></p></section>'
  + '<section class="ice-care" id="ice-care" aria-label="Deine Angaben"><div id="ice-ask"><h2 id="h-ice-ask">Hast du Asthma, COPD oder eine Allergie?</h2><div class="chips" role="group" aria-labelledby="h-ice-ask">'
  + Object.keys(CARE).map(k => '<button class="chip" type="button" data-care="' + k + '">' + CARE[k][0] + '</button>').join('') + '<button class="chip" type="button" data-care="none">Nichts davon</button></div>'
  + '<p class="small muted">Dann steht hier, worauf du achten musst. Es gilt für die ganze App und bleibt auf deinem Gerät.</p></div>'
  + '<p id="ice-care-line"><span id="ice-care-t"></span> <button class="linkish" id="ice-edit" type="button"></button></p><div id="ice-notes"></div></section>'
  + '<div class="ice-grid"><div class="ice-main"><section class="block" aria-labelledby="h-ice-w"><h2 id="h-ice-w">Gewässer in deiner Nähe</h2><div id="ice-w"></div></section>'
  + '<section class="block" aria-labelledby="h-ice"><h2 id="h-ice">Dein Bad</h2>'
  + '<div class="block" id="ice-set"><div class="seg" id="ice-level" role="group" aria-label="Wie geübt bist du?">' + LEVELS.map(l => '<button type="button" data-id="' + l.id + '">' + l.name + '</button>').join('') + '</div>'
  + '<div>' + step('temp', 'Wasser', 'Wasser ist kälter', 'Wasser ist wärmer') + step('dur', 'Dauer', 'kürzer', 'länger') + '</div><p class="small" id="ice-max"></p></div>'
  + '<div class="ice-run" id="ice-run" hidden><b class="eyebrow" id="ice-stage" aria-live="assertive"></b><span class="num" id="ice-clock"></span><div class="meter" id="ice-bar" aria-hidden="true"><span></span></div><p id="ice-say"></p><div class="pic" id="ice-pic" hidden></div></div>'
  + '<button class="btn" id="ice-go" type="button"></button><p class="small muted" id="ice-tip">Lege das Handy trocken in Sichtweite und schalte den Ton ein. Nach dem Start hast du ' + PREP + ' Sekunden zum Hineingehen.</p></section></div>'
  + '<section class="note inv-stark" id="ice-safe" aria-labelledby="h-ice-safe"><h2 id="h-ice-safe">Sicher ins kalte Wasser</h2>'
  + bullets(['<b>Nie allein.</b> Jemand schaut vom Ufer aus zu.', '<b>Langsam hinein, nie springen.</b> Zuerst nur die Füße. Der Kopf bleibt über Wasser.', '<b>Kein Alkohol</b> davor.', '<b>Nicht absichtlich schnell atmen</b> und nicht die Luft anhalten. Du könntest ohnmächtig werden.', '<b>Bleib am Rand,</b> wo du stehen kannst. Meide Strömung, Eis und Gewitter.'])
  + '<p><b>Frag zuerst deine Ärztin oder deinen Arzt bei:</b></p>' + bullets(['Herzkrankheit, hohem Blutdruck oder schlechter Durchblutung,', 'Asthma oder COPD,', 'Epilepsie, Kälte-Allergie oder in der Schwangerschaft.'])
  + '<p><b>Sofort heraus und Notruf 144 (Deutschland: 112)</b> bei Brustschmerz, starker Atemnot, blutigem Husten oder Verwirrtheit.</p></section></div>'
  + '<div class="ice-folds">' + fold('ice-dose', 'Welche Dauer was bewirkt', 'Von 30 Sekunden bis 1 Stunde', '<p>Welche Dauer am besten ist, weiß die Forschung nicht. Länger ist nicht besser. Das wurde untersucht:</p>' + facts(DOSE))
  + fold('ice-body', 'Was im Körper geschieht', 'Vom ersten Moment bis nach dem Bad', facts(BODY))
  + fold('ice-use', 'Was es bringt und was nicht', 'Stress, Schlaf, Abwehrkräfte, Abnehmen', facts(USE))
  + fold('ice-habit', 'So gewöhnst du dich daran', 'Zuerst nur mit den Füßen', bullets(HABIT) + src(HABIT_SRC, 'Versuche mit 13 bis 16 Menschen und eine Übersicht') + facts(HABIT_FACTS))
  + fold('ice-warm', 'Danach richtig aufwärmen', 'Dir kann noch kälter werden. Nicht gleich Auto fahren', bullets(WARM) + src(WARM_SRC, 'Versuche mit 15, 6 und 26 Menschen'))
  + fold('ice-src', 'Woher die Sicherheitsregeln kommen', 'Unfälle im kalten Wasser, Asthma, COPD, Kälte-Allergie', '<p>Die Regeln stützen sich auf Übersichten zu Unfällen im kalten Wasser. Beim Schwimmen im Freien hatten 166 von 17.904 Menschen Atemprobleme.</p>' + src(SAFE_SRC) + facts(CARE_FACTS)) + '</div>'
  + '<div class="go-list">' + goRow('ex', 'ruhig', 'Vorher zur Ruhe kommen', 'Ruhige Atmung, 3 Minuten, noch an Land') + '</div>'
  + '<p class="muted small">Eisbaden ist kein Heilmittel und ersetzt keine ärztliche Behandlung. Die Höchstdauer ist ein vorsichtiger Richtwert von Atemwetter.</p><div class="hint" id="hint-eis" hidden></div>';

/* ---------- Heute ---------- */
function day(){
  if(Date.now() - looked > (W && !W.late ? 30 : 2) * 6e4) look();      // offene App: neue Messwerte, wenn auch das Wetter neu kommt
  const H = hours(), r = H && H.length ? fit(H, murky()) : null;
  $('ice-date').textContent = 'Eisbaden · ' + place().name;
  $('ice-verdict').textContent = r ? r.title : 'Eisbaden'; $('ice-lede').textContent = r ? r.text : H ? 'Die Vorhersage ist gerade nicht erreichbar. Ob das Wetter passt, kann die App daher nicht sagen.' : 'Die Vorhersage wird geladen …';
  care();
}

/* ---------- Angaben zu Asthma, COPD und Allergie ---------- */
// Gezeigt wird nur, was in der App eingeschaltet ist (setCare in app.js). Ist noch nichts angegeben, steht hier eine kurze Frage.
let asking = false, jump = false;
function care(){
  const p = profile(), own = Object.keys(CARE).filter(k => p[k]), known = own.length > 0 || !!p.none, box = $('ice-care');
  markCare(); $('ice-ask').hidden = known && !asking; $('ice-care-line').hidden = !known;
  $('ice-care-t').innerHTML = own.length ? '<b>Deine Angaben:</b> ' + own.map(k => CARE[k][0]).join(', ') : 'Kein Asthma, keine COPD, keine Allergie angegeben.';
  $('ice-edit').textContent = asking ? 'Fertig' : 'Ändern';
  $('ice-notes').innerHTML = own.map(k => { const fly = k === 'allergy' && pollen(); return '<p><b>' + CARE[k][0] + ':</b> ' + CARE[k][1] + (fly ? ' Heute fliegen Pollen: ' + fly + '.' : '') + '</p>'; }).join('');
  box.classList.toggle('warn', !!(p.asthma || p.copd));
  if(jump){ jump = false; $('ice-edit').focus(); }
}
$('ice-ask').addEventListener('click', e => { const c = e.target.closest('[data-care]'); if(c){ asking = c.dataset.care !== 'none'; jump = !asking; } });      // gespeichert wird in app.js
$('ice-edit').addEventListener('click', () => { asking = !asking; care(); if(asking) $('ice-ask').querySelector('button').focus(); });

/* ---------- Gewässer in der Nähe ---------- */
/** Bis die neue Fassung des Abrufs läuft, kommen nur Schweizer Werte und der berechnete See. */
const list = () => !W ? [] : W.near || [W.lake && { by: 'calc', d: 1, ...W.lake }, ...W.rows.map(r => ({ by: 'ch', ...r }))].filter(Boolean);
const given = t => Math.max(0, Math.min(20, Math.ceil(t - 0.5))), mild = x => x.t > 20.5;       // mild: im Sommer zu warm für ein Eisbad
const source = () => { const L = list().filter(x => x.t != null && !mild(x)); return L.find(x => x.w === pick) || L[0]; };
/** Ein Gewässer als Zeile: Temperatur, Name, Ort, Entfernung und Wasserführung. Uhrzeit, Menge, Strömung und Quelle stehen erst nach dem Antippen. */
function waterRow(x, open){
  const calc = x.by === 'calc', much = FLOW[x.f];
  const text = [calc ? 'Berechnet für 1 Meter Tiefe, nicht gemessen. Im Winter 2025 lag der Wert höchstens rund 1° daneben.' : 'Gemessen um ' + hm(x.at) + ' Uhr' + (x.d ? ' in ' + x.d.toLocaleString('de-AT') + ' Meter Tiefe.' : '.'),
    x.q && 'Jede Sekunde fließen rund ' + litres(x.q) + ' vorbei.', x.v != null && 'Die Strömung ist ' + x.v.toLocaleString('de-AT') + ' Meter pro Sekunde schnell.', x.f === 5 && '<b>Bleib weg vom Ufer.</b>'].filter(Boolean).join(' ');
  return '<details class="fold wt" data-w="' + esc(x.w) + '"' + (open.has(x.w) ? ' open' : '') + '><summary>' + (x.t == null ? '' : '<b class="num">' + deg(x.t, 1) + '</b>') + '<span>' + esc(x.w) + '<small>' + (x.s && x.s !== x.w ? esc(x.s) + ', ' : '') + x.km + ' km' + (calc ? ', berechnet' : much ? ', ' + much : '') + '</small></span>' + MORE + '</summary>'
    + '<p>' + text + '</p>' + (much ? '<div class="lvl" role="img" aria-label="' + much + ', Stufe ' + x.f + ' von 5"><div>' + FLOW.slice(1).map((n, i) => '<i' + (i < x.f ? ' class="on"' : '') + '></i>').join('') + '</div><small>sehr wenig</small><small>normal</small><small>Hochwasser</small></div>' : '')
    + (x.d || x.v != null ? '' : '<p>Die Geschwindigkeit misst hier niemand. Mehr Wasser heißt stärkere Strömung.</p>')
    + (x.t == null ? '' : mild(x) ? '<p>Für ein Eisbad ist das Wasser zu warm.</p>' : '<button class="btn ghost" type="button" data-use="' + esc(x.w) + '">Dauer für ' + deg(given(x.t)) + ' zeigen</button>') + '<p class="src">Quelle: ' + web(BY[x.by]) + '</p></details>';
}
function bathRow(x){
  return '<div><dt>' + esc(x.w) + (x.s && x.s !== x.w ? ', ' + esc(x.s) : '') + '</dt><dd>' + (x.shut ? '<b>Derzeit gesperrt.</b> ' : '') + x.km + ' km entfernt.' + (x.t != null ? ' Am ' + new Date(x.at).toLocaleDateString('de-AT', { day: 'numeric', month: 'long', timeZone: 'Europe/Vienna' }) + ' hatte das Wasser ' + deg(x.t, 1) + '.' : '') + (x.a ? ' Wasserqualität ' + x.y + ': ' + GRADE[x.a] + '.' : '') + '</dd></div>';
}
function waters(){
  const L = list(), B = (W && W.bath) || [], box = $('ice-w'), warm = L.some(x => x.t != null), river = L.some(x => !x.d), open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.w || d.id));
  box.className = W === null ? 'wait' : ''; const more = L.slice(OPEN), names = a => a.slice(0, 3).map(x => esc(x.w)).join(', ') + (a.length > 3 ? ' und ' + (a.length === 4 ? '1 weiteres' : a.length - 3 + ' weitere') : '');
  box.innerHTML = W === null ? '<p class="muted">Die Messwerte werden geladen …</p>'
    : (!W ? '<p>Die Messwerte sind gerade nicht erreichbar.</p><button class="btn ghost" type="button" data-again>Nochmals versuchen</button>' : warm ? '' : '<p>Bei dir misst niemand laufend, wie warm das Wasser ist.</p>')
    + (L.length ? '<div class="wts">' + L.slice(0, OPEN).map(x => waterRow(x, open)).join('') + '</div>' : '')
    + (river ? '<p class="small"><b>Bade nicht in Flüssen und Kanälen.</b> Die Strömung ist gefährlich.' + (L.some(x => x.by === 'v') ? ' Kraftwerke lassen das Wasser oft plötzlich steigen (<a target="_blank" rel="noopener" href="https://www.illwerkevkw.at/schwallwarnung">Warnung</a>).' : '') + '</p>' : '')
    + (more.length ? fold('ice-w-more', 'Weitere Messstellen', names(more), more.map(x => waterRow(x, open)).join(''), open.has('ice-w-more')) : '')
    + (B.length ? fold('ice-bath', 'Badeplätze', names(B), '<dl class="how">' + B.map(bathRow).join('') + '</dl><p>' + (B.some(x => x.t != null) ? '' : 'Wie warm das Wasser ist, misst hier derzeit niemand. ') + (winter() ? 'Kleine Seen sind im Winter meist kälter als große.' : 'Kleine Seen sind im Sommer meist wärmer als große.') + '</p><p class="src">Quelle: <a target="_blank" rel="noopener" href="https://www.ages.at/umwelt/wasser/badegewaesser-monitoring">AGES, CC BY 3.0 AT</a></p>', open.has('ice-bath')) : '')
    + '<p class="small muted">Miss vor dem Bad selbst. Seichtes Wasser am Ufer kann ' + (winter() ? 'kälter' : 'wärmer') + ' sein.</p>';
  if(on()) return;                                       // ein laufendes Bad behält seine Dauer
  if(!mine) temp = null;
  if(temp === null){ const x = source(); temp = x ? given(x.t) : list().some(mild) ? 15 : 10; dur = limit(temp, level); }
  form();
}
$('ice-w').addEventListener('click', e => { if(e.target.closest('[data-again]')){ W = null; waters(); return look(); } const b = e.target.closest('[data-use]'); if(!b || on()) return;
  pick = b.dataset.use; mine = false; temp = given(source().t); dur = limit(temp, level); save(); form();
  const f = $('ice-set'); f.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); f.classList.add('flash'); setTimeout(() => f.classList.remove('flash'), 1600); });      // zeigt, wo sich etwas geändert hat
async function look(force){
  looked = Date.now();
  const id = place().nearId || place().id; if(forPlace !== id){ forPlace = id; W = null; waters(); }
  let n; try { n = await water(id, force); } catch(e){}
  if(forPlace === id){ W = n && (n.near || n.rows) ? n : W || undefined; waters(); }
}

/* ---------- Einstellen ---------- */
function form(){
  const most = limit(temp, level), x = source();
  $('ice-level').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === level)));
  $('ice-temp').textContent = deg(temp); $('ice-dur').textContent = clock(dur);
  $('ice-temp-s').textContent = mine ? 'Selbst eingestellt' : x ? x.w + (x.by === 'calc' ? ', berechnet' : ', gemessen') : list().some(mild) ? 'Draußen zu warm, bitte einstellen' : 'Bitte messen und einstellen'; $('ice-dur-s').textContent = 'Minuten';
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
  last = s; $('ice-clock').textContent = s < 0 ? String(-s) : end ? '+' + clock(s - dur) : clock(dur - s); $('ice-bar').firstChild.style.width = Math.max(0, Math.min(100, s / dur * 100)) + '%';
  if(was !== name){ was = name; $('ice-stage').textContent = name; $('ice-say').textContent = say; $('ice-run').classList.toggle('end', end); $('ice-go').textContent = s < 0 ? 'Abbrechen' : 'Ich bin draußen'; }
  const ms = (Date.now() - t0) % 1000; timer = setTimeout(tick, (ms < 0 ? 0 : 1000) - ms + 5);      // bis zur nächsten vollen Sekunde; vor dem Hineingehen ist die Zeit negativ
}
function quiet(){ clearTimeout(timer); t0 = 0; if(lock){ lock.release().catch(() => {}); lock = null; } if(sound){ sound.close().catch(() => {}); sound = null; } }
function reset(){ if(on()) quiet(); was = ''; $('ice-set').hidden = $('ice-tip').hidden = false; $('ice-run').hidden = $('ice-pic').hidden = true; $('ice-go').textContent = 'Starten'; hint(); }
/** Nach dem Bad: Zeit im Wasser und was jetzt zählt. */
function finish(s){
  quiet(); if(s < 0) return reset(); $('ice-bar').hidden = true;
  was = 'fertig'; $('ice-run').classList.remove('end'); $('ice-stage').textContent = 'Im Wasser'; $('ice-clock').textContent = clock(s);
  $('ice-say').innerHTML = '<b>Jetzt aufwärmen.</b> Trocken anziehen, aus dem Wind, warm trinken. Dir kann in der nächsten Stunde noch kälter werden. Bleib nicht allein.'; $('ice-go').textContent = 'Fertig';
  if(s >= 15) picture($('ice-pic'), { kind: 'eis', s, temp, ok: s <= limit(temp, level) + 15 });      // länger als empfohlen: Das Bild nennt keine Zeit
}
$('ice-go').addEventListener('click', () => {
  if(on()) return finish(Math.floor((Date.now() - t0) / 1000));
  if(was === 'fertig') return reset();
  try { const A = window.AudioContext || window.webkitAudioContext; sound = A ? new A() : null; if(sound) sound.resume().then(() => sound && last < 0 && sound.suspend()).catch(() => {}); } catch(e){ sound = null; }      // nur ein Fingertipp darf den Ton freischalten
  t0 = Date.now() + PREP * 1000; last = -1e9; was = ''; $('hint-eis').hidden = $('ice-set').hidden = $('ice-tip').hidden = true; $('ice-pic').hidden = true; $('ice-run').hidden = $('ice-bar').hidden = false; awake(); tick();
  $('ice-run').scrollIntoView({ block: 'center' });
});

waters(); reset();
return { look: () => look(true), render(){ day(); if(!on()){ if(was !== 'fertig') hint(); if(forPlace !== (place().nearId || place().id)) look(); } }, day, awake, running: on, stop(){ asking = false; if(on() || was) reset(); } };
}
