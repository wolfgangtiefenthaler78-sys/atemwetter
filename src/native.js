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
      if(o.ask !== false && perm.location !== 'granted' && perm.coarseLocation !== 'granted') perm = await G.requestPermissions({ permissions: ['location', 'coarseLocation'] });
      if(perm.location !== 'granted' && perm.coarseLocation !== 'granted') return fail({ code: 1, detail: 'Berechtigung: ' + perm.location });
    } catch(e){
      if(/disabled|not enabled|services/i.test(why(e))) return fail({ code: 2, detail: why(e) });
    }
    let p; try { p = await G.getCurrentPosition(o); }
    catch(e){ const t = why(e); return fail({ code: /denied|permission/i.test(t) ? 1 : /time ?out/i.test(t) ? 3 : 2, detail: t }); }
    ok({ coords: { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy } });
  }

  /** Öffnet das Teilen-Menü des Handys. Liefert false, wenn es das hier nicht gibt. */
  function share(o){
    const S = plugins().Share; if(!S) return false;
    S.share(Object.assign({ dialogTitle: 'Atemwetter weiterempfehlen' }, o)).catch(() => {});
    return true;
  }

  /** Bild teilen: Das Handy braucht dafür eine Datei. Sie liegt im Zwischenspeicher der App, das nächste Bild überschreibt sie. Ältere Apps können das nicht (canPicture). */
  const canPicture = !!(C.isPluginAvailable && C.isPluginAvailable('Filesystem') && C.isPluginAvailable('Share'));
  async function sharePicture(dataUrl, text){
    const f = await plugins().Filesystem.writeFile({ path: 'atemwetter.jpg', data: dataUrl.split(',')[1], directory: 'CACHE' });
    await plugins().Share.share({ text, files: [f.uri], dialogTitle: 'Bild teilen' });
  }

  /* ---- Neue Versionen: Die App fragt die Website (version.json) und lädt das neue Programm (app.html) auf das Gerät ---- */
  const BASE = SITE_URL.replace(/\/?$/, '/'), RELOAD = ['Jetzt neu laden', () => location.reload()], KEEP = ' Deine Einstellungen bleiben erhalten.';
  const raw = { get(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }, set(k, v){ try{ v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); }catch(e){} } };
  function bar(text, action){
    let el = document.getElementById('aw-bar');
    if(!el){ el = document.createElement('div'); el.id = 'aw-bar'; el.className = 'hint aw-bar'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = ''; const t = document.createElement('span'); t.textContent = text; el.appendChild(t);
    if(action){ const b = document.createElement('button'); b.type = 'button'; b.className = 'linkish'; b.textContent = action[0]; b.addEventListener('click', () => action[1](bar)); el.appendChild(b); }
    const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Hinweis schließen'); x.addEventListener('click', () => { el.remove(); document.body.style.paddingBottom = ''; }); el.appendChild(x);
    document.body.style.paddingBottom = el.offsetHeight + 24 + 'px';   // sonst verdeckt der Hinweis das Ende der Seite
  }
  /** Abruf von der Website mit Frist: Bleibt die Antwort aus, sagt der Knopf das, statt ewig zu warten. */
  async function site(path, kind, seconds){
    const c = new AbortController(), end = setTimeout(() => c.abort(), seconds * 1000);
    try { const r = await fetch(BASE + path, { signal: c.signal }); if(!r.ok) throw new Error('HTTP ' + r.status); return await r[kind](); } finally { clearTimeout(end); }
  }
  /** Was ist die neueste Version? app: Dieses Handy braucht dafür eine neue App-Version. must: Ohne sie geht es nicht mehr weiter. */
  async function newest(){
    const v = await site('version.json?t=' + Date.now(), 'json', 20), store = ios ? v.iosStoreUrl : (v.storeUrl || v.apkUrl);
    // Neue App-Version über die bestehende installieren: öffnet den Store oder lädt die App-Datei im Browser
    const get = store && ['Jetzt aktualisieren', tell => { if(store === v.apkUrl) tell('Dein Browser lädt jetzt die Datei atemwetter.apk. Tippe sie danach an und wähle „Aktualisieren“.'); location.href = store; }];
    return { id: v.version, name: v.name ? ' (' + v.name + ')' : '', get, must: v.minShell > SHELL, app: v.shell > SHELL && !!store };
  }
  /** Kennung eines Programms, gleich gerechnet wie in scripts/loader.mjs. Ältere Handys können das nicht: null */
  const sum = async text => { try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(n => n.toString(16).padStart(2, '0')).join('').slice(0, 12); } catch(e){ return null; } };
  /** Lädt das neue Programm auf das Gerät. true: Es liegt bereit und läuft ab dem nächsten Öffnen. again: auch eines, das schon einmal nicht gestartet ist. */
  async function load(id, again){
    if(!id || id === window.__AW_RUNNING) return false;
    if(id === raw.get('aw-bundle-v')) return true;
    if(id === raw.get('aw-bundle-bad')){ if(!again) return false; raw.set('aw-bundle-bad', null); }
    const html = await site('app.html?v=' + id, 'text', 120), s = await sum(html);
    if(html.indexOf('<title>Atemwetter') < 0 || html.indexOf('aw-root') < 0 || (s && s !== id)) throw new Error('unvollständig oder nicht die gesuchte Version');
    raw.set('aw-bundle-v', null); raw.set('aw-bundle', html);
    if(raw.get('aw-bundle') !== html){ raw.set('aw-bundle', null); throw new Error('Speicher voll'); }   // sonst liefe die alte Version unter neuer Nummer
    raw.set('aw-bundle-base', window.__AW_BUILTIN || ''); raw.set('aw-bundle-v', id);
    return true;
  }
  /** Von selbst, mit Hinweis am unteren Rand: auf eine neue App-Version höchstens einmal am Tag, auf ein neues Programm einmal. */
  async function checkUpdate(){
    const v = await newest(), day = new Date().toLocaleDateString('sv-SE');
    if(v.must) return bar('Für alle Neuerungen bitte die App aktualisieren.' + KEEP, v.get);
    const ask = v.app && raw.get('aw-shell-ask') !== day, had = raw.get('aw-bundle-v') === v.id;
    if(ask){ raw.set('aw-shell-ask', day); bar('Es gibt eine neue App-Version. Das Update dauert eine Minute.' + KEEP, v.get); }
    if(await load(v.id) && !had && !ask) bar('Eine neue Version von Atemwetter ist bereit' + v.name + '.', RELOAD);   // sonst beim nächsten Öffnen
  }
  /** Fußbereich, Knopf „Nach Update suchen“: gibt immer eine Antwort. */
  function foot(){
    const b = document.getElementById('foot-update'), out = document.getElementById('foot-update-text'), label = b.textContent;
    let next = search, busy = false;
    const say = (text, action) => { out.textContent = text; b.textContent = action ? action[0] : label; next = action ? () => action[1](say) : search; };
    async function search(){
      if(busy) return; busy = true; say('Atemwetter sieht nach …');
      try {
        const v = await newest();
        if(v.must || v.app) say('Es gibt eine neue App-Version.' + KEEP, v.get);
        else if(await load(v.id, true)) say('Die neue Version ist bereit' + v.name + '.', RELOAD);
        else say('Du hast die neueste Version.');
      } catch(e){ console.warn('Update-Prüfung nicht möglich', e); say('Das hat nicht geklappt. Prüfe deine Internetverbindung und versuche es noch einmal.'); }
      busy = false;
    }
    b.addEventListener('click', () => next()); b.hidden = false;
  }

  let last = 0;
  const look = () => {
    if(document.visibilityState === 'hidden' || Math.abs(Date.now() - last) < CHECK_MS) return;
    const before = last; last = Date.now();
    checkUpdate().catch(e => { last = before; console.warn('Update-Prüfung nicht möglich', e); });   // ohne Verbindung: beim nächsten Öffnen wieder
  };
  /** Nach dem Start der Oberfläche: gleich und bei jeder Rückkehr nach einer neuen Version sehen. Geprüft in tests/browser.test.mjs. */
  function watch(){ foot(); look(); document.addEventListener('visibilitychange', look); }

  return { ios, getPosition, share, canPicture, sharePicture, watch };
}
