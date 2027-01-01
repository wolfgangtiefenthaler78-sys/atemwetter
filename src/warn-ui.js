/* Atemwetter – Feld mit den amtlichen Wetterwarnungen, ganz oben in der App. Ohne Warnung ist es nicht da; nur die Ansicht „Wetter“ sagt dann „Keine Warnung“.
   Ab Stufe Orange steht es in jeder Ansicht. Gelb steht nur bei „Heute“, „Wetter“ und „Eisbad“, und erst ab einem Tag vorher. „Wetter“ zeigt alles, auch was nur weiter oben am Berg gilt. Art, Stufe und Zeit sind immer sichtbar, der Wortlaut steht hinter dem Antippen.
   „Gelesen“ macht daraus eine Zeile mit Art, Stufe und Zeit, in allen Ansichten, bis die Gefahr vorbei ist. Antippen zeigt wieder alles. Groß kommt das Feld auch wieder, wenn man die App neu öffnet
   (oder nach einer halben Stunde zurückkommt) und wenn eine neue oder stärkere Warnung dazukommt.
   Ganz ausschalten: im Feld selbst, unter „Wetter“ und bei „Heute“ unter „Einstellungen“ (Merker `aw-warn-off` am Gerät). Dann fragt die App nichts ab und zeigt nichts; unter „Wetter“ steht, dass sie ausgeschaltet sind.
   Stromsparen: höchstens eine Abfrage je 5 Minuten und nur, solange die App zu sehen ist (refresh() in app.js). */
import { keptWarnings, warnings } from './data.js';
import { LEVELS, SOURCES, adviceOf, hazard, known, mark, nameOf, sum, when } from './warn.js';

const OLD = 90 * 60e3, DAY = 24 * 3600e3, AWAY = 30 * 60e3, CALM = ['heute', 'wetter', 'eis'];
const SIGN = '<svg class="warn-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8 22.6 21H1.4Z"/><path class="m" d="M12 9.5v5M12 17.6v.1"/></svg>', DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const clock = t => new Date(t).toLocaleTimeString('de-AT', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit' }) + '\u00a0Uhr';
const stamp = t => new Date(t).toLocaleDateString('de-AT', { timeZone: 'Europe/Vienna', day: 'numeric', month: 'numeric' }) + ', ' + clock(t);

/** @param ctx { place(): { id, name, kind }, view(): Ansicht, esc(Text), changed(): Tipps neu zeichnen } */
export function initWarn({ place, view, esc, changed }){
  const box = document.getElementById('warn'); let c = null, failed = false, html = '', risk = '';
  const read = new Map(), key = g => place().id + ' ' + g.k + (g.up || ''); let away = 0, off = false, just = '';      // read nur im Arbeitsspeicher: Beim nächsten Öffnen ist nichts gelesen. just: Ansicht, in der gerade ausgeschaltet wurde
  const tick = document.getElementById('warn-on'); try { off = localStorage.getItem('aw-warn-off') === '1'; } catch(e){}
  const mine = () => !off && c && c.id === place().id && Date.now() - c.got < OLD ? c : null;
  const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean), text = L => L.map(x => esc(x.replace(/^[*-]\s+/, '• '))).join('<br>');     // nur Zeilen und Punkte, der Wortlaut bleibt
  /** Wortlaut aller Warnungen einer Zeile. Sätze, die in jeder davon stehen, kommen nur einmal, nach den einzelnen Zeiten. */
  function wording(g, now){
    const T = g.parts.map(x => lines(x.t)), many = T.length > 1, all = many ? T[0].filter(x => T.every(t => t.includes(x))) : [], rat = [...new Set(g.parts.flatMap(x => lines(x.d)))], p = h => h ? '<p>' + h + '</p>' : '';
    return g.parts.map((x, i) => p((many ? '<b>Stufe\u00a0' + LEVELS[x.l] + ', ' + when(x, now) + '</b><br>' : '') + text(T[i].filter(t => !all.includes(t))) + (x.at ? '<br><small class="muted">Ausgegeben am ' + stamp(x.at) + '</small>' : ''))).join('') + p(text(all)) + (rat.length ? p('<b>Empfehlung</b><br>' + text(rat)) : '');
  }
  const shown = (g, v, now) => v === 'wetter' || !g.up && (g.l > 1 || CALM.includes(v) && g.from < now + DAY);

  function draw(){
    if(tick) tick.checked = !off;
    const p = place(), v = view(), w = mine(), now = Date.now(), L = (w ? sum(w.list, now) : []).filter(g => shown(g, v, now)), top = L[0], by = w && SOURCES[w.by] || SOURCES.at; let h = '';
    const line = g => '<span class="warn-t l' + g.l + '">' + SIGN + '<span><b>' + nameOf(g) + ', Stufe\u00a0' + LEVELS[g.l] + '</b><small>' + when(g, now), small = !!top && L.every(g => known(read.get(key(g)), g));
    if(just !== v) just = '';
    if(off) h = v === 'wetter' || just ? '<p class="small muted">Amtliche Wetterwarnungen sind ausgeschaltet. <button type="button" class="linkish" data-warn="on">Einschalten</button></p>' : '';
    else if(small) h = '<button type="button" class="warn-mini" aria-expanded="false">' + line(top) + (L.length > 1 ? '. Dazu ' + (L.length > 2 ? L.length - 1 + ' weitere Warnungen' : 'eine weitere Warnung') : '') + '</small></span></span>' + DOWN + '</button>';
    else if(top){
      h = '<div class="eyebrow">Amtliche Wetterwarnung · ' + esc(p.name) + '</div>' + L.map(g => '<details class="fold" data-k="' + g.k + g.from + '"><summary>' + line(g) + (g.peak && end(g.peak) > now ? '. Am stärksten: ' + when(g.peak, now) : '') + '</small></span></span>' + DOWN + '</summary>'
        + wording(g, now)
        + '<p class="src">Wortlaut: <a href="' + by[1] + '" target="_blank" rel="noopener">' + by[0] + '</a>. Abgerufen um ' + clock(w.got) + '.' + (w.by === 'ch' ? ' Auf www.meteoalarm.org kann schon ein neuerer Stand stehen.' : '') + (w.by === 'at' && p.kind === 'berg' ? ' Die Warnung gilt für bewohnte Gebiete. Oben am Berg kann es schlimmer sein.' : '') + '</p></details>').join('')
        + (top.up ? '' : '<p>' + adviceOf(top) + '</p>') + '<div class="warn-act"><button type="button" class="btn ghost small warn-ok">Gelesen</button><button type="button" class="linkish" data-warn="off">Warnungen ausschalten</button></div>';
    }
    else if(w && !top && v === 'wetter') h = '<p class="small muted">Keine amtliche Wetterwarnung für ' + esc(p.name) + '. Stand ' + clock(w.got) + '. <button type="button" class="linkish" data-warn="off">Warnungen ausschalten</button></p>';
    else if(!w && failed && ['heute', 'wetter'].includes(v)) h = '<p class="small muted">Amtliche Wetterwarnungen sind gerade nicht erreichbar.</p>';
    if(h !== html){
      const open = [...box.querySelectorAll('details[open]')].map(d => d.dataset.k); box.innerHTML = html = h; box.hidden = !h; box.className = top && h ? 'warn l' + top.l + (small ? ' small' : '') : '';
      box.querySelectorAll('details').forEach(d => { d.open = open.includes(d.dataset.k); });
    }
    const r = w ? hazard(w.list, now) : ''; if(r !== risk){ risk = r; changed(); }
  }
  const end = g => g.till || Infinity;
  /** Warnungen ein- oder ausschalten, gilt für die ganze App. Beim Einschalten fragt sie gleich nach. */
  function turn(on){ off = !on; just = on ? '' : view(); read.clear(); try { if(on) localStorage.removeItem('aw-warn-off'); else { localStorage.setItem('aw-warn-off', '1'); localStorage.removeItem('aw-warn'); } } catch(e){} if(on) load(true); else { c = null; failed = false; draw(); } }
  if(tick) tick.addEventListener('change', () => { turn(tick.checked); just = ''; draw(); });
  box.addEventListener('click', e => {
    const sw = e.target.closest('[data-warn]'); if(sw){ turn(sw.dataset.warn === 'on'); const b = box.querySelector('button'); if(b) b.focus({ preventScroll: true }); return; }
    const ok = e.target.closest('.warn-ok'); if(!ok && !e.target.closest('.warn-mini')) return;
    const w = mine(), now = Date.now(); if(w) for(const g of sum(w.list, now).filter(g => shown(g, view(), now))) if(ok) read.set(key(g), mark(read.get(key(g)), g)); else read.delete(key(g));
    draw(); const b = box.querySelector(ok ? '.warn-mini' : 'summary'); if(b) b.focus({ preventScroll: true });
    if(box.getBoundingClientRect().top < 0) window.scrollTo(0, 0);      // nach einem langen Wortlaut rutscht sonst die Seite weg
  });
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') away = Date.now(); else if(read.size && Date.now() - away > AWAY){ read.clear(); draw(); } });
  /** Beim Öffnen, bei Ortswechsel, Rückkehr und je Viertelstunde. Ohne Netz bleibt der letzte Stand bis zu 90 Minuten stehen. */
  async function load(force){
    if(off) return draw();
    const p = place(); if(!mine()) c = keptWarnings(p.id) || c; draw();
    try { const n = await warnings(p.id, force); if(off || place().id !== p.id) return; c = n; failed = false; } catch(e){ if(off || place().id !== p.id) return; failed = true; }
    draw();
  }
  return { draw, load, risk: () => risk };
}
