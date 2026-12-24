// Atemwetter – Chrome ohne Zusatzpaket fernsteuern. Genutzt vom Probelauf (tests/browser.test.mjs) und für das Vorschaubild (make_share_image.mjs).
// Auf den Rechnern von GitHub ist Chrome schon dabei. Anderer Ort: Umgebungsvariable CHROME_PATH.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WHERE = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/pw-browsers/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'];
export const chromePath = () => WHERE.find(p => p && existsSync(p)) || null;

export async function openChrome(){
  const dir = mkdtempSync(join(tmpdir(), 'aw-chrome-'));
  const ps = spawn(chromePath(), ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--disable-background-networking', '--disable-component-update', '--remote-debugging-port=0', '--user-data-dir=' + dir, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const gone = new Promise(ok => ps.once('exit', ok));
  const url = await new Promise((ok, no) => {
    let out = ''; const late = setTimeout(() => no(new Error('Chrome startet nicht: ' + out)), 30000);
    ps.stderr.on('data', d => { out += d; const m = /DevTools listening on (ws:\S+)/.exec(out); if(m){ clearTimeout(late); ok(m[1]); } });
    gone.then(() => { clearTimeout(late); no(new Error('Chrome hat sich beendet: ' + out)); });
  });
  const ws = new WebSocket(url); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('Chrome antwortet nicht')); });
  let last = 0; const open = new Map(), listen = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data), w = open.get(m.id);
    if(w){ open.delete(m.id); if(m.error) w.no(new Error(w.method + ': ' + m.error.message)); else w.ok(m.result); }
    else if(listen.has(m.sessionId)) listen.get(m.sessionId)(m.method, m.params);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { open.set(++last, { ok, no, method }); ws.send(JSON.stringify({ id: last, method, params, sessionId })); });

  /** Neues Fenster mit eigenem Speicher. on(Ereignis, Angaben) erhält alle Meldungen der Seite. */
  async function page(on = () => {}){
    const { browserContextId } = await send('Target.createBrowserContext'), { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), cmd = (m, p) => send(m, p, sessionId);
    let loaded = () => {}; listen.set(sessionId, (m, p) => { if(m === 'Page.loadEventFired') loaded(); on(m, p, cmd); });
    await cmd('Page.enable'); await cmd('Runtime.enable');
    const eval_ = async js => { const r = await cmd('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }); if(r.exceptionDetails) throw new Error(js + ' → ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
    return { cmd, eval: eval_,
      size: (width, height, scale = 1) => cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: width < 700 }),
      async goto(to){ const done = new Promise((ok, no) => { loaded = ok; setTimeout(() => no(new Error(to + ' lädt nicht')), 20000).unref(); }); const r = await cmd('Page.navigate', { url: to }); if(r.errorText) throw new Error(to + ': ' + r.errorText); await done; },
      async until(js, text = js, ms = 10000){ for(const t0 = Date.now(); ; ){ if(await eval_('!!(' + js + ')')) return; if(Date.now() - t0 > ms) throw new Error('Nicht eingetreten: ' + text); await new Promise(r => setTimeout(r, 50)); } },
      async shot(){ return Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'); },
      close: () => send('Target.disposeBrowserContext', { browserContextId }) };
  }
  async function close(){ try { await send('Browser.close'); } catch(e){ ps.kill(); } await gone; ws.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
  return { page, close };
}
