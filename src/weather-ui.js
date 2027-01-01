/* Atemwetter – Ansicht „Wetter“ und die Wetterzeile auf „Heute“.
   Stromsparen: Geladen wird beim Öffnen, Ortswechsel, Zurückkehren und einmal je Viertelstunde (watch() in app.js), und nur, was veraltet ist (siehe weather.js).
   Die Regenkarte (src/radar-ui.js) ist ein eigener Programmteil und lädt erst, wenn man zu ihr kommt. */
import { load, onPart, cached, build, outlook, brief, dayText, uvBand, local, station, FULL } from './weather.js';
import { pic } from './weather-icons.js';
import { drawChart, hourText } from './weather-chart.js';
import { scrub } from './scrub.js';

const $ = id => document.getElementById(id);
const n0 = x => String(Math.round(x) || 0).replace('-', '−'), n1 = x => x.toLocaleString('de-AT', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const deg = x => x == null ? '–' : n0(x) + '°', kmh = x => n0(x * 3.6) + '\u00a0km/h';
const hm = t => local(t).time;
const noon = d => new Date(d + 'T12:00:00'), short = d => noon(d).toLocaleDateString('de-AT', { weekday: 'short' }).replace('.', ''), long = d => noon(d).toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' });
const mmOf = x => Math.max(1, Math.round(x.mm));
/** Ein Tag als schmale Spalte zum Antippen: Tag, Symbol, höchste Temperatur, dahinter versetzt der tiefste Wert der Nacht danach.
    Der Vorlesetext beginnt mit dem, was zu sehen ist („Mo 6° 1°“): Nur so findet die Sprachsteuerung den Knopf. */
const dayCol = (d, i, last, on) => { const name = i ? short(d.date) : 'Heute', hi = deg(d.max), lo = last || d.night == null ? '' : deg(d.night);
  return '<button type="button" data-d="' + d.date + '"' + (on == null ? '' : ' aria-pressed="' + on + '"') + ' aria-label="' + name + ' ' + hi + (lo && ' ' + lo) + ', ' + long(d.date) + ': ' + d.text + ', ' + deg(d.min) + ' bis ' + hi + ', ' + (d.sure ? 'etwa ' + mmOf(d) + ' Millimeter' : d.maybe ? d.what + ' möglich, höchstens ' + mmOf(d) + ' Millimeter' : 'trocken') + '">' +
    '<b>' + name + '</b> <span class="sky">' + pic(d) + '</span><span class="hi">' + hi + '</span> <span class="lo">' + lo + '</span></button>'; };
const strip = (D, on) => D.map((d, i) => dayCol(d, i, i === D.length - 1, on && i === on.i)).join('');

/** @param ctx { place(): gewählter Ort, go(Ansicht): Ansicht öffnen, onAir(): Luftaustausch neu zeichnen } */
export function initWeather({ place, go, onAir }){
  let w = null, wKey = '', busy = false, late = false, failed = false, open = false, seen = false, map = null, pick = null, slow = 0, S = [];   // pick: angetippter Tag, null = heute; S: Stunden der Grafik
  const wide = matchMedia('(min-width:600px)');         // neun Tage nebeneinander, am Handy sieben
  const keyOf = p => p.lat.toFixed(2) + ',' + p.lon.toFixed(2);

  async function update(retry){
    const p = place(), k = keyOf(p);
    busy = document.visibilityState === 'visible'; failed = false; mapped = null; draw(p);
    if(!busy) return;
    mapNow();
    // GeoSphere lässt sich manchmal eine halbe Minute Zeit: Nach 12 Sekunden gilt, was der Deutsche Wetterdienst schon geliefert hat
    late = false; clearTimeout(slow); slow = setTimeout(() => { if(busy && keyOf(place()) === k){ late = true; draw(p); } }, 12000);
    let c = null; try { c = await load(p, retry); } catch(e){}
    if(keyOf(place()) !== k) return;                    // inzwischen anderer Ort gewählt
    busy = false; clearTimeout(slow); failed = !c || !!(c.nowErr || c.fcErr); draw(p);
    if(open && seen && mapped !== w.outNow) loadMap();
  }
  /** Die Karte wartet nicht, bis alle Wetterwerte da sind: Nach einem Ortswechsel lädt sie, sobald der erste da ist, einmal je Abruf. */
  let mapped = null;
  function mapNow(){ if(mapped === null && open && seen && !$('wx-map').hidden){ mapped = w.outNow; loadMap(); } }

  onPart(() => { if(busy){ draw(place()); mapNow(); } });

  function draw(p){
    const c = cached(p); w = build(p, c); wKey = keyOf(p);
    const now = w.now, uv = w.uv, line = $('wx-line');
    // Zeile auf „Heute“
    const wait = busy && !now && !w.outFc;              // Platz freihalten, damit beim Eintreffen nichts springt
    const soon = busy && !!now && !w.hours.length && !w.outFc;   // Messwerte sind da, die Vorhersage lässt noch auf sich warten
    const d0 = w.days[0]; line.hidden = !now && !wait && !d0; line.classList.toggle('wait', wait || soon); $('v-wetter').classList.toggle('wait', wait);
    if(wait){ $('wx-line-ic').innerHTML = ''; $('wx-line-t').textContent = 'Wetter'; $('wx-line-s').textContent = 'Wird geladen …'; }
    if(now){ $('wx-line-ic').innerHTML = pic(now); $('wx-line-t').textContent = deg(now.temp) + ' · ' + now.text;
      $('wx-line-s').textContent = soon ? 'Die Vorhersage wird geladen …' : (brief(w) || 'Die Vorhersage ist gerade nicht erreichbar.') + (uv.rest >= 3 ? ' UV-Index: ' + uv.max + ' (' + uvBand(uv.max).name + ').' : ''); }
    else if(d0 && !wait){ $('wx-line-ic').innerHTML = pic(d0); $('wx-line-t').textContent = d0.text; $('wx-line-s').textContent = dayText(d0); }   // Orte außerhalb des Gebiets von GeoSphere
    $('wx-line-d').hidden = !w.days.length; $('wx-line-d').innerHTML = strip(w.days.slice(0, 5));
    onAir();
    if(!open) return;
    // Jetzt
    $('wx-eyebrow').textContent = p.name + (w.at ? ' · Stand ' + hm(w.at) + ' Uhr' : '');
    $('wx-now').hidden = !now;
    if(now){
      $('wx-ic').innerHTML = pic(now); $('wx-temp').textContent = deg(now.temp); $('wx-text').textContent = now.text;
      const s = station(p);
      $('wx-src').textContent = now.st ? 'Gemessen um ' + hm(now.t) + ' Uhr, Station ' + now.st : !s ? 'Berechnet, keine Messstation in der Nähe'
        : 'Berechnet. ' + (busy ? 'Messwerte werden geladen …' : 'Die Station ' + s.name + ' liefert gerade keine Werte.');
      $('wx-more').textContent = [now.wind != null && 'Wind ' + kmh(now.wind), now.gust != null && 'Böen bis ' + kmh(now.gust), now.rh != null && 'Luftfeuchte\u00a0' + n0(now.rh) + '\u00a0%', now.rr > 0 && (now.type === 'rain' ? 'Regen ' : 'Niederschlag ') + n1(now.rr) + ' mm in 10 Minuten'].filter(Boolean).join('\u00a0· ');
    }
    const st = $('wx-status'), none = !now && w.outFc;
    st.className = failed && !now ? 'status err' : 'status';
    st.textContent = busy && !now ? 'Das Wetter wird geladen …' : none ? (d0 ? 'Für diesen Ort gibt es keine Messwerte und keine Regenkarte. Hier siehst du die Vorschau für die nächsten Tage.' : 'Für diesen Ort haben wir leider keine Wetterdaten. Den UV-Index rechnen wir trotzdem aus.')
      : soon ? '' : busy && now && !w.rain && !w.outNow ? 'Genauere Regenwerte werden noch geladen …'
      : failed ? (now ? w.hours.length ? c.fcErr && w.hours[0].far ? 'GeoSphere Austria antwortet gerade nicht. Darum kommt die Vorhersage vom Deutschen Wetterdienst.' : 'Neue Werte konnten nicht geladen werden. Du siehst den letzten Stand.' : 'Die Vorhersage kann gerade nicht geladen werden.' : 'Das Wetter kann gerade nicht geladen werden.') : '';
    st.hidden = !st.textContent; $('wx-retry').hidden = !failed || busy;
    $('wx-map').hidden = !now;
    if(map) map.leave();
    drawDays(soon);
    drawUv(uv);
  }

  /** Wie bei search.ch: oben der Verlauf des gewählten Tages, darunter die Tage zum Antippen, dann das Wichtigste in Worten. */
  function drawDays(soon){
    const D = w.days.slice(0, wide.matches ? 9 : 7), i = Math.max(0, D.findIndex(d => d.date === pick)), d = D[i];
    $('wx-days').hidden = !d && !soon; $('wx-days').classList.toggle('wait', soon); if(!d && !soon) return;
    const old = S[$('wx-ch').dataset.k];                 // beim Auffrischen bleibt die angetippte Stunde stehen
    S = d ? w.span(i) : []; const c = drawChart(S), first = S[0], keep = old ? S.findIndex(h => h.t === old.t) : -1;
    $('wx-day-h').textContent = i ? long(d.date) : 'Heute' + (first && first.hour ? ' ab ' + first.hour + '\u00a0Uhr' : '');
    for(const [id, k] of [['wx-prev', i - 1], ['wx-next', i + 1]]){ const x = D[k]; $(id).setAttribute('aria-disabled', !x); $(id).dataset.d = x ? x.date : ''; $(id).setAttribute('aria-label', x ? (k ? long(x.date) : 'Heute') : 'Kein weiterer Tag'); }
    $('wx-ch').innerHTML = c.html; $('wx-ch').hidden = !c.html && !soon; $('wx-ch-h').innerHTML = c.times;
    $('wx-ch').setAttribute('aria-valuemax', Math.max(0, (c.n || 1) - 1)); mark(keep < 0 ? null : keep);
    $('wx-ch-k').innerHTML = (c.wet ? '<span><i></i>Regen erwartet</span>' : '') + (c.maybe ? '<span><i class="m"></i>möglich</span>' : '');
    if(d && S.some(h => h.type === 'snow' && h.rain > 0 && h.prob !== 10) && c.wet) $('wx-ch-k').firstChild.lastChild.textContent = 'Regen oder Schnee erwartet';
    $('wx-dlist').innerHTML = strip(D, { i });
    $('wx-days-k').hidden = !c.html;
    $('wx-day-t').textContent = soon ? 'Die Vorhersage wird geladen …' : (i ? dayText(d) : outlook(w, 24) || dayText(d)).replace(/(\S+) bis (\S+) Grad\.$/, '$1\u00a0bis\u00a0$2\u00a0Grad.');      // Zahlen nicht auf zwei Zeilen trennen
    $('wx-day-m').textContent = !d ? '' : [i && 'Wind bis ' + kmh(d.wind), d.gust * 3.6 >= 40 && 'Böen bis ' + kmh(d.gust), i && d.uv >= 3 && 'UV-Index bis ' + d.uv + ' (' + uvBand(d.uv).name + ')'].filter(Boolean).join('\u00a0· ').replace(/(.)$/, '$1. ') + (d.sure && d.type === 'snow' ? '1 mm gibt etwa 1 cm Neuschnee. ' : '')
      + (d.till < FULL && i ? 'Die Vorhersage reicht bis ' + d.till + ' Uhr.' : d.far ? (i >= 4 ? 'So weit im Voraus ändert sich die Vorhersage noch oft. ' : '') + 'Quelle: Deutscher Wetterdienst' + (place().farName ? ', für ' + place().farName : '') + '.' : '');
  }
  /** Eine Stunde in der Grafik markieren und ihre Werte zeigen; null = keine. */
  function mark(k){
    const box = $('wx-ch'), n = Math.min(24, S.length - 1), x = box.querySelector('.wx-ch-x'), r = $('wx-ch-r'), h = k == null ? null : S[k]; box.dataset.k = k == null ? '' : k;
    if(x){ x.hidden = r.hidden = !h; if(h){ r.textContent = hourText(h); x.style.left = k / n * 100 + '%'; x.style.width = 100 / n + '%'; } }
    box.setAttribute('aria-valuenow', k || 0); box.setAttribute('aria-valuetext', n > 2 ? hourText(S[k || 0]) : '');
  }

  function drawUv(u){
    const b = uvBand(u.max);
    $('wx-uv-n').textContent = u.max; $('wx-uv-b').textContent = b.name; $('wx-uv-dot').style.background = b.color;
    $('wx-uv-tag').textContent = u.clear ? 'bei klarem Himmel' : 'mit Wolken berechnet';
    const time = u.from == null ? '' : u.rest >= 3 ? ' Schutz brauchst du von ' + u.from + ' bis ' + u.till + ' Uhr.' : '';
    $('wx-uv-t').textContent = u.max >= 3 && u.rest < 3 ? 'Heute ist kein Schutz mehr nötig.' : b.text + time;
    $('wx-uv-m').textContent = 'Morgen: höchstens ' + u.tomorrow + ' (' + uvBand(u.tomorrow).name + ').';
    const h = u.hours.filter(x => x.hour >= 5 && x.hour <= 20), top = Math.max(6, u.max);
    $('wx-uv-bars').innerHTML = '<span class="wx-lim" style="bottom:' + 3 / top * 100 + '%"></span>' + h.map(x => '<span class="wx-b"><i class="' + (Math.round(x.uv) >= 3 ? 'hi' : '') + '" style="height:' + Math.min(100, x.uv / top * 100) + '%"></i></span>').join('');
    $('wx-uv-x').innerHTML = h.map(x => '<span>' + (x.hour % 3 ? '' : x.hour) + '</span>').join('');
    U = h; markUv(null);
  }
  /** Eine Stunde der UV-Balken zeigen, ohne Auswahl die stärkste. */
  let U = [];
  function markUv(k){
    const box = $('wx-uv-bars'), x = k == null ? U.reduce((a, b) => b.uv > a.uv ? b : a) : U[k], text = (k == null ? 'Am stärksten: ' : '') + x.hour + ' bis ' + (x.hour + 1) + '\u00a0Uhr, UV-Index ' + n1(x.uv) + (k == null ? '' : ', ' + uvBand(Math.round(x.uv)).name);
    box.dataset.k = k == null ? '' : k; box.querySelectorAll('.wx-b').forEach((b, i) => b.classList.toggle('sel', i === k)); $('wx-uv-r').textContent = text; box.setAttribute('aria-valuenow', U.indexOf(x)); box.setAttribute('aria-valuetext', text);
  }

  /* ---- Regenkarte ---- */
  async function loadMap(){
    if($('wx-map').hidden) return;
    const st = $('wx-map-s'), go = $('wx-map-go');
    if(!map){
      st.hidden = false; st.className = 'status'; st.textContent = 'Die Regenkarte wird geladen …'; go.hidden = true;
      try { const m = await import('./radar-ui.js'); map = map || m.initRadar({ place, key: keyOf, isOpen: () => open, type: t => (w && w.hours.find(h => t >= h.t && t < h.t + 3600000) || {}).type }); }
      catch(e){                                          // nach einer neuen Version auf der Website fehlt der alte Programmteil: Da hilft nur Neuladen
        console.warn('Regenkarte nicht erreichbar', e); st.className = 'status err'; st.textContent = 'Die Regenkarte kann gerade nicht geladen werden.'; go.hidden = false; go.textContent = 'Seite neu laden'; return;
      }
    }
    map.load(w.outNow);
  }
  $('wx-map-go').addEventListener('click', () => { if($('wx-map-go').textContent === 'Seite neu laden') return location.reload(); seen = true; loadMap(); });
  $('wx-retry').addEventListener('click', () => update(true));
  // Tag antippen: auf „Heute“ öffnet das die Ansicht „Wetter“ mit diesem Tag, dort wechselt es nur den Tag
  const choose = e => { const b = e.target.closest('[data-d]'); if(!b || !b.dataset.d) return false; pick = b.dataset.d; return true; };
  $('wx-open').addEventListener('click', () => { pick = null; go('wetter'); });
  $('wx-line-d').addEventListener('click', e => { if(choose(e)) go('wetter'); });
  $('wx-dlist').addEventListener('click', e => { if(!choose(e)) return; drawDays(false); $('wx-dlist').querySelector('[data-d="' + pick + '"]').focus({ preventScroll: true }); });
  for(const id of ['wx-prev', 'wx-next']) $(id).addEventListener('click', e => { if(choose(e)) drawDays(false); });
  wide.addEventListener('change', () => { if(open && w) drawDays(false); });
  scrub($('wx-ch'), () => S.length > 3 ? Math.min(24, S.length - 1) : 0, mark);
  scrub($('wx-uv-bars'), () => U.length, markUv);
  // Karte (rund 480 KB) erst laden, wenn wirklich ein Stück davon zu sehen ist. Im Datensparmodus des Handys nur auf Knopfdruck.
  const save = navigator.connection && navigator.connection.saveData;
  if(save || !('IntersectionObserver' in window)) $('wx-map-go').hidden = false;
  else new IntersectionObserver(e => { const was = seen; seen = e[e.length - 1].isIntersecting; if(seen && !was && open) loadMap(); }, { rootMargin: '0px 0px -60px 0px' }).observe($('wx-map'));

  /** Luftaustausch jetzt (siehe build() in weather.js). undefined: Messwerte kommen noch, null: keine Angabe. */
  function air(){
    const a = wKey === keyOf(place()) ? w.air : null;
    return a && (a.live || w.outNow || !busy || late) ? a : busy ? undefined : null;
  }
  /** Stunden ab jetzt. undefined: Vorhersage oder Regen der nächsten Stunden kommen noch. Der Ersatz (DWD, ohne Kurzfrist) gilt erst, wenn sie ausfallen; sonst würde eine Empfehlung vor den Augen wechseln.
   *  soon: Für Sturm, Glätte und Hitze genügt die Vorhersage; der Regen der nächsten Stunden kommt manchmal erst nach 10 Sekunden. */
  function hours(soon){
    const h = wKey === keyOf(place()) ? w.hours : [];
    return busy && (!h.length || !late && (h[0].far || (!soon && !w.rain && !w.outNow))) ? undefined : h;
  }

  return { air, hours, update: retry => update(retry), failed: () => failed, at(){ const c = cached(place()); return Math.max(0, ...[c.now, c.fc, c.far].map(x => x && (x.got || x.at) || 0)); }, setOpen(v){ if(v === open) return; open = v; if(v) update(); else if(map) map.stop(); } };   // Auffrischen beim Zurückkehren: src/app.js
}
