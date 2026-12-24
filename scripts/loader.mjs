// Startseite der Android- und iPhone-App: ein kleiner Lader. Er startet die mitgelieferte Programmversion oder eine bereits
// heruntergeladene neuere (siehe src/native.js). Startet eine neue Version nicht sauber, nimmt er beim nächsten Öffnen wieder die mitgelieferte.
import { createHash } from 'node:crypto';

/** Kennung einer Programmversion. src/native.js rechnet nach dem Herunterladen gleich. */
export const sum = text => createHash('sha256').update(text).digest('hex').slice(0, 12);

/** @param html  Programm in einer Datei  @param shell  nativer Stand der App (data/app-meta.json) */
export const loader = (html, shell) => `<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>html,body{margin:0;background:#f7ac38}</style></head><body>
<script id="builtin" type="text/plain">${Buffer.from(html, 'utf8').toString('base64')}</script>
<script>
window.__AW_SHELL = ${shell};
(function(){
  var BUILTIN = '${sum(html)}', html = null, v = BUILTIN;
  function ls(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
  function set(k,x){ try{ x === null ? localStorage.removeItem(k) : localStorage.setItem(k,x); }catch(e){} }
  window.__AW_BUILTIN = BUILTIN;
  var sv = ls('aw-bundle-v'), sh = ls('aw-bundle');
  if(sv && ls('aw-bundle-base') !== BUILTIN){ set('aw-bundle', null); set('aw-bundle-v', null); sv = null; }
  if(sv && sh && sv !== BUILTIN){
    if(ls('aw-boot-try') === sv && ls('aw-boot-ok') !== sv){ set('aw-bundle', null); set('aw-bundle-v', null); set('aw-bundle-bad', sv); }
    else { html = sh; v = sv; }
  }
  if(!html){
    var b = document.getElementById('builtin').textContent.trim(), bin = atob(b), u = new Uint8Array(bin.length);
    for(var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    html = new TextDecoder().decode(u); v = BUILTIN;
  }
  set('aw-boot-try', v); window.__AW_RUNNING = v;
  document.open(); document.write(html); document.close();
})();
</script></body></html>`;
