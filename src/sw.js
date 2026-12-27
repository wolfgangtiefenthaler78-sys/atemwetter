/* Atemwetter – Service Worker im Browser (PC, Android-Chrome, iPhone am Home-Bildschirm):
   1. Er speichert das Programm auf dem Gerät: Die Seite öffnet sofort und auch ohne Internet. Eine neue Version gilt ab dem
      nächsten Öffnen, weil die Startseite immer zuerst aus dem Netz kommt. Tageswerte speichert die App selbst (src/data.js).
   2. Er zeigt die Morgen-Mitteilung: Der Server schickt nur die Tageswerte des Ortes; den persönlichen Tipp setzt dieser
      Service Worker mit den Einstellungen zusammen, die nur auf dem Gerät gespeichert sind (IndexedDB). */
import { dailyTip } from './tips.js';

/* ---------- Programm auf dem Gerät ---------- */
const VERSION = __VERSION__, FILES = __FILES__;            // setzt scripts/postbuild.mjs ein: Startseite und alles, was sie zum Öffnen braucht
const CACHE = 'aw-' + VERSION, RELIEF = 'aw-berge1', HOME = new URL('./', self.registration.scope).href, ASSETS = HOME + 'assets/', WAIT_MS = 2500;

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await Promise.all(FILES.map(async f => {
    const url = new URL(f, HOME).href, same = url.startsWith(ASSETS) && await caches.match(url);   // unveränderte Dateien (Prüfsumme im Namen) nicht neu laden
    const r = same || await fetch(url, url.startsWith(ASSETS) ? {} : { cache: 'no-cache' });
    if(!r.ok) throw new Error(f + ': HTTP ' + r.status);
    await c.put(url, r);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for(const k of await caches.keys()) if(k.startsWith('aw-') && k !== CACHE && k !== RELIEF) await caches.delete(k);      // das Gelände der Regenkarte bleibt auch nach einem Update gespeichert
  if(self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
  await self.clients.claim();
})()));

/** Startseite: aus dem Netz (immer aktuell); dauert das zu lange oder fehlt die Verbindung, die gespeicherte. */
async function home(e){
  const net = (async () => (e.preloadResponse && await e.preloadResponse) || fetch(e.request))();
  net.catch(() => {});
  const saved = await caches.match(HOME); if(!saved) return net;
  const r = await Promise.race([net.catch(() => null), new Promise(ok => setTimeout(ok, WAIT_MS))]);
  return r && r.ok ? r : saved;
}
/** Programmdateien mit Prüfsumme im Namen ändern sich nie: vom Gerät, sonst einmal aus dem Netz. */
async function asset(req){
  const saved = await caches.match(req); if(saved) return saved;
  const r = await fetch(req); if(r.ok){ const c = await caches.open(req.url.startsWith(ASSETS + 'berge') ? RELIEF : CACHE); await c.put(req, r.clone()); }
  return r;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if(e.request.method !== 'GET' || u.origin !== self.location.origin) return;                    // Datenbank und GeoSphere nie anfassen
  u.search = u.hash = '';
  if(e.request.mode === 'navigate'){ if(u.href === HOME || u.href === HOME + 'index.html') e.respondWith(home(e)); }
  else if(u.href.startsWith(ASSETS)) e.respondWith(asset(e.request));
});

/* ---------- Morgen-Mitteilung ---------- */
function idbGet(key){
  return new Promise(res => {
    const r = indexedDB.open('aw', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { try { const q = r.result.transaction('kv').objectStore('kv').get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch(e){ res(null); } };
    r.onerror = () => res(null);
  });
}

self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let d = {}; try { d = e.data ? e.data.json() : {}; } catch(_){}
    const prefs = (await idbGet('prefs')) || {};
    let title = 'Dein Atemwetter', body = 'Schau dir den Tagestipp für heute an.';
    if(d.day && d.day.aqi_max != null){ const t = dailyTip(d.day, prefs, d.place && d.place.name, new Date().getHours()); title = t.title + (d.place && d.place.name ? ' · ' + d.place.name : ''); body = t.text; }
    await self.registration.showNotification(title, { body, icon: 'icon-192.png', tag: 'aw-daily', lang: 'de', data: { url: './#heute' } });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for(const c of all){ if(c.url.startsWith(self.registration.scope)){ await c.focus(); if(c.navigate) c.navigate(url).catch(() => {}); return; } }
    await self.clients.openWindow(url);
  })());
});
