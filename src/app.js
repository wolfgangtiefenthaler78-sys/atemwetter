/* Atemwetter – Oberfläche: „Heute“, „Allergie“, „COPD“, „Asthma“, Ortswahl, Tagestipp. „Atmen“ und „Eisbad“ sind eigene Programmteile.
   Daten: src/data.js · Wetter: src/weather-ui.js · Verwaltung: src/admin.js (wird erst geladen, wenn sie jemand öffnet).
   Stromsparen: kein Zeitgeber. Aufgefrischt wird beim Start und beim Zurückkehren, und nur, was veraltet ist. */
import { POLLEN_NAMES, pollenLevel, SEASON_GROUPS, SEASON, SEASON_BY, MN, MS, phase } from './pollen.js';
import { dailyTip, murky, weeklyTip, weekLabel, partnerLine, manualTipActive, viennaToday as todayKey } from './tips.js';
import { createNotifier, loadSettings, saveSettings, platform as notePlatform } from './notify.js';
import { initWeather } from './weather-ui.js';
import { airing, airingLine, airingWhy } from './airing.js';
import { distKm } from './live.js';
import { enabled, push, loadBase, loadPlace, loadGps, savedGps, withPollen, placesNow, stateNow, rememberState, todayOf, waterTemps, weekNow } from './data.js';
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

/* ---------- Luftqualität ---------- */
const BANDS = [
  {max:20,  name:'Gut',            color:'var(--q1)', text:'Saubere Luft. Ein guter Tag für Bewegung draußen und zum Lüften.'},
  {max:40,  name:'Recht gut',      color:'var(--q2)', text:'Die Luft ist meist sauber. Für fast alle Menschen gibt es keine Einschränkungen.'},
  {max:60,  name:'Mäßig',          color:'var(--q3)', text:'Für die meisten Menschen kein Problem. Wer empfindliche Atemwege hat, strengt sich draußen besser kürzer an.'},
  {max:80,  name:'Schlecht',       color:'var(--q4)', text:'Die Luft ist belastet. Empfindliche Menschen strengen sich draußen weniger an. Lüften besser zu ruhigeren Zeiten.'},
  {max:100, name:'Sehr schlecht',  color:'var(--q5)', text:'Die Luft ist stark belastet. Anstrengung draußen möglichst meiden, vor allem mit einer Lungenkrankheit.'},
  {max:1e9, name:'Extrem schlecht',color:'var(--q6)', text:'Die Luft ist sehr stark belastet. Nur kurz ins Freie gehen.'}];
const band = v => BANDS.find(b => v <= b.max);
const fmt = (n,d=0) => Number(n).toLocaleString('de-AT',{minimumFractionDigits:d,maximumFractionDigits:d});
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
  app.toggle('no-day', !t); app.toggle('busy', loading); if(t || !loading) app.remove('start');
  $('f-stand').textContent = 'Ort: ' + p.name + (p.region?' ('+p.region+')':'') + (t && p.updated ? ' · Stand der Daten: ' + new Date(p.updated).toLocaleString('de-AT',{dateStyle:'medium',timeStyle:'short'}) : '');
  $('cams-year').textContent = todayKey().slice(0, 4);
  const partner = (STATE.partner || {}).name;
  $('foot-actions').replaceChildren(...[el('button','linkish','Atemwetter weiterempfehlen', e => share(e.currentTarget)), partner && el('button','linkish','Kontakt ' + firstWord(partner), goPartner)].filter(Boolean));
}
function renderToday(){
  const p = curPlace(), t = today();
  $('hero-date').textContent = p.name + ' · ' + dayName(todayKey()) + (autoInfo ? ' · ' + autoInfo : '');
  if(!t){ emptyHero('verdict', 'lede'); renderHint('heute', 'Für eine bewusste Pause:'); return; }
  const b = band(t.aqi_max);
  $('verdict').textContent = b.name;
  $('aqi-dot').style.background = b.color; markVerdict('verdict', b.color);
  $('aqi-val').textContent = t.aqi_max;
  const v = (t.aqi_hourly || [])[hourNow()];
  $('lede').textContent = b.text + ' Die Zahl ist der höchste Wert von heute.' + (v == null ? '' : ' Jetzt liegt sie bei ' + v + '.');
  $('air-stand').textContent = p.updated ? 'Vorhersage, Stand ' + stamp(p.updated) + '. Neue Werte gibt es einmal am Tag, am Morgen.' : '';
  $('scale-bar').innerHTML = BANDS.map(x => '<i'+(x===b?' class="on"':'')+' style="background:'+x.color+'"></i>').join('');
  $('scale-marker').style.left = Math.min(100, t.aqi_max / 120 * 100) + '%';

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
  $('pollutants').hidden = !over.length; $('pollutants').innerHTML = over.map(row).join('');
  $('air-more-t').innerHTML = (over.length ? 'Übrige Werte' : 'Einzelne Werte') + '<small>' + rest.map(p => p.n).join(', ') + '</small>';
  $('pollutants-ok').innerHTML = rest.map(row).join('');

  renderAir(true);
  const pol = t.pollen || {}, active = Object.keys(POLLEN_NAMES).filter(k => (pol[k]||0) >= 1);
  $('pollen').innerHTML = t.pollen == null ? '<p class="muted">Für heute gibt es noch keine Pollenwerte. Den Blüh-Kalender und Tipps findest du im Allergie-Check.</p>' : active.length ? active.map(k => {
    const s = pollenLevel(k, pol[k]);
    return '<div class="row"><div class="name"><b>'+POLLEN_NAMES[k]+'</b><small>Tageshöchstwert</small></div><div class="meter"><span class="'+(s.i===3?'over':'')+'" style="width:'+[0,25,60,100][s.i]+'%"></span></div><div class="val"><span class="num">'+fmt(pol[k])+'</span> <small>Körner/m³ · '+s.name+'</small></div></div>';
  }).join('') : '<p class="muted">Heute fliegen laut Vorhersage kaum Pollen von Erle, Birke, Gräsern, Beifuß oder Ambrosia.</p>';

  renderSpark(t);
  const next = nextDays().filter(d => d !== t); $('days').hidden = !next.length;
  $('days').innerHTML = next.map(d => { const bb = d.aqi_max == null ? null : band(d.aqi_max), i = d.inversion || {};
    return '<div class="row fact"><span class="dot"'+(bb ? ' style="background:'+bb.color+'"' : '')+'></span><div class="name"><b>'+shortDay(d.date)+'</b><small>'+(bb ? bb.name+(i.level==='stark' ? ' · am Morgen kaum Luftaustausch' : '') : 'keine Angabe')+'</small></div><div class="val num">'+(bb ? 'Index '+d.aqi_max : '')+'</div></div>'; }).join('');
}

/* ---------- Luftaustausch ---------- */
// Stand jetzt: gemessener Wind und die Temperatur im Tal und am Hang (weather.js). Nur wenn das fehlt, gilt am Morgen die Vorhersage für 6 bis 10 Uhr.
const airNow = () => { const t = today(), a = WX.air(), i = t && t.inversion; return a !== null ? a : i && hourNow() <= 10 ? { ...i, plan: true } : null; };   // undefined: wird noch geladen
/** Bleibt gerade belastete Luft am Boden? Bei sauberer Luft ist wenig Wind kein Grund zur Vorsicht. */
const stuck = () => { const a = airNow(); return !!a && a.level === 'stark' && murky(today()); };
const stuckTip = () => 'Kaum Wind. Abgase und Feinstaub bleiben am Boden. ' + (hourNow() < 11 ? 'Besser zu Mittag hinausgehen.' : 'Große Straßen besser meiden.');
const stamp = x => { const d = new Date(x), l = todayKey(d); return (l === todayKey() ? 'heute' : shortDay(l)) + ', ' + d.toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit' }) + ' Uhr'; };
let hintLead = '';
function renderAir(all){
  const a = airNow(), t = today(), bad = murky(t), clean = !!t && !bad && t.aqi_max <= 40, box = $('inv-box'), kmh = x => Math.round(x * 3.6), grad = x => fmt(x).replace('-', '−') + '°';
  box.hidden = a === null; if(!t) return;
  const lead = stuck() ? 'Bei trüber Luft im Tal:' : t.aqi_max > 40 ? 'Wenn die Luft draußen schwer wirkt:' : 'Für eine bewusste Pause:';
  if(all || lead !== hintLead) renderHint('heute', hintLead = lead);
  $('inv-more').hidden = !a;
  if(!a){ box.className = 'note wait'; $('inv-when').textContent = 'Wind und Luft'; $('h-inv').textContent = 'Luftaustausch'; $('inv-text').textContent = 'Die Messwerte werden geladen …'; $('inv-num').textContent = ''; return; }
  const kinds = myModel().length ? myModel() : Object.keys(POLLEN_NAMES), pollen = kinds.some(k => pollenLevel(k, (t.pollen || {})[k] || 0).i >= 2);
  const H = WX.hours(), r = H ? airing(H, nextDays(), kinds, stuck() ? 11 : 0) : null; more = { a, r };       // beste Zeit zum Lüften aus Werten, die schon da sind
  box.className = 'note inv-' + (a.level === 'stark' && !bad ? 'ruhig' : a.level);
  $('inv-when').textContent = 'Wind und Luft · ' + (a.plan ? 'Vorhersage für 6 bis 10 Uhr' : 'jetzt');
  $('h-inv').textContent = { stark: 'Kaum Luftaustausch', leicht: 'Wenig Luftaustausch', keine: 'Guter Luftaustausch' }[a.level];
  const blow = Math.max(a.wind, (a.gust || 0) / 2.2), wind = a.far && blow < 3 ? 'Hier weht wenig Wind, in ' + a.far.name + ' bläst es kräftiger.' : blow < 1.5 ? 'Es weht kaum Wind.' : blow < 3 ? 'Es weht leichter Wind.' : 'Es weht spürbar Wind.';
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
  const { a, r } = more, kmh = x => Math.round(x * 3.6), grad = x => fmt(x).replace('-', '−') + '°', part = (title, text) => '<div><h3>' + title + '</h3>' + text + '</div>';
  let html = r ? '<p>' + airingWhy(r, a.level !== 'keine') + '</p>' : '';
  const L = r ? r.list.filter(x => x.gust != null) : [];
  if(L.length >= 4){
    const v = L.map(x => kmh(x.gust)), top = Math.max(...v), peak = v.indexOf(top), own = L.map((x, i) => r.best.includes(x) ? v[i] : -1), mark = own.indexOf(Math.max(...own)), step = L.length > 12 ? 3 : 2;   // Zahlen nur am stärksten Balken und an der besten Zeit
    html += part(r.tomorrow ? 'Wind morgen' : L[0].hour < 17 ? 'Wind bis heute Abend' : 'Wind heute Abend', '<p class="muted">Böen je Stunde in km/h. Kräftige Farbe: ' + (r.poor.length ? 'am ehesten zum Lüften.' : 'beste Zeit zum Lüften.') + '</p><div class="gusts" style="--n:' + L.length + ';--top:' + (top / Math.max(25, top)).toFixed(2) + '" role="img" aria-label="Böen von ' + L[0].hour + ' bis ' + (L[L.length - 1].hour + 1) + ' Uhr, am stärksten um ' + L[peak].hour + ' Uhr mit ' + top + ' km/h.">'
      + L.map((x, i) => '<span' + (r.best.includes(x) ? ' class="on"' : '') + '><em>' + (i === peak || i === mark ? v[i] : '') + '<i style="--v:' + Math.max(.03, v[i] / Math.max(25, top)).toFixed(2) + '"></i></em><small>' + (x.hour % step ? '' : x.hour) + '</small></span>').join('') + '</div>');
  }
  if(a.high != null){
    const calm = a.high >= a.low, blown = a.level === 'keine' && a.high > a.low - 1;
    html += part({ keine: 'Warum sich die Luft gerade mischt', leicht: 'Warum sich die Luft nur langsam mischt', stark: 'Warum die Luft gerade liegen bleibt' }[a.level],
      '<p>Im Tal hat es ' + grad(a.low) + ', am Hang (' + a.at + ') ' + grad(a.high) + '. ' + (blown ? 'Der Wind mischt die Luft durch.' : a.level === 'keine' ? 'Oben ist es kälter, darum steigt die Luft auf.' : calm ? 'Oben ist es nicht kälter. Das wirkt wie ein Deckel über dem Tal.' : 'Der Unterschied ist klein, darum steigt die Luft kaum auf.') + '</p>');
  }
  $('inv-body').innerHTML = html;
}
$('inv-more').addEventListener('toggle', renderMore);
/** Neue Wetterwerte sind da: Karte „Luftaustausch“ und Tageshinweise nur dann neu zeichnen, wenn sich etwas ändert. */
let wasStuck = false;
function onAir(){
  if(view === 'heute') renderAir(); if(view === 'eis' && ice) ice.day();
  const s = stuck(); if(s === wasStuck) return;
  wasStuck = s; ['copd', 'asthma'].forEach(v => stale.add(v)); if(view !== 'heute') paint(); else renderDailyTip();
}

function renderSpark(t){
  const box = $('spark'), v = t.aqi_hourly || [], ok = v.filter(x=>x!=null); box.hidden = ok.length < 2; if(ok.length < 2) return;
  // Zeichenfläche = echte Breite am Bildschirm, Schrift nach der eingestellten Schriftgröße: So bleibt die Beschriftung auch am Handy lesbar
  const fs = .78 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16), cw = .6*fs;      // cw = Breite eines Zeichens
  const W = Math.min(640, Math.max(260, box.clientWidth || 640)), H = 170, L = 2*cw+10, R = 10, T = 14, B = fs+14, max = Math.max(80,...ok)+5;
  const x = i => L + i*(W-L-R)/(v.length-1), y = val => T + (1-val/max)*(H-T-B);
  const text = (tx, ty, anchor, color, s, more) => '<text'+(more || '')+' x="'+tx.toFixed(1)+'" y="'+ty.toFixed(1)+'" text-anchor="'+anchor+'" font-size="'+fs.toFixed(1)+'" fill="var(--'+color+')" font-family="IBM Plex Mono,monospace">'+s+'</text>';
  const pts = v.map((val,i)=> val==null?null:[x(i),y(val)]).filter(Boolean);
  const line = pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ');
  const area = line+' L'+pts[pts.length-1][0].toFixed(1)+' '+(H-B)+' L'+pts[0][0].toFixed(1)+' '+(H-B)+' Z';
  const grid = [20,40,60,80].filter(g=>g<max).map(g=>'<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(g)+'" y2="'+y(g)+'" stroke="var(--line)" stroke-width="1"/>'+text(L-6, y(g)+fs*.35, 'end', 'muted', g)).join('');
  const hours = x(23)-x(18) < 7.5*cw+6 ? [0,12,23] : [0,6,12,18,23];                                        // schmal oder große Schrift: weniger Uhrzeiten
  const ticks = hours.map(h=>text(x(h), H-6, h===23?'end':h===0?'start':'middle', 'muted', String(h).padStart(2,'0')+':00')).join('');
  let now = '';
  const hr = hourNow();
  if(v[hr]!=null) now = '<line x1="'+x(hr)+'" x2="'+x(hr)+'" y1="'+T+'" y2="'+(H-B)+'" stroke="var(--muted)" stroke-dasharray="3 3"/><circle cx="'+x(hr)+'" cy="'+y(v[hr])+'" r="5" fill="var(--accent)" stroke="var(--bg)" stroke-width="2"/>'+text(Math.min(x(hr)+8, W-9*cw), Math.max(fs, y(v[hr])-10), 'start', 'ink', 'jetzt '+v[hr], ' stroke="var(--bg)" stroke-width="4" stroke-linejoin="round" paint-order="stroke"');   // heller Rand: lesbar auch über der Linie
  const at = x => v.indexOf(x) + ' Uhr', lo = Math.min(...ok), hi = Math.max(...ok);
  box.innerHTML = '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Luftqualitätsindex heute je Stunde. Niedrigster Wert '+lo+' um '+at(lo)+', höchster Wert '+hi+' um '+at(hi)+'."><g>'+grid+'</g><path d="'+area+'" fill="var(--accent-soft)"/><path d="'+line+'" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>'+now+ticks+'</svg>';
}
const hourNow = () => Number(new Date().toLocaleString('en-GB',{timeZone:'Europe/Vienna',hour:'2-digit',hour12:false}))%24;

/* ---------- Pollen / Allergie ---------- */
let seasonAll = false;
let myAllergens = (LS.get('aw-allergens')||'').split(',').filter(k=>SEASON_BY[k]);  // Pollen- und Sporenarten aus dem Katalog
const myModel = () => myAllergens.filter(k=>POLLEN_NAMES[k]);                     // davon mit Copernicus-Tageswerten
const monthOf = d => Number(d.slice(5,7)) - 1, monthNow = () => monthOf(todayKey());
let seasonSel = null;  // vom Nutzer gewählter Monat (Schieberegler); null = aktueller Monat
let seasonOpen = null; // aufgeklappte Pollenart
function seasonDetail(P, selM, isNow){
  const id = 'sd-'+P.id;
  const ph = phase(P, selM), pkTxt = P.pk.map(m=>MN[m]).join(' und ');
  const strip = MS.map((x,i)=>'<span class="ph ph'+phase(P,i)+(i===selM?' sel':'')+'"></span>').join('');
  const axis = MS.map((x,i)=>'<span'+(i===selM?' class="sel"':'')+'>'+x[0]+'</span>').join('');
  const mon = isNow ? 'jetzt im '+MN[selM] : 'im '+MN[selM];
  let box;
  if(ph===2) box = '<div class="sd-box w2"><b>Warnung: '+(P.g===3?'Hauptsaison ':'Hauptblüte ')+mon+'</b><span>'+(isNow?'Jetzt':'In dieser Zeit')+' fliegen die meisten '+P.pn+'. Zeit draußen gut planen. Tagsüber kurz und kräftig lüften. Deine Medikamente bereithalten.</span></div>';
  else if(ph===1){ const before = selM < P.pk[0]; box = '<div class="sd-box w1"><b>Aktiv: '+P.n+' fliegt '+mon+'</b><span>'+(before ? 'Die Saison beginnt. Am stärksten wird es meist im '+pkTxt+'.' : 'Die stärkste Zeit ist vorbei. Es fliegen langsam weniger Pollen.')+'</span></div>'; }
  else { const nx = (P.ms[0]-selM+12)%12; box = '<div class="sd-box w0"><b>Ruht '+mon+'</b><span>Die Saison beginnt meist im '+MN[P.ms[0]]+(nx?' (in '+nx+' Monat'+(nx>1?'en':'')+')':'')+'. Am stärksten im '+pkTxt+'.</span></div>'; }
  let day = '';
  if(isNow){
    const d = today();
    if(P.k && !(d && d.pollen)) day = '<p class="sd-today muted">Für heute gibt es noch keine Pollenwerte.</p>';
    else if(P.k){ const v = d.pollen[P.k]||0, L = pollenLevel(P.k, v);
      day = '<p class="sd-today"><span class="dot" style="background:'+L.c+'"></span>Heute in '+curPlace().name+' laut Modell: <b>'+L.name+'</b>'+(v>=1?' <span class="num muted">('+fmt(v)+' Körner/m³)</span>':'')+'</p>'; }
    else day = '<p class="sd-today muted">Für '+P.n+' gibt es keine Tageswerte. Atemwetter zeigt nur die übliche Blütezeit.</p>';
  }
  return '<div class="sd" id="'+id+'">'+
    '<div class="sd-strip" aria-hidden="true">'+strip+'</div><div class="sd-axis" aria-hidden="true">'+axis+'</div>'+
    '<div class="sd-legend" aria-hidden="true"><span><i class="ph ph0"></i>ruht</span><span><i class="ph ph1"></i>fliegt</span><span><i class="ph ph2"></i>Hauptblüte</span></div>'+
    '<p class="sd-pot">Löst Allergien aus: <b>'+['','selten','manchmal','oft'][P.pot]+'</b>'+(P.g===3?' · Pilzsporen':'')+'</p>' + box + day + (P.note?'<p class="muted sd-note">'+P.note+'</p>':'') + '</div>';
}
/** Stand einer Art im Blüh-Kalender: [Wort, Klasse] */
function calState(P, m, isNow){
  const ph = phase(P, m), nextIn = (P.ms[0] - m + 12) % 12;
  return ph===2 ? [P.g===3?'Hauptsaison':'Hauptblüte','peak'] : ph===1 ? [isNow?'fliegt jetzt':'fliegt','on'] : nextIn > 0 && nextIn <= 2 ? ['ab '+MN[P.ms[0]],'soon'] : ['ruht','off'];
}
let restOpen = false;  // „Ruhen im …“ im Blüh-Kalender aufgeklappt
function renderSeason(){
  // Saisonkalender als einfache Liste mit Monats-Schieberegler; Antippen einer Pollenart klappt die Jahresübersicht auf
  const nowM = monthNow(), selM = seasonSel==null ? nowM : seasonSel, isNow = selM===nowM;
  const mine = myAllergens.length && !seasonAll, list = mine ? SEASON.filter(P=>myAllergens.includes(P.id)) : SEASON;
  const flying = list.filter(P=>P.ms.includes(selM) && (mine || P.pot>=2)).map(P=>P.n);
  $('al-month').value = selM;
  $('al-month').setAttribute('aria-valuetext', MN[selM] + (isNow?' (jetzt)':''));
  $('al-month-out').innerHTML = '<b>'+MN[selM]+'</b>'+(isNow?' · jetzt':'')+'<br><small>'+(flying.length ? (mine?'Es fliegen: ':'Wichtig: ')+flying.join(', ') : (mine?'Keine deiner Arten in Saison':'Kaum Pollen in der Luft'))+'</small>';
  $('al-month-now').hidden = isNow;
  $('al-sfilter').hidden = !myAllergens.length;
  press($('al-sfilter'), c => (c.dataset.f==='all')===!mine);
  const row = P=>{
    const a = P.ms[0], e = P.ms[P.ms.length-1], ph = phase(P, selM), open = seasonOpen===P.id, st = calState(P, selM, isNow);
    const bar = MS.map((x,i)=>'<span class="cell'+(P.ms.includes(i)?' on':'')+(i===selM?' now':'')+'"></span>').join('');
    return '<div class="s-row'+(ph?' active':'')+(open?' open':'')+'"><button type="button" class="s-btn" data-n="'+P.id+'" aria-expanded="'+open+'"'+(open?' aria-controls="sd-'+P.id+'"':'')+'>'+
      '<span class="s-head"><b>'+P.n+'</b><span class="s-per">'+MS[a]+' – '+MS[e]+'</span><span class="s-right"><span class="s-st '+st[1]+'">'+st[0]+'</span><span class="s-chev" aria-hidden="true"></span></span></span>'+
      '<span class="s-bar" aria-hidden="true">'+bar+'</span></button>'+(open ? seasonDetail(P, selM, isNow) : '')+'</div>';
  };
  const axis = '<div class="s-axis" aria-hidden="true">'+MS.map((x,i)=>'<span'+(i===selM?' class="now"':'')+'>'+x[0]+'</span>').join('')+'</div>';
  const groups = L => SEASON_GROUPS.map((g,gi)=>{ const G = L.filter(P=>P.g===gi); return G.length ? '<div class="s-group eyebrow">'+g+'</div>'+G.map(row).join('') : ''; }).join('') + axis;
  // Eigene Auswahl: alle zeigen. Sonst oben nur, was in diesem Monat fliegt (Hauptblüte und häufige Auslöser zuerst), der Rest zum Aufklappen
  const now = mine ? [] : list.filter(P=>phase(P, selM)).sort((a,b)=>phase(b,selM)-phase(a,selM) || b.pot-a.pot), rest = list.filter(P=>!now.includes(P));
  $('al-season').innerHTML = mine ? groups(list) : (now.length ? now.map(row).join('')+axis : '') +
    fold('al-rest', (now.length ? 'Ruhen im '+MN[selM]+': '+rest.length+' weitere' : 'Im '+MN[selM]+' ruhen alle '+rest.length)+' Arten', null, groups(rest), restOpen || rest.some(P=>P.id===seasonOpen));
}
$('al-season').addEventListener('toggle', e=>{ restOpen = e.target.open; if(!restOpen && seasonOpen && e.target.contains(seasonRow(seasonOpen))) seasonOpen = null; }, true);
$('al-sfilter').addEventListener('click', e=>{ const c=e.target.closest('.chip'); if(!c) return; seasonAll = c.dataset.f==='all'; renderSeason(); });
const seasonRow = id => document.querySelector('#al-season .s-btn[data-n="'+id+'"]');
$('al-season').addEventListener('click', e=>{ const b = e.target.closest('.s-btn'); if(!b) return;
  seasonOpen = seasonOpen===b.dataset.n ? null : b.dataset.n; renderSeason();
  const nb = seasonRow(b.dataset.n); if(nb) nb.focus(); });
// Antippen einer Kalender-Art unter der Tabelle: zur passenden Zeile im Blüh-Kalender springen und sie aufklappen
$('al-cal').addEventListener('click', e=>{ const b = e.target.closest('.cal-jump'); if(!b) return;
  const id = b.dataset.n; seasonOpen = id; seasonSel = null;
  if(myAllergens.length && !myAllergens.includes(id)) seasonAll = true;
  renderSeason();
  const nb = seasonRow(id); if(!nb) return;
  const r = nb.closest('.s-row'); r.scrollIntoView({behavior: calm() ? 'auto' : 'smooth', block:'center'});
  nb.focus({preventScroll:true});
  r.classList.add('flash'); setTimeout(()=>r.classList.remove('flash'), 1600); });
$('al-month').addEventListener('input', e=>{ seasonSel = Number(e.target.value); renderSeason(); });
$('al-month-now').addEventListener('click', ()=>{ seasonSel = null; renderSeason(); $('al-month').focus(); });
// Schlagwort (z. B. „Achtsam“) mit der aktuellen Ampelfarbe hinterlegen; bei dunklen Farben weiße Schrift
function markVerdict(id, color){
  const h = $(id); h.classList.toggle('marked', !!color); h.classList.toggle('on-dark', /q6/.test(color || ''));
  if(color) h.style.setProperty('--vc', color); else h.style.removeProperty('--vc');
}
// „Die nächsten drei Tage“: Tabelle nur mit Arten, für die es Tageswerte gibt (Copernicus). Arten aus dem Blüh-Kalender stehen darunter mit einer Angabe je Art.
function renderPollenTable(days, modelKeys){
  const hasModel = days.some(d=>d.pollen) && modelKeys.length, m = monthNow(), own = myAllergens.length;
  const cal = (own ? myAllergens.map(k=>SEASON_BY[k]) : SEASON.filter(P=>P.pot>=2 && P.ms.includes(m))).filter(P=>!hasModel || !P.k).sort((a,b)=>phase(b,m)-phase(a,m));
  // Am Handy steht die Art über ihren Tageswerten (styles.css). Die Rollen halten den Aufbau als Tabelle für die Vorlesehilfe fest.
  const tr = (name, cells) => '<tr role="row"><th role="rowheader" scope="row"><b>'+name+'</b></th>'+cells.map(c=>'<td role="cell">'+c+'</td>').join('')+'</tr>', level = L => '<span class="lv"><span class="dot" style="background:'+L.c+'"></span><span>'+L.name+(L.v>=1?' <span class="num muted" style="font-size:.82rem">'+fmt(L.v)+'</span>':'')+'</span></span>';
  const at = (k,d) => { const v = d.pollen[k]||0; return { ...pollenLevel(k,v), v }; };
  if(hasModel){
    const none = modelKeys.filter(k=>days.every(d=>d.pollen && !at(k,d).i)), cells = k => days.map(d=>d.pollen ? level(at(k,d)) : '<span class="muted">keine Angabe</span>');   // ohne Pollen an allen Tagen: gemeinsam in einer Zeile
    $('al-table').style.setProperty('--n', days.length);
    $('al-table').innerHTML = '<thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Art</th>'+days.map(d=>'<th role="columnheader" scope="col">'+(d.date===todayKey()?'Heute':shortDay(d.date))+'</th>').join('')+'</tr></thead><tbody role="rowgroup">'
      + modelKeys.filter(k=>!none.includes(k)).map(k=>tr(POLLEN_NAMES[k], cells(k))).join('') + (none.length ? tr(none.map(k=>POLLEN_NAMES[k]).join(', '), cells(none[0])) : '') + '</tbody>';
  }
  $('al-table').parentNode.hidden = $('al-table-n').hidden = !hasModel;
  $('h-al-days').textContent = hasModel ? 'Die nächsten drei Tage' : 'Jetzt im Blüh-Kalender';
  const rows = '<ul class="cal-list">'+cal.map(P=>{ const st = calState(P, m, true); return '<li><button type="button" class="cal-jump" data-n="'+P.id+'"><b>'+P.n+'</b><span class="s-st '+st[1]+'">'+st[0]+'</span></button></li>'; }).join('')+'</ul><p class="muted" style="font-size:.85rem">Übliche Blühzeit, keine Messung. Tippe eine Art an, um sie im Blüh-Kalender zu sehen.</p>';
  const was = $('al-cal-more');
  $('al-cal').innerHTML = !cal.length ? '' : !hasModel ? rows : own ? '<h3>Nach dem Blüh-Kalender</h3>'+rows : fold('al-cal-more', 'Nach dem Blüh-Kalender: '+cal.length+(cal.length===1?' weitere Art':' weitere Arten'), cal.map(P=>P.n).join(', '), rows, was && was.open);
  $('al-days-sec').hidden = !hasModel && !cal.length;
}
// Auswahl: oben die Arten mit Tageswerten, die übrigen zum Aufklappen
function allergyChips(){
  const chips = L => '<div class="chips">'+L.map(P=>'<button class="chip" type="button" data-k="'+P.id+'">'+P.n+'</button>').join('')+'</div>', more = SEASON.filter(P=>!P.k);
  if(!$('al-chips').children.length) $('al-chips').innerHTML = '<div class="al-group"><h3>Mit Tageswerten</h3><p class="muted">Nur für diese fünf wird täglich berechnet, wie viele Pollen an deinem Ort fliegen.</p>'+chips(SEASON.filter(P=>P.k))+'</div>'+
    fold('al-more', 'Weitere '+more.length+' Arten mit Blüh-Kalender', '', '<p class="muted">Für diese Arten gibt es keine Tageswerte. Du siehst, wann sie üblicherweise fliegen.</p>'+
      SEASON_GROUPS.map((g,gi)=>'<div class="al-group"><div class="eyebrow">'+g+'</div>'+chips(more.filter(P=>P.g===gi))+'</div>').join(''));
  const own = more.filter(P=>myAllergens.includes(P.id));
  document.querySelector('#al-more small').textContent = own.length ? 'Gewählt: '+own.map(P=>P.n).join(', ') : 'Zum Beispiel Hasel, Esche, Eiche, Roggen, Schimmelpilze';
}
function renderAllergy(){
  // Ohne Tageswerte bleibt der Blüh-Kalender: dann drei Tage nur nach Datum
  const real = nextDays(), days = real.length ? real : [0,1,2].map(n => ({ date: new Date(Date.now()+n*864e5).toLocaleDateString('sv-SE',{timeZone:'Europe/Vienna'}) }));
  const t = real.find(d=>d.date===todayKey()) || {}, sel = myModel(), m = monthNow();
  const keys = myAllergens.length ? sel : Object.keys(POLLEN_NAMES);   // Arten mit Tageswerten
  allergyChips(); press($('al-chips'), c => myAllergens.includes(c.dataset.k));
  $('al-date').textContent = 'Pollen-Check · ' + curPlace().name + ' · ' + dayName(todayKey());
  $('al-pill').textContent = myAllergens.length ? 'Deine Auswahl: ' + myAllergens.length + (myAllergens.length===1?' Art':' Arten') : 'Alle Pollenarten';
  const names = list => list.map(P=>P.n+(P.pk.includes(m)?' (Hauptblüte)':'')).join(', ');
  const watch = myAllergens.length ? myAllergens.map(k=>SEASON_BY[k]) : SEASON.filter(P=>P.pot>=2);
  if(t.pollen == null || !keys.length){
    const inSeason = watch.filter(P=>P.ms.includes(m)), peak = inSeason.some(P=>P.pk.includes(m));
    const color = peak ? 'var(--q6)' : inSeason.length ? 'var(--q3)' : 'var(--q1)';
    $('al-verdict').textContent = peak ? 'Hauptblüte' : inSeason.length ? 'Blütezeit läuft' : 'Außerhalb der Blütezeit';
    $('al-dot').style.background = color; markVerdict('al-verdict', color);
    $('al-lede').textContent = inSeason.length
      ? 'Laut Kalender ist jetzt meist Saison für ' + names(inSeason) + '.' + (t.pollen == null ? ' Tageswerte gibt es beim Österreichischen Pollenwarndienst.' : '')
      : 'Für ' + (myAllergens.length ? 'deine Auswahl' : 'die wichtigsten Pollenarten') + ' ist laut Kalender gerade keine Saison. In der Heizzeit stören eher Hausstaub-Milben oder Schimmel in der Wohnung.';
    renderPollenTable(days, []);
    $('al-times-text').textContent = 'In der Pollenzeit kurz und kräftig lüften. Nach Regen sind oft weniger Pollen in der Luft. Feinstaub und Luftaustausch findest du unter „Heute“.';
  } else {
    const calNow = watch.filter(P=>!P.k && P.ms.includes(m));
    const calTxt = calNow.length ? ' Laut Kalender '+(myAllergens.length?'außerdem ':'')+'in Saison: '+names(calNow)+'.' : '';
    const worst = keys.map(k=>pollenLevel(k, t.pollen[k]||0)).sort((a,b)=>b.i-a.i)[0];
    const V = ['Pollenfreier Tag','Geringe Belastung','Mäßige Belastung','Hohe Belastung'];
    const LED = ['Laut Vorhersage fliegen heute kaum Pollen'+(myAllergens.length?' deiner Arten':'')+'. ',
      'Es fliegen einzelne Pollen. Sehr empfindliche Menschen spüren vielleicht leichte Beschwerden.',
      'Es fliegen spürbar viele Pollen. Mit Allergie: Zeit draußen gut planen und die Medikamente bereithalten.',
      'Es fliegen sehr viele Pollen. Nur kurz ins Freie gehen. Fenster tagsüber eher geschlossen lassen.'];
    const offSeason = worst.i===0 && (m>=9 || m<=0);
    $('al-verdict').textContent = V[worst.i]; $('al-dot').style.background = worst.c; markVerdict('al-verdict', worst.c);
    $('al-lede').textContent = (LED[worst.i].trim() + calTxt + (offSeason && !calNow.length ? ' Die Pollen-Saison ruht gerade. In der Heizzeit stören eher Hausstaub-Milben oder Schimmel in der Wohnung.' : '')).trim();
    renderPollenTable(days, keys);
    // beste Lüftzeit aus Stundenwerten
    const h0 = hourNow(), late = h0 >= 19 && real[1] && real[1].pollen_hourly, ph = (late ? real[1] : t).pollen_hourly || {}, active = keys.filter(k=>ph[k]), from = late ? 6 : Math.min(19, Math.max(6, h0)), when = late ? 'morgen' : 'heute';
    let txt = 'Heute stören keine Pollen. Lüften und Rausgehen geht jederzeit. Feinstaub und Luftaustausch findest du unter „Heute“.';
    if(active.length){
      const sum = h => active.reduce((a,k)=>a+(ph[k][h]||0),0), clock = h => String(h).padStart(2,'0')+':00 Uhr';
      let lo=from, hi=from; for(let h=from; h<=21; h++){ if(sum(h)<sum(lo)) lo=h; if(sum(h)>sum(hi)) hi=h; }
      txt = 'Laut Vorhersage fliegen '+when+' gegen '+clock(lo)+' am wenigsten Pollen. Dann ist ein guter Zeitpunkt zum Lüften. Die meisten Pollen fliegen gegen '+clock(hi)+'. Dann besser drinnen bleiben.';
    }
    $('al-times-text').textContent = txt;
  }
  renderHint('allergie', 'Zum Abschalten zwischendurch:');
  renderSeason();
}
$('al-chips').addEventListener('click', e=>{ const b=e.target.closest('.chip'); if(!b) return; const k=b.dataset.k;
  myAllergens = myAllergens.includes(k) ? myAllergens.filter(x=>x!==k) : myAllergens.concat(k);
  LS.set('aw-allergens', myAllergens.length ? myAllergens.join(',') : null); renderAll(); });
$('to-allergie').addEventListener('click', ()=>go('allergie'));

/* ---------- COPD und Asthma: „Was heute zählt“ ---------- */
const PM_TIP = 'Über dem WHO-Richtwert. Große Straßen meiden. Zu ruhigen Zeiten lüften.', PM_HIGH = 'Deutlich über dem WHO-Richtwert. Nicht an stark befahrenen Straßen gehen.';
const NO_VAL = 'Für heute fehlt dieser Wert.';
/** Zeigt Urteil und Einzelpunkte einer Ansicht. F = Liste aus [Stufe 0–2, Name, Wert, Hinweis]. */
function showCheck(id, F, V, pill){
  const color = ['var(--q1)','var(--q3)','var(--q6)'], worst = Math.max(...F.map(f=>f[0])), n = F.filter(f=>f[0]>0).length;
  $(id+'-verdict').textContent = V[worst][0]; $(id+'-dot').style.background = color[worst]; markVerdict(id+'-verdict', color[worst]); $(id+'-lede').textContent = V[worst][1];
  $(id+'-pill').textContent = n ? pill(n) : 'Nichts Besonderes zu beachten';
  // Sichtbar bleibt, was heute zu beachten ist oder fehlt. Was in Ordnung ist, steht hinter der Aufklapp-Zeile.
  const row = f => '<div class="row fact"><span class="dot"'+(f[3] === NO_VAL ? '' : ' style="background:'+color[f[0]]+'"')+'></span><div class="name"><b>'+f[1]+'</b><small>'+f[3]+'</small></div><div class="val num">'+f[2]+'</div></div>';
  const see = F.filter(f => f[0] || f[3] === NO_VAL).sort((a,b)=>b[0]-a[0]), ok = F.filter(f => !see.includes(f)), open = wasOpen(id+'-ok');
  $(id+'-factors').innerHTML = see.map(row).join('') + (ok.length ? fold(id+'-ok', see.length ? 'Das passt heute' : 'Alles in Ordnung', ok.map(f=>f[1]).join(', '), ok.map(row).join(''), open) : '');
}
const checkDate = (id, title) => { $(id+'-date').textContent = title + ' · ' + curPlace().name + ' · ' + dayName(todayKey()); };
const pmVal = t => fmt(t.pm25,1)+' µg/m³';

function renderCopd(){
  checkDate('copd', 'Mit COPD'); renderHint('copd', 'Eine ruhige Pause vom Alltag:');
  $('copd-pos').innerHTML = [
    ['Kutschersitz','Im Sitzen leicht nach vorn beugen. Unterarme auf die Oberschenkel stützen. Schultern locker lassen.'],
    ['Torwartstellung','Im Stehen die Knie leicht beugen. Hände über den Knien abstützen. Oberkörper leicht nach vorn.'],
    ['Wandstellung','Mit Po und Rücken an die Wand lehnen. Füße eine Fußlänge nach vorn. Arme hängen lassen.']]
    .map(p=>'<div><dt>'+p[0]+'</dt><dd>'+p[1]+'</dd></div>').join('');
  const t = today(); if(!t) return emptyHero('copd-verdict', 'copd-lede');
  const inv = t.inversion || {}, F = [], add = (...f) => F.push(f), index = 'Index '+t.aqi_max;
  if(t.aqi_max > 60) add(2,'Luftqualität insgesamt',index,'Heute draußen weniger anstrengen. Spaziergänge kurz halten.');
  else if(t.aqi_max > 40) add(1,'Luftqualität insgesamt',index,'Längere Wege draußen besser zu Mittag.');
  else add(0,'Luftqualität insgesamt',index,'Gut für Bewegung im Freien.');
  if(t.pm25 > 25) add(2,'Feinstaub PM2,5',pmVal(t),PM_HIGH);
  else if(t.pm25 > 15) add(1,'Feinstaub PM2,5',pmVal(t),PM_TIP);
  else if(t.pm10 > 45) add(1,'Feinstaub PM10',fmt(t.pm10,1)+' µg/m³',PM_TIP);
  else if(t.pm25 == null) add(0,'Feinstaub','keine Angabe',NO_VAL);
  else add(0,'Feinstaub',pmVal(t)+' PM2,5','Unter dem WHO-Richtwert.');
  if(t.no2 > 25) add(1,'Stickstoffdioxid',fmt(t.no2,1)+' µg/m³','Kommt vor allem von Autos. Wege abseits großer Straßen wählen.');
  if(stuck()) add(1,'Kaum Luftaustausch','jetzt',stuckTip());
  if(typeof inv.t2m === 'number'){
    if(inv.t2m < -5) add(2,'Kalte Luft',fmt(inv.t2m,1)+' °C früh','Eisige Luft ist für viele anstrengend. Schal locker vor Mund und Nase. Durch die Nase atmen, langsam gehen.');
    else if(inv.t2m < 2) add(1,'Kühle Luft',fmt(inv.t2m,1)+' °C früh','Bei kalter Luft hilft vielen ein Schal vor Mund und Nase. Langsam starten.');
  }
  showCheck('copd', F, [
    ['Ruhiger Tag','Die Luft macht es heute leicht. Ein guter Tag für Bewegung, gern auch etwas länger.'],
    ['Achtsam','Heute draußen etwas ruhiger machen. Bewegung bleibt wichtig, nur in kleineren Portionen.'],
    ['Vorsicht','Heute ist die Luft für empfindliche Atemwege belastet. Bewegung lieber drinnen oder kurz und langsam. Notfallspray griffbereit halten.']],
    n => n + ' Faktor' + (n>1?'en':'') + ' zu beachten');
}

function renderAsthma(){
  checkDate('as', 'Mit Asthma'); renderHint('asthma', 'Eine ruhige Pause vom Alltag:');
  $('as-pollen').innerHTML = goRow('go', 'allergie', 'Pollen-Check', myAllergens.length ? 'Hier zählen nur deine gewählten Arten' : 'Wähle deine Arten, dann zählen nur diese');
  const t = today(); if(!t) return emptyHero('as-verdict', 'as-lede');
  const inv = t.inversion || {}, F = [], add = (...f) => F.push(f), index = 'Index '+t.aqi_max;
  if(t.aqi_max > 60) add(2,'Luftqualität insgesamt',index,'Heute draußen weniger anstrengen. Notfallspray griffbereit halten.');
  else if(t.aqi_max > 40) add(1,'Luftqualität insgesamt',index,'Längere Wege draußen in kleinen Portionen.');
  else add(0,'Luftqualität insgesamt',index,'Gut für Bewegung im Freien.');
  if(t.o3_max > 140) add(2,'Ozon',fmt(t.o3_max)+' µg/m³ Spitze','Viel Ozon. Sport am Vormittag machen oder drinnen.');
  else if(t.o3_max > 100) add(1,'Ozon',fmt(t.o3_max)+' µg/m³ Spitze','Über dem WHO-Richtwert. Anstrengung draußen besser am Vormittag.');
  if(t.pm25 > 25) add(2,'Feinstaub PM2,5',pmVal(t),PM_HIGH);
  else if(t.pm25 > 15) add(1,'Feinstaub PM2,5',pmVal(t),PM_TIP);
  else if(t.pm25 == null) add(0,'Feinstaub PM2,5','keine Angabe',NO_VAL);
  else add(0,'Feinstaub PM2,5',pmVal(t),'Unter dem WHO-Richtwert.');
  if(t.no2 > 25) add(1,'Stickstoffdioxid',fmt(t.no2,1)+' µg/m³','Kommt vor allem von Autos. Wege abseits großer Straßen wählen.');
  const keys = myAllergens.length ? myModel() : Object.keys(POLLEN_NAMES), m = monthNow();
  if(!keys.length) add(0,'Pollen','Kalender','Für deine Arten gibt es keine Tageswerte. Der Blüh-Kalender zeigt die übliche Zeit.');
  else if(t.pollen == null) add(0,'Pollen','keine Angabe','Für heute gibt es keine Pollenwerte.');
  else {
    const pw = keys.map(k=>({k, i:pollenLevel(k, t.pollen[k]||0).i})).sort((a,b)=>b.i-a.i)[0];
    if(pw.i>=3) add(2,'Pollen: '+POLLEN_NAMES[pw.k],'hoch','Bei Asthma mit Allergie ein starker Auslöser. Nur kurz hinaus. Danach Gesicht und Haare waschen.');
    else if(pw.i===2) add(1,'Pollen: '+POLLEN_NAMES[pw.k],'mäßig','Bei Asthma mit Allergie spürbar. Lüften, wenn wenig Pollen fliegen (siehe Allergie-Check).');
    else add(0,'Pollen', pw.i ? 'gering' : 'keine','Laut Vorhersage fliegen heute kaum Pollen'+(myAllergens.length?' deiner Arten':'')+'.');
  }
  const cal = myAllergens.map(k=>SEASON_BY[k]).filter(P=>!P.k && P.pot>=2 && P.pk.includes(m));
  if(cal.length) add(1,'Laut Kalender: '+cal.map(P=>P.n).join(', '),'Hauptblüte','Für diese Arten gibt es keine Tageswerte. Achte jetzt besonders auf Beschwerden.');
  if(typeof inv.t2m === 'number'){
    if(inv.t2m < -5) add(2,'Kalte Luft',fmt(inv.t2m,1)+' °C früh','Kalte, trockene Luft kann die Atemwege eng machen. Schal vor Mund und Nase. Ruhig aufwärmen, langsam gehen.');
    else if(inv.t2m < 2) add(1,'Kühle Luft',fmt(inv.t2m,1)+' °C früh','Vor Bewegung draußen gut aufwärmen. Durch die Nase atmen.');
  }
  if(stuck()) add(1,'Kaum Luftaustausch','jetzt',stuckTip());
  showCheck('as', F, [
    ['Ruhiger Tag','Die Luft macht es heute leicht. Ein guter Tag für Bewegung im Freien. Das Notfallspray trotzdem mitnehmen.'],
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
  $('p-name').textContent = p.name ? 'Partner-Angebot · ' + p.name : 'Partner-Angebot';
  $('p-head').textContent = p.headline || '';
  $('p-logo').hidden = !/mayoka/i.test(p.name || '');
  $('p-text').textContent = p.text || '';
  $('p-codebox').hidden = !p.code; $('p-code').textContent = p.code || '';
  $('p-note').textContent = p.note || ''; $('p-contact').textContent = p.contact || '';
  const link = (url, cls, text) => { const a = el('a', cls, text); a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a; }, ctas = [];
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
/** Immer als „Partner-Angebot“ gekennzeichnet und für den Tag ausblendbar. */
function fillHint(box, key, lead, text, note){
  const x = el('button','x','×', ()=>{ LS.set(key, todayKey()); box.hidden = true; }); x.setAttribute('aria-label','Hinweis für heute ausblenden');
  box.replaceChildren(...[el('span','eyebrow wide','Partner-Angebot · ' + STATE.partner.name), lead && el('span','lead',lead), el('span','',text), el('button','linkish','Mehr erfahren', goPartner), x, note && el('small','muted wide',note)].filter(Boolean));
  box.hidden = false;
}
function renderHint(where, lead){
  const box = $('hint-'+where), p = STATE.partner || {}, key = 'aw-hint-'+where;
  const on = p.showHints !== false && p.name && (p.hint || p.headline);
  // Auf „Heute“ höchstens zwei Partner-Elemente: steht schon ein Hinweis im Tagestipp, entfällt dieser hier.
  if(!on || (where==='heute' && !$('hint-dtip').hidden) || LS.get(key) === todayKey()){ box.hidden = true; return; }
  fillHint(box, key, lead, p.hint || p.headline, /copd|asthma|allergie|eis/.test(where) && 'Ein Longevity- und Wellness-Angebot für deine Auszeit, kein Ersatz für ärztliche Behandlung.');
}

/* ---------- Ansichten ---------- */
// Gezeichnet wird nur, was gerade zu sehen ist. Die anderen Ansichten folgen beim Umschalten (spart Rechenzeit und Akku).
const VIEWS = {
  heute: () => { renderDailyTip(); renderToday(); renderContent(); },
  wetter: () => renderHint('wetter', 'Eine Auszeit bei jedem Wetter:'),
  allergie: () => renderAllergy(), copd: () => renderCopd(), asthma: () => renderAsthma(),
  atmen: () => renderEx(), eis: () => renderIce() };
const TITLES = { heute:'Luft, Pollen und Wetter heute', wetter:'Wetter und Regenradar', allergie:'Pollen-Check bei Allergie', atmen:'Geführte Atemübungen', copd:'Tageshinweise bei COPD', asthma:'Tageshinweise bei Asthma', eis:'Eisbaden und Kaltwasserschwimmen' };
const WX = initWeather({ place: curPlace, go: v => go(v), onAir: () => onAir() });
let view = '';
const stale = new Set(Object.keys(VIEWS));
const paint = () => { if(stale.delete(view)) VIEWS[view](); };
// Stromsparen: Wetter und Wind lädt nur, wer sie gerade sieht. In den anderen Ansichten merkt sich die App das und holt es beim Wechsel nach.
const LIVE = ['heute', 'wetter', 'copd', 'asthma', 'eis'];
let due = false;
function weather(){ due = !LIVE.includes(view); if(!due) WX.update(); }
function show(v){
  if(!Object.keys(VIEWS).includes(v)) v = 'heute';
  if(v === view) return;
  if(breath) breath.stop(); if(ice) ice.stop();
  view = v; document.title = 'Atemwetter – ' + TITLES[v];
  Object.keys(VIEWS).forEach(k => { $('v-'+k).hidden = k !== v; });
  document.querySelectorAll('nav.tabs button').forEach(b => { if(b.dataset.view === v) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current'); });
  if(due) weather();
  paint(); WX.setOpen(v === 'wetter');
}
/** Wechselt die Ansicht und beginnt oben. */
function go(v){ if(location.hash.slice(1) !== v) location.hash = v; show(v); window.scrollTo(0,0); }
document.querySelectorAll('nav.tabs button').forEach(b => b.addEventListener('click', ()=>{ location.hash = b.dataset.view; show(b.dataset.view); }));
window.addEventListener('hashchange', ()=>show(location.hash.slice(1)));

/* ---------- Atemübungen ---------- */
// Eigener Programmteil (src/breath-ui.js), wird erst geladen, wenn jemand „Atmen“ öffnet
let breath = null, breathJob = null;
const busy = () => [breath, ice].find(x => x && x.running());              // läuft gerade eine Übung oder ein Bad?
const loadBreath = () => breathJob = breathJob || import('./breath-ui.js').then(m => breath = m.initBreath({ go, goRow, calm, profile: () => profile, hint: () => renderHint('atmen', 'Lust auf eine längere Atempause?') }), e => { breathJob = null; throw e; });
function renderEx(){ loadBreath().then(b => { $('ex-fail').hidden = true; b.render(); }, () => { $('ex-fail').hidden = false; stale.add('atmen'); }); }
/** Öffnet „Atmen“ mit einer bestimmten Übung. */
function exercise(id){ loadBreath().then(b => b.pick(id), () => {}); stale.add('atmen'); go('atmen'); }
$('ex-fail').addEventListener('click', renderEx);
/* ---------- Eisbad ---------- */
// Eigener Programmteil (src/ice-ui.js), wird erst geladen, wenn jemand „Eisbad“ öffnet
let ice = null, iceJob = null;
const loadIce = () => iceJob = iceJob || import('./ice-ui.js').then(m => ice = m.initIce({ esc, fold, goRow, hint: () => renderHint('eis', 'Lieber eine Auszeit ohne Kälte?'), hours: () => WX.hours(), murky: () => murky(today()), place: curPlace, profile: () => profile, water: waterTemps }), e => { iceJob = null; throw e; });
function renderIce(){ loadIce().then(i => i.render(), () => { stale.add('eis'); const m = $('v-eis'); m.replaceChildren(el('h1', 'h-small', 'Eisbaden'), el('button', 'btn ghost small', 'Eisbad nicht geladen. Nochmals versuchen', renderIce)); }); }

document.addEventListener('click', e => { const b = e.target.closest('.go-row'); if(b) b.dataset.ex ? exercise(b.dataset.ex) : go(b.dataset.go); });

/* ---------- Persönlicher Tagestipp und Morgen-Mitteilung ---------- */
let profile = {}; try { profile = JSON.parse(LS.get('aw-profile') || '{}') || {}; } catch(e){}
const tipPrefs = () => ({ profile, allergens: myAllergens.slice() });
let dtipSet = loadSettings();
const notifier = createNotifier({ push, pushKey: () => STATE.pushKey || '', place: curPlace, serverPlaceId: () => curPlace().nearId || curPlace().id, days: nextDays, prefs: tipPrefs });
let noteTimer = null;
const refreshNotes = () => { if(!dtipSet.on) return; clearTimeout(noteTimer); noteTimer = setTimeout(() => { if(today()) notifier.refresh(dtipSet); }, 1200); };
// Der Hinweis „kaum Luftaustausch“ stammt aus der Vorhersage vom Morgen: Er entfällt, sobald der gemessene Wind etwas anderes zeigt, und ab Mittag
const currentTip = () => { const t = today(), i = t && t.inversion; return dailyTip(i && i.level === 'stark' && (hourNow() >= 12 || !stuck()) ? { ...t, inversion: { ...i, level: 'leicht' } } : t, tipPrefs(), curPlace().name); };
function renderDailyTip(){
  if(!today()){ $('hint-dtip').hidden = true; return; }
  const t = currentTip();
  $('dtip').className = 'dtip' + (t.level > 1 ? ' l' + t.level : '');
  $('dtip-eyebrow').textContent = 'Dein Tagestipp · ' + curPlace().name;
  $('dtip-title').textContent = t.title; $('dtip-text').textContent = t.text;
  $('dtip-ex').textContent = 'Übung für heute: ' + t.ex.name; $('dtip-ex').dataset.ex = t.ex.id;
  press($('dtip-prof'), c => profile[c.dataset.p]);
  $('dtip-on').checked = dtipSet.on; $('dtip-hour').value = String(dtipSet.hour);
  renderDtipPartner(t);
}
// Dezenter MAYOKA-Hinweis beim Tagestipp: nur in der App, nur an passenden Tagen, nur in der Nähe von Dornbirn,
// höchstens alle 3 Tage, als Partner-Angebot gekennzeichnet und für den Tag ausblendbar.
function renderDtipPartner(t){
  const box = $('hint-dtip'), p = STATE.partner || {}, day = todayKey(), cp = curPlace();
  const dorn = PLACES.find(q => q.id === 'dornbirn'), near = !!dorn && distKm(cp.lat, cp.lon, dorn.lat, dorn.lon) <= 45;
  const last = LS.get('aw-dtip-p-last'), recent = last && last !== day && (new Date(day) - new Date(last)) / 864e5 < 3;
  const line = partnerLine(t);
  if(!line || !near || recent || !/mayoka/i.test(p.name || '') || p.showHints === false || LS.get('aw-hint-dtip') === day){ box.hidden = true; return; }
  LS.set('aw-dtip-p-last', day);
  fillHint(box, 'aw-hint-dtip', '', line, 'Eine Wellness-Ergänzung für deine Auszeit. Kein Ersatz für ärztliche Behandlung.');
}
function dtipHelp(){
  const pf = notePlatform(), h = $('dtip-on-help'), link = (page, text) => { const a = el('a', '', text); a.href = page; return a; };
  if(pf === 'native-old') h.replaceChildren('Für Mitteilungen braucht es ein kurzes App-Update (deine Einstellungen bleiben erhalten): ', link('https://github.com/wolfgangtiefenthaler78-sys/atemwetter/releases/latest/download/atemwetter.apk', 'Jetzt aktualisieren'), '. Die heruntergeladene Datei antippen und „Aktualisieren“ wählen. Bis dahin erscheint der Tipp beim ersten Öffnen am Morgen.');
  else if(pf === 'ios-browser') h.replaceChildren('Am iPhone kommen Mitteilungen, wenn Atemwetter auf dem Home-Bildschirm liegt: ', link(SITE_URL + 'iphone.html', 'So geht’s'), '. Bis dahin erscheint der Tipp beim ersten Öffnen am Morgen.');
  else h.textContent = pf === 'none' ? 'Dieser Browser kann keine Mitteilungen anzeigen. Der Tipp erscheint dann beim ersten Öffnen am Morgen.'
    : 'Der Tagestipp erscheint am Morgen auf deinem Handy oder PC, auch wenn Atemwetter geschlossen ist. Jederzeit wieder abschaltbar.';
}
$('dtip-set-btn').addEventListener('click', () => { const open = $('dtip-set').hidden; $('dtip-set').hidden = !open; $('dtip-set-btn').setAttribute('aria-expanded', String(open)); if(open) dtipHelp(); });
$('dtip-prof').addEventListener('click', e => { const c = e.target.closest('.chip'); if(!c) return;
  profile[c.dataset.p] = !profile[c.dataset.p]; LS.set('aw-profile', JSON.stringify(profile)); renderDailyTip(); refreshNotes(); });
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
  renderAll(); fill();                                     // gemerkte Werte sofort zeigen, wenn nötig im Hintergrund auffrischen
  return true;
}
// Suche ohne Rücksicht auf Punkte, Bindestriche und Umlaute: „st gallen“, „goetzis“ und „gotzis“ finden den Ort
const plain = s => s.toLowerCase().replace(/ß/g,'ss').normalize('NFD').replace(/[^a-z0-9]/g,''), spell = s => plain(s.toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue'));
const PIN = $('place-btn').querySelector('.pin').outerHTML;   // dieselbe Nadel wie oben
function renderPlaces(){
  const q = plain($('place-search').value), groups = {};
  PLACES.filter(p => !q || [p.name, p.region || ''].some(s => plain(s).includes(q) || spell(s).includes(q))).forEach(p => { const r = p.region || 'Orte'; (groups[r] = groups[r] || []).push(p); });
  $('place-list').innerHTML = Object.keys(groups).map(g => '<div class="place-group"><div class="eyebrow">'+esc(g)+'</div><div class="chips">'+groups[g].map(p => '<button class="chip" type="button" data-id="'+esc(p.id)+'" aria-pressed="'+(p.id===placeId)+'">'+(p.id===placeId ? PIN : '')+esc(p.name)+'</button>').join('')+'</div></div>').join('') || '<p class="muted">Kein Ort gefunden. Versuche einen größeren Ort in der Nähe.</p>';
}
$('place-list').addEventListener('click', async e => { const b = e.target.closest('.chip'); if(!b) return;
  if($('auto-loc').checked){ $('auto-loc').checked = false; LS.set('aw-auto', null); $('auto-status').className = 'status'; $('auto-status').textContent = 'Automatik ausgeschaltet, weil du einen Ort gewählt hast.'; }
  if(b.dataset.id === placeId || await setPlace(b.dataset.id)) closePicker(); });
$('place-search').addEventListener('input', renderPlaces);
/** Die Liste ist lang: gleich beim Öffnen dorthin rollen, wo der gewählte Ort steht */
function showChosen(){ const l = $('place-list'), on = l.querySelector('[aria-pressed="true"]'); if(on) l.scrollTop = on.offsetTop - l.offsetTop - (l.clientHeight - on.offsetHeight) / 2; }
// Am Handy nicht gleich die Tastatur öffnen: Sie würde die Standort-Suche und die Liste verdecken
function openPicker(){ $('picker').hidden = false; $('place-btn').setAttribute('aria-expanded','true'); $('place-search').value = ''; $('place-status').textContent = ''; renderPlaces(); showChosen(); (matchMedia('(pointer: fine)').matches ? $('place-search') : $('picker')).focus({ preventScroll: true }); }
function closePicker(){ if($('picker').hidden) return; const inside = $('picker').contains(document.activeElement); $('picker').hidden = true; $('place-btn').setAttribute('aria-expanded','false'); if(inside) $('place-btn').focus({ preventScroll: true }); }
$('place-btn').addEventListener('click', () => $('picker').hidden ? openPicker() : closePicker());
$('picker-close').addEventListener('click', closePicker);
document.addEventListener('keydown', e => { if(e.key !== 'Escape') return; if(!$('dtip-pop').hidden) $('dtip-pop').hidden = true; else closePicker(); });

/* ---------- Genauer Standort (nur nach Zustimmung, bleibt auf dem Gerät) ---------- */
const IOS = native ? native.ios : /iPhone|iPad|iPod/.test(navigator.userAgent);
function geoHelp(code){
  if(code===1) return native
    ? 'Die App darf deinen Standort nicht verwenden. So erlaubst du es: ' + (IOS ? 'Einstellungen › Apps › Atemwetter › Standort › „Beim Verwenden der App“.' : 'Android-Einstellungen › Apps › Atemwetter › Berechtigungen › Standort › „Nur während der Nutzung“.')
    : IOS ? 'Dein iPhone blockiert den Standort für Atemwetter. So erlaubst du es: Einstellungen › Datenschutz & Sicherheit › Ortungsdienste › Safari-Websites. Dann die Seite neu laden.'
    : 'Dein Browser blockiert den Standort für diese Seite. So erlaubst du es: links neben der Adresse auf das Schloss tippen › Standort › Zulassen. Dann die Seite neu laden.';
  if(code===2) return 'Der Standort ist am Gerät gerade nicht verfügbar. Ist der Standortdienst (GPS) eingeschaltet? Am Handy: von oben wischen › „Standort“ antippen.';
  return 'Die Standortbestimmung hat zu lange gedauert. Am besten im Freien oder mit eingeschaltetem WLAN nochmals versuchen.';
}
function nearest(lat, lon){ let p = null, km = 1e9; PLACES.forEach(q => { if(q.id === 'gps') return; const d = distKm(lat, lon, q.lat, q.lon); if(d < km){ km = d; p = q; } }); return { p, km }; }
/** Werte für den genauen Punkt als eigener „Ort“ ganz vorn. Pollen, Seehöhe und Wochentipp kommen vom nächsten Ort der Liste. */
function putGps(g){
  const { p: near, km } = nearest(g.lat, g.lon), i = PLACES.findIndex(q => q.id === 'gps'); if(i >= 0) PLACES.splice(i, 1);
  PLACES.unshift({ id: 'gps', region: 'Dein Standort', name: km < 25 ? 'Bei ' + near.name : 'Mein Standort', lat: g.lat, lon: g.lon, elev: near.elev, nearId: near.id, farId: km < 40 ? near.id : null, farName: near.name,
    days: withPollen(g.days, km < 40 ? near.days : null), updated: g.updated, tip: km < 25 ? near.tip : null });
  placeId = 'gps'; autoInfo = 'automatisch';
}
async function showPosition(lat, lon){
  const my = ++turn, st = $('auto-status'), { p: near, km } = nearest(lat, lon), dist = Math.max(1, Math.round(km));
  st.className = 'status'; st.textContent = 'Live-Daten für deinen Standort werden geladen …';
  const around = loadPlace(near).catch(() => {});
  try {
    const g = await loadGps(lat, lon); await around;
    if(my !== turn) return;
    putGps(g); renderAll();
    st.textContent = 'Live-Daten für deinen genauen Standort' + (km < 40 ? ' (bei ' + near.name + ')' : '') + '.';
  } catch(e){
    console.warn('Standortwerte nicht erreichbar', e); await around;
    if(my !== turn) return;
    if(todayOf(near) && await setPlace(near.id, true)){ autoInfo = 'automatisch'; renderAll(); st.textContent = 'Standort erkannt. Angezeigt wird der nächste Ort: ' + near.name + ' (etwa ' + dist + ' km). Live-Daten für den genauen Punkt sind gerade nicht erreichbar.'; }
    else { st.className = 'status err'; st.textContent = 'Standort erkannt. Die Werte dafür sind gerade nicht erreichbar.'; retryLink(st); }
  }
}
function retryLink(st){ const b = el('button', 'linkish', 'Nochmals versuchen', () => locate(true)); b.style.marginLeft = '6px'; st.append(' ', b); }
let locating = false;
function locate(manual){
  const st = $('auto-status'), asked = turn; st.className = 'status'; st.textContent = 'Standort wird ermittelt …';
  $('locate-now').disabled = locating = true;
  const getPos = native ? native.getPosition : (ok, fail, o) => navigator.geolocation.getCurrentPosition(ok, fail, o);
  const done = async pos => {
    $('locate-now').disabled = locating = false;
    if(asked !== turn){ st.textContent = ''; return; }     // inzwischen selbst einen Ort gewählt
    await showPosition(pos.coords.latitude, pos.coords.longitude);
    if(manual) setTimeout(() => { if(!st.classList.contains('err')) closePicker(); }, 1600);
  };
  const failed = err => {
    $('locate-now').disabled = locating = false;
    const code = err && err.code || 2;
    st.className = 'status err'; st.textContent = geoHelp(code);
    if(code !== 1) retryLink(st);
    if(err && err.detail){ const d = el('small', 'muted', 'Technischer Hinweis: ' + err.detail); d.style.display = 'block'; st.append(d); }
    if(code === 1){ $('auto-loc').checked = false; LS.set('aw-auto', null); }
  };
  // erst schnell und sparsam (WLAN/Mobilfunk), dann – falls das nicht klappt – mit GPS.
  // Stromsparen: GPS nur, wenn man selbst auf „Meinen Standort verwenden“ tippt; automatisch reicht ein bis zu 2 Stunden alter Standort.
  getPos(done, err => {
    if((err && err.code === 1) || !manual) return failed(err);
    getPos(done, failed, { enableHighAccuracy: true, timeout: 25000, maximumAge: 5*60*1000 });
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: (manual ? 30 : 120)*60*1000 });
}
$('locate-now').addEventListener('click', () => locate(true));
$('auto-loc').addEventListener('change', () => {
  if($('auto-loc').checked){ LS.set('aw-auto', '1'); locate(false); }
  else { LS.set('aw-auto', null); $('auto-status').className = 'status'; $('auto-status').textContent = 'Automatik ausgeschaltet.'; if(placeId === 'gps'){ autoInfo = ''; setPlace(LS.get('aw-place') || DEFAULT_PLACE, true); } }
});
async function initGeo(){
  if(!('geolocation' in navigator) && !native) return;
  $('auto-box').hidden = false;
  const auto = LS.get('aw-auto') === '1'; $('auto-loc').checked = locating = auto;
  let state = 'prompt';
  try{ if(!native && navigator.permissions) state = (await navigator.permissions.query({ name: 'geolocation' })).state; }catch(e){}
  if(state === 'denied'){ $('auto-loc').checked = locating = false; $('auto-status').className = 'status err'; $('auto-status').textContent = geoHelp(1); return; }
  if(auto) locate(false);
}

/* ---------- Auffrischen ---------- */
/** Holt die Werte des gewählten Ortes, wenn sie fehlen oder alt sind, und zeichnet nur bei Änderungen neu. */
async function fill(force){
  const p = curPlace(), my = turn;
  if(p.id === 'gps'){
    if(locating) return;
    if(force || !today() || Date.now() - new Date(p.updated) > 3*36e5) return LS.get('aw-auto') === '1' ? locate(false) : showPosition(p.lat, p.lon);
    const near = PLACES.find(q => q.id === p.nearId), g = savedGps();   // sonst nur Pollen und Wochentipp vom nächsten Ort
    if(near && g && await loadPlace(near).catch(() => false) && my === turn){ putGps(g); renderAll(); }
    return;
  }
  if(!todayOf(p)){ loading = true; renderAll(); }
  let changed = loading; try { changed = await loadPlace(p, force) || loading; } catch(e){}
  loading = false;
  if(my === turn && changed) renderAll();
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
async function refresh(timer){
  if(document.visibilityState === 'hidden') return;
  const texts = !timer || shownHour !== hourNow();         // Orte und Partner-Texte ändern sich selten: bei offener App genügt einmal je Stunde
  if(shownDay && shownDay !== todayKey()) renderAll();     // seit gestern offen: sofort auf den neuen Tag umstellen
  else {
    if(shownHour !== hourNow()){ shownHour = hourNow(); if(view === 'heute') renderToday(); else stale.add('heute'); }   // „Jetzt“ gilt für die laufende Stunde
    weather();
  }
  const [base] = await Promise.all([texts && loadBase(), fill()]);
  if(base) applyBase();
  maybePopup();
}
// Solange die App zu sehen ist, sieht sie einmal je Viertelstunde nach neuen Werten: So oft gibt es neue Messungen und Regendaten.
// Stromsparen: Im Hintergrund und im Datensparmodus des Handys ruht der Wecker, und während einer Atemübung oder eines Eisbads lädt nichts nach.
let wake = null;
function watch(){
  clearTimeout(wake); if(document.visibilityState === 'hidden' || (navigator.connection && navigator.connection.saveData)) return;
  const quarter = 15 * 6e4, next = quarter - (Date.now() - 2.5 * 6e4) % quarter + Math.random() * 3e4;       // 2,5 bis 3 Minuten nach der vollen Viertelstunde, siehe slot() in weather.js
  wake = setTimeout(() => { if(busy()) due = true; else refresh(true); watch(); }, next);
}
document.addEventListener('visibilitychange', () => { watch(); if(document.visibilityState === 'hidden') return; const b = busy(); if(b) b.awake(); refresh(); });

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
if(LS.get('aw-auto') === '1'){ const g = savedGps(); if(g) putGps(g); }        // letzter Standort von heute: sofort zeigen, ohne Umweg über einen anderen Ort
window.__AW = { curPlace };
loading = !today(); shownDay = todayKey(); shownHour = hourNow();
$('foot-version').textContent = 'Version ' + __VERSION_NAME__;                 // scripts/version.mjs, gleiche Nummer für Website und Apps
renderHead(); show(location.hash.slice(1)); refreshNotes();
// In den installierten Apps und am Home-Bildschirm die Hinweise „Fürs iPhone“ / „Android-App“ ausblenden
if(native || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true){ $('foot-iphone').hidden = true; $('foot-android').hidden = true; }
initGeo(); initAdmin(); refresh(); watch();
}
