// MAYOKA-Hinweise: Auswahl des Themas (src/promo.js), Angaben von mayoka.at (supabase/functions/mayoka/site.js) und Texte auf dem Bild zum Teilen
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHANNELS, channel, handle, holiday, openUntil, pick, tagged, THEMES } from '../src/promo.js';
import { words } from '../src/picture.js';
import { campaigns, hours, period, plain, trials } from '../supabase/functions/mayoka/site.js';

/* So steht es am 29.12.2026 auf mayoka.at (gekürzt) */
const BANNER = '<strong>Endlich wieder frei durchatmen</strong><br><span>Salzkabine testen: Nur 14€ <span style="opacity:.8">(statt <s>29€</s>)</span></span> <strong>Schmerzen? 4 Min. können helfen.</strong> <span>Kältekammer testen: Nur 25€ (statt <s>49€</s>)</span>';
const DEAL = '<h1 style="x">2027 mit Klarheit starten und 60% sparen</h1>\n<h2>Stress- &amp; Stoffwechselanalyse + 12-Wochen-Ernährungsplan</h2><p><b>Neujahrsaktion:</b> 60 % Rabatt (<b>€ 71,20</b> statt € 178,00)</p><p><b>Gesamtpreis:</b> <b>€ 149,20</b> statt € 256,00</p><p><b>Aktionszeitraum:</b> 2. bis 29. Jänner 2027</p><a href="https://mayoka.at/stoffwechselanalyse-stressmessung-leistungsanalyse/">Mehr</a>';
const OPEN = '<h2>ÖFFNUNGSZEITEN MAYOKA</h2><a href="tel:+43 5572 401065">Tel. +43 5572 401065</a><p><strong>Mo</strong>. 11:00 – 19:00 Uhr<br /><strong>Di</strong>. 13:00 – 19:00 Uhr<br /><strong>Mi</strong>. 9:00 – 16:00 Uhr<br /><strong>Do</strong>. 14:00 – 19:30 Uhr<br /><strong>Fr</strong>. 9:00 – 16:00 Uhr<br />Jeden <strong>1. &amp; 3. Samstag</strong> im Monat, 08:30 – 12:30</p>';
const INFO = { trials: trials(BANNER), campaigns: campaigns(DEAL), hours: hours(OPEN) };
const days = (from, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10));
const P = { name: 'MAYOKA andersch gsund', code: 'ATEMWETTER' }, ask = o => pick({ where: 'heute', day: '2026-12-29', min: 600, km: 12, care: false, partner: P, info: INFO, ...o });

test('Testpreise stammen von der Website; bei Unklarheit gibt es keinen Preis', () => {
  assert.deepEqual(trials(BANNER), { salz: { now: 14, was: 29 }, kammer: { now: 25, was: 49 } });
  assert.deepEqual(trials('Salzkabine testen: Nur € 12,50 (statt € 29,00)'), { salz: { now: 12.5, was: 29 } });
  assert.deepEqual(trials(BANNER + 'Salzkabine testen: Nur 16€ (statt 29€)'), { kammer: { now: 25, was: 49 } }, 'zwei verschiedene Preise');
  assert.deepEqual(trials('Salzkabine testen: Nur 39€ (statt 29€)'), {}); assert.deepEqual(trials('Salzkabine: neu'), {}); assert.equal(plain('a&nbsp;&euro;<script>1</script>&#8211;'), 'a € –');
});
test('Aktionen nur mit Zeitraum und nur mit neutraler Überschrift', () => {
  assert.deepEqual(campaigns(DEAL), [{ title: 'Stress- & Stoffwechselanalyse + 12-Wochen-Ernährungsplan', from: '2027-01-02', to: '2027-01-29', now: 149.2, was: 256, url: 'https://mayoka.at/stoffwechselanalyse-stressmessung-leistungsanalyse/' }]);
  assert.deepEqual(campaigns(DEAL.replace('Aktionszeitraum', 'Info')), []); assert.deepEqual(campaigns('<h2>Endlich ohne Heuschnupfen</h2>Aktionszeitraum: 2. bis 29. Jänner 2027'), []);
  assert.deepEqual(period('15. Dezember bis 10. Jänner 2027'), { from: '2026-12-15', to: '2027-01-10' }); assert.deepEqual(period('bis 29.01.2027'), { from: null, to: '2027-01-29' }); assert.equal(period('bis auf Weiteres'), null);
});
test('Öffnungszeiten samt 1. und 3. Samstag, Feiertagen und Betriebsurlaub', () => {
  const H = hours(OPEN); assert.deepEqual(H, { days: { 1: [660, 1140], 2: [780, 1140], 3: [540, 960], 4: [840, 1170], 5: [540, 960] }, sat: { nth: [1, 3], t: [510, 750] } });
  assert.equal(hours(OPEN + 'Betriebsurlaub vom 1. bis 7. August'), null); assert.equal(hours('ÖFFNUNGSZEITEN Mo. 9:00 – 16:00'), null);
  assert.equal(openUntil(H, '2026-12-29', 600), 1140); assert.equal(openUntil(H, '2026-12-29', 1100), null, 'kurz vor Schluss'); assert.equal(openUntil(H, '2026-12-27', 600), null, 'Sonntag');
  assert.equal(openUntil(H, '2027-01-02', 520), 750, '1. Samstag'); assert.equal(openUntil(H, '2027-01-09', 520), null, '2. Samstag'); assert.equal(openUntil(null, '2026-12-29', 600), null);
  for(const d of ['2027-01-01', '2027-01-06', '2027-03-29', '2027-05-06', '2027-05-17', '2027-05-27', '2026-12-08', '2028-04-17']) assert.equal(holiday(d), true, d); assert.equal(holiday('2027-03-30'), false);
});
test('Jeden Tag ein anderes Thema, den ganzen Tag dasselbe', () => {
  for(const where of ['heute', 'wetter', 'atmen', 'eis', 'copd']) for(const km of [0, 12, 80, 450]){
    const ids = days('2027-02-01', 60).map(day => ask({ where, day, km }).id), same = ids.filter((x, i) => x === ids[i - 1]).length;
    assert.ok(same <= 6, where + ' ' + km + ': ' + same + '-mal zwei Tage gleich (' + ids.slice(0, 14) + ')'); assert.ok(new Set(ids).size >= (where === "copd" ? 2 : 3), where + ' ' + km);
  }
  assert.ok(new Set(days('2027-02-01', 14).map(day => ask({ day }).id)).size >= 9, 'auf „Heute“ in zwei Wochen mindestens neun Themen');
  const social = days('2027-02-01', 360).filter(day => CHANNELS[ask({ day }).id]).length / 360; assert.ok(social > .2 && social < .4, 'Kanäle: ' + social);
});
test('Ohne Angaben von der Website: kein Preis, keine Öffnungszeit, trotzdem ein Hinweis', () => {
  for(const where of ['heute', 'wetter', 'atmen', 'eis']) for(const day of days('2027-01-01', 40)){ const t = ask({ where, day, info: {} }); assert.ok(t); assert.doesNotMatch(JSON.stringify(t), /€|offen|undefined|NaN/); }
  const t = days('2027-02-01', 40).map(day => ask({ day })).find(x => x.id === 'test-salz'); assert.match(t.lead, /um 14\s€$/); assert.match(t.text, /statt 29\s€/);
});
test('COPD, Asthma, Allergie: kein Preis, kein Weg zur Website, keine Kälte; auch keine Aktion und kein eigener Hinweis', () => {
  const partner = { ...P, ownTitle: 'Tag der offenen Tür', ownUrl: 'https://mayoka.at/' };
  for(const where of ['copd', 'asthma', 'allergie']) for(const day of days('2027-01-01', 40)) for(const km of [12, 300]){ const t = ask({ where, day, km, partner }); assert.equal(t.link, ''); assert.match(t.id, /^(pause|wer|yoga|besuch)$/); assert.doesNotMatch(JSON.stringify(t), /€/); }
  for(const day of days('2027-01-01', 40)) assert.doesNotMatch(ask({ where: 'eis', day, care: true }).id, /kammer|eisblog/, 'mit Asthma, COPD oder Allergie nichts mit Kälte');
});
test('Keine Aussage zu Krankheiten in den Überschriften; weiter weg keine Angebote vor Ort', () => {
  for(const [id, t] of Object.entries(THEMES)) assert.doesNotMatch([t.lead, t.sub].filter(x => typeof x === 'string').join(' '), /schmerz|heil|hilft|asthma|copd|allergie|husten|immun|longevity/i, id);
  for(const day of days('2027-01-01', 40)) for(const where of ['heute', 'wetter', 'atmen', 'eis']) assert.ok(!ask({ where, day, km: 300 }).at);
});
test('Aktion nur im Zeitraum, eigener Hinweis bis zu seinem Datum, leerer Kanal fällt weg', () => {
  const run = (from, n, o) => days(from, n).map(day => ask({ day, ...o }).id);
  assert.ok(run('2027-01-02', 28).includes('aktion')); assert.ok(!run('2026-12-20', 13).includes('aktion')); assert.ok(!run('2027-01-30', 30).includes('aktion'));
  const own = { partner: { ...P, ownTitle: 'Tag der offenen Tür', ownUntil: '2027-01-10' } }; assert.equal(run('2027-01-01', 10, own).filter(x => x === 'eigen').length, 5); assert.ok(!run('2027-01-11', 10, own).includes('eigen'));
  assert.ok(!run('2027-02-01', 30, { partner: { ...P, instagram: '' } }).includes('instagram')); assert.equal(channel({ instagram: 'javascript:1' }, 'instagram'), ''); assert.equal(handle({}), '@mayoka.vorarlberg'); assert.equal(handle({ instagram: '' }), 'mayoka.at');
});
test('Kennung nur bei Links zu mayoka.at und nur mit dem Thema', () => {
  assert.equal(tagged('https://mayoka.at/yoga/', 'yoga'), 'https://mayoka.at/yoga/?utm_source=atemwetter&utm_medium=app&utm_campaign=yoga'); assert.equal(tagged('https://www.instagram.com/x/', 'instagram'), 'https://www.instagram.com/x/');
});
test('Bild zum Teilen: nichts über Krankheiten, lange Bäder ohne Zeit', () => {
  assert.deepEqual(words({ kind: 'eis', s: 125, temp: 5, ok: true }), { top: 'Eisbad', big: '2:05', sub: 'Minuten bei 5°', foot: 'Nie allein ins kalte Wasser.' });
  assert.deepEqual(Object.values(words({ kind: 'eis', s: 46, temp: 7, ok: true })).slice(1, 3), ['46', 'Sekunden bei 7°']);
  assert.doesNotMatch(JSON.stringify(words({ kind: 'eis', s: 900, temp: 5, ok: false })), /\d/); assert.equal(words({ kind: 'atmen', s: 180, name: 'Lippenbremse', quiet: true }).top, 'Atempause');
  assert.deepEqual([words({ kind: 'atmen', s: 60, name: 'Ruhige Atmung' }).sub, words({ kind: 'atmen', s: 180, name: 'Ruhige Atmung' }).big], ['Minute bewusst geatmet', '3']);
});
