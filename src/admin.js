/* Atemwetter – Verwaltung (Dashboard): Tipp der Woche, Partner-Box, QR-Code, Partner-Codes, Stand der Daten.
   Eigener Programmteil: wird nur geladen, wenn jemand die Verwaltung öffnet oder schon angemeldet ist. Besucherinnen und Besucher
   laden ihn nie; die Android- und iPhone-App öffnet dafür die Website. Schreiben dürfen nur Admins (Regeln in der Datenbank). */
import { createClient } from '@supabase/supabase-js';
import qrcode from 'qrcode-generator';
import { SUPABASE_URL, SUPABASE_ANON_KEY, SITE_URL } from './config.js';
import { manualTipActive, manualTipUntil, viennaToday } from './tips.js';
import { CHANNELS, WHATSAPP } from './promo.js';
import { EX } from './breath.js';
import html from './admin.html?raw';

const FIELDS = {
  'd-tip-title':['tip','title'], 'd-tip-text':['tip','text'],
  'd-p-name':['partner','name'], 'd-p-head':['partner','headline'], 'd-p-text':['partner','text'],
  'd-p-code':['partner','code'], 'd-p-note':['partner','note'], 'd-p-contact':['partner','contact'], 'd-p-url':['partner','url'],
  'd-p-phone':['partner','phone'], 'd-p-booking':['partner','booking'], 'd-p-hint':['partner','hint'],
  'd-p-own':['partner','ownTitle'], 'd-p-own-text':['partner','ownText'], 'd-p-own-url':['partner','ownUrl'], 'd-p-own-until':['partner','ownUntil'] };
const ok = async q => { const { data, error } = await q; if(error) throw error; return data; };

/**
 * @param ctx { STATE, PLACES, today(), curPlace(), band(), shortDay(), weekTip(), changed() } aus src/app.js
 * @returns { open() }
 */
export function initAdmin(ctx){
  const { STATE, PLACES } = ctx, $ = id => document.getElementById(id);
  // Fehler aus einem abgelaufenen Anmeldelink lesen, bevor die Anmeldung die Adresse aufräumt
  const failed = /[?&#]error=/.test(location.search + location.hash);
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
  document.getElementById('aw-root').insertAdjacentHTML('beforeend', html);
  const say = (id, text, err) => { const st = $(id); st.className = err ? 'status err' : 'status'; st.textContent = text; };
  let isAdmin = false, before = {}, codes = [], pendingDel = null;

  /* ---- Formular ---- */
  // Kanäle: Solange nichts gespeichert ist, gelten die Adressen von mayoka.at. Ein geleertes Feld bleibt leer.
  const LINKS = { ...Object.fromEntries(Object.entries(CHANNELS).map(([id, c]) => [id, c[1]])), whatsapp: WHATSAPP };
  $('d-videos').innerHTML = EX.map(e => '<label class="f">' + e.name + '<input id="d-v-' + e.id + '" inputmode="url" placeholder="https://…"></label>').join('');
  function fillForm(){
    for(const id in FIELDS){ const [a, b] = FIELDS[id]; $(id).value = (STATE[a] || {})[b] || ''; }
    const p = STATE.partner || {}; for(const id in LINKS) $('d-p-' + id).value = p[id] === undefined ? LINKS[id] : p[id];
    for(const e of EX) $('d-v-' + e.id).value = (p.videos || {})[e.id] || '';
    $('d-link').value = STATE.appLink || ''; $('d-store').value = STATE.storeUrl || '';
    $('d-p-showhints').checked = (STATE.partner || {}).showHints !== false;
    $('d-tip-auto').checked = !!(STATE.tip || {}).auto;
    before = { title: (STATE.tip || {}).title || '', text: (STATE.tip || {}).text || '' };
    tipStatus(); renderQR();
  }
  function readForm(){
    for(const id in FIELDS){ const [a, b] = FIELDS[id]; STATE[a] = STATE[a] || {}; STATE[a][b] = $(id).value.trim(); }
    STATE.appLink = $('d-link').value.trim(); STATE.storeUrl = $('d-store').value.trim();
    STATE.partner.showHints = $('d-p-showhints').checked;
    for(const id in LINKS) STATE.partner[id] = $('d-p-' + id).value.trim();
    STATE.partner.videos = Object.fromEntries(EX.map(e => [e.id, $('d-v-' + e.id).value.trim()]).filter(v => v[1]));
    const t = STATE.tip; t.auto = $('d-tip-auto').checked;
    // Eigener Text gilt bis Sonntag: Datum neu setzen, wenn er neu ist oder abgelaufen war
    if(!t.title && !t.text) t.date = '';
    else if(!t.auto && (t.title !== before.title || t.text !== before.text || !manualTipActive(t))) t.date = viennaToday();
    before = { title: t.title, text: t.text };
    tipStatus();
  }
  function tipStatus(){
    const t = STATE.tip || {};
    $('d-tip-status').textContent = t.auto || (!t.title && !t.text) ? 'Die App zeigt den automatischen Tipp dieser Woche (' + ctx.curPlace().name + ': „' + ctx.weekTip().title + '“).'
      : manualTipActive(t) ? 'Dein Text erscheint bis ' + ctx.shortDay(manualTipUntil(t)) + '. Ab Montag kommt wieder der automatische Tipp.'
      : 'Dein Text ist abgelaufen. Die App zeigt den automatischen Tipp. Beim Speichern erscheint dein Text bis Sonntag.';
  }
  function renderQR(){
    const typed = $('d-link').value.trim(), link = typed || SITE_URL, box = $('qr'), good = /^https:\/\/\S+$/.test(link);
    box.textContent = ''; box.hidden = $('d-qr-save').hidden = !good;
    $('d-qr-status').textContent = good ? '' : 'Der Link muss mit https:// beginnen.';
    if(!good) return;
    const q = qrcode(0, 'M'); q.addData(link); q.make();
    const n = q.getModuleCount(), cell = Math.max(2, Math.floor(220 / n)), c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = c.height = n * cell; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#17262b';
    for(let r = 0; r < n; r++) for(let k = 0; k < n; k++) if(q.isDark(r, k)) g.fillRect(k * cell, r * cell, cell, cell);
    box.append(c);
  }
  $('d-link').addEventListener('input', renderQR);
  $('d-qr-save').addEventListener('click', () => {
    const c = $('qr').querySelector('canvas'); if(!c) return;
    const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = 'atemwetter-qr.png';
    document.body.append(a); a.click(); a.remove(); $('d-qr-status').textContent = 'Heruntergeladen.';
  });
  $('d-publish').addEventListener('click', async () => {
    if(!isAdmin) return say('d-pub-status', 'Bitte zuerst anmelden.', true);
    readForm(); $('d-publish').disabled = true; say('d-pub-status', 'Wird gespeichert …');
    try {
      await ok(sb.from('content').upsert({ id: 'main', tip: STATE.tip, partner: STATE.partner, app_link: STATE.appLink || '', store_url: STATE.storeUrl || '', updated_at: new Date().toISOString() }));
      ctx.changed(); say('d-pub-status', 'Gespeichert.');
    } catch(e){ say('d-pub-status', 'Speichern hat nicht geklappt (' + (e && e.message || 'Fehler') + ').', true); }
    finally { $('d-publish').disabled = false; }
  });

  /* ---- Stand der Daten: auf einen Blick, ob die Automatik heute gelaufen ist ---- */
  async function dataStatus(){
    const day = viennaToday(), count = async more => { const q = sb.from('air_days').select('place_id', { count: 'exact', head: true }).eq('date', day), r = await (more ? more(q) : q); if(r.error) throw r.error; return r.count; };
    try {
      const [air, pollen, last] = await Promise.all([count(), count(q => q.not('pollen', 'is', null)), ok(sb.from('air_days').select('updated_at').order('updated_at', { ascending: false }).limit(1))]);
      const t = ctx.today(), n = PLACES.filter(p => p.id !== 'gps').length;
      $('d-air').textContent = 'Heute vorhanden: Luftwerte für ' + air + ' von ' + n + ' Orten, Pollenwerte für ' + pollen + '. Zuletzt aktualisiert: ' + (last[0] ? new Date(last[0].updated_at).toLocaleString('de-AT', { dateStyle: 'medium', timeStyle: 'short' }) : 'unbekannt') + '.' + (t ? ' ' + ctx.curPlace().name + ' heute: Index ' + t.aqi_max + ' (' + ctx.band(t.aqi_max).name + ').' : '');
    } catch(e){ $('d-air').textContent = 'Der Stand der Daten ist gerade nicht abrufbar.'; }
  }

  /* ---- Partner-Codes ---- */
  const cell = (cls, text) => { const td = document.createElement('td'); td.className = cls; td.textContent = text; return td; };
  const act = (what, cls, text, label) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small' + cls; b.dataset.act = what; b.textContent = text; if(label) b.setAttribute('aria-label', label); return b; };
  function renderCodes(){
    $('codes-empty').hidden = codes.length > 0;
    $('codes-body').replaceChildren(...codes.map(c => {
      const tr = document.createElement('tr'), n = cell('', ''), del = cell('', ''), num = document.createElement('span');
      tr.dataset.id = c.id; num.className = 'num'; num.style.cssText = 'display:inline-block;min-width:2.5ch'; num.textContent = c.count || 0;
      n.append(num, ' ', act('minus', ' ghost', '−', 'Einlösung abziehen'), ' ', act('plus', '', '+1', 'Einlösung zählen')); del.append(act('del', ' ghost', 'Entfernen'));
      tr.append(cell('', c.name), cell('num', c.code), n, del); return tr;
    }));
  }
  async function loadCodes(){
    say('c-status', 'Lädt …');
    try { codes = await ok(sb.from('partner_codes').select('*').order('created_at')); say('c-status', ''); renderCodes(); }
    catch(e){ say('c-status', 'Die Liste ist nicht verfügbar.', true); }
  }
  $('codes-body').addEventListener('click', async e => {
    const b = e.target.closest('button'); if(!b || !isAdmin) return;
    const id = b.closest('tr').dataset.id, c = codes.find(x => x.id === id), what = b.dataset.act; if(!c) return;
    try {
      if(what === 'plus' || (what === 'minus' && (c.count || 0) > 0)) await ok(sb.rpc('change_code_count', { code_id: id, delta: what === 'plus' ? 1 : -1 }));
      else if(what === 'del' && pendingDel === id){ pendingDel = null; await ok(sb.from('partner_codes').delete().eq('id', id)); }
      else if(what === 'del'){ pendingDel = id; b.textContent = 'Wirklich entfernen?'; setTimeout(() => { if(pendingDel === id){ pendingDel = null; b.textContent = 'Entfernen'; } }, 4000); return; }
      else return;
      await loadCodes();
    } catch(err){ say('c-status', 'Änderung nicht gespeichert.', true); }
  });
  $('c-add').addEventListener('click', async () => {
    const name = $('c-name').value.trim(), code = $('c-code').value.trim().toUpperCase();
    if(!name || !code) return say('c-status', 'Bitte Partner und Code eintragen.', true);
    if(!/^[A-Z0-9-]{2,24}$/.test(code)) return say('c-status', 'Der Code darf nur Buchstaben ohne Umlaute, Ziffern und Bindestriche enthalten (2 bis 24 Zeichen).', true);
    if(codes.some(c => c.code === code)) return say('c-status', 'Diesen Code gibt es schon.', true);
    try { await ok(sb.from('partner_codes').insert({ name, code })); $('c-name').value = $('c-code').value = ''; await loadCodes(); say('c-status', 'Angelegt.'); }
    catch(err){ say('c-status', 'Anlegen hat nicht geklappt.', true); }
  });

  /* ---- Öffnen, Anmelden ---- */
  function show(){ fillForm(); if(isAdmin){ loadCodes(); dataStatus(); } }
  function open(){ show(); $('dash').hidden = false; $('app').hidden = true; window.scrollTo(0, 0); $('close-dash').focus({ preventScroll: true }); }
  $('close-dash').addEventListener('click', () => { $('dash').hidden = true; $('app').hidden = false; if(location.hash === '#verwalten') history.replaceState(null, '', location.pathname); $('open-admin').focus({ preventScroll: true }); });
  function setAdmin(on, email){
    isAdmin = !!on;
    $('open-dash').hidden = !isAdmin; $('d-admin').hidden = !isAdmin; $('d-logout').hidden = !email; $('d-login').hidden = isAdmin;
    if(email && !isAdmin) say('d-login-status', 'Angemeldet als ' + email + ', aber dieses Konto ist nicht für die Verwaltung freigeschaltet.', true);
    if(isAdmin && !$('dash').hidden) show();
  }
  let who;                                                 // Prüfung nur, wenn sich die Anmeldung wirklich ändert
  async function check(session){
    const email = session && session.user ? session.user.email : null; if(email === who) return; who = email;
    if(!email) return setAdmin(false, null);
    const { data, error } = await sb.rpc('is_admin'); if(error) who = undefined; setAdmin(!error && data === true, email);
  }
  sb.auth.onAuthStateChange((_e, session) => { setTimeout(() => check(session), 0); });   // meldet auch die gespeicherte Anmeldung beim Start
  if(failed) say('d-login-status', 'Der Anmeldelink ist abgelaufen oder wurde schon benutzt. Bitte einen neuen senden.', true);
  $('d-send-link').addEventListener('click', async () => {
    const email = $('d-email').value.trim();
    if(!/^\S+@\S+\.\S+$/.test(email)) return say('d-login-status', 'Bitte eine gültige E-Mail-Adresse eintragen.', true);
    $('d-send-link').disabled = true; say('d-login-status', 'Wird gesendet …');
    try {
      await ok(sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname + '#verwalten', shouldCreateUser: false } }));
      say('d-login-status', 'Link gesendet. Öffne ihn auf diesem Gerät im selben Browser, dann bist du angemeldet.');
    } catch(e){ say('d-login-status', 'Senden hat nicht geklappt (' + (e && e.message || 'Fehler') + ').', true); }
    finally { $('d-send-link').disabled = false; }
  });
  $('d-logout').addEventListener('click', async () => { await sb.auth.signOut(); setAdmin(false, null); });

  return { open };
}
