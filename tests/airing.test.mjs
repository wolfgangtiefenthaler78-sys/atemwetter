// Beste Zeit zum Lüften (src/airing.js): Rechnung und Sätze ohne Abruf
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { airing, airingLine, airingWhy } from '../src/airing.js';
const D = '2027-04-10', E = '2027-04-11', T0 = Date.parse(D + 'T00:00:00Z'), day24 = f => Array.from({ length: 24 }, (_, h) => typeof f === 'function' ? f(h) : f);
/** Stunden ab `at` für zwei Tage; o: Funktionen je Stunde */
const hours = (at, o = {}) => Array.from({ length: 48 }, (_, i) => i).filter(i => i >= at).map(i => { const h = i % 24, v = (k, d) => o[k] ? o[k](h, i > 23) : d; return { t: T0 + i * 36e5, date: i > 23 ? E : D, hour: h, temp: v('temp', 14), gust: v('gust', 3), wind: 2, rain: v('rain', 0), prob: v('prob', v('rain', 0) ? 50 : 0) }; });
const days = (aqi = 15, birch = 0) => [D, E].map(date => ({ date, aqi_hourly: day24(aqi), pollen_hourly: { birch: day24(birch) } }));
const run = (at, o, d = days(), from) => airing(hours(at, o), d, ['birch'], from);
const words = s => s.split(/(?<=[.!?:])\s/).forEach(x => assert.ok(x.split(/\s+/).length <= 16, 'zu langer Satz: ' + x));

test('Lüften: trocken schlägt Regen, sauber schlägt belastet, mild schlägt kalt', () => {
  let r = run(7, { rain: h => h < 14 ? 1 : 0 }); assert.equal(r.from, 14); assert.match(airingWhy(r), /Dann ist es trocken\./); assert.match(airingWhy(run(7, { rain: h => h < 14 ? 1 : .2, prob: h => h < 14 ? 90 : 10 })), /Dann ist es wahrscheinlich trocken\./);
  r = run(7, {}, days(h => h < 12 ? 55 : 25)); assert.ok(r.from >= 12); assert.match(airingWhy(r), /Dann ist die Luft am saubersten\./); assert.doesNotMatch(airingWhy(r), /heute sauber/);
  r = run(7, { temp: h => 8 - Math.abs(14 - h) }); assert.ok(r.from <= 14 && r.to >= 15, airingLine(r)); assert.match(airingWhy(r), /am mildesten/); assert.match(airingLine(r), /^Am besten lüften: \d+ bis \d+ Uhr$/);
});
test('Lüften: im Sommer kühl, in der Pollenzeit bei wenig Pollen, nie bei Sturm', () => {
  let r = run(6, { temp: h => 32 - Math.abs(15 - h) }); assert.ok(r.now && r.from === 6); assert.match(airingWhy(r), /am kühlsten/);
  r = run(6, {}, days(15, h => h < 19 ? 200 : 0)); assert.ok(r.from >= 19, airingLine(r)); assert.match(airingWhy(r), /Dann fliegen am wenigsten Pollen\./);
  r = run(8, {}, days(15, h => 300 - h * 8)); assert.ok(r.from >= 18 && r.poor.includes('pollen'), 'den ganzen Tag viele Pollen: die Stunde mit den wenigsten, ' + r.from);
  r = run(8, { gust: h => h < 15 ? 20 : 4 }); assert.ok(r.from >= 15);
});
test('Lüften: „jetzt“, wenn es fast so gut ist wie später; bei trüber Luft im Tal nicht vor 11 Uhr', () => {
  let r = run(9); assert.ok(r.now && r.easy); assert.equal(airingLine(r), 'Am besten lüften: jetzt bis 13 Uhr'); assert.match(airingWhy(r), /^Die Luft ist heute sauber\. Auch die anderen Stunden passen gut\./);
  r = run(8, {}, days(), 11); assert.equal(r.from, 11); assert.ok(!r.now);
  r = run(3); assert.equal(r.from, 6); assert.ok(!r.now);
  assert.doesNotMatch(airingWhy(run(9), true), /sauber/, 'steht schon darüber');
});
test('Lüften: am späten Abend gilt der nächste Tag', () => {
  assert.equal(airingLine(run(20)), 'Am besten lüften: jetzt bis 22 Uhr');
  const r = run(21, { rain: (h, next) => next && h < 12 ? 1 : 0 }); assert.ok(r.tomorrow); assert.equal(r.from, 12); assert.match(airingLine(r), /^Morgen am besten lüften: 12 bis \d+ Uhr$/); assert.match(airingWhy(r), /Die Luft ist morgen sauber\./);
  assert.equal(airing(hours(21), days().slice(0, 1), []), null, 'keine Luftwerte für morgen: keine Empfehlung');
});
test('Lüften: passt es den ganzen Tag nicht, steht das ehrlich da', () => {
  for(const [o, d, why] of [[{}, days(70), /Die Luft ist heute belastet\./], [{ rain: () => 2 }, days(), /Es regnet lange\./], [{}, days(15, 200), /Pollen\./], [{ gust: () => 25 }, days(), /Es ist stürmisch\./]]){
    const r = run(10, o, d); assert.equal(airingLine(r), 'Heute nur kurz lüften'); assert.match(airingWhy(r), why); assert.match(airingWhy(r), /Am ehesten passt es /); words(airingWhy(r));
  }
});
test('Lüften: Fehlende Werte werden nie als gut gezählt', () => {
  assert.equal(run(8, {}, days(null)), null); assert.equal(airing([], days(), []), null); assert.equal(run(8, { temp: () => null }), null);
  const r = run(8, {}, days(h => h < 15 ? null : 30)); assert.ok(r.from >= 15);
});
