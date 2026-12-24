// Tagestipp und Tipp der Woche: richtige Auswahl und immer kurze Sätze – auch in allen zusammengesetzten Texten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyTip, weeklyTip, isoWeek, weekRange, weekLabel, manualTipActive, partnerLine } from '../src/tips.js';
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
test('Pollen nur für Betroffene, mit bester Lüftzeit', () => {
  const day = { ...good, pollen: { ...good.pollen, grass: 90 }, pollen_hourly: { grass: Array.from({ length: 24 }, (_, h) => h === 7 ? 1 : 80) } };
  assert.equal(dailyTip(day, {}, '').why, 'good');
  const t = dailyTip(day, { profile: { allergy: true } }, ''); assert.equal(t.why, 'pollen'); assert.match(t.text, /07:00 Uhr/);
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
  const bad = d => ({ ...good, date: d, aqi_max: 70, inversion: { level: 'stark', t2m: 1 } });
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
