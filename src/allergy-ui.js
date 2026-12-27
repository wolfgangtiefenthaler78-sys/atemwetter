/* Atemwetter – Ansicht „Allergie“: Pollen-Check, Auswahl der Arten, die nächsten drei Tage, Blüh-Kalender. Katalog der Arten: src/pollen.js.
   Eigener Programmteil, geladen beim ersten Öffnen. Kein Zeitgeber, kein Abruf: Die Tageswerte sind schon da. */
import { POLLEN_NAMES, pollenLevel, SEASON_GROUPS, SEASON, SEASON_BY, MN, MS, phase, peakName } from './pollen.js';
import { calmHour, viennaToday as todayKey } from './tips.js';

/** @param ctx { arts(): gewählte Arten, toggle(Art), … } aus app.js */
export function initAllergy({ arts, calm, curPlace, dayName, fmt, fold, hint, hourNow, markVerdict, monthNow, myModel, nextDays, press, profile, shortDay, today, toggle }){
const $ = id => document.getElementById(id);
let seasonAll = false;
let seasonSel = null;  // vom Nutzer gewählter Monat (Schieberegler); null = aktueller Monat
let seasonOpen = null; // aufgeklappte Pollenart
function seasonDetail(P, selM, isNow){
  const id = 'sd-'+P.id;
  const ph = phase(P, selM), pkTxt = P.pk.map(m=>MN[m]).join(' und ');
  const strip = MS.map((x,i)=>'<span class="ph ph'+phase(P,i)+(i===selM?' sel':'')+'"></span>').join('');
  const axis = MS.map((x,i)=>'<span'+(i===selM?' class="sel"':'')+'>'+x[0]+'</span>').join('');
  const mon = isNow ? 'jetzt im '+MN[selM] : 'im '+MN[selM];
  let box;
  if(ph===2) box = '<div class="sd-box w2"><b>Warnung: '+peakName(P)+' '+mon+'</b><span>'+(isNow?'Jetzt':'In dieser Zeit')+' fliegen die meisten '+P.pn+'. Zeit draußen gut planen. Tagsüber kurz und kräftig lüften. Deine Medikamente bereithalten.</span></div>';
  else if(ph===1){ const before = selM < P.pk[0]; box = '<div class="sd-box w1"><b>Aktiv: '+P.n+' fliegt '+mon+'</b><span>'+(before ? 'Die Saison beginnt. Am stärksten wird es meist im '+pkTxt+'.' : 'Die stärkste Zeit ist vorbei. Es fliegen langsam weniger Pollen.')+'</span></div>'; }
  else { const nx = (P.ms[0]-selM+12)%12; box = '<div class="sd-box w0"><b>Ruht '+mon+'</b><span>Die Saison beginnt meist im '+MN[P.ms[0]]+(nx?' (in '+nx+' Monat'+(nx>1?'en':'')+')':'')+'. Am stärksten im '+pkTxt+'.</span></div>'; }
  let day = '';
  if(isNow){
    const d = today();
    if(P.k && !(d && d.pollen)) day = '<p class="sd-today muted">Für heute gibt es noch keine Pollenwerte.</p>';
    else if(P.k){ const v = d.pollen[P.k]||0, L = pollenLevel(P.k, v);
      day = '<p class="sd-today"><span class="dot" style="background:'+L.c+'"></span>Heute in '+curPlace().name+' laut Modell: <b>'+L.name+'</b>'+(v>=1?' <span class="num muted">('+fmt(v)+' Pollen/m³)</span>':'')+'</p>'; }
    else day = '<p class="sd-today muted">Für '+P.n+' gibt es keine Tageswerte. Atemwetter zeigt nur die übliche Blütezeit.</p>';
  }
  return '<div class="sd" id="'+id+'">'+
    '<div class="sd-strip" aria-hidden="true">'+strip+'</div><div class="sd-axis" aria-hidden="true">'+axis+'</div>'+
    '<div class="sd-legend" aria-hidden="true"><span><i class="ph ph0"></i>ruht</span><span><i class="ph ph1"></i>fliegt</span><span><i class="ph ph2"></i>'+peakName(P)+'</span></div>'+
    '<p class="sd-pot">Löst Allergien aus: <b>'+['','selten','manchmal','oft'][P.pot]+'</b>'+(P.g===3?' · Pilzsporen':'')+'</p>' + box + day + (P.note?'<p class="muted sd-note">'+P.note+'</p>':'') + '</div>';
}
/** Stand einer Art im Blüh-Kalender: [Wort, Klasse] */
function calState(P, m, isNow){
  const ph = phase(P, m), nextIn = (P.ms[0] - m + 12) % 12;
  return ph===2 ? [peakName(P),'peak'] : ph===1 ? [isNow?'fliegt jetzt':'fliegt','on'] : nextIn > 0 && nextIn <= 2 ? ['ab '+MN[P.ms[0]],'soon'] : ['ruht','off'];
}
let restOpen = false;  // „Ruhen im …“ im Blüh-Kalender aufgeklappt
function renderSeason(){
  // Saisonkalender als einfache Liste mit Monats-Schieberegler; Antippen einer Pollenart klappt die Jahresübersicht auf
  const nowM = monthNow(), selM = seasonSel==null ? nowM : seasonSel, isNow = selM===nowM;
  const mine = arts().length && !seasonAll, list = mine ? SEASON.filter(P=>arts().includes(P.id)) : SEASON;
  const flying = list.filter(P=>P.ms.includes(selM) && (mine || P.pot>=2)).map(P=>P.n);
  $('al-month').value = selM;
  $('al-month').setAttribute('aria-valuetext', MN[selM] + (isNow?' (jetzt)':''));
  $('al-month-out').innerHTML = '<b>'+MN[selM]+'</b>'+(isNow?' · jetzt':'')+'<br><small>'+(flying.length ? (mine?'Es fliegen: ':'Wichtig: ')+flying.join(', ') : (mine?'Keine deiner Arten in Saison':'Kaum Pollen in der Luft'))+'</small>';
  $('al-month-now').hidden = isNow;
  $('al-sfilter').hidden = !arts().length;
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
  if(arts().length && !arts().includes(id)) seasonAll = true;
  renderSeason();
  const nb = seasonRow(id); if(!nb) return;
  const r = nb.closest('.s-row'); r.scrollIntoView({behavior: calm() ? 'auto' : 'smooth', block:'center'});
  nb.focus({preventScroll:true});
  r.classList.add('flash'); setTimeout(()=>r.classList.remove('flash'), 1600); });
$('al-month').addEventListener('input', e=>{ seasonSel = Number(e.target.value); renderSeason(); });
$('al-month-now').addEventListener('click', ()=>{ seasonSel = null; renderSeason(); $('al-month').focus(); });
// „Die nächsten drei Tage“: Tabelle nur mit Arten, für die es Tageswerte gibt (Copernicus). Arten aus dem Blüh-Kalender stehen darunter mit einer Angabe je Art.
function renderPollenTable(days, modelKeys){
  const hasModel = days.some(d=>d.pollen) && modelKeys.length, m = monthNow(), own = arts().length;
  const cal = (own ? arts().map(k=>SEASON_BY[k]) : SEASON.filter(P=>P.pot>=2 && P.ms.includes(m))).filter(P=>!hasModel || !P.k).sort((a,b)=>phase(b,m)-phase(a,m));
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
  const own = more.filter(P=>arts().includes(P.id));
  document.querySelector('#al-more small').textContent = own.length ? 'Gewählt: '+own.map(P=>P.n).join(', ') : 'Zum Beispiel Hasel, Esche, Eiche, Roggen, Schimmelpilze';
}
function renderAllergy(){
  // Ohne Tageswerte bleibt der Blüh-Kalender: dann drei Tage nur nach Datum
  const real = nextDays(), days = real.length ? real : [0,1,2].map(n => ({ date: new Date(Date.now()+n*864e5).toLocaleDateString('sv-SE',{timeZone:'Europe/Vienna'}) }));
  const t = real.find(d=>d.date===todayKey()) || {}, sel = myModel(), m = monthNow();
  const keys = arts().length ? sel : Object.keys(POLLEN_NAMES);   // Arten mit Tageswerten
  allergyChips(); press($('al-chips'), c => arts().includes(c.dataset.k));
  $('al-care').textContent = profile().allergy ? 'Pollen zählen beim Tagestipp, bei Asthma und beim Eisbad.' : arts().length ? 'Ausgeschaltet: Deine gewählten Arten zählen gerade nicht beim Tagestipp.' : 'Dann zählen Pollen auch beim Tagestipp, bei Asthma und beim Eisbad.';
  $('al-date').textContent = 'Pollen-Check · ' + curPlace().name + ' · ' + dayName(todayKey());
  $('al-pill').textContent = arts().length ? 'Deine Auswahl: ' + arts().length + (arts().length===1?' Art':' Arten') : 'Alle Pollenarten';
  const names = list => list.map(P=>P.n+(P.pk.includes(m)?' ('+peakName(P)+')':'')).join(', ');
  const watch = arts().length ? arts().map(k=>SEASON_BY[k]) : SEASON.filter(P=>P.pot>=2);
  if(t.pollen == null || !keys.length){
    const inSeason = watch.filter(P=>P.ms.includes(m)), top = inSeason.filter(P=>P.pk.includes(m)), peak = top.length > 0, heat = m >= 9 || m <= 3 ? ' In der Heizzeit stören eher Hausstaub-Milben oder Schimmel in der Wohnung.' : '';
    const color = peak ? 'var(--q6)' : inSeason.length ? 'var(--q3)' : 'var(--q1)';
    $('al-verdict').textContent = peak ? peakName(...top) : inSeason.length ? 'Saison läuft' : 'Außerhalb der Saison';
    $('al-dot').style.background = color; markVerdict('al-verdict', color);
    $('al-lede').textContent = inSeason.length
      ? 'Laut Kalender ist jetzt meist Saison für ' + names(inSeason) + '.' + (t.pollen == null ? ' Tageswerte gibt es beim Österreichischen Pollenwarndienst.' : '')
      : 'Für ' + (arts().length ? 'deine Auswahl' : 'die wichtigsten Pollenarten') + ' ist laut Kalender gerade keine Saison.' + heat;
    renderPollenTable(days, []);
    $('al-times-text').textContent = 'In der Pollenzeit kurz und kräftig lüften. Nach Regen sind oft weniger Pollen in der Luft. Feinstaub und Luftaustausch findest du unter „Heute“.';
  } else {
    const calNow = watch.filter(P=>!P.k && P.ms.includes(m));
    const calTxt = calNow.length ? ' Laut Kalender '+(arts().length?'außerdem ':'')+'in Saison: '+names(calNow)+'.' : '';
    const worst = keys.map(k=>pollenLevel(k, t.pollen[k]||0)).sort((a,b)=>b.i-a.i)[0];
    const V = ['Pollenfreier Tag','Geringe Belastung','Mäßige Belastung','Hohe Belastung'];
    const LED = ['Laut Vorhersage fliegen heute kaum Pollen'+(arts().length?' deiner Arten':'')+'. ',
      'Es fliegen einzelne Pollen. Sehr empfindliche Menschen spüren vielleicht leichte Beschwerden.',
      'Es fliegen spürbar viele Pollen. Mit Allergie: Zeit draußen gut planen und die Medikamente bereithalten.',
      'Es fliegen sehr viele Pollen. Nur kurz ins Freie gehen. Fenster tagsüber eher geschlossen lassen.'];
    const offSeason = worst.i===0 && (m>=9 || m<=0);
    $('al-verdict').textContent = V[worst.i]; $('al-dot').style.background = worst.c; markVerdict('al-verdict', worst.c);
    $('al-lede').textContent = (LED[worst.i].trim() + calTxt + (offSeason && !calNow.length ? ' Die Pollen-Saison ruht gerade. In der Heizzeit stören eher Hausstaub-Milben oder Schimmel in der Wohnung.' : '')).trim();
    renderPollenTable(days, keys);
    // beste Lüftzeit aus Stundenwerten
    const h0 = hourNow(), late = h0 >= 19 && real[1] && real[1].pollen_hourly, ph = (late ? real[1] : t).pollen_hourly || {}, when = late ? 'Morgen' : 'Heute';
    const sums = Array.from({ length: 24 }, (_, h) => keys.reduce((a,k)=>a+((ph[k]||[])[h]||0),0)), best = calmHour(sums, late ? 6 : Math.min(19, Math.max(6, h0)));
    $('al-times-text').textContent = Math.max(...sums) < 1 ? when+' stören keine Pollen. Lüften und Rausgehen geht jederzeit. Feinstaub und Luftaustausch findest du unter „Heute“.'
      : best ? 'Laut Vorhersage fliegen '+when.toLowerCase()+' gegen '+best.lo+' Uhr am wenigsten Pollen. Die meisten Pollen fliegen gegen '+best.hi+' Uhr. Dann besser drinnen bleiben. Die beste Zeit zum Lüften steht unter „Heute“. Dort zählen auch Regen, Wind und Feinstaub.'
      : 'Laut Vorhersage fliegen '+when.toLowerCase()+' den ganzen Tag ähnlich viele Pollen. Am besten kurz und kräftig lüften.';
  }
  hint();
  renderSeason();
}
$('al-chips').addEventListener('click', e=>{ const b=e.target.closest('.chip'); if(b) toggle(b.dataset.k); });
return { render: renderAllergy };
}
