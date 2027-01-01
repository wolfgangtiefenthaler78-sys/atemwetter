/* Atemwetter – Bedienung der Regenkarte: laden, abspielen, Ausschnitt ändern. Gehört zum Programmteil, der erst mit der Karte lädt.
   Kein Zeitgeber: Abspielen läuft einmal durch und nur auf Knopfdruck. Den größeren Umkreis lädt sie erst, wenn man ihn sehen will.
   Der Zeitbalken zeigt den Regen am eigenen Ort in den Farben der Karte. Wer auf die Karte tippt, sieht den Regen an dieser Stelle. */
import { loadRadar, loadWide, beyond, drawRadar, sample, rainAt, rainText, VIEW, WIDE } from './radar.js';
import { mapView } from './map-zoom.js';
import { local } from './weather.js';

const $ = id => document.getElementById(id), hm = t => local(t).time;
const NOTE = { load: 'Der größere Umkreis wird geladen …', err: 'Der größere Umkreis lädt gerade nicht.', now: 'Vorhersage. Das Radar lädt noch …', ens: 'Radar. Die Stunden danach laden noch …' };

/** @param ctx { place(): gewählter Ort, key(Ort): Kennung, isOpen(): Ansicht „Wetter“ offen, type(t): Regen oder Schnee am eigenen Ort } */
export function initRadar({ place, key, isOpen, type }){
  let radar = null, at = '', noNow = false, frame = 0, playing = null, busy = null, failed = false, rest = 0, spot = null;
  const cv = $('wx-map-c'), box = $('wx-map-v'), st = $('wx-map-s');
  const view = mapView({ map: cv, plus: $('wx-map-in'), minus: $('wx-map-out'), home: $('wx-map-home') }, [24, 48, VIEW, 170, WIDE], VIEW, () => { draw(); wide(); }, (x, y) => { if(!radar) return; spot = x == null || (spot && Math.hypot(x - spot.x, y - spot.y) < view.now.w / 16) ? null : { x, y }; draw(); });      // nochmals auf dieselbe Stelle tippen: weg

  /** Karte für den Ort laden. Während des Abspielens bleibt sie, wie sie ist. */
  async function load(outNow){
    const p = place(), k = key(p); if(playing && at === k) return;
    if(!radar) status('Die Regenkarte wird geladen …');
    $('wx-map-go').hidden = true;
    try {
      const d = await loadRadar(p, outNow, d => { if(key(place()) === k && !(radar && at === k)) show(d, k, outNow); });      // ein Teil ist da: gleich zeigen, aber nie statt einer ganzen Karte
      if(key(place()) === k && !(playing && at === k && !radar.wait)) show(d, k, outNow);
    } catch(e){
      console.warn('Regenkarte nicht erreichbar', e); if(key(place()) !== k) return;
      status('Die Regenkarte kann gerade nicht geladen werden.', true); $('wx-map-go').hidden = false; $('wx-map-go').textContent = 'Nochmals versuchen';
    }
  }
  /** Neue Karte zeigen. Uhrzeit und Ausschnitt bleiben; kommt nur der fehlende Teil dazu, läuft auch das Abspielen weiter. */
  function show(d, k, outNow){
    const rest = radar && at === k && radar.wait, t = radar && at === k && frame ? radar.frames[frame].t : 0, top = rest ? box.getBoundingClientRect().top : 0; if(!rest) stop();
    radar = d; at = k; noNow = outNow; failed = false; frame = Math.max(0, d.frames.findIndex(x => x.t >= t));
    $('wx-map-r').max = d.frames.length - 1; $('wx-map-box').hidden = false; view.center(d.center); bar(); if(isOpen()) hoursBelow();
    status([outNow ? 'Hier gibt es kein Radar, nur die Vorhersage.' : d.ens || d.wait ? '' : 'Die Vorhersage für später lädt gerade nicht. Die Karte reicht nur bis ' + hm(d.frames[d.frames.length - 1].t) + ' Uhr.', d.wait || d.frames.some(x => x.wet) ? '' : 'Rund um deinen Ort ist bis ' + hm(d.frames[d.frames.length - 1].t) + ' Uhr kein Regen in Sicht.'].filter(Boolean).join(' '));
    const jump = rest ? box.getBoundingClientRect().top - top : 0; if(jump) scrollBy({ top: jump, behavior: 'instant' });      // kommt der Satz darüber erst jetzt dazu, bleibt die Karte trotzdem stehen
    draw(); wide();
  }
  function status(t, err){ st.hidden = !t; st.className = err ? 'status err' : 'status'; st.textContent = t; }

  /** Reicht der Ausschnitt über die geladenen 96 km hinaus, den Umkreis nachladen.
      Bei wenigen Kilometern erst, wenn die Karte kurz ruht: Wer mit zwei Fingern vergrößert, zuckt am Anfang oft in die andere Richtung. */
  function wide(){
    clearTimeout(rest); const over = radar && !radar.full ? beyond(radar, view.now) : 0;
    if(over <= 0){ failed = false; note(radar && radar.wait ? NOTE[radar.wait] : ''); } else if(busy === radar) note(NOTE.load); else if(failed) note(NOTE.err, true); else if(over > 6) more(); else rest = setTimeout(more, 400);
  }
  function more(){
    const d = radar; if(!d || busy === d) return;
    busy = d; failed = false; note(NOTE.load);
    loadWide(place(), noNow, d, () => { if(radar === d) draw(); }).catch(e => { console.warn('Umkreis nicht vollständig', e); if(radar === d) failed = true; }).finally(() => { if(busy === d) busy = null; if(radar === d) wide(); });
  }
  function note(t, again = false){ const n = $('wx-map-n'); if(n.textContent === t) return; n.textContent = t; $('wx-map-again').hidden = !again; draw(); }

  /** Ein Geländebild ist da: einmal je Bildaufbau neu zeichnen, auch wenn mehrere gleichzeitig ankommen */
  let paint = 0; const again = () => { if(!paint) paint = requestAnimationFrame(() => { paint = 0; draw(); }); };
  /** Flächen der sichtbaren Knöpfe und des Hinweises, damit darunter kein Ortsname steht */
  const keep = () => { const o = cv.getBoundingClientRect(); return [...box.querySelectorAll('button, #wx-map-n')].map(b => b.getBoundingClientRect()).filter(r => r.width).map(r => [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top]); };
  /** Zeitbalken: je Zeitschritt ein Stück in der Farbe des Regens am eigenen Ort */
  const own = i => rainAt(radar.frames[i].o, 0, 0), here = i => { const f = radar.frames[i]; return place().name.replace(/ \(.*/, '') + ': ' + rainText(own(i), type(f.live ? f.t : f.t - 1)); };
  function bar(){ $('wx-map-b').innerHTML = radar.frames.map((_, i) => { const r = own(i); return '<i class="' + (r.kind === 255 ? 'none' : r.s ? 'r' + r.s + (r.kind === 1 ? ' maybe' : '') : '') + '"></i>'; }).join(''); }
  /** Uhrzeiten darunter: volle Stunden, soweit Platz ist. Eine Stunde der Vorhersage endet bei ihrer Uhrzeit, ein Radarbild gilt genau dann. */
  function hoursBelow(){
    const o = $('wx-map-o'); o.style.minHeight = ''; let h = 0; for(const t of new Set(radar.frames.map((_, i) => here(i)))){ o.textContent = t; h = Math.max(h, o.offsetHeight); } o.style.minHeight = h + 'px';      // Platz für den längsten Satz: So springt beim Abspielen nichts
    const box = $('wx-map-x'), W = box.clientWidth, F = radar.frames, n = F.length, em = parseFloat(getComputedStyle(box).fontSize) || 12; if(!W) return;
    const end = F[n - 1], out = [{ x: 0, t: F[0].live ? 'jetzt' : local(F[0].t - 3600000).hour + ' Uhr', c: 'l' }], last = { x: 1, t: (end.live ? hm(end.t) : local(end.t).hour) + ' Uhr', c: 'r' };      // fehlt die Vorhersage, endet die Leiste mit dem letzten Radarbild (19:15 Uhr)
    F.forEach((f, i) => { const h = local(f.t).hour, x = f.live ? (i + 0.5) / n : (i + 1) / n; if(i < n - 1 && hm(f.t).endsWith(':00') && (f.live || (end.t - f.t) % 7200000 === 0) && (x - out[out.length - 1].x) * W > em * (out.length > 1 ? 2.2 : 4) && (1 - x) * W > em * (end.live ? 6 : 4.2)) out.push({ x, t: h, c: '' }); });
    box.innerHTML = [...out, last].map(o => '<span class="' + o.c + '" style="left:' + (o.x * 100).toFixed(1) + '%">' + o.t + '</span>').join('');
  }
  /** Angetippte Stelle: kleine Sprechblase, die mit der Karte mitwandert. Sie steht darüber, außer sie würde das Schild des eigenen Ortes verdecken. */
  function bubble(){
    const b = $('wx-map-q'), v = view.now, x = spot && (spot.x - v.x) / v.w + 0.5, y = spot && 0.5 - (spot.y - v.y) / v.w; b.hidden = !spot || x < 0 || y < 0 || x > 1 || y > 1; if(b.hidden) return;
    const up = y - 0.5 + (radar.center[1] - v.y) / v.w, hides = y < 0.8 && up > 0 && up < 0.22 && Math.abs(x - 0.62 - (radar.center[0] - v.x) / v.w) < 0.4;
    b.setAttribute('aria-live', playing ? 'off' : 'polite'); b.style.left = x * 100 + '%'; b.style.top = y * 100 + '%'; b.className = 'wx-q' + (y < 0.25 || hides ? ' low' : '') + (x < 0.3 ? ' l' : x > 0.7 ? ' r' : ''); b.firstChild.textContent = rainText(sample(radar, frame, spot.x, spot.y));
  }
  /** Uhrzeit eines Zeitschritts. Hat das Radar einen Teil der ersten Vorhersage-Stunde schon gezeigt, heißt sie nur „bis 18 Uhr“: So springt die Uhrzeit nie zurück. */
  const clock = i => { const f = radar.frames[i], b = radar.frames[i - 1], t = f.t - 3600000; return (f.live ? hm(f.t) : (b && b.live && b.t > t ? '' : local(t).hour + ' ') + 'bis ' + local(f.t).hour) + ' Uhr'; };
  function draw(){
    if(!radar || !isOpen()) return;
    const f = radar.frames[frame], off = x => Math.abs(x.t - Date.now()), lab = clock(frame);
    const o = here(frame);
    $('wx-map-r').value = frame; $('wx-map-r').setAttribute('aria-valuetext', lab + ', ' + o); $('wx-map-t').textContent = lab; $('wx-map-o').textContent = o; bubble();
    $('wx-map-d').textContent = f.live ? (radar.frames.every(x => off(x) >= off(f)) ? 'jetzt' : 'aus dem Radar') : 'Vorhersage';
    $('wx-map-none').hidden = !drawRadar(cv, radar, frame, view.now, place(), { keep: keep(), again });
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
  let rw = 0; window.addEventListener('resize', () => { if(isOpen() && radar && cv.clientWidth !== rw){ rw = cv.clientWidth; hoursBelow(); draw(); } });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') stop(); });

  return { load, stop,
    /** Anderer Ort: Karte ausblenden, bis die neue da ist */
    leave(){ if(at && at !== key(place())){ stop(); radar = null; at = ''; spot = null; note(''); $('wx-map-box').hidden = true; } } };
}
