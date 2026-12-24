/* Atemwetter – Bedienung der Regenkarte: laden, abspielen, Ausschnitt ändern. Gehört zum Programmteil, der erst mit der Karte lädt.
   Kein Zeitgeber: Abspielen läuft einmal durch und nur auf Knopfdruck. Den größeren Umkreis lädt sie erst, wenn man ihn sehen will. */
import { loadRadar, loadWide, beyond, drawRadar, VIEW, WIDE } from './radar.js';
import { mapView } from './map-zoom.js';
import { local } from './weather.js';

const $ = id => document.getElementById(id), hm = t => local(t).time;
const NOTE = { load: 'Der größere Umkreis wird geladen …', err: 'Der größere Umkreis lädt gerade nicht.' };

/** @param ctx { place(): gewählter Ort, key(Ort): Kennung, isOpen(): Ansicht „Wetter“ offen } */
export function initRadar({ place, key, isOpen }){
  let radar = null, at = '', noNow = false, frame = 0, playing = null, busy = null, failed = false, rest = 0;
  const cv = $('wx-map-c'), box = $('wx-map-v'), st = $('wx-map-s');
  const view = mapView({ map: cv, plus: $('wx-map-in'), minus: $('wx-map-out'), home: $('wx-map-home') }, [24, 48, VIEW, 170, WIDE], VIEW, () => { draw(); wide(); });

  /** Karte für den Ort laden. Während des Abspielens bleibt sie, wie sie ist. */
  async function load(outNow){
    const p = place(), k = key(p); if(playing && at === k) return;
    if(!radar) status('Die Regenkarte wird geladen …');
    $('wx-map-go').hidden = true;
    try {
      const d = await loadRadar(p, outNow); if(key(place()) !== k || (playing && at === k)) return;
      const t = radar && at === k && frame ? radar.frames[frame].t : 0; stop(); radar = d; at = k; noNow = outNow; failed = false; frame = Math.max(0, d.frames.findIndex(x => x.t === t));
      $('wx-map-r').max = d.frames.length - 1; $('wx-map-box').hidden = false; view.center(d.center);
      status([outNow ? 'Hier gibt es kein Radar, nur die Vorhersage.' : '', d.frames.some(x => x.wet) ? '' : 'Rund um deinen Ort ist bis ' + hm(d.frames[d.frames.length - 1].t) + ' Uhr kein Regen in Sicht.'].filter(Boolean).join(' '));
      draw(); wide();
    } catch(e){
      console.warn('Regenkarte nicht erreichbar', e); if(key(place()) !== k) return;
      status('Die Regenkarte kann gerade nicht geladen werden.', true); $('wx-map-go').hidden = false; $('wx-map-go').textContent = 'Nochmals versuchen';
    }
  }
  function status(t, err){ st.hidden = !t; st.className = err ? 'status err' : 'status'; st.textContent = t; }

  /** Reicht der Ausschnitt über die geladenen 96 km hinaus, den Umkreis nachladen.
      Bei wenigen Kilometern erst, wenn die Karte kurz ruht: Wer mit zwei Fingern vergrößert, zuckt am Anfang oft in die andere Richtung. */
  function wide(){
    clearTimeout(rest); const over = radar && !radar.full ? beyond(radar, view.now) : 0;
    if(over <= 0){ failed = false; note(''); } else if(busy === radar) note(NOTE.load); else if(failed) note(NOTE.err, true); else if(over > 6) more(); else rest = setTimeout(more, 400);
  }
  function more(){
    const d = radar; if(!d || busy === d) return;
    busy = d; failed = false; note(NOTE.load);
    loadWide(place(), noNow, d, () => { if(radar === d) draw(); }).catch(e => { console.warn('Umkreis nicht vollständig', e); if(radar === d) failed = true; }).finally(() => { if(busy === d) busy = null; if(radar === d) wide(); });
  }
  function note(t, again = false){ const n = $('wx-map-n'); if(n.textContent === t) return; n.textContent = t; $('wx-map-again').hidden = !again; draw(); }

  /** Flächen der sichtbaren Knöpfe und des Hinweises, damit darunter kein Ortsname steht */
  const keep = () => { const o = cv.getBoundingClientRect(); return [...box.querySelectorAll('button, #wx-map-n')].map(b => b.getBoundingClientRect()).filter(r => r.width).map(r => [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top]); };
  function draw(){
    if(!radar || !isOpen()) return;
    const f = radar.frames[frame], t = f.t, m = Math.round((t - Date.now()) / 60000), lab = (f.live ? hm(t) : local(t - 3600000).hour + ' bis ' + local(t).hour) + ' Uhr';
    $('wx-map-r').value = frame; $('wx-map-r').setAttribute('aria-valuetext', lab); $('wx-map-t').textContent = lab;
    $('wx-map-d').textContent = f.live ? (m <= 7 ? 'jetzt' : 'aus dem Radar berechnet') : 'Vorhersage';
    $('wx-map-none').hidden = !drawRadar(cv, radar, frame, view.now, place(), keep());
  }

  function stop(){ clearTimeout(playing); playing = null; $('wx-map-p').textContent = 'Abspielen'; }
  function play(){
    if(playing) return stop();
    if(!radar) return;
    if(frame >= radar.frames.length - 1) frame = 0;
    $('wx-map-p').textContent = 'Anhalten'; draw();
    const step = () => { if(!radar || frame >= radar.frames.length - 1) return stop(); frame++; draw(); playing = setTimeout(step, 450); };
    playing = setTimeout(step, 450);
  }
  $('wx-map-p').addEventListener('click', play); $('wx-map-again').addEventListener('click', more);
  $('wx-map-r').addEventListener('input', () => { stop(); frame = Number($('wx-map-r').value); draw(); });
  let rw = 0; window.addEventListener('resize', () => { if(isOpen() && radar && cv.clientWidth !== rw){ rw = cv.clientWidth; draw(); } });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') stop(); });

  return { load, stop,
    /** Anderer Ort: Karte ausblenden, bis die neue da ist */
    leave(){ if(at && at !== key(place())){ stop(); radar = null; at = ''; note(''); $('wx-map-box').hidden = true; } } };
}
