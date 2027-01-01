/* Atemwetter – Oberfläche: „Heute“, „Allergie“, „COPD“, „Asthma“, Ortswahl, Tagestipp. „Atmen“ und „Eisbad“ sind eigene Programmteile.
   Daten: src/data.js · Wetter: src/weather-ui.js · Verwaltung: src/admin.js (wird erst geladen, wenn sie jemand öffnet).
   Stromsparen: kein Zeitgeber. Aufgefrischt wird beim Start und beim Zurückkehren, und nur, was veraltet ist. */
import { POLLEN_NAMES, pollenLevel, SEASON_BY, phase, peakName } from './pollen.js';
import { calmHour, dailyTip, outdoors, murky, weeklyTip, weekLabel, partnerLine, manualTipActive, viennaToday as todayKey } from './tips.js';
import { createNotifier, loadSettings, saveSettings, platform as notePlatform } from './notify.js';
import { initWeather } from './weather-ui.js';
import { rough, STORM } from './weather.js';
import { airing, airingLine, airingWhy } from './airing.js';
import { drawAir, levels, spot } from './air-chart.js';
import { scrub } from './scrub.js';
import { distKm } from './live.js';
import { enabled, push, loadBase, loadPlace, loadGps, savedGps, withPollen, placesNow, siteInfo, stateNow, rememberState, todayOf, waterTemps, weekNow, reached } from './data.js';
import { SITE_URL, DEFAULT_PLACE } from './config.js';

/**
 * @param D       { places, state, placeId } aus src/data.js
 * @param native  Anbindung der Android- und iPhone-App (src/native.js) oder null im Browser
 */
export function startApp(D, native){
const $ = id => document.getElementById(id);
const STATE = D.state, PLACES = D.places;
const LS = { get(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }, set(k,v){ try{ v===null?localStorage.removeItem(k):localStorage.setItem(k,v); }catch(e){} } };
let placeId = D.placeId, autoInfo = '', loading = false, shownDay = '', shownHour = -1;
const curPlace = () => PLACES.find(p=>p.id===placeId) || PLACES[0];
const today = () => todayOf(curPlace());                                       // Werte von heute oder null
const nextDays = () => (curPlace().days || []).filter(d => d.date >= todayKey());  // vergangene Tage werden nie gezeigt
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const https = u => /^https:\/\/\S+$/.test(u || ''), firstWord = s => s.split(' ')[0];
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// Auswahlknöpfe einmal anlegen, danach nur den Zustand ändern: So bleibt der Fokus für Tastatur und Vorlesehilfe erhalten
const press = (box, on) => box.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(!!on(c))));
const el = (tag, cls, text, click) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text) e.textContent = text; if(tag === 'button') e.type = 'button'; if(click) e.addEventListener('click', click); return e; };

/** Zeile zum Aufklappen. small: was darin steckt. */
const fold = (id, title, small, body, open) => '<details class="fold" id="'+id+'"'+(open?' open':'')+'><summary><span>'+title+(small==null?'':'<small>'+small+'</small>')+'</span>'+'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'+'</summary>'+body+'</details>';
/** Zeile, die zu einer Übung (data-ex) oder in eine andere Ansicht (data-go) führt. */
const goRow = (kind, target, title, small) => '<button class="go-row" type="button" data-'+kind+'="'+target+'"><span><b>'+title+'</b><small>'+small+'</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>';
const wasOpen = id => !!$(id) && $(id).open;
/** Schreibt Markup nur, wenn es sich geändert hat: spart Arbeit beim Auffrischen, und Bewegungen beginnen nicht von vorn. */
const drawn = {};
const put = (id, html) => { if(drawn[id] !== html) $(id).innerHTML = drawn[id] = html; };
/** Kurze Bewegung, genau einmal: beim Öffnen einer Ansicht, beim Aufklappen, beim Wechseln des Tages (Regeln unter „Bewegung“ in styles.css). */
const play = box => { if(box.classList.contains('play')){ box.classList.remove('play'); void box.offsetWidth; } box.classList.add('play'); clearTimeout(box.rest); box.rest = setTimeout(() => box.classList.remove('play'), 1200); };
document.addEventListener('click', e => { const s = e.target.closest('summary'); if(s && !s.parentNode.open) play(s.parentNode); });      // nur beim eigenen Antippen, nicht beim Auffrischen

/* ---------- Angaben zu Asthma, COPD und Allergie ---------- */
// Eine Stelle für die ganze App: Tagestipp, Mitteilungen, Übungen, COPD, Asthma, Allergie und Eisbad lesen nur hier. Bleibt auf dem Gerät.
// true = eingeschaltet, false = ausgeschaltet, fehlt = noch nie gefragt. none = „Nichts davon“ gewählt.
const CARE = { asthma: 'Asthma', copd: 'COPD', allergy: 'Allergie' };
let profile = {}; try { profile = JSON.parse(LS.get('aw-profile') || '{}') || {}; } catch(e){}
let myAllergens = (LS.get('aw-allergens')||'').split(',').filter(k=>SEASON_BY[k]);  // Pollen- und Sporenarten aus dem Katalog
if(myAllergens.length && profile.allergy === undefined) profile.allergy = true;    // Arten gewählt heißt: Allergie
const careOn = () => Object.keys(CARE).filter(k => profile[k]);
/** Zustand aller Knöpfe und Häkchen mit data-care, egal in welcher Ansicht */
const markCare = () => document.querySelectorAll('[data-care]').forEach(c => { const on = !!profile[c.dataset.care]; if(c.type === 'checkbox') c.checked = on; else c.setAttribute('aria-pressed', String(on)); });
/** Ändert Angaben und zeichnet alles neu, was davon abhängt. */
function setCare(change){
  Object.assign(profile, change); if(careOn().length) delete profile.none;
  LS.set('aw-profile', JSON.stringify(profile)); renderAll();
}
document.addEventListener('click', e => { const c = e.target.closest('[data-care]'), k = c && c.dataset.care; if(!c) return;
  setCare(k === 'none' ? { asthma: false, copd: false, allergy: false, none: true } : { [k]: !profile[k] }); });

/* ---------- Luftqualität ---------- */
const BANDS = [
  {max:20,  name:'Gut',            color:'var(--q1)', text:'Saubere Luft. Ein guter Tag für Bewegung draußen und zum Lüften.'},
  {max:40,  name:'Recht gut',      color:'var(--q2)', text:'Die Luft ist meist sauber. Für fast alle Menschen gibt es keine Einschränkungen.'},
  {max:60,  name:'Mäßig',          color:'var(--q3)', text:'Für die meisten Menschen kein Problem. Wer empfindliche Atemwege hat, strengt sich draußen besser kürzer an.'},
  {max:80,  name:'Schlecht',       color:'var(--q4)', text:'Die Luft ist belastet. Empfindliche Menschen strengen sich draußen weniger an. Lüfte nur kurz und kräftig.'},
  {max:100, name:'Sehr schlecht',  color:'var(--q5)', text:'Die Luft ist stark belastet. Anstrengung draußen möglichst meiden, vor allem mit einer Lungenkrankheit.'},
  {max:1e9, name:'Extrem schlecht',color:'var(--q6)', text:'Die Luft ist sehr stark belastet. Nur kurz ins Freie gehen.'}];
const band = v => BANDS.find(b => v <= b.max);
const fmt = (n,d=0) => Number(n).toLocaleString('de-AT',{minimumFractionDigits:d,maximumFractionDigits:d}).replace('-','−');
const dayName = iso => new Date(iso+'T12:00:00').toLocaleDateString('de-AT',{weekday:'long',day:'numeric',month:'long'});
const shortDay = iso => new Date(iso+'T12:00:00').toLocaleDateString('de-AT',{weekday:'short',day:'numeric',month:'numeric'});

/* Ohne Tageswerte: ehrlich sagen, warum. Nie Werte eines anderen Tages als „heute“ zeigen.
   Abschnitte, die Tageswerte brauchen (Kennzeichen data-day), blendet die Klasse „no-day“ aus. */
const missing = () => loading ? ['Einen Moment', 'Die Werte für ' + curPlace().name + ' werden geladen.']
  : ['Keine Werte', (navigator.onLine === false ? 'Du bist gerade nicht im Internet.' : 'Die Luftwerte für heute sind gerade nicht erreichbar.') + ' Übungen und Blüh-Kalender funktionieren trotzdem.'];
function emptyHero(verdict, lede){ const [a, b] = missing(); $(verdict).textContent = a; markVerdict(verdict, null); $(lede).textContent = b; }

/** Kopf- und Fußzeile, für alle Ansichten gleich. */
function renderHead(){
  const p = curPlace(), t = today(), app = $('app').classList;
  $('place-label').textContent = p.name;
  $('place-btn').setAttribute('aria-label','Ort: '+p.name+' ändern'+(autoInfo?' (automatisch erkannt)':''));   // enthält den sichtbaren Text „… ändern“ (Sprachsteuerung)
  app.toggle('no-day', !t); app.toggle('busy', loading); if((t || !loading) && app.contains('start')){ app.remove('start'); play($('v-' + (view || 'heute'))); }
  $('f-stand').textContent = 'Ort: ' + p.name + (p.region?' ('+p.region+')':'') + (t && p.updated ? ' · Luftwerte vom ' + new Date(p.updated).toLocaleString('de-AT',{timeZone:'Europe/Vienna',dateStyle:'medium',timeStyle:'short'}) : '');
  $('cams-year').textContent = todayKey().slice(0, 4); markCare();
  const partner = (STATE.partner || {}).name;
  $('foot-actions').replaceChildren(...[el('button','linkish','Atemwetter weiterempfehlen', e => share(e.currentTarget)), partner && el('button','linkish','Kontakt ' + firstWord(partner), goPartner)].filter(Boolean));
}
/** Ort, Datum und Uhrzeit des letzten gelungenen Abrufs (Datenbank oder Wetter). Ohne Internet bleibt also die alte Zeit stehen. */
const placeNote = () => !autoOn() ? autoInfo : held ? 'selbst gewählt' : lost ? 'Standort nicht gefunden' : autoInfo;
function drawStand(){
  const p = curPlace(), near = PLACES.find(q => q.id === p.nearId) || {}, at = Math.max(p.at || 0, near.at || 0, p.id === 'gps' && Date.parse(p.updated) || 0, WX.at()), d = new Date(at);
  $('hero-date').textContent = p.name + ' · ' + (today() && at ? 'Stand ' + d.toLocaleDateString('de-AT', { timeZone: 'Europe/Vienna', day: 'numeric', month: 'long' }) + ', ' + d.toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit' }) + '\u00a0Uhr' : dayName(todayKey())) + (placeNote() ? ' · ' + placeNote() : '');
}
function renderToday(){
  const p = curPlace(), t = today();
  drawStand();
  if(!t){ emptyHero('verdict', 'lede'); renderHint('heute'); return; }
  const b = band(t.aqi_max);
  $('verdict').textContent = b.name;
  $('aqi-dot').style.background = b.color; markVerdict('verdict', b.color);
  $('aqi-val').textContent = t.aqi_max;
  const v = (t.aqi_hourly || [])[hourNow()];
  const risk = b === BANDS[0] && warn && warn.risk();       // bei einer Warnung nicht zu Bewegung im Freien raten
  $('lede').textContent = (risk ? 'Saubere Luft.' + outdoors(risk) : b.text) + ' Die Zahl ist der höchste Wert von heute.' + (v == null ? '' : ' Jetzt liegt sie bei ' + v + '.');
  $('air-stand').textContent = p.updated ? 'Vorhersage von ' + stamp(p.updated) + '. Neue Werte gibt es einmal am Tag, am Morgen.' : '';
  put('scale-bar', BANDS.map(x => '<i'+(x===b?' class="on"':'')+' style="background:'+x.color+'"></i>').join(''));
  put('scale-list', BANDS.map((x, i) => '<div class="row fact"><span class="dot" style="background:'+x.color+'"></span><div class="name"><b>'+x.name+(x===b?' (heute)':'')+'</b><small>'+x.text+'</small></div><div class="val num">'+(i > 4 ? 'über 100' : i ? BANDS[i-1].max+1+'–'+x.max : 'bis 20')+'</div></div>').join(''));
  $('scale-marker').style.setProperty('--x', Math.min(100, t.aqi_max / 1.2).toFixed(1));

  const P = [
    {k:'pm25', n:'Feinstaub PM2,5', s:'sehr feiner Staub · Durchschnitt des Tages · WHO-Richtwert 15', lim:15, u:'µg/m³'},
    {k:'pm10', n:'Feinstaub PM10',  s:'feiner Staub · Durchschnitt des Tages · WHO-Richtwert 45', lim:45, u:'µg/m³'},
    {k:'no2',  n:'Stickstoffdioxid',s:'vor allem aus Abgasen · Durchschnitt des Tages · WHO-Richtwert 25', lim:25, u:'µg/m³'},
    {k:'o3_max',n:'Ozon',           s:'höchste Stunde · WHO-Richtwert 100 (für 8 Stunden)', lim:100, u:'µg/m³'}];
  const row = p => {
    const v = t[p.k], pct = v == null ? 0 : v / p.lim * 100;
    return '<div class="row"><div class="name"><b>'+p.n+'</b><small>'+p.s+'</small></div>'+
      (v == null ? '<div></div><div class="val"><small>keine Angabe</small></div>' :
      '<div class="meter" role="img" aria-label="'+fmt(pct)+' Prozent des Richtwerts"><span class="'+(pct>100?'over':'')+'" style="width:'+Math.min(100,pct)+'%"></span></div>'+
      '<div class="val"><span class="num">'+fmt(v,1)+'</span> <small>'+p.u+'</small></div>')+'</div>';
  };
  // Sichtbar bleibt, was über dem Richtwert liegt. Alles andere steht hinter der Aufklapp-Zeile.
  const over = P.filter(p => t[p.k] > p.lim), rest = P.filter(p => !over.includes(p)), gaps = rest.filter(p => t[p.k] == null).map(p => p.n);
  $('air-sum').textContent = (over.length ? 'Über dem Richtwert der Weltgesundheitsorganisation (WHO):' : gaps.length === P.length ? 'Heute fehlen die einzelnen Werte.' : 'Alle ' + (gaps.length ? 'vorhandenen ' : '') + 'Werte liegen unter den Richtwerten der Weltgesundheitsorganisation (WHO).') + (gaps.length && gaps.length < P.length ? ' Kein Wert: ' + gaps.join(', ') + '.' : '');
  $('pollutants').hidden = !over.length; put('pollutants', over.map(row).join('') + (over.length ? UNIT : ''));
  $('air-more-t').innerHTML = (over.length ? 'Übrige Werte' : 'Einzelne Werte') + '<small>' + rest.map(p => p.n).join(', ') + '</small>';
  put('pollutants-ok', rest.map(row).join('') + (over.length ? '' : UNIT));

  renderAir(true);
  const pol = t.pollen || {}, active = Object.keys(POLLEN_NAMES).filter(k => (pol[k]||0) >= 1);
  $('pollen').innerHTML = t.pollen == null ? '<p class="muted">Für heute gibt es noch keine Pollenwerte. Den Blüh-Kalender und Tipps findest du im Allergie-Check.</p>' : active.length ? active.map(k => {
    const s = pollenLevel(k, pol[k]);
    return '<div class="row"><div class="name"><b>'+POLLEN_NAMES[k]+'</b><small>Tageshöchstwert</small></div><div class="meter"><span class="'+(s.i===3?'over':'')+'" style="width:'+[0,25,60,100][s.i]+'%"></span></div><div class="val"><span class="num">'+fmt(pol[k])+'</span> <small>Pollen/m³ · '+s.name+'</small></div></div>';
  }).join('') : '<p class="muted">Heute fliegen laut Vorhersage kaum Pollen von Erle, Birke, Gräsern, Beifuß oder Ambrosia.</p>';

  renderCourse();
}

/* ---------- Luftaustausch ---------- */
// Stand jetzt: gemessener Wind und die Temperatur im Tal und am Hang (weather.js). Nur wenn das fehlt, gilt am Morgen die Vorhersage für 6 bis 10 Uhr.
const airNow = () => { const t = today(), a = WX.air(), i = t && t.inversion; return a !== null ? a : i && hourNow() <= 10 ? { ...i, plan: true } : null; };   // undefined: wird noch geladen
/** Bleibt gerade belastete Luft am Boden? Bei sauberer Luft ist wenig Wind kein Grund zur Vorsicht. */
const stuck = () => { const a = airNow(); return !!a && a.level === 'stark' && murky(today()); };
const wild = () => warn && warn.risk() || rough(WX.hours(true), todayKey());    // heute noch Sturm, Glätte oder Hitze?
const stuckTip = () => 'Kaum Wind. Abgase und Feinstaub bleiben am Boden. ' + (hourNow() < 11 ? 'Besser zu Mittag hinausgehen.' : 'Große Straßen besser meiden.');
const stamp = x => { const d = new Date(x), l = todayKey(d); return (l === todayKey() ? 'heute' : shortDay(l)) + ', ' + d.toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit' }) + ' Uhr'; };
function renderAir(all){
  const a = airNow(), t = today(), bad = murky(t), clean = !!t && !bad && t.aqi_max <= 40, box = $('inv-box'), kmh = x => Math.round(x * 3.6);
  box.hidden = a === null; if(!t) return;
  if(all) renderHint('heute');
  $('inv-more').hidden = !a;
  if(!a){ box.className = 'note wait'; $('inv-when').textContent = 'Wind und Luft'; $('h-inv').textContent = 'Luftaustausch'; $('inv-text').textContent = 'Die Messwerte werden geladen …'; $('inv-num').textContent = ''; return; }
  const kinds = myModel().length ? myModel() : Object.keys(POLLEN_NAMES), pollen = kinds.some(k => pollenLevel(k, (t.pollen || {})[k] || 0).i >= 2);
  const H = WX.hours(), r = H ? airing(H, nextDays(), kinds, stuck() ? 11 : 0) : null; more = { a, r };       // beste Zeit zum Lüften aus Werten, die schon da sind
  box.className = 'note inv-' + (a.level === 'stark' && !bad ? 'ruhig' : a.level);
  $('inv-when').textContent = 'Wind und Luft · ' + (a.plan ? 'Vorhersage für 6 bis 10 Uhr' : 'jetzt');
  $('h-inv').textContent = { stark: 'Kaum Luftaustausch', leicht: 'Wenig Luftaustausch', keine: 'Guter Luftaustausch' }[a.level];
  const blow = Math.max(a.wind, (a.gust || 0) / 2.2), wind = a.far && blow < 3 ? 'Hier weht wenig Wind, in ' + a.far.name + ' bläst es kräftiger.' : blow < 1.5 ? 'Es weht kaum Wind.' : blow < 3 ? 'Es weht leichter Wind.' : a.gust >= STORM ? 'Es ist stürmisch.' : 'Es weht spürbar Wind.';
  $('inv-text').textContent = wind + ' ' + (a.level === 'keine' ? (blow < 1.5 ? 'Die Luft mischt sich trotzdem gut.' : 'Die Luft wird gut ausgetauscht.') + (H && !r && clean && !pollen ? ' Ein guter Moment zum Lüften.' : '')
    : (a.level === 'stark' ? 'Die Luft bleibt am Boden liegen.' : 'Die Luft wird nur langsam ausgetauscht.')
      + (!bad ? (clean ? ' Sie ist heute trotzdem sauber.' : '') : a.level === 'stark' ? ' Abgase und Feinstaub sammeln sich. ' + (hourNow() < 11 ? 'Geh besser zu Mittag ins Freie.' : 'Große Straßen besser meiden.') : r || !H ? '' : ' Lüfte besser kurz und kräftig.'));
  $('inv-num').textContent = (a.plan ? '' : 'Jetzt: ') + ['Wind ' + kmh(a.wind) + ' km/h', a.gust != null && kmh(a.gust) > kmh(a.wind) && 'Böen bis ' + kmh(a.gust) + ' km/h', a.far && 'Böen in ' + a.far.name + ' ' + kmh(a.far.gust) + ' km/h'].filter(Boolean).join(' · ').replace(/ (?=km|\d)/g, '\u00a0');
  $('inv-best').textContent = r ? airingLine(r) : H ? 'Genaue Werte' : 'Beste Lüftungszeit wird geladen …'; renderMore();
}
/** Aufgeklappter Teil der Karte: Grund, Wind je Stunde, Erklärung. Gezeichnet wird erst beim Aufklappen. */
let more = null;
function renderMore(){
  if(!more || !$('inv-more').open) return;
  const { a, r } = more, kmh = x => Math.round(x * 3.6), grad = x => fmt(x) + '°', part = (title, text) => '<div><h3>' + title + '</h3>' + text + '</div>';
  let html = r ? '<p>' + airingWhy(r, a.level !== 'keine') + '</p>' : '';
  const L = r ? r.list.filter(x => x.gust != null) : [];
  if(L.length >= 4){
    const v = L.map(x => kmh(x.gust)), top = Math.max(...v), peak = v.indexOf(top), own = L.map((x, i) => r.best.includes(x) ? v[i] : -1), mark = own.indexOf(Math.max(...own)), step = L.length > 12 ? 3 : 2;   // Zahlen nur am stärksten Balken und an der besten Zeit
    html += part(r.tomorrow ? 'Wind morgen' : L[0].hour < 17 ? 'Wind bis heute Abend' : 'Wind heute Abend', '<p class="muted">Böen je Stunde in km/h. Kräftige Farbe: ' + (r.poor.length ? 'am ehesten zum Lüften.' : 'beste Zeit zum Lüften.') + ' Antippen zeigt den Wert.</p><div class="gusts" style="--n:' + L.length + ';--top:' + (top / Math.max(25, top)).toFixed(2) + '" role="img" aria-label="Böen von ' + L[0].hour + ' bis ' + (L[L.length - 1].hour + 1) + ' Uhr, am stärksten um ' + L[peak].hour + ' Uhr mit ' + top + ' km/h.">'
      + L.map((x, i) => '<span' + (r.best.includes(x) ? ' class="on"' : '') + '><em><b' + (i === peak || i === mark ? ' class="n"' : '') + '>' + v[i] + '</b><i style="--v:' + Math.max(.03, v[i] / Math.max(25, top)).toFixed(2) + '"></i></em><small>' + (x.hour % step ? '' : x.hour) + '</small></span>').join('') + '</div>');
  }
  if(a.high != null){
    const calm = a.high >= a.low, blown = a.level === 'keine' && a.high > a.low - 1;
    html += part({ keine: 'Warum sich die Luft gerade mischt', leicht: 'Warum sich die Luft nur langsam mischt', stark: 'Warum die Luft gerade liegen bleibt' }[a.level],
      '<p>Im Tal hat es ' + grad(a.low) + ', am Hang (' + a.at + ') ' + grad(a.high) + '. ' + (blown ? 'Der Wind mischt die Luft durch.' : a.level === 'keine' ? 'Oben ist es kälter, darum steigt die Luft auf.' : calm ? 'Oben ist es nicht kälter. Das wirkt wie ein Deckel über dem Tal.' : 'Der Unterschied ist klein, darum steigt die Luft kaum auf.') + '</p>');
  }
  put('inv-body', html);
}
$('inv-more').addEventListener('toggle', renderMore);
$('inv-body').addEventListener('click', e => { const s = e.target.closest('.gusts span'); if(s) s.parentNode.querySelectorAll('span').forEach(x => x.classList.toggle('sel', x === s && !x.classList.contains('sel'))); });
/** Neue Wetterwerte sind da: Karte „Luftaustausch“ und Tageshinweise nur dann neu zeichnen, wenn sich etwas ändert. */
let wasStuck = 'false';
function onAir(){
  if(view === 'heute') renderAir(); if(view === 'eis' && ice) ice.day();
  const s = stuck() + wild(); if(s === wasStuck) return;
  wasStuck = s; ['copd', 'asthma'].forEach(v => stale.add(v)); if(view !== 'heute') paint(); else renderDailyTip();
}

/* ---------- Luftqualität im Tagesverlauf ---------- */
let courseDay = '', course = null;                       // angetippter Tag, leer = heute; gezeigter Tag { date, v: Index je Stunde, n: Anzahl der Stufen }
const hourSpan = h => h + ' bis ' + (h + 1) + ' Uhr';
function renderCourse(){
  const D = nextDays(), d = D.find(x => x.date === courseDay) || D[0], known = x => (x.aqi_hourly || []).filter(v => v != null), keep = course && course.date === d.date ? $('aq-ch').dataset.k : '';
  $('aq-days').hidden = D.length < 2;
  put('aq-days', D.map(x => { const b = x.aqi_max == null ? null : band(x.aqi_max); return '<button type="button" data-d="'+x.date+'"><b>'+(x.date === todayKey() ? 'Heute' : shortDay(x.date))+'</b><small>'+(b ? '<span class="dot" style="background:'+b.color+'"></span>'+b.name : 'keine Angabe')+'</small></button>'; }).join(''));
  $('aq-days').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.d === d.date)));
  course = { date: d.date, max: d.aqi_max, v: d.aqi_hourly || [], n: levels(0, ...D.flatMap(known)) };      // für alle Tage derselbe Maßstab
  const html = drawAir(course.v, course.n, BANDS), now = d.date === todayKey(), h = hourNow(), c = calmHour(course.v, now ? Math.max(6, h) : 6), i = d.inversion || {};
  $('aq-ch').hidden = $('aq-h').hidden = !html; $('aq-ch').style.setProperty('--n', course.n); put('aq-ch', html); markCourse(keep ? +keep : null);
  $('aq-t').textContent = [!html ? 'Für diesen Tag fehlen die Stundenwerte.' : now && h > 19 ? '' : c ? 'Am saubersten ist die Luft gegen '+c.lo+' Uhr.' + (course.v[c.hi] > 40 ? ' Am stärksten belastet ist sie gegen '+c.hi+' Uhr.' : '') : (now ? 'Bis zum Abend' : 'Tagsüber') + ' bleibt die Luft etwa gleich.', !now && i.level === 'stark' && 'Am Morgen gibt es kaum Luftaustausch.'].filter(Boolean).join(' ');
}
/** Eine Stunde in der Grafik zeigen. Ohne Auswahl: heute die laufende Stunde, sonst der höchste Wert des Tages. */
function markCourse(k){
  const { date, max, v, n } = course, now = date === todayKey() ? hourNow() : -1, h = k == null ? now : k, x = v[h], box = $('aq-ch'), line = box.querySelector('.x'), dot = box.querySelector('.p'), level = i => i + ', ' + band(i).name.toLowerCase();
  const text = x != null ? (h === now ? 'Jetzt' : hourSpan(h)) + ': Index ' + level(x) : k != null ? hourSpan(h) + ': keine Angabe' : max != null ? 'Höchster Wert: Index ' + level(max) : '';
  box.dataset.k = k == null ? '' : k; $('aq-r').textContent = text; box.setAttribute('aria-valuenow', Math.max(0, h)); box.setAttribute('aria-valuetext', text); if(!line) return;
  line.hidden = h < 0; dot.hidden = x == null; const [left, top] = spot(h, x || 0, n); line.style.left = dot.style.left = left + '%'; dot.style.top = top + '%';
}
scrub($('aq-ch'), () => course ? 24 : 0, markCourse);
$('aq-days').addEventListener('click', e => { const b = e.target.closest('button'); if(!b) return; courseDay = b.dataset.d; course = null; renderCourse(); play($('aq-ch')); });
const hourNow = () => Number(new Date().toLocaleString('en-GB',{timeZone:'Europe/Vienna',hour:'2-digit',hour12:false}))%24;

/* ---------- Pollen ---------- */
const myModel = () => myAllergens.filter(k=>POLLEN_NAMES[k]);                     // davon mit Copernicus-Tageswerten
const monthNow = () => Number(todayKey().slice(5,7)) - 1;
/** Pollen, die heute spürbar fliegen: gewählte Arten, sonst alle fünf mit Tageswerten. Zum Beispiel „Erle (hoch)“. */
const pollenNow = () => { const v = (today() || {}).pollen || {}; return (myAllergens.length ? myModel() : Object.keys(POLLEN_NAMES)).map(k => [POLLEN_NAMES[k], pollenLevel(k, v[k])]).filter(x => x[1].i >= 2).map(x => x[0]+' ('+x[1].name+')').join(', '); };
// Schlagwort (z. B. „Achtsam“) mit der aktuellen Ampelfarbe hinterlegen; bei dunklen Farben weiße Schrift
function markVerdict(id, color){
  const h = $(id); h.classList.toggle('marked', !!color); h.classList.toggle('on-dark', /q6/.test(color || ''));
  if(color) h.style.setProperty('--vc', color); else h.style.removeProperty('--vc');
}
/** Pollenart an- oder abwählen. Eine Art gewählt heißt: Allergie. */
function toggleKind(k){
  myAllergens = myAllergens.includes(k) ? myAllergens.filter(x=>x!==k) : myAllergens.concat(k);
  LS.set('aw-allergens', myAllergens.length ? myAllergens.join(',') : null); setCare(myAllergens.includes(k) ? { allergy: true } : {});
}
// Eigener Programmteil (src/allergy-ui.js), wird erst geladen, wenn jemand „Allergie“ öffnet
let allergyJob = null;
function renderAllergy(){
  allergyJob = allergyJob || import('./allergy-ui.js').then(m => m.initAllergy({ arts: () => myAllergens, calm, curPlace, dayName, fmt, fold, hint: () => renderHint('allergie'), hourNow, markVerdict, monthNow, myModel, nextDays, press, profile: () => profile, shortDay, today, toggle: toggleKind }));
  allergyJob.then(a => { $('al-fail').hidden = true; a.render(); }, () => { allergyJob = null; stale.add('allergie'); $('al-fail').hidden = false; });
}
$('al-fail').addEventListener('click', renderAllergy);
$('to-allergie').addEventListener('click', ()=>go('allergie'));

/* ---------- COPD und Asthma: „Was heute zählt“ ---------- */
const PM_TIP = 'Über dem WHO-Richtwert. Große Straßen meiden. Zu ruhigen Zeiten lüften.', PM_HIGH = 'Deutlich über dem WHO-Richtwert. Nicht an stark befahrenen Straßen gehen.';
const NO_VAL = 'Für heute fehlt dieser Wert.';
/** Sauberste Stunde bis zum Abend aus den Stundenwerten des Luftindex. Leer, wenn es kaum einen Unterschied gibt. */
const cleanest = t => { const h = hourNow(), c = h < 20 ? calmHour(t.aqi_hourly || [], Math.max(7, h), 20) : null; return c ? ' Am saubersten ist die Luft heute gegen ' + c.lo + ' Uhr.' : ''; };
/** Ozon, gleich für COPD und Asthma: [Stufe, Name, Wert, Hinweis] oder null */
const ozone = t => t.o3_max > 140 ? [2,'Ozon',fmt(t.o3_max)+' µg/m³ Spitze','Viel Ozon. Sport am Vormittag machen oder drinnen.'] : t.o3_max > 100 ? [1,'Ozon',fmt(t.o3_max)+' µg/m³ Spitze','Über dem WHO-Richtwert. Anstrengung draußen besser am Vormittag.'] : null;
/** Zeigt Urteil und Einzelpunkte einer Ansicht. F = Liste aus [Stufe 0–2, Name, Wert, Hinweis]. Stufe null: kein Wert, daher kein Urteil und kein grüner Punkt. */
function showCheck(id, F, V, pill){
  const color = ['var(--q1)','var(--q3)','var(--q6)'], worst = Math.max(...F.map(f=>f[0]||0)), n = F.filter(f=>f[0]>0).length, gaps = F.filter(f=>f[2]==='keine Angabe').length;
  $(id+'-verdict').textContent = V[worst][0]; $(id+'-dot').style.background = color[worst]; markVerdict(id+'-verdict', color[worst]); $(id+'-lede').textContent = V[worst][1];
  $(id+'-pill').textContent = n ? pill(n) : gaps ? (gaps > 1 ? 'Zwei Werte fehlen' : 'Ein Wert fehlt') + ', sonst nichts zu beachten' : wild() ? 'Bei der Luft nichts Besonderes' : 'Nichts Besonderes zu beachten';
  // Sichtbar bleibt, was heute zu beachten ist oder fehlt. Was in Ordnung ist, steht hinter der Aufklapp-Zeile.
  const row = f => '<div class="row fact"><span class="dot"'+(f[0] === null ? '' : ' style="background:'+color[f[0]]+'"')+'></span><div class="name"><b>'+f[1]+'</b><small>'+f[3]+'</small></div><div class="val num">'+f[2]+'</div></div>';
  const see = F.filter(f => f[0] !== 0).sort((a,b)=>b[0]-a[0]), ok = F.filter(f => !see.includes(f)), open = wasOpen(id+'-ok'), unit = L => L.some(f => f[2].includes('µg')) ? UNIT : '';
  $(id+'-factors').innerHTML = see.map(row).join('') + unit(see) + (ok.length ? fold(id+'-ok', see.length ? 'Das passt heute' : 'Alles in Ordnung', ok.map(f=>f[1]).join(', '), ok.map(row).join('') + (unit(see) ? '' : unit(ok)), open) : '');
}
const checkDate = (id, title) => { $(id+'-date').textContent = title + ' · ' + curPlace().name + ' · ' + dayName(todayKey()); };
/** Was die Einheit heißt, einmal je Karte unter den Werten. */
const UNIT = '<p class="muted small unit"><b>µg/m³</b> heißt Mikrogramm pro Kubikmeter: So viele Millionstel Gramm davon sind in 1.000 Litern Luft.</p>';
const pmVal = t => fmt(t.pm25,1)+' µg/m³';

function renderCopd(){
  checkDate('copd', 'Mit COPD'); renderHint('copd');
  $('copd-pos').innerHTML = [
    ['Kutschersitz','Im Sitzen leicht nach vorn beugen. Unterarme auf die Oberschenkel stützen. Schultern locker lassen.'],
    ['Torwartstellung','Im Stehen die Knie leicht beugen. Hände über den Knien abstützen. Oberkörper leicht nach vorn.'],
    ['Wandstellung','Mit Po und Rücken an die Wand lehnen. Füße eine Fußlänge nach vorn. Arme hängen lassen.']]
    .map(p=>'<div><dt>'+p[0]+'</dt><dd>'+p[1]+'</dd></div>').join('');
  const t = today(); if(!t) return emptyHero('copd-verdict', 'copd-lede');
  const inv = t.inversion || {}, F = [], add = (...f) => F.push(f), index = 'Index '+t.aqi_max;
  if(t.aqi_max > 60) add(2,'Luftqualität insgesamt',index,'Heute draußen weniger anstrengen. Spaziergänge kurz halten.');
  else if(t.aqi_max > 40) add(1,'Luftqualität insgesamt',index,'Längere Wege draußen in kleinen Portionen.'+cleanest(t));
  else add(0,'Luftqualität insgesamt',index,'Die Luft ist heute meist sauber.');
  if(t.pm25 > 25) add(2,'Feinstaub PM2,5',pmVal(t),PM_HIGH);
  else if(t.pm25 > 15) add(1,'Feinstaub PM2,5',pmVal(t),PM_TIP);
  else if(t.pm10 > 45) add(1,'Feinstaub PM10',fmt(t.pm10,1)+' µg/m³',PM_TIP);
  else if(t.pm25 == null) add(null,'Feinstaub','keine Angabe',NO_VAL);
  else add(0,'Feinstaub',pmVal(t)+' PM2,5','Unter dem WHO-Richtwert.');
  if(t.no2 > 25) add(1,'Stickstoffdioxid',fmt(t.no2,1)+' µg/m³','Kommt vor allem von Autos. Wege abseits großer Straßen wählen.');
  if(ozone(t)) add(...ozone(t));
  if(stuck()) add(1,'Kaum Luftaustausch','jetzt',stuckTip());
  if(typeof inv.t2m === 'number'){
    if(inv.t2m < -5) add(2,'Eisige Luft',fmt(inv.t2m,1)+' °C früh','Eisige Luft ist für viele anstrengend. Schal locker vor Mund und Nase. Durch die Nase atmen, langsam gehen.');
    else if(inv.t2m < 2) add(1,'Kalte Luft',fmt(inv.t2m,1)+' °C früh','Bei kalter Luft hilft vielen ein Schal vor Mund und Nase. Langsam starten.');
  }
  showCheck('copd', F, [
    [wild() ? 'Gute Luft' : 'Ruhiger Tag','Die Luft macht es heute leicht.' + (wild() ? outdoors(wild()) : ' Ein guter Tag für Bewegung, gern auch etwas länger.')],
    ['Achtsam','Heute draußen etwas ruhiger machen. Bewegung bleibt wichtig, nur in kleineren Portionen.'],
    ['Vorsicht','Heute ist die Luft für empfindliche Atemwege belastet. Bewegung lieber drinnen oder kurz und langsam. Notfallspray griffbereit halten.']],
    n => n + ' Faktor' + (n>1?'en':'') + ' zu beachten');
}

function renderAsthma(){
  checkDate('as', 'Mit Asthma'); renderHint('asthma');
  $('as-pollen').innerHTML = goRow('go', 'allergie', 'Pollen-Check', profile.allergy === false ? 'Pollen zählen hier nicht: „Allergie“ ist ausgeschaltet' : myAllergens.length ? 'Hier zählen nur deine gewählten Arten' : 'Wähle deine Arten, dann zählen nur diese');
  const t = today(); if(!t) return emptyHero('as-verdict', 'as-lede');
  const inv = t.inversion || {}, F = [], add = (...f) => F.push(f), index = 'Index '+t.aqi_max;
  if(t.aqi_max > 60) add(2,'Luftqualität insgesamt',index,'Heute draußen weniger anstrengen. Notfallspray griffbereit halten.');
  else if(t.aqi_max > 40) add(1,'Luftqualität insgesamt',index,'Längere Wege draußen in kleinen Portionen.'+cleanest(t));
  else add(0,'Luftqualität insgesamt',index,'Die Luft ist heute meist sauber.');
  if(ozone(t)) add(...ozone(t));
  if(t.pm25 > 25) add(2,'Feinstaub PM2,5',pmVal(t),PM_HIGH);
  else if(t.pm25 > 15) add(1,'Feinstaub PM2,5',pmVal(t),PM_TIP);
  else if(t.pm25 == null) add(null,'Feinstaub PM2,5','keine Angabe',NO_VAL);
  else add(0,'Feinstaub PM2,5',pmVal(t),'Unter dem WHO-Richtwert.');
  if(t.no2 > 25) add(1,'Stickstoffdioxid',fmt(t.no2,1)+' µg/m³','Kommt vor allem von Autos. Wege abseits großer Straßen wählen.');
  // Pollen zählen, solange „Allergie“ nicht ausdrücklich ausgeschaltet ist
  const keys = myAllergens.length ? myModel() : Object.keys(POLLEN_NAMES), m = monthNow(), off = profile.allergy === false, flies = myAllergens.some(k=>phase(SEASON_BY[k], m));
  if(off){}
  else if(!keys.length) add(flies ? null : 0,'Pollen','laut Kalender',flies ? 'Für deine Arten gibt es keine Tageswerte. Laut Kalender fliegen sie jetzt.' : 'Deine Arten blühen in diesem Monat meist nicht.');
  else if(t.pollen == null) add(null,'Pollen','keine Angabe','Für heute gibt es keine Pollenwerte.');
  else {
    const pw = keys.map(k=>({k, i:pollenLevel(k, t.pollen[k]||0).i})).sort((a,b)=>b.i-a.i)[0];
    if(pw.i>=3) add(2,'Pollen: '+POLLEN_NAMES[pw.k],'hoch','Bei Asthma mit Allergie ein starker Auslöser. Nur kurz hinaus. Danach Gesicht und Haare waschen.');
    else if(pw.i===2) add(1,'Pollen: '+POLLEN_NAMES[pw.k],'mäßig','Bei Asthma mit Allergie spürbar. Lüften, wenn wenig Pollen fliegen (siehe Allergie-Check).');
    else add(0,'Pollen', pw.i ? 'gering' : 'keine','Laut Vorhersage fliegen heute kaum Pollen'+(myAllergens.length?' deiner Arten':'')+'.');
  }
  const cal = off ? [] : myAllergens.map(k=>SEASON_BY[k]).filter(P=>!P.k && P.pot>=2 && P.pk.includes(m));
  if(cal.length) add(1,'Laut Kalender: '+cal.map(P=>P.n).join(', '),peakName(...cal),'Für diese Arten gibt es keine Tageswerte. Achte jetzt besonders auf Beschwerden.');
  if(typeof inv.t2m === 'number'){
    if(inv.t2m < -5) add(2,'Eisige Luft',fmt(inv.t2m,1)+' °C früh','Kalte, trockene Luft kann die Atemwege eng machen. Schal vor Mund und Nase. Ruhig aufwärmen, langsam gehen.');
    else if(inv.t2m < 2) add(1,'Kalte Luft',fmt(inv.t2m,1)+' °C früh','Vor Bewegung draußen gut aufwärmen. Durch die Nase atmen.');
  }
  if(stuck()) add(1,'Kaum Luftaustausch','jetzt',stuckTip());
  showCheck('as', F, [
    [wild() ? 'Gute Luft' : 'Ruhiger Tag','Die Luft macht es heute leicht.' + outdoors(wild()) + ' Das Notfallspray trotzdem mitnehmen.'],
    ['Achtsam','Heute gibt es ein paar Auslöser. Bewegung bleibt wichtig: lieber kürzer und gut aufgewärmt.'],
    ['Vorsicht','Heute gibt es starke Auslöser. Draußen nur kurz anstrengen. Notfallspray griffbereit, auf Warnzeichen achten.']],
    n => n + ' Auslöser zu beachten');
}

/* ---------- Tipp der Woche, Partner-Box, Teilen ---------- */
/** Tipp der Woche: am Montag vom Server für jeden Ort erstellt. Fehlt er, rechnet die App selbst – einmal pro Woche und Ort, danach bleibt er gleich. */
function weekTip(){
  const p = curPlace(), wk = weekNow(); if(p.tip && p.tip.week === wk) return p.tip;
  const key = 'aw-wtip2:' + wk + ':' + placeId; let w = null;
  try { w = JSON.parse(LS.get(key) || 'null'); } catch(e){}
  if(!w || !w.title){ w = weeklyTip(nextDays(), p.name, wk, todayKey()); if(today()) LS.set(key, JSON.stringify(w)); }
  return w;
}
function renderContent(){
  const own = manualTipActive(STATE.tip, todayKey()), w = own ? STATE.tip : weekTip(), p = STATE.partner || {};
  $('tip-eyebrow').textContent = 'Tipp der Woche · ' + weekLabel(weekNow()) + (own ? '' : ' · ' + curPlace().name);
  $('tip-title').textContent = w.title || ''; $('tip-text').textContent = w.text || '';
  $('partner').hidden = !p.name && !p.headline;
  $('p-name').textContent = p.name ? 'Partner-Angebot · ' + firstWord(p.name) : 'Partner-Angebot';
  $('p-head').textContent = p.headline || '';
  $('p-logo').hidden = !/mayoka/i.test(p.name || '');
  $('p-text').textContent = p.text || '';
  $('p-codebox').hidden = !p.code; $('p-code').textContent = p.code || '';
  $('p-note').textContent = p.note || ''; $('p-contact').replaceChildren(...[p.contact && p.contact + ' ', wayLink(p)].filter(Boolean));
  const link = outLink, ctas = [];
  if(https(p.booking)) ctas.push(link(p.booking, 'btn', 'Termin buchen'));
  if(https(p.url)) ctas.push(link(p.url, ctas.length ? 'btn ghost' : 'btn', p.name ? 'Zur Website von ' + firstWord(p.name) : 'Zur Website'));
  if(p.phone){ const w = el('span','phone'), n = link('tel:' + p.phone.replace(/[^+\d]/g, ''), 'num', p.phone); n.removeAttribute('target'); w.append(n, el('button','btn small ghost','Nummer kopieren', e => copyText(p.phone, e.currentTarget, n))); ctas.push(w); }
  $('p-ctas').replaceChildren(...ctas); $('p-ctas').hidden = !ctas.length;
}
$('p-copy').addEventListener('click', e => copyText($('p-code').textContent, e.currentTarget, $('p-code')));

/** Weiterempfehlen: Teilen-Menü des Handys, sonst Link kopieren. */
function share(btn){
  const o = { title: 'Atemwetter', text: 'Luft, Pollen und Wetter für deinen Ort, dazu geführte Atemübungen. Kostenlos und ohne Anmeldung.', url: https(STATE.appLink) ? STATE.appLink : SITE_URL };
  if(native && native.share(o)) return;
  if(navigator.share) navigator.share(o).catch(()=>{});                       // abgebrochen: nichts tun
  else copyText(o.url, btn, null, 'Link kopiert – danke fürs Weitersagen');
}
function copyText(text, btn, sel, done){
  const old = btn.dataset.old || (btn.dataset.old = btn.textContent), say = t => { btn.textContent = t; setTimeout(()=>btn.textContent = old, 2200); };
  const fallback = () => { if(!sel){ btn.textContent = text; return; } const r = document.createRange(), s = getSelection(); r.selectNodeContents(sel); s.removeAllRanges(); s.addRange(r); say('Markiert'); };
  try { navigator.clipboard.writeText(text).then(()=>say(done || 'Kopiert'), fallback); } catch(e){ fallback(); }
}

/* ---------- Dezente Partner-Hinweise ---------- */
function goPartner(){ go('heute'); $('partner').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block:'start' }); }
const outLink = (url, cls, text) => { const a = el('a', cls, text); a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a; };
/** Weg zur Adresse des Partners: öffnet die Karten-App des Handys, erst beim Antippen. Ohne Postleitzahl ist es keine Adresse. */
const wayLink = p => /\b\d{4,5} \S/.test(p.contact || '') ? outLink('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(p.contact), 'linkish way', 'Weg anzeigen') : null;
/** Entfernung nach Dornbirn in Luftlinie (km) */
const toDornbirn = () => { const c = curPlace(), d = PLACES.find(q => q.id === 'dornbirn'); return d ? distKm(c.lat, c.lon, d.lat, d.lon) : Infinity; };
// Themen, Texte und Aufbau: src/promo.js, eigener Programmteil. Er lädt erst, wenn die Ansicht steht, und fehlt er (kein Netz), fehlt nur der Hinweis.
let promo = null, promoJob = null;
const loadPromo = () => promoJob = promoJob || import('./promo.js').then(m => promo = m.initPromo({ $, el, esc, fold, LS, busy, care: () => careOn().length > 0, day: todayKey, km: toDornbirn, load: siteInfo, outLink, partner: () => STATE.partner || {}, wayLink,
  minute: () => { const [h, m] = new Date().toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' }).split(':'); return h * 60 + +m; } }), e => { promoJob = null; throw e; });
const renderHint = where => { loadPromo().then(x => { x.foot(); return x.hint(where); }).catch(() => {}); };

/** Bild zum Teilen (src/picture.js) nach dem Eisbad oder einer Übung. Es entsteht erst, wenn jemand auf den Knopf tippt. */
function picture(box, o){
  const b = el('button', 'btn ghost small', 'Bild zum Teilen machen', async () => {
    b.disabled = true;
    try { const [m, x] = await Promise.all([import('./picture.js'), import('./promo.js')]); await m.openPicture(box, { ...o, place: curPlace().name, handle: x.handle(STATE.partner), url: https(STATE.appLink) ? STATE.appLink : SITE_URL, native }); }
    catch(e){ console.warn('Bild nicht möglich', e); b.disabled = false; b.textContent = 'Das Bild hat nicht geklappt. Nochmals versuchen'; }
  });
  box.replaceChildren(b); box.hidden = false;
}
/** Video zu einer Übung, eingetragen in der Verwaltung: Zeile mit Link nach außen, sonst leer. */
function video(id){
  const u = ((STATE.partner || {}).videos || {})[id]; if(!https(u)) return '';
  const on = ['Instagram', 'YouTube', 'Facebook'].find(n => new URL(u).hostname.replace('youtu.be', 'youtube').includes(n.toLowerCase()));
  return '<a class="go-row" target="_blank" rel="noopener" href="' + esc(u) + '"><span><b>Die Übung im Video</b><small>Von MAYOKA' + (on ? ', öffnet ' + on : '') + '</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></a>';
}

/* ---------- Ansichten ---------- */
// Gezeichnet wird nur, was gerade zu sehen ist. Die anderen Ansichten folgen beim Umschalten (spart Rechenzeit und Akku).
const VIEWS = {
  heute: () => { renderDailyTip(); renderToday(); renderContent(); },
  wetter: () => renderHint('wetter'),
  allergie: () => renderAllergy(), copd: () => renderCopd(), asthma: () => renderAsthma(),
  atmen: () => renderEx(), eis: () => renderIce() };
const TITLES = { heute:'Luft, Pollen und Wetter heute', wetter:'Wetter und Regenradar', allergie:'Pollen-Check bei Allergie', atmen:'Geführte Atemübungen', copd:'Tageshinweise bei COPD', asthma:'Tageshinweise bei Asthma', eis:'Eisbaden und Kaltwasserschwimmen' };
const WX = initWeather({ place: curPlace, go: v => go(v), onAir: () => { onAir(); if(view === 'heute') drawStand(); } });
let view = '';
// Amtliche Wetterwarnungen: eigener Programmteil, lädt gleich nach dem Start und in jeder Ansicht, denn sie gehen alle an
let warn = null;
const warnPlace = () => { const p = curPlace(); return p.nearId && PLACES.find(q => q.id === p.nearId) || p; };      // der genaue Standort bleibt am Gerät: Es gilt der nächste Ort
const warnJob = import('./warn-ui.js').then(m => { warn = m.initWarn({ place: warnPlace, view: () => view, esc, changed: () => renderAll() }); }).catch(e => console.warn('Warnungen nicht ladbar', e));
const warned = force => warnJob.then(() => warn && warn.load(force));
const stale = new Set(Object.keys(VIEWS));
const paint = () => { if(stale.delete(view)) VIEWS[view](); };
// Stromsparen: Wetter und Wind lädt nur, wer sie gerade sieht. In den anderen Ansichten merkt sich die App das und holt es beim Wechsel nach.
const LIVE = ['heute', 'wetter', 'copd', 'asthma', 'eis'];
let due = false;
function weather(retry){ due = !LIVE.includes(view); if(!due) return WX.update(retry); }
function show(v){
  if(!Object.keys(VIEWS).includes(v)) v = 'heute';
  if(v === view) return;
  if(breath) breath.stop(); if(ice) ice.stop();
  view = v; document.title = 'Atemwetter – ' + TITLES[v];
  Object.keys(VIEWS).forEach(k => { $('v-'+k).hidden = k !== v; });
  document.querySelectorAll('nav.tabs button').forEach(b => { if(b.dataset.view === v) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); });
  if(due) weather();
  if(warn) warn.draw(); paint(); WX.setOpen(v === 'wetter'); play($('v-' + v));
}
/** Wechselt die Ansicht und beginnt oben. */
function go(v){ const again = v === view && !calm(); if(location.hash.slice(1) !== v) location.hash = v; show(v); window.scrollTo({ top: 0, behavior: again ? 'smooth' : 'auto' }); }
document.querySelectorAll('nav.tabs button').forEach(b => b.addEventListener('click', () => go(b.dataset.view)));
// Bleibt beim Scrollen stehen, solange alle Ansichten in einer Zeile Platz haben (styles.css)
if('ResizeObserver' in window) new ResizeObserver(e => { const n = e[0].target; n.classList.toggle('stick', n.offsetHeight < 80); }).observe(document.querySelector('nav.tabs'));
window.addEventListener('hashchange', ()=>show(location.hash.slice(1)));

/* ---------- Atemübungen ---------- */
// Eigener Programmteil (src/breath-ui.js), wird erst geladen, wenn jemand „Atmen“ öffnet
let breath = null, breathJob = null;
const busy = () => [breath, ice].find(x => x && x.running());              // läuft gerade eine Übung oder ein Bad?
const loadBreath = () => breathJob = breathJob || import('./breath-ui.js').then(m => breath = m.initBreath({ go, goRow, calm, picture, video, profile: () => profile, hint: () => renderHint('atmen') }), e => { breathJob = null; throw e; });
function renderEx(){ loadBreath().then(b => { $('ex-fail').hidden = true; b.render(); }, () => { $('ex-fail').hidden = false; stale.add('atmen'); }); }
/** Öffnet „Atmen“ mit einer bestimmten Übung. */
function exercise(id){ loadBreath().then(b => b.pick(id), () => {}); stale.add('atmen'); go('atmen'); }
$('ex-fail').addEventListener('click', renderEx);
/* ---------- Eisbad ---------- */
// Eigener Programmteil (src/ice-ui.js), wird erst geladen, wenn jemand „Eisbad“ öffnet
let ice = null, iceJob = null;
const loadIce = () => iceJob = iceJob || import('./ice-ui.js').then(m => ice = m.initIce({ calm, picture, esc, fold, goRow, hint: () => renderHint('eis'), hours: () => WX.hours(), markCare, murky: () => murky(today()), place: curPlace, pollen: pollenNow, profile: () => profile, today: todayKey, water: waterTemps }), e => { iceJob = null; throw e; });
function renderIce(){ loadIce().then(i => i.render(), () => { stale.add('eis'); const m = $('v-eis'); m.replaceChildren(el('h1', 'h-small', 'Eisbaden'), el('button', 'btn ghost small', 'Eisbad nicht geladen. Nochmals versuchen', renderIce)); }); }

document.addEventListener('click', e => { const b = e.target.closest('.go-row'); if(b && b.tagName === 'BUTTON') b.dataset.ex ? exercise(b.dataset.ex) : go(b.dataset.go); });

/* ---------- Persönlicher Tagestipp und Morgen-Mitteilung ---------- */
const tipPrefs = () => ({ profile, allergens: myAllergens.slice() });
let dtipSet = loadSettings();
const notifier = createNotifier({ push, pushKey: () => STATE.pushKey || '', place: curPlace, serverPlaceId: () => curPlace().nearId || curPlace().id, days: nextDays, prefs: tipPrefs });
let noteTimer = null;
const refreshNotes = () => { if(!dtipSet.on) return; clearTimeout(noteTimer); noteTimer = setTimeout(() => { if(today()) notifier.refresh(dtipSet); }, 1200); };
// Der Hinweis „kaum Luftaustausch“ stammt aus der Vorhersage vom Morgen: Er entfällt, sobald der gemessene Wind etwas anderes zeigt, und ab Mittag
const currentTip = () => { const t = today(), i = t && t.inversion; return dailyTip(t && { ...t, rough: WX.hours(true) ? wild() : undefined, inversion: i && i.level === 'stark' && (hourNow() >= 12 || !stuck()) ? { ...i, level: 'leicht' } : i }, tipPrefs(), curPlace().name, hourNow()); };
function renderDailyTip(){
  if(!today()){ $('hint-dtip').hidden = true; return; }
  const t = currentTip();
  $('dtip').className = 'dtip' + (t.level > 1 ? ' l' + t.level : '');
  $('dtip-eyebrow').textContent = 'Dein Tagestipp · ' + curPlace().name;
  $('dtip-title').textContent = t.title; $('dtip-text').textContent = t.text;
  $('dtip-ex').textContent = 'Übung für heute: ' + t.ex.name; $('dtip-ex').dataset.ex = t.ex.id;
  const own = careOn(), kinds = myAllergens.map(k => SEASON_BY[k].n);
  $('dtip-for').textContent = own.length ? 'Abgestimmt auf: ' + own.map(k => CARE[k] + (k === 'allergy' && kinds.length ? ' (' + (kinds.length > 3 ? kinds.length + ' Arten' : kinds.join(', ')) + ')' : '')).join(', ') : '';
  $('dtip-ask').hidden = !!own.length || !!profile.none;
  $('dtip-on').checked = dtipSet.on; $('dtip-hour').value = String(dtipSet.hour);
  renderDtipPartner(t);
}
// Dezenter MAYOKA-Hinweis beim Tagestipp: nur in der App, nur an passenden Tagen, nur in der Nähe von Dornbirn,
// höchstens alle 3 Tage, als Partner-Angebot gekennzeichnet und für den Tag ausblendbar.
function renderDtipPartner(t){
  const box = $('hint-dtip'), p = STATE.partner || {}, day = todayKey(), near = toDornbirn() <= 45;
  const last = LS.get('aw-dtip-p-last'), recent = last && last !== day && (new Date(day) - new Date(last)) / 864e5 < 3;
  const line = partnerLine(t);
  if(!line || !near || recent || !/mayoka/i.test(p.name || '') || p.showHints === false || LS.get('aw-hint') === day){ box.hidden = true; return; }
  LS.set('aw-dtip-p-last', day);
  loadPromo().then(x => { x.tip(line); $('hint-heute').hidden = true; }, () => {});
}
function dtipHelp(){
  const pf = notePlatform(), h = $('dtip-on-help'), link = (page, text) => { const a = el('a', '', text); a.href = page; return a; };
  if(pf === 'native-old') h.replaceChildren('Für Mitteilungen braucht es ein kurzes App-Update (deine Einstellungen bleiben erhalten): ', link('https://github.com/wolfgangtiefenthaler78-sys/atemwetter/releases/latest/download/atemwetter.apk', 'Jetzt aktualisieren'), '. Die heruntergeladene Datei antippen und „Aktualisieren“ wählen. Bis dahin erscheint der Tipp beim ersten Öffnen am Morgen.');
  else if(pf === 'ios-browser') h.replaceChildren('Am iPhone kommen Mitteilungen, wenn Atemwetter auf dem Home-Bildschirm liegt: ', link(SITE_URL + 'iphone.html', 'So geht’s'), '. Bis dahin erscheint der Tipp beim ersten Öffnen am Morgen.');
  else h.textContent = pf === 'none' ? 'Dieser Browser kann keine Mitteilungen anzeigen. Der Tipp erscheint dann beim ersten Öffnen am Morgen.'
    : 'Der Tagestipp erscheint am Morgen auf deinem Handy oder PC, auch wenn Atemwetter geschlossen ist. Jederzeit wieder abschaltbar.';
}
function dtipSettings(open){ $('dtip-set').hidden = !open; $('dtip-set-btn').setAttribute('aria-expanded', String(open)); if(open) dtipHelp(); }
$('dtip-set-btn').addEventListener('click', () => dtipSettings($('dtip-set').hidden));
$('dtip-ask').addEventListener('click', () => { dtipSettings(true); $('dtip-prof').querySelector('button').focus(); });
$('dtip-to-al').addEventListener('click', () => go('allergie'));
$('dtip-ex').addEventListener('click', () => exercise($('dtip-ex').dataset.ex));
$('dtip-on').addEventListener('change', async () => {
  const st = $('dtip-status'), on = $('dtip-on').checked, hour = Number($('dtip-hour').value);
  st.className = 'status'; st.textContent = 'Einen Moment …'; $('dtip-on').disabled = true;
  try {
    if(on){ dtipSet = { on: true, hour }; st.textContent = await notifier.enable(dtipSet); }
    else { await notifier.disable(); dtipSet = { on: false, hour }; st.textContent = 'Ausgeschaltet. Es kommen keine Mitteilungen mehr.'; }
  } catch(e){
    $('dtip-on').checked = false; dtipSet.on = false;
    st.className = 'status err'; st.textContent = (e && e.message) || 'Das hat nicht geklappt. Bitte nochmals versuchen.';
  } finally { saveSettings(dtipSet); $('dtip-on').disabled = false; }
});
$('dtip-hour').addEventListener('change', () => { dtipSet.hour = Number($('dtip-hour').value); saveSettings(dtipSet); if(dtipSet.on){ $('dtip-status').className = 'status'; $('dtip-status').textContent = 'Neue Uhrzeit: ' + dtipSet.hour + ':00 Uhr.'; refreshNotes(); } });
notifier.onTap(() => go('heute'));
// Einblendung am Morgen, wo keine echte Mitteilung möglich ist (oder nicht erlaubt wurde)
function maybePopup(){
  if(!dtipSet.on || notifier.systemReady() || !today()) return;
  if(LS.get('aw-dtip-seen') === todayKey() || hourNow() < dtipSet.hour) return;
  const t = currentTip();
  $('dtip-pop-title').textContent = t.title; $('dtip-pop-text').textContent = t.text; $('dtip-pop').hidden = false;
  LS.set('aw-dtip-seen', todayKey());
}
$('dtip-pop-ok').addEventListener('click', () => { $('dtip-pop').hidden = true; });
$('dtip-pop-off').addEventListener('click', async () => { $('dtip-pop').hidden = true; dtipSet.on = false; saveSettings(dtipSet); try { await notifier.disable(); } catch(e){} renderDailyTip(); });

/* ---------- Ort wählen ---------- */
function renderAll(){
  shownDay = todayKey(); shownHour = hourNow(); Object.keys(VIEWS).forEach(v => stale.add(v));
  renderHead(); paint(); if(!$('picker').hidden) renderPlaces(); weather(); refreshNotes();
}
let turn = 0;   // zählt Ortswechsel: Antworten zu einer früheren Auswahl werden verworfen
/** Wechselt den Ort. Fehlen seine Werte, werden sie zuerst geladen; klappt das nicht, bleibt der bisherige Ort. */
async function setPlace(id, auto){
  const p = PLACES.find(x => x.id === id), my = ++turn, st = $('place-status'); if(!p) return false;
  if(!todayOf(p)){
    st.className = 'status'; st.textContent = 'Werte für ' + p.name + ' werden geladen …';
    try { await loadPlace(p); } catch(e){
      if(my === turn){ st.className = 'status err'; st.textContent = (navigator.onLine === false ? 'Du bist gerade nicht im Internet.' : 'Für ' + p.name + ' gibt es gerade keine Werte.') + ' Es bleibt bei ' + curPlace().name + '.'; }
      return false;
    }
    if(my !== turn) return false;
  }
  st.textContent = ''; placeId = id; loading = false;
  if(!auto){ LS.set('aw-place', id); autoInfo = ''; }
  renderAll(); fill(); warned();                           // gemerkte Werte sofort zeigen, wenn nötig im Hintergrund auffrischen
  return true;
}
// Suche ohne Rücksicht auf Punkte, Bindestriche und Umlaute: „st gallen“, „goetzis“ und „gotzis“ finden den Ort
const plain = s => s.toLowerCase().replace(/ß/g,'ss').normalize('NFD').replace(/[^a-z0-9]/g,''), spell = s => plain(s.toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue'));
const PIN = $('place-btn').querySelector('.pin').outerHTML;   // dieselbe Nadel wie oben
let openTrips = new Set();                                   // von Hand geöffnete Zeilen „Wandern und Biken“
function renderPlaces(){
  const q = plain($('place-search').value), groups = {}, trip = p => p.kind === 'ausflug' || p.kind === 'berg';
  const chips = l => '<div class="chips">'+l.map(p => '<button class="chip" type="button" data-id="'+esc(p.id)+'" aria-pressed="'+(p.id===placeId)+'">'+(p.id===placeId ? PIN : '')+esc(p.name)+'</button>').join('')+'</div>';
  // Ausflugsorte sind zugeklappt, damit die Liste kurz bleibt; bei der Suche und beim gewählten Ort stehen sie offen da
  const trips = (l, g) => { const id = 'pl-'+plain(g); return l.length ? fold(id, 'Wandern und Biken', l.length === 1 ? '1 Ort' : l.length+' Orte: '+esc(l.slice(0, 3).map(p => p.name.replace(/ \(.*/, '')).join(', '))+(l.length > 3 ? ' …' : ''), chips(l), !!q || openTrips.has(id) || l.some(p => p.id === placeId)) : ''; };
  PLACES.filter(p => !q || [p.name, p.region || '', trip(p) ? 'Wandern und Biken' : ''].some(s => plain(s).includes(q) || spell(s).includes(q))).forEach(p => { const r = p.region || 'Orte'; (groups[r] = groups[r] || []).push(p); });
  // Bei der Suche steht der beste Treffer ganz oben: zuerst der gleiche Name, dann der gleiche Anfang. Sonst käme „Karren (Dornbirn)“ vor Dornbirn.
  const rank = p => Math.min(...[p.name, p.name.replace(/ \(.*/, '')].flatMap(s => [plain(s), spell(s)]).map(s => s === q ? 0 : s.startsWith(q) ? 1 : 2)), best = l => l.length ? rank(l[0]) : 9;
  if(q) for(const g in groups) groups[g].sort((a, b) => rank(a) - rank(b));
  $('place-list').innerHTML = Object.keys(groups).sort((a, b) => q ? best(groups[a]) - best(groups[b]) : 0).map(g => { const l = groups[g].filter(p => !trip(p)), t = groups[g].filter(trip), a = trips(t, g), b = l.length ? chips(l) : ''; return '<div class="place-group"><div class="eyebrow">'+esc(g)+'</div>'+(q && best(l) <= best(t) ? b + a : a + b)+'</div>'; }).join('') || '<p class="muted">Kein Ort gefunden. Versuche einen größeren Ort in der Nähe.</p>';
}
$('place-list').addEventListener('click', async e => { const b = e.target.closest('.chip'), s = e.target.closest('summary'); if(s) openTrips[s.parentNode.open ? 'delete' : 'add'](s.parentNode.id); if(!b) return;
  const id = b.dataset.id, was = held; held = id !== 'gps';                 // die Automatik bleibt an, siehe follow()
  if(id === placeId || await setPlace(id, !held)){ if(!held) autoInfo = 'automatisch'; drawStand(); closePicker(); } else held = was; });
$('place-search').addEventListener('input', renderPlaces);
/** Die Liste ist lang: gleich beim Öffnen dorthin rollen, wo der gewählte Ort steht */
function showChosen(){ const l = $('place-list'), on = l.querySelector('[aria-pressed="true"]'); if(on) l.scrollTop = on.offsetTop - l.offsetTop - (l.clientHeight - on.offsetHeight) / 2; }
// Am Handy nicht gleich die Tastatur öffnen: Sie würde die Standort-Suche und die Liste verdecken
function openPicker(){ $('picker').hidden = false; $('place-btn').setAttribute('aria-expanded','true'); $('place-search').value = ''; $('place-status').textContent = ''; openTrips.clear(); renderPlaces(); showChosen(); (matchMedia('(pointer: fine)').matches ? $('place-search') : $('picker')).focus({ preventScroll: true }); }
function closePicker(){ if($('picker').hidden) return; const inside = $('picker').contains(document.activeElement); $('picker').hidden = true; $('place-btn').setAttribute('aria-expanded','false'); if(inside) $('place-btn').focus({ preventScroll: true }); }
$('place-btn').addEventListener('click', () => $('picker').hidden ? openPicker() : closePicker());
$('picker-close').addEventListener('click', closePicker);
document.addEventListener('keydown', e => { if(e.key !== 'Escape') return; if(!$('dtip-pop').hidden) $('dtip-pop').hidden = true; else closePicker(); });

/* ---------- Genauer Standort (nur nach Zustimmung, bleibt auf dem Gerät) ---------- */
const IOS = native ? native.ios : /iPhone|iPad|iPod/.test(navigator.userAgent);
/** Hilfe zum Standort in das Feld schreiben. Der Text hat einen festen Platz: Was danach angehängt wird, bleibt dahinter, und eine neuere Meldung wird nicht überschrieben. */
function geoHelp(st, code){
  const t = new Text(''); st.className = 'status err'; st.replaceChildren(t);
  import('./geo-help.js').then(m => { t.data = m.geoHelp(code, native, IOS); }, () => { t.data = 'Der Standort ist gerade nicht verfügbar.'; });
}
/** Nächster Ort der Liste. Ein Berg zählt nur, wenn man wirklich dort ist: Sonst bekäme jemand in Dornbirn die Seehöhe vom Karren. */
function nearest(lat, lon){ let p = null, km = 1e9; PLACES.forEach(q => { if(q.id === 'gps') return; const d = distKm(lat, lon, q.lat, q.lon); if(d < km && !(q.kind === 'berg' && d > 0.6)){ km = d; p = q; } }); return { p, km }; }
/** Werte für den genauen Punkt als eigener „Ort“ ganz vorn. Pollen, Seehöhe und Wochentipp kommen vom nächsten Ort der Liste. */
function putGps(g){
  const near = PLACES.find(q => q.id === g.near) || nearest(g.lat, g.lon).p, km = distKm(g.lat, g.lon, near.lat, near.lon), i = PLACES.findIndex(q => q.id === 'gps'); if(i >= 0) PLACES.splice(i, 1);
  PLACES.unshift({ id: 'gps', region: 'Dein Standort', name: km < 25 ? 'Bei ' + near.name : 'Mein Standort', lat: g.lat, lon: g.lon, elev: near.elev, nearId: near.id, farId: km < 40 ? near.id : null, farName: near.name,
    days: withPollen(g.days, km < 40 ? near.days : null), updated: g.updated, tip: km < 25 ? near.tip : null });
  placeId = 'gps'; autoInfo = 'automatisch';
}
async function showPosition(lat, lon, id){                 // id: nächster Ort, wenn er schon bekannt ist (lat und lon sind dann gerundet)
  const my = ++turn, st = $('auto-status'), near = PLACES.find(q => q.id === id) || nearest(lat, lon).p, km = distKm(lat, lon, near.lat, near.lon), dist = Math.max(1, Math.round(km));
  st.className = 'status'; st.textContent = 'Live-Daten für deinen Standort werden geladen …';
  const around = loadPlace(near).catch(() => {});
  try {
    const g = await loadGps(lat, lon, near.id); await around;
    if(my !== turn) return;
    putGps(g); renderAll(); warned();
    st.textContent = 'Live-Daten für deinen genauen Standort' + (km < 40 ? ' (bei ' + near.name + ')' : '') + '.';
  } catch(e){
    console.warn('Standortwerte nicht erreichbar', e); await around;
    if(my !== turn) return;
    if(todayOf(near) && await setPlace(near.id, true)){ autoInfo = 'automatisch'; renderAll(); st.textContent = 'Standort erkannt. Angezeigt wird der nächste Ort: ' + near.name + ' (etwa ' + dist + ' km). Live-Daten für den genauen Punkt sind gerade nicht erreichbar.'; }
    else { st.className = 'status err'; st.textContent = 'Standort erkannt. Die Werte dafür sind gerade nicht erreichbar.'; retryLink(st); }
  }
}
function retryLink(st){ const b = el('button', 'linkish', 'Nochmals versuchen', () => locate(true)); b.style.marginLeft = '6px'; st.append(' ', b); }
/** Der Ort geht mit (Häkchen in der Ortswahl): Beim Öffnen, bei jeder Rückkehr in die App, beim Herunterziehen und je Viertelstunde sieht die App nach, wo man ist.
    Höchstens alle 10 Minuten, nur über WLAN und Mobilfunk. Neue Werte lädt sie erst, wenn man wirklich woanders ist.
    Ein selbst gewählter Ort gilt weiter, bis die App länger als eine halbe Stunde weg war oder neu startet. */
const autoOn = () => LS.get('aw-auto') === '1';
let locating = false, looked = 0, away = 0, held = false, lost = false;      // held: Ort von Hand gewählt, lost: Standort zuletzt nicht gefunden
function follow(pull){ if(autoOn() && !held && !locating && !busy() && Date.now() - looked > (pull ? 1 : 10) * 6e4) return locate(false, pull); }
/** Einmal fragen, ob der Ort immer mitgehen soll: Sonst steht morgen wieder der alte da. */
function askAuto(st){
  const answer = yes => { LS.set('aw-auto-asked', '1'); if(yes){ LS.set('aw-auto', '1'); $('auto-loc').checked = true; } st.textContent = ''; closePicker(); }, row = el('span', 'cta-row');
  row.append(el('button', 'btn small', 'Ja, immer', () => answer(true)), el('button', 'btn ghost small', 'Nein, nur jetzt', () => answer(false)));
  st.append(el('b', 'ask', 'Soll der Ort immer automatisch mitgehen?'), row);
}
const locate = (manual, pull) => new Promise(end => {
  const st = $('auto-status'), asked = turn, first = !looked; looked = Date.now(); st.className = 'status'; st.textContent = 'Standort wird ermittelt …';
  $('locate-now').disabled = locating = true;
  const getPos = native ? native.getPosition : (ok, fail, o) => navigator.geolocation.getCurrentPosition(ok, fail, o);
  const done = async pos => {
    $('locate-now').disabled = locating = lost = false;
    if(asked !== turn){ st.textContent = ''; return end(); }     // inzwischen selbst einen Ort gewählt
    const c = pos.coords, p = curPlace();
    if(!manual && p.id === 'gps' && today() && distKm(c.latitude, c.longitude, p.lat, p.lon) < Math.max(1.5, (c.accuracy || 0) / 1000)){ st.textContent = 'Dein Standort ist aktuell.'; drawStand(); await fill(false, pull); return end(); }   // noch am selben Ort
    if(manual) held = false;
    await showPosition(c.latitude, c.longitude); end();
    if(manual && !autoOn() && !LS.get('aw-auto-asked') && !st.classList.contains('err')) askAuto(st);
    else if(manual) setTimeout(() => { if(!st.classList.contains('err')) closePicker(); }, 1600);
  };
  const failed = err => {
    $('locate-now').disabled = locating = false; lost = true;
    const code = err && err.code || 2;
    geoHelp(st, code);
    if(code !== 1) retryLink(st);
    if(err && err.detail){ const d = el('small', 'muted', 'Technischer Hinweis: ' + err.detail); d.style.display = 'block'; st.append(d); }
    drawStand(); (manual ? Promise.resolve() : fill(false, pull)).then(end, end);      // der letzte Ort bleibt, seine Werte bleiben frisch; das Häkchen auch
  };
  // erst schnell und sparsam (WLAN/Mobilfunk), dann – falls das nicht klappt – mit GPS.
  // Stromsparen: GPS nur, wenn man selbst darauf tippt; automatisch reicht ein bis zu 10 Minuten alter Standort. Um Erlaubnis fragt die App von selbst nur beim Start (ask).
  getPos(done, err => {
    if((err && err.code === 1) || !manual) return failed(err);
    getPos(done, failed, { enableHighAccuracy: true, timeout: 25000, maximumAge: 5*60*1000 });
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: (manual || pull ? 1 : 10)*60*1000, ask: manual || first });
});
$('locate-now').addEventListener('click', () => locate(true));
$('auto-loc').addEventListener('change', () => {
  if($('auto-loc').checked){ LS.set('aw-auto', '1'); LS.set('aw-auto-asked', '1'); held = false; locate(true); }
  else { LS.set('aw-auto', null); lost = false; $('auto-status').className = 'status'; $('auto-status').textContent = 'Automatik ausgeschaltet.'; if(placeId === 'gps'){ autoInfo = ''; setPlace(LS.get('aw-place') || DEFAULT_PLACE, true); } else drawStand(); }
});
async function initGeo(){
  if(!('geolocation' in navigator) && !native) return;
  $('auto-box').hidden = false;
  const auto = autoOn(); $('auto-loc').checked = locating = auto;
  let state = 'prompt';
  try{ if(!native && navigator.permissions) state = (await navigator.permissions.query({ name: 'geolocation' })).state; }catch(e){}
  if(state === 'denied'){ locating = false; lost = true; geoHelp($('auto-status'), 1); drawStand(); if(auto) fill(); return; }
  if(auto) locate(false);
}

/* ---------- Auffrischen ---------- */
/** Holt die Werte des gewählten Ortes, wenn sie fehlen oder alt sind, und zeichnet nur bei Änderungen neu. */
async function fill(force, pull){                          // pull: herunterziehen fragt die Datenbank in jedem Fall
  const p = curPlace(), my = turn;
  if(p.id === 'gps'){
    if(locating) return;
    if(force || !today() || Date.now() - new Date(p.updated) > 3*36e5) return force && autoOn() ? locate(false, true) : showPosition(p.lat, p.lon, p.nearId);
    const near = PLACES.find(q => q.id === p.nearId), g = savedGps();   // sonst nur Pollen und Wochentipp vom nächsten Ort
    if(near && g && await loadPlace(near, pull).catch(() => false) && my === turn){ putGps(g); renderAll(); }
    return;
  }
  if(!todayOf(p)){ loading = true; renderAll(); }
  let changed = loading; try { changed = await loadPlace(p, force || pull) || loading; } catch(e){}
  loading = false;
  if(my === turn){ if(changed) renderAll(); else drawStand(); }
}
document.querySelectorAll('.day-retry').forEach(b => b.addEventListener('click', () => fill(true)));
/** Neue Orte oder Inhalte aus der Datenbank übernehmen, ohne geladene Tageswerte zu verlieren. */
function applyBase(){
  const have = {}; PLACES.forEach(p => { have[p.id] = p; });
  const list = placesNow().map(p => Object.assign(have[p.id] || {}, p)); if(have.gps) list.unshift(have.gps);
  if(list.length) PLACES.splice(0, PLACES.length, ...list);
  Object.assign(STATE, stateNow());
  renderAll();
}
/** Beim Öffnen, beim Zurückkehren und je Viertelstunde (timer). Geladen wird nur, was veraltet ist. */
async function refresh(timer, pull){
  if(document.visibilityState === 'hidden') return;
  let wx; const texts = !timer || shownHour !== hourNow(); // Orte und Partner-Texte ändern sich selten: bei offener App genügt einmal je Stunde
  if(shownDay && shownDay !== todayKey()) renderAll();     // seit gestern offen: sofort auf den neuen Tag umstellen
  else {
    if(shownHour !== hourNow()){ shownHour = hourNow(); if(view === 'heute') renderToday(); else stale.add('heute'); }   // „Jetzt“ gilt für die laufende Stunde
    wx = weather(pull);
  }
  const moved = follow(pull), [base] = await Promise.all([warned(pull), texts && loadBase(), pull && moved, fill(false, pull), pull && wx, pull && view === 'eis' && ice && ice.look()]);
  if(base) applyBase();
  maybePopup();
}
/** Am Seitenanfang herunterziehen: nachsehen, ob es Neues gibt, und sagen, wie es ausging. Zweimal in einer halben Minute fragt nicht zweimal.
    Eigener Programmteil, nur für Geräte mit Fingerbedienung und erst nach dem Start. */
let pulled = 0;
async function pullLoad(){
  if(Date.now() - pulled > 3e4){ await refresh(false, true); if(!reached() || (!due && WX.failed())) return { text: navigator.onLine === false ? 'Kein Internet. Letzter Stand bleibt' : 'Gerade nicht alles erreichbar' }; pulled = Date.now(); }
  return { ok: true, text: 'Neuester Stand, ' + new Date().toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit' }) + ' Uhr' };
}
if(matchMedia('(any-pointer:coarse)').matches) setTimeout(() => import('./pull.js').then(m => m.initPull({ ready: () => !busy() && $('picker').hidden && !document.querySelector('dialog[open]'), load: pullLoad }), () => {}), 1200);
// Solange die App zu sehen ist, sieht sie einmal je Viertelstunde nach neuen Werten: So oft gibt es neue Messungen und Regendaten.
// Stromsparen: Im Hintergrund und im Datensparmodus des Handys ruht der Wecker, und während einer Atemübung oder eines Eisbads lädt nichts nach.
let wake = null;
function watch(){
  clearTimeout(wake); if(document.visibilityState === 'hidden' || (navigator.connection && navigator.connection.saveData)) return;
  const quarter = 15 * 6e4, next = quarter - (Date.now() - 2.5 * 6e4) % quarter + Math.random() * 3e4;       // 2,5 bis 3 Minuten nach der vollen Viertelstunde, siehe slot() in weather.js
  wake = setTimeout(() => { if(busy()) due = true; else refresh(true); watch(); }, next);
}
document.addEventListener('visibilitychange', () => { watch(); if(document.visibilityState === 'hidden'){ away = Date.now(); return; } if(held && Date.now() - away > 30 * 6e4){ held = false; looked = 0; } const b = busy(); if(b) b.awake(); refresh(); });

/* ---------- Verwaltung ---------- */
// Eigener Programmteil, der nur bei Bedarf geladen wird. In der Android- und iPhone-App öffnet sich dafür die Website.
let admin = null;
async function openAdmin(open){
  if(import.meta.env.MODE === 'single'){ location.href = SITE_URL + '#verwalten'; return; }
  else {
    const b = $('open-admin'), text = 'Verwaltung'; b.textContent = 'Verwaltung wird geladen …';
    try {
      admin = admin || (await import('./admin.js')).initAdmin({ STATE, PLACES, today, curPlace, band, shortDay, weekTip, changed(){ rememberState(Object.assign({}, STATE)); renderAll(); } });
      if(open) admin.open();
      b.textContent = text;
    } catch(e){ console.warn('Verwaltung nicht ladbar', e); b.textContent = 'Verwaltung nicht erreichbar. Bitte Seite neu laden.'; }
  }
}
$('open-admin').addEventListener('click', () => openAdmin(true));
$('open-dash').addEventListener('click', () => openAdmin(true));
function initAdmin(){
  if(!enabled){ $('open-admin').hidden = true; return; }
  if(import.meta.env.MODE === 'single') return;
  const want = () => { if(location.hash === '#verwalten') openAdmin(true); };
  window.addEventListener('hashchange', want);
  // Rückkehr über den Anmeldelink oder schon angemeldet: gleich laden (zeigt den Knopf „Verwalten“)
  let known = false; try { known = Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k)); } catch(e){}
  if(/[?&](code|error)=/.test(location.search) || /error=/.test(location.hash)) openAdmin(true);
  else if(location.hash === '#verwalten') want();
  else if(known) setTimeout(() => openAdmin(false), 1500);
}

/* ---------- Start ---------- */
if(autoOn()){ const g = savedGps(); if(g) putGps(g); }        // letzter Standort von heute: sofort zeigen, ohne Umweg über einen anderen Ort
window.__AW = { curPlace };
loading = !today(); shownDay = todayKey(); shownHour = hourNow();
$('foot-version').textContent = 'Version ' + __VERSION_NAME__;                 // scripts/version.mjs, gleiche Nummer für Website und Apps
renderHead(); show(location.hash.slice(1)); refreshNotes();
// In den installierten Apps und am Home-Bildschirm die Hinweise „Fürs iPhone“ / „Android-App“ ausblenden
if(native || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true){ $('foot-iphone').hidden = true; $('foot-android').hidden = true; }
initGeo(); initAdmin(); refresh(); watch();
}
