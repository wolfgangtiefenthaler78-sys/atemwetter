// Atemwetter – liest aus der Website mayoka.at, was sich dort ändert: Testpreise, Aktionen mit Zeitraum, Öffnungszeiten.
// Reine Rechnung ohne Abruf, geprüft in tests/promo.test.mjs. Grundsatz: Ist etwas nicht eindeutig, fehlt es in der Antwort. Die App zeigt dann keinen Preis statt eines falschen.
const NAMED = { amp: '&', nbsp: ' ', euro: '€', ndash: '–', mdash: '–', shy: '', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', quot: '"', lt: '‹', gt: '›' };
/** Sichtbarer Text ohne Auszeichnung, alles in einer Zeile. */
export const plain = html => String(html).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&#(x?)([\da-f]+);/gi, (_, x, n) => { const c = parseInt(n, x ? 16 : 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ' '; }).replace(/&(\w+);/g, (a, n) => NAMED[n] ?? ' ').replace(/[\s\u00a0\u202f]+/g, ' ').trim();
/** „149,20“, „1.490,00“, „14“ → Zahl */
const amount = s => Number(String(s).replace(/\.(?=\d{3})/g, '').replace(',', '.'));
const EURO = '(?:€ ?)?(\\d[\\d.]*(?:,\\d{1,2})?)(?:,–)? ?€?';

/** „Salzkabine testen: Nur 14€ (statt 29€)“. Stehen auf der Seite zwei verschiedene Preise für dasselbe, gilt keiner. */
export function trials(html){
  const t = plain(html), out = {};
  for(const [id, name] of [['salz', 'Salzkabine'], ['kammer', 'Kältekammer']]){
    const all = [...t.matchAll(new RegExp(name + ' testen ?:? ?(?:nur|um)? ?' + EURO + ' ?\\( ?statt ' + EURO, 'gi'))].map(m => [amount(m[1]), amount(m[2])]);
    if(all.length && all.every(x => String(x) === String(all[0])) && all[0][0] > 0 && all[0][0] < all[0][1]) out[id] = { now: all[0][0], was: all[0][1] };
  }
  return out;
}

const MONTHS = ['jan|jän', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
const month = s => /^\d+$/.test(s) ? Number(s) : MONTHS.findIndex(m => new RegExp('^(' + m + ')', 'i').test(s)) + 1;
const iso = (y, m, d) => m > 0 && m < 13 && d > 0 && d < 32 ? y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') : null;
/** „2. bis 29. Jänner 2027“, „15. Dezember 2026 bis 10. Jänner 2027“, „bis 29.01.2027“ → { from, to } als Datum */
export function period(text){
  const D = '(\\d{1,2})\\. ?(?:([A-Za-zäÄ]{3,9}|\\d{1,2})\\.? ?)?(\\d{4})?', m = new RegExp('^\\D{0,12}?(?:' + D + ' ?(?:bis|–|-) ?(?:zum )?|bis (?:zum )?)' + D).exec(text);
  if(!m || !m[5] || !m[6]) return null;
  const y = Number(m[6]), mo = month(m[5]), to = iso(y, mo, Number(m[4])); if(!to) return null;
  if(!m[1]) return { from: null, to };
  const mf = m[2] ? month(m[2]) : mo, from = iso(m[3] ? Number(m[3]) : mf > mo ? y - 1 : y, mf, Number(m[1]));
  return from && from <= to ? { from, to } : null;
}
/** Diese Texte landen ungeprüft in einer Gesundheits-App: Überschriften, die nach Krankheit oder Heilung klingen, bleiben draußen. */
const CLAIM = /schmerz|heil|therap|krank|leid|beschwerd|allerg|asthma|copd|bronch|covid|husten|schnupf|erkält|entzünd|immun|migrän|depress|burn|schlafst|detox|entgift|verjüng|wirkt|hilft|lindert|garant|anti-?aging/i;
/** Aktionen mit „Aktionszeitraum“: Überschrift, Zeitraum, Gesamtpreis und Link. Ohne Zeitraum weiß niemand, ob eine Aktion noch gilt; darum bleiben solche draußen. */
export function campaigns(html){
  const out = [], parts = String(html).split(/(?=<h[12]\b)/i);
  for(let i = 0; i < parts.length; i++){
    const at = parts[i].search(/Aktionszeitraum/i); if(at < 0) continue;
    const when = period(plain(parts[i].slice(at)).replace(/^Aktionszeitraum ?:? ?/i, '')); if(!when) continue;
    const head = p => { const m = /^<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/i.exec(p || ''); return m ? plain(m[1]) : ''; };
    const title = [head(parts[i]), head(parts[i - 1])].find(t => t.length > 5 && t.length <= 90 && !CLAIM.test(t)); if(!title) continue;
    const p = new RegExp('Gesamtpreis ?:? ?' + EURO + ' statt ' + EURO, 'i').exec(plain(parts[i])), link = /href="(https:\/\/mayoka\.at\/[a-z0-9_/-]*)"/i.exec(parts[i].slice(at));
    out.push({ title, ...when, ...(p && amount(p[1]) < amount(p[2]) && { now: amount(p[1]), was: amount(p[2]) }), ...(link && { url: link[1] }) });
  }
  return out;
}

const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], TIME = '(\\d{1,2})[:.](\\d{2}) ?(?:Uhr )?[–-] ?(\\d{1,2})[:.](\\d{2})';
const span = m => { const a = Number(m[0]) * 60 + Number(m[1]), b = Number(m[2]) * 60 + Number(m[3]); return a < b && b <= 1440 ? [a, b] : null; };
/** Öffnungszeiten in Minuten seit Mitternacht: { days: { 1: [660, 1140], … }, sat: { nth: [1, 3], t: [510, 750] } }. Bei Betriebsurlaub oder unvollständigen Zeiten: null */
export function hours(html){
  const all = plain(html), i = all.search(/Öffnungszeiten/i); if(i < 0 || /betriebsurlaub|geschlossen|urlaub von|ferien/i.test(all)) return null;
  const t = all.slice(i, i + 700), days = {};
  DAYS.forEach((d, n) => { const m = new RegExp('(?:^|[ /])' + d + '[a-z]{0,8} ?[.:]? ?' + TIME).exec(t), s = m && span(m.slice(1)); if(s) days[n] = s; });
  if(Object.keys(days).length < 4) return null;
  const s = new RegExp('Jeden (\\d)\\. ?(?:&|und) ?(\\d)\\. Samstag[^\\d]{0,20}' + TIME, 'i').exec(t), x = s && span(s.slice(3));
  return { days, ...(x && { sat: { nth: [Number(s[1]), Number(s[2])], t: x } }) };
}
