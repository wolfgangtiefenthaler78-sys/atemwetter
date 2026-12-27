// Tagestipp und Tipp der Woche: richtige Auswahl und immer kurze Sätze – auch in allen zusammengesetzten Texten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calmHour, dailyTip, weeklyTip, isoWeek, weekRange, weekLabel, manualTipActive, partnerLine } from '../src/tips.js';
import { SEASON } from '../src/pollen.js';

const good = { date: '2026-05-12', aqi_max: 22, pm25: 3, no2: 4, o3_max: 80, inversion: { level: 'keine', t2m: 9 }, pollen: { alder: 0, birch: 0, grass: 0, mugwort: 0, ragweed: 0 }, pollen_hourly: {} };
const words = s => s.split(/\s+/).filter(w => /[a-zäöüß0-9]/i.test(w)).length;
/** Sätze trennen, ohne an „14:00“, „2,5“ oder „St. Gallen“ zu brechen. */
const sentences = t => t.replace(/St\. /g, 'St ').split(/(?<=[.!?:])\s+(?=[A-ZÄÖÜ„0-9])/);
const short = (t, where) => sentences(t).forEach(s => assert.ok(words(s) <= 16, where + ': „' + s + '“ hat ' + words(s) + ' Wörter'));

test('ruhiger Tag', () => {
  const t = dailyTip(good, {}, 'Dornbirn');
  assert.equal(t.title, 'Gute Luft'); assert.equal(t.level, 1); assert.equal(t.why, 'good'); assert.equal(partnerLine(t), null);
});
test('das Wichtigste zuerst: schlechte Luft, bei Asthma mit Notfallspray', () => {
  const day = { ...good, aqi_max: 75, o3_max: 130 };
  assert.equal(dailyTip(day, {}, 'Wien').title, 'Belastete Luft');
  const t = dailyTip(day, { profile: { asthma: true } }, 'Wien'); assert.equal(t.level, 3); assert.match(t.text, /Notfallspray/); assert.equal(t.ex.id, 'bauch');
});
test('Pollen nur für Betroffene, mit der ruhigsten Stunde', () => {
  const day = { ...good, pollen: { ...good.pollen, grass: 90 }, pollen_hourly: { grass: Array.from({ length: 24 }, (_, h) => h === 7 ? 1 : 80) } };
  assert.equal(dailyTip(day, {}, '').why, 'good');
  const t = dailyTip(day, { profile: { allergy: true } }, ''); assert.equal(t.why, 'pollen'); assert.match(t.text, /gegen 7 Uhr\./); assert.doesNotMatch(t.text, /[Ll]üften/, 'die beste Zeit zum Lüften steht auf der Karte „Wind und Luft“, dort zählen auch Regen und Wind');
});
test('Ruhigste Stunde im Tagestipp: nur Stunden, die noch kommen, und keine, wenn alle gleich sind', () => {
  const day = h => ({ ...good, pollen: { ...good.pollen, grass: 90 }, pollen_hourly: { grass: Array.from({ length: 24 }, h) } }), tip = (h, hour) => dailyTip(day(h), { profile: { allergy: true } }, '', hour).text;
  const early = (_, h) => h === 7 ? 1 : h === 18 ? 20 : 80; assert.match(tip(early), /gegen 7 Uhr/); assert.match(tip(early, 12), /gegen 18 Uhr/, 'zu Mittag nicht mehr den Morgen empfehlen'); assert.doesNotMatch(tip(() => 80), /Am wenigsten/);
  assert.deepEqual(calmHour([5, 1, null, 9, 5], 0, 4), { lo: 1, hi: 3 }); assert.equal(calmHour([5, 5, 5], 0, 2), null); assert.equal(calmHour([], 6, 20), null); assert.equal(calmHour([100, 95, 104], 0, 2), null, 'kaum ein Unterschied');
});
test('„Allergie“ ausgeschaltet: Die gemerkten Pollenarten zählen nicht', () => {
  const day = { ...good, pollen: { ...good.pollen, grass: 90 } }, tip = profile => dailyTip(day, { profile, allergens: ['grass'] }, '').why;
  assert.equal(tip({}), 'pollen'); assert.equal(tip({ allergy: true }), 'pollen'); assert.equal(tip({ allergy: false }), 'good'); assert.equal(tip({ allergy: false, asthma: true }), 'good');
});
test('Ozon im Sommer: Rat für den Vormittag, nie „trübe Luft“ oder „abseits großer Straßen“', () => {
  const day = d => ({ ...good, date: d, aqi_max: 52, o3_max: 125 }), t = dailyTip(day('2026-07-14'), {}, 'Dornbirn'); assert.match(t.text, /Ozon.*Vormittag/); assert.doesNotMatch(t.text, /Straßen/); assert.equal(t.why, 'ozone');
  const hot = dailyTip({ ...day('2026-07-14'), aqi_max: 71, o3_max: 142 }, {}, ''); assert.match(hot.text, /Ozon.*Vormittag/); assert.doesNotMatch(partnerLine(hot), /Trübe/, 'sonnig und heiß ist nicht trüb'); assert.match(partnerLine(dailyTip({ ...good, aqi_max: 71, pm25: 60 }, {}, '')), /Trübe/);
  assert.match(dailyTip({ ...good, aqi_max: 52, pm25: 22 }, {}, '').text, /Straßen/);
  const week = d => weeklyTip([d('2026-07-13'), d('2026-07-14'), d('2026-07-15')], 'Dornbirn', '2026-W29', '2026-07-13').title; assert.doesNotMatch(week(day), /Trübe|Belastete/);
  assert.match(week(d => ({ ...good, date: d, aqi_max: 52, pm25: 22 })), /Belastete Luft/, 'Feinstaub ohne Luftstau: kein Wort von trüber Luft im Tal');
});
test('fehlende Werte lösen keine falsche Warnung aus', () => {
  const t = dailyTip({ date: '2026-12-24', aqi_max: 20, pm25: null, no2: null, o3_max: null, inversion: null, pollen: null }, { profile: { copd: true } }, 'Lech');
  assert.equal(t.level, 1);
});
test('alle zusammengesetzten Tipps bleiben in einfacher Sprache (höchstens 16 Wörter je Satz)', () => {
  const profiles = [{}, { allergy: true }, { asthma: true }, { copd: true }], species = [[], ['birch', 'grass'], SEASON.map(P => P.id)];
  let n = 0;
  for(const profile of profiles) for(const allergens of species) for(const aqi_max of [20, 50, 70]) for(const o3_max of [80, 135]) for(const level of ['keine', 'stark']) for(const t2m of [-8, 1, 12]) for(const pol of [0, 40, 400]) for(const mon of [1, 4, 6, 8, 12]){
    const date = '2026-' + String(mon).padStart(2, '0') + '-15', pollen = { alder: pol, birch: pol, grass: pol, mugwort: pol, ragweed: pol }, hourly = Object.fromEntries(Object.keys(pollen).map(k => [k, Array(24).fill(pol)]));
    const t = dailyTip({ ...good, date, aqi_max, o3_max, inversion: { level, t2m }, pollen, pollen_hourly: hourly }, { profile, allergens }, 'Egg (Bregenzerwald)');
    // Aufzählungen gewählter Arten dürfen länger sein, sie werden als Liste gelesen
    short(t.text.replace(/Laut Kalender blüht jetzt am stärksten: [^.]+\./, ''), 'Tagestipp'); assert.ok(t.title && t.text); n++;
  }
  assert.ok(n > 1000);
});
test('Tipp der Woche: für jede Woche im Jahr da, kurz und ohne vergangene Tage', () => {
  for(let w = 0; w < 53; w++){
    const day = new Date(Date.UTC(2026, 0, 5 + w * 7)).toISOString().slice(0, 10), t = weeklyTip([{ ...good, date: day }], 'St. Gallen', isoWeek(new Date(day + 'T12:00:00')), day);
    assert.ok(t.title && t.text); short(t.text.replace(/am stärksten: [^.]+\./, ''), day);
  }
  const bad = d => ({ ...good, date: d, aqi_max: 70, pm25: 30, inversion: { level: 'stark', t2m: 1 } });
  assert.match(weeklyTip([bad('2026-12-21'), bad('2026-12-22')], 'Wien', '2026-W52', '2026-12-21').title, /Trübe Luft/);
  assert.doesNotMatch(weeklyTip([bad('2026-12-19'), bad('2026-12-20')], 'Wien', '2026-W52', '2026-12-21').title, /Trübe Luft/);
});
test('Kalenderwochen rund um den Jahreswechsel', () => {
  assert.equal(isoWeek(new Date('2026-12-31T12:00:00')), '2026-W53'); assert.equal(isoWeek(new Date('2027-01-03T12:00:00')), '2026-W53'); assert.equal(isoWeek(new Date('2027-01-04T12:00:00')), '2027-W01');
  assert.deepEqual(weekRange('2026-W53'), { monday: '2026-12-28', sunday: '2027-01-03' }); assert.equal(weekLabel('2026-W53'), '28. Dezember – 3. Jänner');
});
test('eigener Tipp gilt bis Sonntag', () => {
  const tip = { title: 'x', text: 'y', date: '2026-12-23' };
  assert.equal(manualTipActive(tip, '2026-12-27'), true); assert.equal(manualTipActive(tip, '2026-12-28'), false); assert.equal(manualTipActive({}, '2026-12-27'), false);
});
test('Gute Luft, aber Sturm, Glätte oder Hitze: kein Rat zu Bewegung im Freien', () => {
  const say = o => dailyTip({ ...good, ...o }, {}, '').text; assert.match(say({ rough: '' }), /guter Tag für Bewegung im Freien/); assert.match(say({ rough: 'storm' }), /stürmisch.*drinnen/); assert.match(say({ rough: 'heat' }), /heiß.*kühler/); assert.match(say({ rough: 'ice' }), /gut\. Der Regen kann aber gefrieren\. Geh nur hinaus, wenn es nicht glatt ist\.$/);
  assert.match(say({ inversion: { level: 'keine', t2m: 9, gust: 22 } }), /stürmisch/, 'Mitteilung: Es gelten die Böen vom Morgen'); assert.match(say({ rough: '', inversion: { level: 'keine', t2m: 9, gust: 22 } }), /guter Tag/, 'die App kennt das Wetter genauer');
});
test('Blüh-Kalender im Tagestipp: Schimmelpilze blühen nicht', () => {
  const tip = (date, allergens) => dailyTip({ ...good, date }, { allergens }, ''); let t = tip('2026-07-14', ['alternaria']); assert.equal(t.title, 'Hauptsaison: Alternaria'); assert.match(t.text, /^Laut Kalender ist jetzt Hauptsaison: Alternaria\./);
  t = tip('2026-04-14', ['ash']); assert.equal(t.title, 'Hauptblüte: Esche'); assert.match(weeklyTip([{ ...good, date: '2026-04-14' }], 'Dornbirn', '2026-W16', '2026-04-14').text, /^Jetzt ist meist Hauptblüte: Birke\./);
});
