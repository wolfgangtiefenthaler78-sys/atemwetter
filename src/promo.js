/* Atemwetter – dezente Hinweise von MAYOKA: jeden Tag ein anderes Thema, passend zur Ansicht und zur Entfernung nach Dornbirn.
   Oben Auswahl und Texte (ohne Bildschirmzugriff, geprüft in tests/promo.test.mjs), unten das Zeichnen. Eigener Programmteil, lädt nach dem Start.
   Regeln: immer als „Partner-Angebot“ gekennzeichnet, nie eine Wirkung auf Krankheiten, bei COPD, Asthma und Allergie kein Preis und kein Weg zur Website.
   Preise, Aktionen und Öffnungszeiten stehen nie hier, sie kommen von mayoka.at (supabase/functions/mayoka). Fehlen sie, fällt das Thema aus. */
const DAY = 864e5, SITE = 'https://mayoka.at/';
/** Kanäle, wie sie auf mayoka.at stehen. In der Verwaltung änderbar; ein leeres Feld blendet den Kanal aus. */
export const CHANNELS = { instagram: ['Instagram', 'https://www.instagram.com/mayoka.vorarlberg/'], facebook: ['Facebook', 'https://www.facebook.com/anderschgsund'], youtube: ['YouTube', 'https://www.youtube.com/@mayoka-andersch-gsund'] };
export const WHATSAPP = '436602206614';
const good = u => /^https:\/\/\S+$/.test(u || '');
export const channel = (p, id) => { const u = p && p[id] !== undefined ? p[id] : CHANNELS[id][1]; return good(u) ? u : ''; };
/** Name im Kanal für das Bild zum Teilen, z. B. „@mayoka.vorarlberg“ */
export const handle = p => { const m = /instagram\.com\/([\w.]+)/.exec(channel(p, 'instagram')); return m ? '@' + m[1] : 'mayoka.at'; };
/** Kennung für die eigene Besucherstatistik von mayoka.at: nur das Thema, nichts über den Menschen und nicht, in welcher Ansicht er war. */
export const tagged = (url, theme) => { if(!/^https:\/\/(www\.)?mayoka\.at\//.test(url)) return url; const u = new URL(url); u.searchParams.set('utm_source', 'atemwetter'); u.searchParams.set('utm_medium', 'app'); u.searchParams.set('utm_campaign', theme); return u.href; };
export const euro = n => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',')) + '\u00a0€';

/* ---------- Offen? ---------- */
/** Gesetzliche Feiertage in Österreich. An diesen Tagen sagt die App nicht „heute offen“. */
export function holiday(day){
  const y = +day.slice(0, 4), md = day.slice(5); if(['01-01', '01-06', '05-01', '08-15', '10-26', '11-01', '12-08', '12-24', '12-25', '12-26', '12-31'].includes(md)) return true;
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30, e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - c % 4) % 7,
    m = Math.floor((a + 11 * d + 22 * e) / 451), x = d + e - 7 * m + 114, easter = Date.UTC(y, Math.floor(x / 31) - 1, x % 31 + 1);
  return [1, 39, 50, 60].some(n => new Date(easter + n * DAY).toISOString().slice(0, 10) === day);
}
/** Wie lange ist heute noch offen? Minuten seit Mitternacht oder null. Eine Stunde vor Schluss lohnt der Hinweis nicht mehr. */
export function openUntil(H, day, min){
  if(!H || holiday(day)) return null;
  const d = new Date(day + 'T12:00:00Z').getUTCDay(), nth = Math.ceil(+day.slice(8) / 7), t = d === 6 && H.sat ? (H.sat.nth.includes(nth) ? H.sat.t : null) : H.days && H.days[d];
  return t && min < t[1] - 60 ? t[1] : null;
}
const clock = m => Math.floor(m / 60) + (m % 60 ? ':' + String(m % 60).padStart(2, '0') : '') + ' Uhr';
const nice = day => new Date(day + 'T12:00:00').toLocaleDateString('de-AT', { day: 'numeric', month: 'long' });

/* ---------- Themen ---------- */
// lead: Überschrift, sub: Zeile darunter, text: nach dem Aufklappen, link: Adresse, go: Beschriftung. at: Angebot vor Ort (mit Adresse und Entfernung).
const PRICE = x => 'Der Preis stammt von mayoka.at' + (x.was ? ' und gilt statt ' + euro(x.was) : '') + '. Mach bitte vorher einen Termin aus.';
const COLD = 'Die Kälte dauert nur wenige Minuten, und das Team ist dabei. Bist du schwanger oder krank an Herz, Kreislauf oder Lunge? Dann frag zuerst in deiner Arztpraxis.';
export const THEMES = {
  salz: { at: 1, lead: '28 Minuten Ruhe bei Sole, Licht und Musik', sub: 'Salzkabine', text: 'Du sitzt bequem in der Salzkabine und atmest feinen Solenebel. Dazu gibt es Wärme, Licht und leise Musik.', link: SITE + 'salzraum-sauerstoff-sole-inhalation/', go: 'Mehr zur Salzkabine', code: 1 },
  'test-salz': { at: 1, need: c => c.info.trials && c.info.trials.salz, lead: x => 'Salzkabine kennenlernen um ' + euro(x.now), sub: 'Testpreis', text: PRICE, link: SITE + 'angebote-aktionen/', go: 'Zu den Angeboten' },
  kammer: { at: 1, cold: 1, lead: 'Kälte ohne Wasser: die Kältekammer', sub: 'Trockene Kälte', text: 'In der Kältekammer ist die Luft sehr kalt und trocken. ' + COLD, link: SITE + 'kaeltekammer/', go: 'Mehr zur Kältekammer', code: 1 },
  'test-kammer': { at: 1, cold: 1, need: c => c.info.trials && c.info.trials.kammer, lead: x => 'Kältekammer kennenlernen um ' + euro(x.now), sub: 'Testpreis', text: x => PRICE(x) + ' ' + COLD, link: SITE + 'angebote-aktionen/', go: 'Zu den Angeboten' },
  yoga: { at: 1, lead: 'Yoga und Atmung mit Angelika', sub: 'Yoga', text: 'Angelika Kaufmann ist Yogalehrerin und Mentaltrainerin. Sie verbindet Bewegung, Atmung und Ruhe.', link: SITE + 'yoga/', go: 'Mehr zu Yoga' },
  offen: { at: 1, max: 45, need: c => openUntil(c.info.hours, c.day, c.min), lead: x => 'MAYOKA hat heute bis ' + clock(x) + ' offen', sub: 'Salzkabine, Kältekammer und mehr', text: 'Komm bitte mit Termin. Frag kurz an, dann ist Zeit für dich.', link: SITE + 'kontakt/', go: 'Kontakt und Öffnungszeiten' },
  gaehnen: { lead: 'Warum gähnen wir eigentlich?', sub: 'Artikel im Blog von MAYOKA', text: 'Mit zu wenig Sauerstoff hat es nichts zu tun. Der Artikel erklärt, was Fachleute vermuten.', link: SITE + 'warum-gaehnen-wir-ursachen-atmung/', go: 'Artikel lesen' },
  eisblog: { cold: 1, lead: 'Eisbad oder Kältekammer: Was ist anders?', sub: 'Artikel im Blog von MAYOKA', text: 'Ein Vergleich aus Sicht von MAYOKA. MAYOKA betreibt selbst eine Kältekammer.', link: SITE + 'kaeltekammer-oder-eisbaden-regeneration/', go: 'Artikel lesen' },
  haltung: { lead: 'Aufrecht durch den Tag', sub: 'Yoga und Haltung, Artikel im Blog von MAYOKA', text: 'Der Artikel zeigt, wie du mit Yoga an deiner Haltung arbeiten kannst.', link: SITE + 'wie-sich-deine-koerperhaltung-mit-yoga-verbessert/', go: 'Artikel lesen' },
  instagram: { ch: 1, lead: 'MAYOKA auf Instagram', sub: 'Bilder und Neues aus Dornbirn', text: 'Folge MAYOKA, wenn du mehr sehen willst. Instagram öffnet sich erst, wenn du auf den Knopf tippst.', go: 'Instagram öffnen' },
  facebook: { ch: 1, lead: 'MAYOKA auf Facebook', sub: 'Neues und Termine aus Dornbirn', text: 'Folge MAYOKA, wenn du nichts verpassen willst. Facebook öffnet sich erst, wenn du auf den Knopf tippst.', go: 'Facebook öffnen' },
  youtube: { ch: 1, lead: 'MAYOKA auf YouTube', sub: 'Videos aus Dornbirn', text: 'Hier findest du die Videos von MAYOKA. YouTube öffnet sich erst, wenn du auf den Knopf tippst.', go: 'YouTube öffnen' },
  wer: { lead: 'Wer hinter Atemwetter steht', sub: 'Wolfgang und Angelika von MAYOKA in Dornbirn', text: 'Wolfgang Tiefenthaler ist Heilmasseur, Angelika Kaufmann ist Yogalehrerin. Mit MAYOKA betreiben sie diese App. Sie ist kostenlos.', link: SITE + 'ueber_uns/', go: 'MAYOKA kennenlernen' },
  pause: { at: 1, lead: 'Eine ruhige Pause vom Alltag', sub: 'Salzkabine', text: 'Ein warmer Raum mit Licht und leiser Musik, zum Abschalten.', code: 1 },
  besuch: { far: 1, lead: 'Einmal in Vorarlberg unterwegs?', sub: 'Salzkabine, Kältekammer und Yoga bei MAYOKA in Dornbirn', text: 'Dann schau bei MAYOKA vorbei. Mach bitte vorher einen Termin aus.', link: SITE, go: 'Zur Website von MAYOKA' }
};
const CARE = ['pause', 'wer', 'yoga', 'besuch'];
const LISTS = {
  heute: ['salz', 'gaehnen', 'instagram', 'offen', 'yoga', 'test-salz', 'facebook', 'wer', 'haltung', 'besuch', 'youtube', 'test-kammer'],
  wetter: ['kammer', 'instagram', 'salz', 'haltung', 'test-salz', 'facebook', 'yoga', 'besuch'],
  atmen: ['yoga', 'gaehnen', 'instagram', 'salz', 'haltung', 'youtube', 'wer', 'besuch'],
  eis: ['kammer', 'eisblog', 'instagram', 'test-kammer', 'wer', 'facebook', 'besuch'],
  copd: CARE, asthma: CARE, allergie: CARE };
const NEAR = 100;                                        // km bis Dornbirn: weiter weg zählen Blog und Kanäle, keine Angebote vor Ort
/** Das Thema des Tages für eine Ansicht. Bleibt den ganzen Tag gleich; passt es nicht (zu weit weg, kein Preis, geschlossen), kommt das nächste der Liste.
    @param c { where, day, min, km, care, partner, info } info: Antwort von mayoka.at, leer, wenn sie fehlt */
export function pick(c){
  const n = Math.floor(Date.parse(c.day) / DAY), list = LISTS[c.where], calm = list === CARE, p = c.partner || {};
  if(!calm && n % 2 === 0 && p.ownTitle && (!p.ownUntil || p.ownUntil >= c.day)) return { id: 'eigen', lead: p.ownTitle, sub: p.ownText || 'Neu bei MAYOKA', text: '', link: good(p.ownUrl) ? p.ownUrl : '', go: 'Mehr erfahren' };
  const deal = /heute|wetter/.test(c.where) && n % 3 === 1 && c.km <= NEAR && (c.info.campaigns || []).find(x => x.title && x.to >= c.day && (!x.from || x.from <= c.day));
  if(deal) return { id: 'aktion', at: 1, lead: 'Aktion bei MAYOKA bis ' + nice(deal.to), sub: deal.title, text: (deal.now ? 'Preis: ' + euro(deal.now) + ' statt ' + euro(deal.was) + '. ' : '') + 'Alle Angaben stammen von mayoka.at.', link: deal.url || SITE + 'angebote-aktionen/', go: 'Zur Aktion' };
  // Zuerst fällt weg, was für diesen Ort und diese Angaben nie passt. Fehlt dem Thema des Tages nur heute etwas (Preis, Öffnungszeit), springt eines von weiter hinten ein: So kommt nichts zwei Tage hintereinander.
  const far = c.km > NEAR, fits = list.filter(id => { const t = THEMES[id]; return !(t.at && (far || c.km > (t.max || NEAR))) && !(t.far && !far) && !(t.cold && c.care) && !(t.ch && !channel(p, id)); });
  const start = n + Object.keys(LISTS).indexOf(c.where) * 5, half = Math.floor(fits.length / 2);
  for(let i = 0; i < fits.length; i++){
    const id = fits[(start + (i && half + i - 1)) % fits.length], t = THEMES[id], x = t.need ? t.need(c) : null; if(t.need && !x) continue;
    const say = v => typeof v === 'function' ? v(x) : v, where = c.km < 3 ? ' in Dornbirn' : ' in Dornbirn, rund ' + Math.round(c.km) + ' km entfernt';
    return { id, at: t.at, code: t.code, lead: say(t.lead), sub: t.at ? t.sub + where : t.sub, text: say(t.text), link: calm ? '' : t.ch ? channel(p, id) : t.link || '', go: t.go };
  }
  return null;
}

/* ---------- Zeichnen ---------- */
const NOTE = 'Wellness-Angebot, kein Ersatz für ärztliche Behandlung.', KEY = 'aw-mayoka', FRESH = 6 * 36e5, AGAIN = 36e5;
/** @param ctx { $, el, esc, fold, LS, busy, care, day, km, load, minute, outLink, partner, wayLink } aus app.js */
export function initPromo({ $, el, esc, fold, LS, busy, care, day, km, load, minute, outLink, partner, wayLink }){
  const off = () => LS.get('aw-hint') === day(), mayoka = p => /mayoka/i.test(p.name || ''), first = p => String(p.name || '').split(' ')[0];
  /** Preise, Aktionen und Öffnungszeiten: höchstens alle 6 Stunden, nur in der Nähe von Dornbirn und nur, wenn ein Hinweis zu sehen ist. Ältere Werte zeigt die App nie. */
  let job = null, tried = 0;
  function info(){
    let c = null; try { c = JSON.parse(LS.get(KEY) || 'null'); } catch(e){}
    if(c && Date.now() - c.got < FRESH && c.got <= Date.now()) return c.d;
    if(km() > NEAR || Date.now() - tried < AGAIN) return job || {};
    tried = Date.now();
    return job = load().then(d => { LS.set(KEY, JSON.stringify({ got: Date.now(), d })); return d; }, () => ({})).finally(() => { job = null; });
  }
  /** Zugeklappt zwei kurze Zeilen; Text, Code, Adresse und Knopf erst nach dem Antippen. × blendet alle Hinweise für heute aus. */
  function fill(box, t, note){
    const p = partner(), sig = JSON.stringify([t, note, p]); if(!box.hidden && box.dataset.sig === sig) return;
    const x = el('button', 'x', '×', () => { LS.set('aw-hint', day()); document.querySelectorAll('.hint').forEach(h => { h.hidden = true; }); }); x.setAttribute('aria-label', 'Partner-Hinweise für heute ausblenden');
    const was = box.querySelector('details'), open = !box.hidden && !!was && was.open && box.dataset.id === t.id;      // wer liest, dem klappt beim Auffrischen nichts zu
    box.innerHTML = '<span class="eyebrow">Partner-Angebot · ' + esc(first(p)) + '</span>' + fold(box.id + '-f', esc(t.lead), esc(t.sub), '<div class="more"></div>', open) + (note ? '<small class="muted">' + NOTE + '</small>' : '');
    const code = t.code && p.code && el('p', '', 'Code beim Besuch nennen: '), at = t.at && p.contact && el('p', '', p.contact + ' '), way = wayLink(p), wa = p.whatsapp === undefined ? WHATSAPP : String(p.whatsapp).replace(/\D/g, '');
    if(code) code.append(el('b', 'num', p.code)); if(at && way) at.append(way);
    const go = [t.link && outLink(tagged(t.link, t.id), 'btn small', t.go), t.at && t.link && wa.length > 7 && outLink('https://wa.me/' + wa + '?text=' + encodeURIComponent('Hallo, ich habe euch über die App Atemwetter gefunden und möchte einen Termin.'), 'btn ghost small', 'Per WhatsApp anfragen')].filter(Boolean), row = el('p', 'go');
    row.append(...go);
    box.querySelector('.more').append(...[t.text && el('p', '', t.text), code, at, go.length && row, el('p', 'muted small', 'Werbung von ' + p.name + (mayoka(p) ? '. MAYOKA betreibt Atemwetter.' : '.') + (note || !t.at ? '' : ' ' + NOTE))].filter(Boolean));
    box.append(x); box.dataset.sig = sig; box.dataset.id = t.id; box.hidden = false;
  }
  async function hint(where){
    const box = $('hint-' + where), p = partner(), hide = () => { if(box) box.hidden = true; };
    if(!box) return;
    if(busy()) return hide();                            // Übung oder Bad läuft: danach fragt die Ansicht noch einmal
    // Auf „Heute“ höchstens zwei Partner-Elemente: steht schon ein Hinweis im Tagestipp, entfällt dieser hier.
    const stop = () => p.showHints === false || !p.name || off() || (where === 'heute' && !$('hint-dtip').hidden);
    if(stop()) return hide();
    // Ein anderer Partner als MAYOKA: Dann gilt nur, was in der Verwaltung steht.
    if(!mayoka(p)) return p.hint || p.headline ? fill(box, { id: 'partner', at: 1, code: 1, lead: p.headline || p.hint, sub: p.hint || '', text: '', link: /copd|asthma|allergie/.test(where) ? '' : good(p.url) ? p.url : '', go: 'Zur Website von ' + first(p) }, /copd|asthma|allergie|eis/.test(where)) : hide();
    const d = await info(), t = pick({ where, day: day(), min: minute(), km: km(), care: care(), partner: p, info: d || {} });
    if(!t || stop() || busy()) return hide();
    fill(box, t, /copd|asthma|allergie/.test(where) || (where === 'eis' && !!t.at));
  }
  /** Zeile ganz unten: Wege zu den Kanälen. Sie bleibt auch, wenn jemand die Hinweise ausblendet. */
  function foot(){
    const p = partner(), box = $('foot-social'), list = mayoka(p) ? Object.keys(CHANNELS).filter(id => channel(p, id)) : [];
    box.hidden = !list.length; box.replaceChildren(el('span', '', 'MAYOKA auf'), ...list.map(id => outLink(channel(p, id), 'linkish', CHANNELS[id][0])));
  }
  return { hint, foot, tip: line => { const cut = line.indexOf('? ') + 1; fill($('hint-dtip'), { id: 'salzkabine', at: 1, code: 1, lead: line.slice(0, cut), sub: line.slice(cut + 1), text: THEMES.salz.text, link: '', go: '' }, true); } };
}
