/* Atemwetter – Einstieg: Schriften, Gestaltung, Daten laden, Oberfläche starten. */
import './fonts.css';
import './styles.css';
import { start } from './data.js';
import { startApp } from './app.js';
import { initNative } from './native.js';

const native = import.meta.env.MODE === 'single' ? initNative() : null;      // nur die Apps (app.html) brauchen den Zusatz, auf der Website fällt er beim Bauen weg
/* Merker für die Android- und iPhone-App: Diese Programmversion ist einwandfrei. Fehlt er beim nächsten Öffnen, kehrt die App zur
   mitgelieferten Version zurück. Wird sie schon während des Ladens geschlossen, ist die Version trotzdem in Ordnung – nur ein Programmfehler zählt. */
let broken = false;
const bootOk = () => { try { if(window.__AW_RUNNING && !broken) localStorage.setItem('aw-boot-ok', window.__AW_RUNNING); } catch(e){} };
window.addEventListener('pagehide', bootOk);
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') bootOk(); });
const sorry = () => document.documentElement.classList.add('failed');      // zeigt nur noch den Hinweis mit „Nochmals versuchen“ (index.html)

async function run(){
  let want = null; try { want = localStorage.getItem('aw-place'); } catch(e){}
  let D; try { D = await start(want); } catch(e){ console.error('Atemwetter: keine Daten verfügbar', e); return sorry(); }
  try { startApp(D, native); } catch(e){ broken = true; sorry(); throw e; }
}
run().finally(() => {
  bootOk();
  if(native) return native.watch();      // auch nach einem Fehler: So kommt eine neue, reparierte Version auf das Gerät
  // Website: Programm auf dem Gerät speichern, damit sie sofort und auch ohne Internet öffnet (src/sw.js)
  if(broken || !import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  const reg = () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(e => console.warn('Speichern für unterwegs nicht möglich', e));
  if(document.readyState === 'complete') reg(); else window.addEventListener('load', reg);
});
