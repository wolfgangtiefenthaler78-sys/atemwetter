/* Atemwetter – Ansicht „Wetter“ und die Wetterzeile auf „Heute“.
   Stromsparen: kein Zeitgeber. Geladen wird beim Öffnen, Ortswechsel und Zurückkehren, und nur, was veraltet ist (siehe weather.js).
   Die Regenkarte lädt erst, wenn man zu ihr kommt; Abspielen läuft einmal durch und nur auf Knopfdruck. */
import { load, onPart, cached, build, sky, outlook, uvBand, local, station, DRY } from './weather.js';

const $ = id => document.getElementById(id);
const n0 = x => String(Math.round(x) || 0).replace('-', '−'), n1 = x => x.toLocaleString('de-AT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const deg = x => x == null ? '–' : n0(x) + '°', kmh = x => n0(x * 3.6) + ' km/h';
const hm = t => local(t).time;
const CLOUD = '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 10.6 3.8 3.8 0 0 0 7 18Z"/>', UP = '<path d="M7 14h10a3.6 3.6 0 0 0 .4-7.2A5.4 5.4 0 0 0 7 7.6 3.3 3.3 0 0 0 7 14Z"/>';
const RAYS = '<path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3 7 7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/>';
const ICON = {
  sun: '<circle cx="12" cy="12" r="4.2"/>' + RAYS, moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>', cloud: CLOUD, none: UP + '<path d="M8 19h8"/>',
  'sun-cloud': '<path d="M8.2 8.2A3.4 3.4 0 0 1 14 5.6M10.8 1.6v1.6M4.6 4.2l1.1 1.1M17 4.2l-1.1 1.1M2.8 10h1.6"/><path d="M8 19.5h9a3.6 3.6 0 0 0 .4-7.2A5.4 5.4 0 0 0 7.4 13 3.3 3.3 0 0 0 8 19.5Z"/>',
  'moon-cloud': '<path d="M9 8.5A5 5 0 0 1 12 2.8a4.6 4.6 0 0 0 5.6 5.4"/><path d="M8 19.5h9a3.6 3.6 0 0 0 .4-7.2A5.4 5.4 0 0 0 7.4 13 3.3 3.3 0 0 0 8 19.5Z"/>',
  rain: UP + '<path d="m8.5 17-1 3M12.5 17l-1 3M16.5 17l-1 3"/>', snow: UP + '<path d="M8 17.5v.01M12 17.5v.01M16 17.5v.01M10 20.5v.01M14 20.5v.01" stroke-width="2.6"/>' };
const icon = (k, size) => '<svg class="wx-ic" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[k] || CLOUD) + '</svg>';
const rainClass = mm => mm < 0.5 ? 1 : mm < 2 ? 2 : mm < 5 ? 3 : mm < 15 ? 4 : 5;

/** @param ctx { place(): gewählter Ort, places(): alle Orte, go(Ansicht): Ansicht öffnen } */
export function initWeather({ place, places, go }){
  let w = null, busy = false, failed = false, open = false, seen = false, radar = null, radarFor = '', frame = 0, playing = null, R = null;
  const keyOf = p => p.lat.toFixed(2) + ',' + p.lon.toFixed(2);

  async function update(retry){
    const p = place(), k = keyOf(p);
    busy = document.visibilityState === 'visible'; failed = false; draw(p);
    if(!busy) return;
    let c = null; try { c = await load(p, retry); } catch(e){}
    if(keyOf(place()) !== k) return;                    // inzwischen anderer Ort gewählt
    busy = false; failed = !c || !!(c.nowErr || c.fcErr); draw(p);
    if(open && seen) loadMap();
  }

  onPart(() => { if(busy) draw(place()); });

  function draw(p){
    const c = cached(p); w = build(p, c);
    const now = w.now, uv = w.uv, line = $('wx-line');
    // Zeile auf „Heute“
    const wait = busy && !now && !w.outFc;              // Platz freihalten, damit beim Eintreffen nichts springt
    const soon = busy && !!now && !w.hours.length && !w.outFc;   // Messwerte sind da, die Vorhersage lässt noch auf sich warten
    line.hidden = !now && !wait; line.classList.toggle('wait', wait || soon); $('v-wetter').classList.toggle('wait', wait);
    if(wait){ $('wx-line-ic').innerHTML = ''; $('wx-line-t').textContent = 'Wetter'; $('wx-line-s').textContent = 'Wird geladen …'; }
    if(now){ $('wx-line-ic').innerHTML = icon(now.icon, 30); $('wx-line-t').textContent = deg(now.temp) + ' · ' + now.text; 
      $('wx-line-s').textContent = soon ? 'Die Vorhersage wird geladen …' : (outlook(w) || 'Die Vorhersage ist gerade nicht erreichbar.') + (uv.clear ? ' UV-Index bei klarem Himmel: ' : ' UV-Index heute: ') + uv.max + ' (' + uvBand(uv.max).name + ').'; }
    if(!open) return;
    // Jetzt
    $('wx-eyebrow').textContent = p.name + (w.at ? ' · Stand ' + hm(w.at) + ' Uhr' : '');
    $('wx-now').hidden = !now;
    if(now){
      $('wx-ic').innerHTML = icon(now.icon, 64); $('wx-temp').textContent = deg(now.temp); $('wx-text').textContent = now.text;
      const s = station(p);
      $('wx-src').textContent = now.st ? 'Gemessen um ' + hm(now.t) + ' Uhr, Station ' + now.st : !s ? 'Berechnet, keine Messstation in der Nähe'
        : 'Berechnet. ' + (busy ? 'Messwerte werden geladen …' : 'Die Station ' + s.name + ' liefert gerade keine Werte.');
      $('wx-more').textContent = [now.wind != null && 'Wind ' + kmh(now.wind), now.gust != null && 'Böen bis ' + kmh(now.gust), now.rh != null && 'Luftfeuchte ' + n0(now.rh) + ' %', now.rr > 0 && 'Regen ' + n1(now.rr) + ' mm in 10 Minuten'].filter(Boolean).join(' · ');
    }
    const st = $('wx-status'), none = !now && w.outFc;
    st.className = failed && !now ? 'status err' : 'status';
    st.textContent = busy && !now ? 'Das Wetter wird geladen …' : none ? 'Für diesen Ort haben wir leider keine Wetterdaten. Den UV-Index rechnen wir trotzdem aus.'
      : soon ? '' : busy && now && !w.rain && !w.outNow ? 'Genauere Regenwerte werden noch geladen …'
      : failed ? (now ? w.hours.length ? 'Neue Werte konnten nicht geladen werden. Du siehst den letzten Stand.' : 'Die Vorhersage kann gerade nicht geladen werden.' : 'Das Wetter kann gerade nicht geladen werden.') : '';
    st.hidden = !st.textContent; $('wx-retry').hidden = !failed || busy;
    // Die nächsten 12 Stunden: Temperatur, Regenmenge, Wahrscheinlichkeit
    const h12 = w.hours.slice(0, 12), top = Math.max(2, ...h12.map(h => h.rain)); $('wx-12').hidden = !h12.length && !soon; $('wx-12').classList.toggle('wait', soon);
    $('wx-12-t').textContent = soon ? 'Die Vorhersage wird geladen …' : outlook(w);
    const pct = h => h.prob == null ? '–' : h.prob === 0 ? '<10' : h.prob + '+';
    $('wx-12-l').innerHTML = h12.map((h, i) => {
      const s = i ? sky({ mm: h.prob === 10 ? 0 : h.rain, type: h.type, tcc: h.tcc, day: h.day }) : now, wet = h.rain >= DRY;
      const say = (i ? h.hour + ' Uhr' : 'Jetzt') + ': ' + deg(h.temp) + ', ' + s.text + (wet ? ', ' + (h.prob === 10 ? 'möglich bis ' : 'etwa ') + n1(h.rain) + ' Millimeter' : ', kein Regen');
      return '<li title="' + say + '"><span class="sr">' + say + '</span><span aria-hidden="true"><b>' + (i ? h.hour : 'Jetzt') + '</b>' + icon(s.icon, 20) + '<span class="t">' + deg(h.temp) + '</span>' +
        '<span class="bar"><i class="r' + rainClass(h.rain) + (h.prob === 10 ? ' maybe' : '') + '" style="height:' + (wet ? Math.max(22, Math.sqrt(h.rain / top) * 100) : 0) + '%"></i></span><small' + (wet && h.prob !== 10 ? ' class="on"' : '') + '>' + (wet ? h.rain < 9.95 ? n1(h.rain) : n0(h.rain) : '0') + '</small><small' + (h.prob >= 50 ? ' class="on"' : '') + '>' + pct(h) + '</small></span></li>'; }).join('');
    $('wx-12-l').classList.toggle('dry', !h12.some(h => h.rain >= DRY));
    $('wx-map').hidden = !now;
    if(radarFor && radarFor !== keyOf(p)) resetMap();
    // Tage
    $('wx-days').hidden = !w.days.length;
    $('wx-dlist').innerHTML = w.days.map((d, i) => {
      const nm = i === 0 ? 'Heute' : i === 1 ? 'Morgen' : new Date(d.date + 'T12:00:00').toLocaleDateString('de-AT', { weekday: 'long' });
      return '<div class="wx-day"><div class="name"><b>' + nm + '</b><small>' + d.text + (d.till < 24 ? ' (bis ' + d.till + ' Uhr)' : '') + '</small></div>' + icon(d.icon, 28) +
        '<div class="val"><span class="num">' + deg(d.min) + ' bis ' + deg(d.max) + '</span><small>' + (d.mm >= 0.5 ? n1(d.mm) + ' mm Regen oder Schnee' : 'trocken') + '</small></div></div>'; }).join('');
    drawUv(uv);
  }

  function drawUv(u){
    const b = uvBand(u.max);
    $('wx-uv-n').textContent = u.max; $('wx-uv-b').textContent = b.name; $('wx-uv-dot').style.background = b.color;
    $('wx-uv-tag').textContent = u.clear ? 'bei klarem Himmel' : 'mit Wolken berechnet';
    const time = u.from == null ? '' : u.rest >= 3 ? ' Schutz brauchst du von ' + u.from + ' bis ' + u.till + ' Uhr.' : '';
    $('wx-uv-t').textContent = u.max >= 3 && u.rest < 3 ? 'Heute ist kein Schutz mehr nötig.' : b.text + time;
    $('wx-uv-m').textContent = 'Morgen: höchstens ' + u.tomorrow + ' (' + uvBand(u.tomorrow).name + ').';
    const h = u.hours.filter(x => x.hour >= 5 && x.hour <= 20), top = Math.max(6, u.max);
    $('wx-uv-bars').innerHTML = '<span class="wx-lim" style="bottom:' + 3 / top * 100 + '%"></span>' + h.map(x => '<span class="wx-b" title="' + x.hour + ' bis ' + (x.hour + 1) + ' Uhr: UV-Index ' + n1(x.uv) + '"><i class="' + (Math.round(x.uv) >= 3 ? 'hi' : '') + '" style="height:' + Math.min(100, x.uv / top * 100) + '%"></i></span>').join('');
    $('wx-uv-bars').setAttribute('aria-label', 'UV-Index je Stunde: ' + h.filter(x => x.uv >= 0.5).map(x => x.hour + ' Uhr ' + Math.round(x.uv)).join(', '));
    $('wx-uv-x').innerHTML = h.map(x => '<span>' + (x.hour % 3 ? '' : x.hour) + '</span>').join('');
  }

  /* ---- Regenkarte ---- */
  function resetMap(){ stop(); radar = null; radarFor = ''; $('wx-map-box').hidden = true; }
  async function loadMap(){
    const p = place(), k = keyOf(p); if($('wx-map').hidden || (playing && radarFor === k)) return;   // laufendes Abspielen nicht unterbrechen
    const st = $('wx-map-s'); if(!radar){ st.hidden = false; st.className = 'status'; st.textContent = 'Die Regenkarte wird geladen …'; }
    $('wx-map-go').hidden = true;
    try {
      R = R || await import('./radar.js');
      const d = await R.loadRadar(p, w.outNow); if(keyOf(place()) !== k || (playing && radarFor === k)) return;
      const t = radar && radarFor === k && frame ? radar.frames[frame].t : 0; stop(); radar = d; radarFor = k; frame = Math.max(0, d.frames.findIndex(x => x.t === t));
      $('wx-map-r').max = d.frames.length - 1; $('wx-map-box').hidden = false; const wet = d.frames.some(x => x.wet); st.className = 'status'; st.textContent = [w.outNow ? 'Hier gibt es kein Radar, nur die Vorhersage.' : '', wet ? '' : 'Rund um deinen Ort ist bis ' + hm(d.frames[d.frames.length - 1].t) + ' Uhr kein Regen in Sicht.'].filter(Boolean).join(' '); st.hidden = !st.textContent;
      drawMap();
    } catch(e){
      console.warn('Regenkarte nicht erreichbar', e);
      if(keyOf(place()) !== k) return;
      // Fehlt der Programmteil selbst (nach einer neuen Version auf der Website), hilft nur Neuladen
      st.hidden = false; st.className = 'status err'; st.textContent = 'Die Regenkarte kann gerade nicht geladen werden.'; $('wx-map-go').hidden = false; $('wx-map-go').textContent = R ? 'Nochmals versuchen' : 'Seite neu laden';
    }
  }
  function drawMap(){
    if(!radar || !open) return;
    const f = radar.frames[frame], t = f.t, m = Math.round((t - Date.now()) / 60000);
    $('wx-map-r').value = frame; const lab = (f.live ? hm(t) : local(t - 3600000).hour + ' bis ' + local(t).hour) + ' Uhr'; $('wx-map-t').textContent = lab; $('wx-map-d').textContent = f.live ? (m <= 7 ? 'jetzt' : 'aus dem Radar berechnet') : 'Vorhersage';
    $('wx-map-r').setAttribute('aria-valuetext', lab);
    R.drawRadar($('wx-map-c'), radar, frame, place(), places());
  }
  function stop(){ clearTimeout(playing); playing = null; $('wx-map-p').textContent = 'Abspielen'; }
  function play(){
    if(playing) return stop();
    if(!radar) return;
    if(frame >= radar.frames.length - 1) frame = 0;
    $('wx-map-p').textContent = 'Anhalten'; drawMap();
    const step = () => { if(!radar || frame >= radar.frames.length - 1) return stop(); frame++; drawMap(); playing = setTimeout(step, 450); };
    playing = setTimeout(step, 450);
  }
  $('wx-map-p').addEventListener('click', play);
  $('wx-map-go').addEventListener('click', () => { if($('wx-map-go').textContent === 'Seite neu laden') return location.reload(); seen = true; loadMap(); });
  $('wx-map-r').addEventListener('input', () => { stop(); frame = Number($('wx-map-r').value); drawMap(); });
  $('wx-retry').addEventListener('click', () => update(true));
  $('wx-line').addEventListener('click', () => go('wetter'));
  // Karte erst laden, wenn sie ins Bild kommt. Im Datensparmodus des Handys nur auf Knopfdruck.
  const save = navigator.connection && navigator.connection.saveData;
  if(save || !('IntersectionObserver' in window)) $('wx-map-go').hidden = false;
  else new IntersectionObserver(e => { const was = seen; seen = e[e.length - 1].isIntersecting; if(seen && !was && open) loadMap(); }, { rootMargin: '120px' }).observe($('wx-map'));
  let rw = 0; window.addEventListener('resize', () => { if(open && radar && $('wx-map-c').clientWidth !== rw){ rw = $('wx-map-c').clientWidth; drawMap(); } });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawMap);
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') stop(); });     // Auffrischen beim Zurückkehren: src/app.js

  return { update: () => update(), setOpen(v){ if(v === open) return; open = v; if(v) update(); else stop(); } };
}
