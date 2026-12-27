// Probe am echten Android-System (virtuelles Handy bei GitHub, .github/workflows/app-probe.yml): Kommen ältere App-Versionen zur neuesten,
// bleiben die Einstellungen erhalten, lässt sich die Regenkarte mit Fingern bedienen? Ergebnis und Bilder stehen im Protokoll, sie ändert nichts.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const P = 'at.mayoka.atemwetter', sleep = ms => new Promise(r => setTimeout(r, ms)), say = (...a) => console.log('PROBE', ...a);
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e8, timeout: 120000 }), sh = c => adb('shell', c);
const plain = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Alles, was gerade am Bildschirm steht: Text und Mitte. */
function screen(){
  for(let i = 0; i < 3; i++) try {
    sh('uiautomator dump /sdcard/u.xml >/dev/null 2>&1'); const x = adb('exec-out', 'cat', '/sdcard/u.xml');
    return [...x.matchAll(/<node [^>]*>/g)].map(([n]) => { const a = k => plain((new RegExp(' ' + k + '="([^"]*)"').exec(n) || ['', ''])[1]), b = (a('bounds').match(/\d+/g) || [0, 0, 0, 0]).map(Number);
      return { t: [...new Set([a('text'), a('content-desc')])].filter(Boolean).join(' | ').replace(/\s+/g, ' ').trim(), x: (b[0] + b[2]) >> 1, y: (b[1] + b[3]) >> 1, w: b[2] - b[0], h: b[3] - b[1] }; }).filter(n => n.t && n.h > 8 && n.w > 8);
  } catch(e){}
  return [];
}
const find = re => { const s = screen(), w = s.find(n => n.t === 'Wait') && s.find(n => /isn't responding/.test(n.t)); if(w){ say('  Meldung des virtuellen Handys weggetippt:', w.t); tap(s.find(n => n.t === 'Wait')); } return s.find(n => re.test(n.t)); };
async function until(re, ms = 25000){ const t0 = Date.now(); for(;;){ const n = find(re); if(n) return Object.assign(n, { ms: Date.now() - t0 }); if(Date.now() - t0 > ms) return null; await sleep(600); } }
const tap = n => sh(`input tap ${n.x} ${n.y}`);
/** Bild ins Protokoll: verkleinert, in Zeilen zu 3000 Zeichen */
function pic(name){
  writeFileSync('/tmp/p.png', execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 }));
  const b = execFileSync('python3', ['-c', 'import io,sys,base64\nfrom PIL import Image\ni=Image.open("/tmp/p.png").convert("RGB"); i.thumbnail((460,1000)); o=io.BytesIO(); i.save(o,"JPEG",quality=66); sys.stdout.write(base64.b64encode(o.getvalue()).decode())'], { encoding: 'utf8', maxBuffer: 1e8 });
  for(let i = 0, n = 0; i < b.length; i += 3000) console.log('BILD ' + name + ' ' + n++ + ' ' + b.slice(i, i + 3000));
}
const start = () => sh(`am start -W -n ${P}/.MainActivity >/dev/null 2>&1`), home = () => sh('input keyevent KEYCODE_HOME'), stop = () => sh(`am force-stop ${P}`);
/** Was ist gerade vorne, und läuft die App noch als derselbe Prozess? */
const front = () => (/(?:topResumedActivity|mResumedActivity)[^\n]*?([\w.]+\/[\w.$]+)/.exec(sh('dumpsys activity activities')) || [])[1] || 'nichts', pid = () => { try { return sh('pidof ' + P).trim(); } catch(e){ return 'läuft nicht'; } };
const number = () => (/versionName=(\S+)/.exec(sh(`dumpsys package ${P}`)) || [])[1];
const READY = /^(Gut|Recht gut|Mäßig|Schlecht|Sehr schlecht|Extrem schlecht)\b/, HINT = /neue App-Version|Neue App-Version|neue Version von Atemwetter|bitte die App aktualisieren/;
const hint = n => n ? '„' + n.t.slice(0, 150) + '“ nach ' + (n.ms / 1000).toFixed(1) + ' s' : 'KEIN Hinweis';
async function open(){ start(); const n = await until(READY, 60000); say('  offen:', n ? n.t + ' nach ' + (n.ms / 1000).toFixed(1) + ' s' : 'NICHT bereit, zu sehen: ' + screen().slice(0, 8).map(x => x.t).join(' · ').slice(0, 300)); return n; }
/** Startet Android die Google-Play-Dienste neu, beendet es die App gleich mit („depends on provider …FontsProvider in dying proc“): Der Webteil von Android
    hält eine Verbindung zu deren Schriften-Dienst, unabhängig von unserem Programm. Am frischen virtuellen Handy passiert das oft in der ersten Minute,
    auf echten Handys selten. Dann wieder öffnen. Gemessen am 24.12.2026 mit 2.0.22 und dieser Fassung, auch ohne die Emoji-Funktion von AndroidX. */
async function back(){ if(!/atemwetter\//.test(front())){ say('  App war nicht mehr vorne, vorne ist', front()); await open(); } }
/** Seite um dy Bildpunkte weiterziehen und kurz festhalten, damit sie nicht nachläuft. */
const drag = dy => { const y = dy > 0 ? 1750 : 750; sh(`input motionevent DOWN 540 ${y}; input motionevent MOVE 540 ${y - (dy >> 1)}; input motionevent MOVE 540 ${y - dy}; sleep 0.2; input motionevent MOVE 540 ${y - dy}; input motionevent UP 540 ${y - dy}`); };
/** Zur Regenkarte: Reiter „Wetter“, hinunter bis zur Überschrift „Regenradar“ (der ganze Abschnitt heißt auch so) und dort warten, bis die Karte da ist (sie lädt erst, wenn sie ins Bild kommt). */
async function toMap(){
  await back();
  for(let i = 0; i < 6 && !find(/^Wetter$/); i++) sh('input swipe 540 700 540 1900 250');
  const tab = find(/^Wetter$/); if(!tab){ say('  Reiter „Wetter“ nicht gefunden'); return null; } tap(tab); await sleep(3500);
  for(let i = 0; i < 20; i++){ const n = screen().filter(x => /^Regenradar$/.test(x.t)).sort((a, b) => a.h - b.h)[0], d = n && n.h < 200 && n.y > 60 && n.y < 2300 ? n.y - 450 : 700; if(Math.abs(d) < 250) break; drag(Math.max(-900, Math.min(900, d))); await sleep(700); }
  const n = await until(/Karte vergrößern/, 60000); say('  Regenkarte:', n ? 'da nach ' + (n.ms / 1000).toFixed(1) + ' s' : 'NICHT da, zu sehen: ' + screen().map(x => x.t).join(' · ').slice(0, 300)); return n;
}
/** Abstürze der App laut Systemprotokoll, danach leeren */
function crashes(){
  const l = adb('logcat', '-d', '-v', 'brief').split('\n'); sh('logcat -c'); const id = x => (/\(\s*(\d+)\)/.exec(x) || [])[1];
  const own = new Set(l.filter(x => /E\/AndroidRuntime/.test(x) && x.includes('Process: ' + P)).map(id));
  const hit = l.filter(x => /Force finishing|has died|am_kill|ANR in|Fatal signal|render process/i.test(x) && (x.includes(P) || /sandboxed_process/.test(x)) || own.has(id(x)) && /E\/AndroidRuntime/.test(x));
  for(const x of [...new Set(hit)].slice(0, 16)) say('  PROTOKOLL', x.slice(0, 260));
}
async function step(name, job){ say('=== ' + name); try { await job(); } catch(e){ say('  FEHLER in der Probe:', String(e.message || e).slice(0, 300)); } try { crashes(); } catch(e){} }

/* ---------- Zwei Finger: Ereignisse direkt an den Berührungssensor ---------- */
let touch = null;
function sensor(){
  const [W, H] = /(\d+)x(\d+)/.exec(sh('wm size')).slice(1).map(Number), list = sh('getevent -pl').split(/add device \d+: /).slice(1).map(s => ({ dev: s.split('\n')[0].trim(), name: (/name:\s+"([^"]*)"/.exec(s) || [])[1] || '', mx: +(/ABS_MT_POSITION_X.*?max (\d+)/.exec(s) || [])[1], my: +(/ABS_MT_POSITION_Y.*?max (\d+)/.exec(s) || [])[1] })).filter(d => d.mx);
  touch = { W, H, ...(list.find(d => /multi_touch_1$/.test(d.name)) || list[0]) }; say('  Sensor:', JSON.stringify(touch));
}
function fingers(paths, steps = 14){       // paths: je Finger [[x0, y0], [x1, y1]] in Bildpunkten
  const ev = (t, c, v) => { const b = Buffer.alloc(24); b.writeUInt16LE(t, 16); b.writeUInt16LE(c, 18); b.writeInt32LE(v, 20); return b; }, X = x => Math.round(x * touch.mx / touch.W), Y = y => Math.round(y * touch.my / touch.H), syn = ev(0, 0, 0), frames = [];
  for(let s = 0; s <= steps; s++) frames.push(Buffer.concat([...paths.flatMap(([a, b], i) => [ev(3, 0x2f, i), ...(s ? [] : [ev(3, 0x39, 100 + i)]), ev(3, 0x35, X(a[0] + (b[0] - a[0]) * s / steps)), ev(3, 0x36, Y(a[1] + (b[1] - a[1]) * s / steps)), ev(3, 0x3a, 1024)]), ...(s ? [] : [ev(1, 0x14a, 1)]), syn]));
  frames.push(Buffer.concat([...paths.flatMap((_, i) => [ev(3, 0x2f, i), ev(3, 0x39, -1)]), ev(1, 0x14a, 0), syn]));
  mkdirSync('/tmp/finger', { recursive: true }); frames.forEach((f, i) => writeFileSync('/tmp/finger/' + i, f)); adb('push', '/tmp/finger', '/data/local/tmp/'); sh(`cd /data/local/tmp/finger && i=0; while [ $i -lt ${frames.length} ]; do cat $i > ${touch.dev}; sleep 0.02; i=$((i+1)); done`);
}

/** Regenkarte: Knöpfe, ein Finger, zwei Finger. */
async function mapTest(){
  const close = find(/Hinweis schließen/); if(close){ tap(close); await sleep(500); }
  const m = await toMap(); if(!m){ pic('5-keine-karte'); return say('  Karte nicht gefunden'); } pic('5a-normal'); const plus = find(/Karte vergrößern/), minus = find(/Karte verkleinern/), cx = 420, cy = plus.y + 260, own = () => !!find(/Mein Ort/), at = () => (find(/Karte vergrößern/) || {}).y;
  sh(`input tap ${plus.x} ${plus.y}; input tap ${plus.x} ${plus.y}`); await sleep(1500); say('  zweimal schnell +: „Mein Ort“ da', own()); pic('5b-plus-plus');
  let y = at(); sh(`input swipe ${cx} ${cy} ${cx + 200} ${cy + 150} 500`); await sleep(1200); say('  ein Finger verschiebt die Karte, Seite bleibt stehen:', y, '→', at()); pic('5c-verschoben');
  tap(find(/Mein Ort/)); await sleep(1200); say('  „Mein Ort“ getippt, Knopf weg:', !own());
  y = at(); sh(`input swipe ${cx} ${cy} ${cx} ${cy - 200} 500`); await sleep(1500); say('  normaler Ausschnitt: ein Finger scrollt die Seite:', y, '→', at());
  say('  ' + adb('root').trim()); await sleep(4000); adb('wait-for-device'); sensor(); const p = find(/Karte vergrößern/), py = p.y + 260; y = at();
  fingers([[[cx - 60, py], [cx - 300, py]], [[cx + 60, py], [cx + 300, py]]]); await sleep(1500); say('  zwei Finger auseinander: „Mein Ort“ da', own(), '| Seite', y, '→', at()); pic('5d-zwei-finger');
  const h = find(/Mein Ort/); if(h) tap(h); await sleep(1200); fingers([[[cx - 300, py], [cx - 80, py]], [[cx + 300, py], [cx + 80, py]]]); await sleep(12000); say('  zwei Finger zusammen: „Mein Ort“ da', own(), '| Hinweis:', (find(/Umkreis/) || {}).t || 'keiner'); pic('5e-zusammen');
}
/** Zum Fußbereich ganz unten: liefert den Knopf „Nach Update suchen“. */
async function toFoot(){
  await back();
  for(let i = 0; i < 25; i++){ const n = find(/^(Nach Update suchen|Jetzt neu laden|Jetzt aktualisieren)$/); if(n && n.y > 200 && n.y < 2250) return n; sh('input swipe 540 1900 540 300 150'); await sleep(700); }
  return null;
}

sh('settings put global hide_error_dialogs 1');   // hängt der Startbildschirm des virtuellen Handys, verdeckt sonst seine Meldung die App; Abstürze der App stehen trotzdem im Protokoll
const part = process.argv[2];   // alt: alt.apk, frisch.apk und neueste.apk · neu: neu.apk
if(part === 'alt'){
  await step('1. Ältere App: öffnen', async () => {
    adb('install', '-r', 'alt.apk'); say('  installiert:', number()); await open(); await sleep(15000); say('  beim Öffnen:', hint(find(HINT) && Object.assign(find(HINT), { ms: 15000 }))); pic('1-geoeffnet');
    const b = find(/Ort: .*ändern/); if(b){ tap(b); await sleep(1500); const c = find(/^Bregenz$/); if(c) tap(c); else { const s = find(/Ort suchen|z\. B\. Feldkirch/); if(s){ tap(s); await sleep(500); } sh('input text Bregenz'); await sleep(1200); const d = screen().filter(n => /^Bregenz$/.test(n.t)).pop(); if(d) tap(d); } await sleep(4000); } say('  Ort umgestellt auf:', (find(/Ort: /) || {}).t);
  });
  await step('2. Ältere App: zum Startbildschirm und zurück', async () => {
    for(let i = 1, n = null; i < 4 && !n; i++){ const a = pid(); home(); await sleep(4000); const f = front(); start(); n = await until(HINT, 30000); say('  Rückkehr ' + i + ':', hint(n), '| dazwischen vorne:', f, '| Prozess', a, '→', pid()); }
    pic('2-zurueck'); const b = find(/^Jetzt aktualisieren/); if(b){ tap(b); await sleep(7000); say('  „Jetzt aktualisieren“ öffnet:', front()); pic('2-knopf'); }
  });
  await step('3. Ältere App: ganz schließen und neu öffnen', async () => { stop(); await sleep(1500); await open(); say('  Ort:', (find(/Ort: /) || {}).t); const m = await toMap(); say('  neues Programm mit Zoom-Knöpfen:', m ? 'ja' : 'nein'); pic('3-neues-programm'); });
  await step('4. Neueste App über die ältere installieren', async () => { stop(); say('  ' + adb('install', '-r', 'neueste.apk').trim().split('\n').pop(), '| Nummer jetzt', number()); await open(); say('  Ort (Einstellung erhalten?):', (find(/Ort: /) || {}).t, '| Hinweis:', hint(find(HINT))); pic('4-neueste'); });
  await step('5. Regenkarte mit Fingern', mapTest);
  await step('6. Andere App-Version frisch installiert: Meldet sie sich schon beim Öffnen?', async () => {
    adb('uninstall', P); adb('install', 'frisch.apk'); say('  installiert:', number()); await open(); say('  beim Öffnen:', hint(await until(HINT, 30000))); pic('6-geoeffnet');
    const b = find(/^Jetzt neu laden/); if(b){ tap(b); await sleep(6000); await until(READY, 30000); say('  neu geladen, Hinweis:', hint(find(HINT))); const m = await toMap(); say('  neues Programm mit Zoom-Knöpfen:', m ? 'ja' : 'nein'); pic('6-neu-geladen'); }
  });
}
if(part === 'neu'){
  const ANSWER = /neueste Version|nicht geklappt|Version ist bereit|neue App-Version/, answer = async ms => { const n = await until(ANSWER, ms); return n ? '„' + n.t.slice(0, 120) + '“' : 'KEINE Antwort'; };
  await step('1. Neue App: öffnen', async () => { adb('install', 'neu.apk'); say('  installiert:', number()); await open(); say('  beim Öffnen:', hint(await until(HINT, 30000))); pic('n1-geoeffnet'); });
  await step('2. Regenkarte mit Fingern', mapTest);
  await step('3. Knopf „Nach Update suchen“, ohne und mit Internet', async () => {
    let b = await toFoot(); say('  Version:', (find(/^Version 2/) || {}).t, '| Knopf:', b && b.t); pic('n2-fuss'); if(!b) return;
    say('  vor dem Flugmodus: vorne', front(), 'Prozess', pid()); sh('cmd connectivity airplane-mode enable'); await sleep(4000); say('  im Flugmodus: vorne', front(), 'Prozess', pid()); crashes();
    if(!/atemwetter/.test(front())){ start(); await sleep(6000); b = await toFoot(); } if(b) tap(b); await sleep(1500); say('  ohne Internet:', await answer(40000)); pic('n2-ohne-internet');
    sh('cmd connectivity airplane-mode disable'); await sleep(9000); b = await toFoot(); if(b) tap(b); await sleep(4000); say('  mit Internet:', await answer(40000)); pic('n2-mit-internet');
    b = find(/^Jetzt neu laden$/); if(b){ tap(b); await sleep(6000); await until(READY, 30000); pic('n2-neu-geladen'); say('  neu geladen, zu sehen:', screen().slice(0, 6).map(n => n.t).join(' · ').slice(0, 200)); }
  });
  await step('4. Bildschirm und Töne während Eisbad und Atemübung (Abschaltzeit 15 s, nichts wird berührt)', async () => {
    sh('dumpsys battery unplug; settings put global stay_on_while_plugged_in 0; settings put system screen_off_timeout 15000');
    const lit = () => /mWakefulness=Awake/.test(sh('dumpsys power')), wake = async () => { sh('input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard'); await sleep(1200); }, uid = (/(?:userId|appId)=(\d+)/.exec(sh('dumpsys package ' + P)) || [])[1];
    const locks = () => sh('dumpsys power').split('\n').filter(l => /SCREEN_(BRIGHT|DIM)|FULL_WAKE/.test(l)).map(l => l.trim().slice(0, 110)).join(' ; ') || 'keine', sound = () => sh('dumpsys audio').split('\n').filter(l => /AudioPlaybackConfiguration/.test(l) && l.includes('u/pid:' + uid)).map(l => (/state:(\w+)/.exec(l) || [])[1]).join(',') || 'keiner';
    const to = async re => { await wake(); if(!/atemwetter\//.test(front())){ start(); await sleep(5000); } for(let i = 0; i < 12 && !find(re); i++) sh('input swipe 540 700 540 1900 200'); const n = find(re); if(n){ tap(n); await sleep(3500); } return n; };
    const press = async re => { let n = find(re); for(let i = 0; i < 8 && !(n && n.y > 200 && n.y < 2200); i++){ drag(500); await sleep(500); n = find(re); } if(n) tap(n); return n; };
    await to(/^Heute$/); await sleep(26000); say('  Gegenprobe ohne Zeitgeber, nach 26 s: Bildschirm', lit() ? 'AN (die Probe taugt so nicht)' : 'aus, wie erwartet');
    await to(/^Eisbad$/); pic('n4-eisbad'); if(!await press(/^Starten$/)) return say('  „Starten“ nicht gefunden, zu sehen:', screen().map(x => x.t).join(' · ').slice(0, 300));
    const t0 = Date.now(); await sleep(1500); say('  Eisbad gestartet, Sperren:', locks(), '| Ton:', sound()); await sleep(33500); say('  Eisbad nach 35 s: Bildschirm', lit() ? 'AN' : 'AUS', '| Sperren:', locks(), '| zu sehen:', screen().filter(x => /Gleich|Kälteschock|ruhiger|heraus|^\+?\d+:\d\d$|^\d+$/.test(x.t)).map(x => x.t).join(' · ')); pic('n4-im-bad');
    let end = null; const heard = new Set(); while(!end && Date.now() - t0 < 240000){ end = find(/^Geh jetzt heraus$/i); if(!lit()){ say('  Bildschirm ging aus nach', Math.round((Date.now() - t0) / 1000), 's'); break; } if(!end) await sleep(300); }
    for(let i = 0; i < 12; i++){ heard.add(sound()); await sleep(400); } say('  „Geh jetzt heraus“:', end ? 'nach ' + Math.round((Date.now() - t0) / 1000) + ' s' : 'NICHT gesehen', '| Bildschirm', lit() ? 'AN' : 'AUS', '| Ton:', [...heard].join(' / ')); pic('n4-ende');
    await wake(); await press(/^Ich bin draußen$/); await sleep(1500); say('  danach:', screen().filter(x => /aufwärmen|Im Wasser/i.test(x.t)).map(x => x.t.slice(0, 60)).join(' · '), '| Sperren:', locks()); pic('n4-danach'); await sleep(26000); say('  26 s nach dem Bad: Bildschirm', lit() ? 'AN' : 'aus, wie erwartet');
    await to(/^Atmen$/); if(await press(/^Starten$/)){ await sleep(35000); say('  Atemübung nach 35 s: Bildschirm', lit() ? 'AN' : 'AUS', '| Sperren:', locks()); await wake(); pic('n4-atmen'); }
    sh('settings put system screen_off_timeout 600000; dumpsys battery reset');
  });
  await step('5. Ganz schließen und neu öffnen', async () => { stop(); await sleep(1500); await open(); say('  Hinweis:', hint(find(HINT))); pic('n3-neu-geoeffnet'); });
}
say('fertig');
