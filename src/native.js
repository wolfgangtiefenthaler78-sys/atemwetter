/* Atemwetter – Anbindung der Android- und iPhone-App: Standort, Teilen, externe Links und automatische Übernahme
   neuer Programmversionen von der Website. Werte und Inhalte laden wie auf der Website (src/data.js). Im Browser inaktiv. */
import { SITE_URL } from './config.js';

const CHECK_MS = 6 * 60 * 60 * 1000;   // Stromsparen: höchstens alle 6 Stunden nach einer neuen Version sehen

/** Liefert die Anbindung an die App oder null im Browser. */
export function initNative(){
  const C = window.Capacitor;
  if(!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform())) return null;
  const SHELL = window.__AW_SHELL || 0, plugins = () => C.Plugins || {}, ios = !!(C.getPlatform && C.getPlatform() === 'ios');

  // Externe Links im System-Browser öffnen
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="http"]');
    if(a){ e.preventDefault(); window.location.href = a.href; }
  }, true);

  async function getPosition(ok, fail, opts){
    const o = Object.assign({ enableHighAccuracy: false, timeout: 15000, maximumAge: 1800000 }, opts || {});
    const G = plugins().Geolocation;
    if(!G){ navigator.geolocation.getCurrentPosition(ok, fail, o); return; }
    const why = e => String(e && (e.code ? e.code + ' ' : '') + (e && e.message || e || ''));
    try {
      let perm = await G.checkPermissions();
      if(perm.location !== 'granted' && perm.coarseLocation !== 'granted') perm = await G.requestPermissions({ permissions: ['location', 'coarseLocation'] });
      if(perm.location !== 'granted' && perm.coarseLocation !== 'granted') return fail({ code: 1, detail: 'Berechtigung: ' + perm.location });
    } catch(e){
      if(/disabled|not enabled|services/i.test(why(e))) return fail({ code: 2, detail: why(e) });
    }
    let p; try { p = await G.getCurrentPosition(o); }
    catch(e){ const t = why(e); return fail({ code: /denied|permission/i.test(t) ? 1 : /time ?out/i.test(t) ? 3 : 2, detail: t }); }
    ok({ coords: { latitude: p.coords.latitude, longitude: p.coords.longitude } });
  }

  /** Öffnet das Teilen-Menü des Handys. Liefert false, wenn es das hier nicht gibt. */
  function share(o){
    const S = plugins().Share; if(!S) return false;
    S.share(Object.assign({ dialogTitle: 'Atemwetter weiterempfehlen' }, o)).catch(() => {});
    return true;
  }

  /* ---- Neue Programmversionen von der Website (version.json + app.html) ---- */
  const raw = { get(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }, set(k, v){ try{ v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); }catch(e){} } };
  function bar(text, action){
    let el = document.getElementById('aw-bar');
    if(!el){ el = document.createElement('div'); el.id = 'aw-bar'; el.className = 'hint aw-bar'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = ''; const t = document.createElement('span'); t.textContent = text; el.appendChild(t);
    if(action){ const b = document.createElement('button'); b.type = 'button'; b.className = 'linkish'; b.textContent = action[0]; b.addEventListener('click', action[1]); el.appendChild(b); }
    const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Hinweis schließen'); x.addEventListener('click', () => el.remove()); el.appendChild(x);
  }
  async function checkUpdate(){
    const base = SITE_URL.replace(/\/?$/, '/'), day = new Date().toLocaleDateString('sv-SE');
    const v = await (await fetch(base + 'version.json?t=' + Date.now())).json();
    const store = ios ? v.iosStoreUrl : (v.storeUrl || v.apkUrl);
    // Neue App-Version über die bestehende installieren: öffnet den Store bzw. lädt die App-Datei; die Einstellungen bleiben erhalten
    const appUpdate = store ? ['Jetzt aktualisieren', () => { location.href = store; }] : null;
    if(v.minShell && v.minShell > SHELL){ bar('Für alle Neuerungen bitte die App aktualisieren. Deine Einstellungen bleiben erhalten.', appUpdate); return; }
    let shown = false;
    if(v.shell && v.shell > SHELL && appUpdate && raw.get('aw-shell-ask') !== day){
      raw.set('aw-shell-ask', day); shown = true;
      bar('Es gibt eine neue App-Version. Das Update dauert eine Minute. Deine Einstellungen bleiben erhalten.', appUpdate);
    }
    if(!v.version || v.version === window.__AW_RUNNING || v.version === raw.get('aw-bundle-v') || v.version === raw.get('aw-bundle-bad')) return;
    const html = await (await fetch(base + 'app.html?v=' + v.version)).text();
    if(html.indexOf('<title>Atemwetter') < 0 || html.indexOf('aw-root') < 0) throw new Error('ungültig');
    raw.set('aw-bundle-v', null); raw.set('aw-bundle', html);
    if(raw.get('aw-bundle') !== html){ raw.set('aw-bundle', null); throw new Error('Speicher voll'); }   // sonst liefe die alte Version unter neuer Nummer
    raw.set('aw-bundle-base', window.__AW_BUILTIN || ''); raw.set('aw-bundle-v', v.version);
    if(!shown) bar('Eine neue Version von Atemwetter ist bereit.', ['Jetzt neu laden', () => location.reload()]);   // sonst beim nächsten Start
  }

  let last = 0;
  const look = () => {
    if(document.visibilityState === 'hidden' || Math.abs(Date.now() - last) < CHECK_MS) return;
    const before = last; last = Date.now();
    checkUpdate().catch(e => { last = before; console.warn('Update-Prüfung nicht möglich', e); });   // ohne Verbindung: beim nächsten Öffnen wieder
  };
  /** Nach dem Start der Oberfläche: gleich und bei jeder Rückkehr nach einer neuen Version sehen. */
  function watch(){ look(); document.addEventListener('visibilitychange', look); }

  return { ios, getPosition, share, watch };
}
