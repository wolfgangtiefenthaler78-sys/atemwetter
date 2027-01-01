// Amtliche Wetterwarnungen: Antworten der Wetterdienste lesen (Edge Function warnings) und in Worte fassen (src/warn.js).
// Die Dateien warn_* sind echte Antworten vom 1.1.2027 (Sturmtag), gekürzt: warn_at.json Dornbirn, warn_de.json Oberstdorf, warn_ch.xml Liste von Meteoalarm (Liechtenstein und ein Gebiet im Wallis), warn_cap.xml die Sturmwarnung für Liechtenstein.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as W from '../supabase/functions/warnings/warnings.js';
import { KINDS, LEVELS, SOURCES, adviceOf, hazard, known, mark, nameOf, sum, when } from '../src/warn.js';

const read = f => readFileSync('tests/fixtures/' + f, 'utf8'), json = f => JSON.parse(read(f)), PLACES = JSON.parse(readFileSync('public/snapshot.json', 'utf8')).places, at = id => PLACES.find(p => p.id === id), H = 3600e3, NOW = Date.parse('2027-01-01T17:30:00Z');
const plain = s => s.replace(/\u00a0/g, ' '), w = (k, l, from, till, o) => ({ k, l, from: NOW + from * H, till: till === 0 ? 0 : NOW + till * H, ...o });

test('Österreich: Art, Stufe, Zeit und Wortlaut stimmen', () => {
  const L = W.austria(json('warn_at.json')); assert.deepEqual(L.map(x => [x.k, x.l, new Date(x.from).toISOString(), new Date(x.till).toISOString()]), [['wind', 2, '2027-01-01T14:00:00.000Z', '2027-01-01T21:00:00.000Z'], ['wind', 2, '2027-01-01T21:00:00.000Z', '2027-01-02T02:00:00.000Z'], ['cold', 1, '2027-01-04T23:00:00.000Z', '2027-01-05T22:59:00.000Z']]);
  assert.match(L[0].t, /^Orange Windwarnung von [^]*Spitzen bis 100 km\/h/); assert.match(L[0].d, /Meiden Sie Wälder/); assert.ok(L.every(x => x.at > Date.parse('2026-12-30') && x.at < NOW + H), 'Ausgabezeit');
  assert.deepEqual(W.austria({ properties: { warnings: [] } }), []); assert.throws(() => W.austria({ type: 'error' }), 'eine kaputte Antwort heißt nie „keine Warnung“');
});
test('Deutschland: Stufen, Arten und Höhe; Warnungen nur für weiter oben sind gekennzeichnet', () => {
  const L = W.germany(json('warn_de.json'), 815), g = k => L.find(x => x.k === k); assert.equal(L.length, json('warn_de.json').features.length);
  const high = L.find(x => x.up); assert.deepEqual([high.k, high.l, high.up], ['wind', 3, 1500]); assert.ok(!('up' in W.germany(json('warn_de.json'), 2000).find(x => x.l === 3)), 'auf dem Berg gilt sie'); assert.equal(g('frost').l, 1); assert.ok(L.every(x => x.from && x.till > x.from && x.t && x.at));
  const f = json('warn_de.json').features[0]; assert.deepEqual(W.germany({ features: [{ properties: { ...f.properties, STATUS: 'Test' } }, { properties: { ...f.properties, MSGTYPE: 'Cancel' } }] }), []); assert.throws(() => W.germany({ error: 1 }));
  for(const [s, k] of [['SCHWERES GEWITTER mit ORKANBÖEN', 'thunder'], ['ORKANARTIGE BÖEN', 'wind'], ['GLATTEIS', 'ice'], ['STARKE SCHNEEVERWEHUNG', 'snow'], ['ERGIEBIGER DAUERREGEN', 'rain'], ['STARKE HITZE', 'heat'], ['NEBEL', 'fog'], ['STARKES TAUWETTER', 'thaw'], ['STRENGER FROST', 'frost'], ['ÜBERFRIERENDE GLÄTTE', 'ice'], ['hohe UV-INTENSITÄT', 'uv'], ['Starker Sturm', 'wind'], ['Strassenglättegefahr', 'ice'], ['etwas Neues', 'other']]) assert.equal(W.kindOf(s), k, s);
});
test('Schweiz und Liechtenstein: das richtige Gebiet, der deutsche Wortlaut, Abgelaufenes und Aufgehobenes fällt weg', () => {
  const R = W.regions(read('warn_ch.xml'), NOW); assert.equal(W.hits(R, at('vaduz'), NOW).length, 1, 'die Warnung von gestern ist abgelaufen'); assert.equal(W.hits(R, at('zuerich'), NOW).length, 0); assert.equal(W.hits(R, at('vaduz'), NOW + 48 * H).length, 0);
  const s = W.swiss(read('warn_cap.xml'), 455); assert.deepEqual([s.k, s.l, new Date(s.till).toISOString()], ['wind', 3, '2027-01-02T07:00:00.000Z']); assert.match(s.t, /^Sehr starker Sturm\n[^]*100 - 130 km\/h/); assert.match(s.d, /^Wälder, Alleen/); assert.ok(!s.t.includes(s.d.slice(0, 50)), 'die Empfehlung steht nur einmal'); assert.ok(s.at > 0);
  assert.equal(W.swiss(read('warn_cap.xml').replace(/\d; \w+; \w+(?=<)/, '1; green; Minor')), null, 'aufgehoben');
  const low = read('warn_cap.xml').replace(/<ceiling>[^<]*/, '<ceiling>800.0'); assert.equal(W.swiss(low, 1560), null, 'gilt nur weiter unten'); assert.ok(W.swiss(low, 455));
  assert.throws(() => W.regions('<html>Wartung</html>', NOW)); assert.throws(() => W.swiss('<alert></alert>'));
});
test('Jeder Ort hat eine Quelle, die Abfrage nennt nur die Lage des Ortes', () => {
  assert.deepEqual(['dornbirn', 'vaduz', 'zuerich', 'lindau'].map(id => W.sourceOf(at(id))), ['at', 'ch', 'ch', 'de']); assert.ok(PLACES.every(p => SOURCES[W.sourceOf(p)]));
  assert.match(W.atUrl(at('dornbirn')), /^https:\/\/warnungen\.zamg\.at\/.*lon=9\.7\d*&lat=47\.4/); assert.match(decodeURIComponent(W.deUrl(at('lindau'))), /POINT\(9\.6\d* 47\.5\d*\)/);
});
test('Zusammenfassen: gleiche Art wird eine Zeile, Stärkstes zuerst, Berg-Warnungen am Ende', () => {
  const [a, b] = sum(W.austria(json('warn_at.json')), NOW); assert.deepEqual([a.k, a.l, a.parts.length, plain(when(a, NOW)), a.peak], ['wind', 2, 2, 'jetzt bis morgen, 3 Uhr', null]); assert.equal(plain(when(b, NOW)), 'Dienstag, den ganzen Tag');
  const g = sum([w('wind', 1, -2, 8), w('wind', 3, 2, 4), w('snow', 2, 1, 5), w('wind', 4, 0, 9, { up: 1500 }), w('rain', 2, -9, -1)], NOW); assert.deepEqual(g.map(x => [x.k, x.l, x.up]), [['wind', 3, undefined], ['snow', 2, undefined], ['wind', 4, 1500]]);
  assert.equal(plain(when(g[0].peak, NOW)), 'heute, 20:30 bis 22:30 Uhr'); assert.equal(plain(nameOf(g[2])), 'Sturm ab 1.500 m Höhe'); assert.equal(nameOf(w('wind', 1, 0, 1)), 'Starker Wind'); assert.equal(sum([w('wind', 1, 0, 2), w('wind', 1, 9, 12)], NOW).length, 2, 'mit Pause dazwischen zwei Zeilen');
  assert.deepEqual([sum(null, NOW), sum([], NOW)], [[], []]); assert.equal(when(w('wind', 1, -1, 0), NOW), 'jetzt, Ende noch offen'); assert.equal(plain(when(w('wind', 1, 1, 5.5), NOW)), 'heute, 19:30 Uhr bis Mitternacht'); assert.equal(plain(when(w('wind', 1, 5, 11), NOW)), 'heute, 23:30 Uhr bis morgen, 5:30 Uhr');
});
test('Gelesen: gilt für die gleiche Gefahr, nicht für eine stärkere oder eine spätere neue', () => {
  const a = w('wind', 2, -1, 5), r = mark(null, a); assert.equal(known(undefined, a), false); assert.equal(known(r, a), true); assert.equal(known(r, w('wind', 1, 0, 9)), true, 'schwächer oder verlängert'); assert.equal(known(r, w('wind', 3, 0, 5)), false); assert.equal(known(r, w('wind', 2, 20, 30)), false);
  const both = mark(r, w('wind', 1, 20, 30)); assert.deepEqual(both, { l: 2, till: NOW + 30 * H }); assert.equal(known(mark(r, w('wind', 1, 0, 0)), w('wind', 1, 90, 99)), true, 'Ende offen');
});
test('Bewegung im Freien: Sturm ab Orange, Glätte und Hitze ab Gelb; nur heute, nicht für weiter oben', () => {
  for(const [L, r] of [[[w('wind', 2, 1, 5)], 'storm'], [[w('wind', 1, 1, 5)], ''], [[w('wind', 3, 0, 5, { up: 1500 })], ''], [[w('ice', 1, -1, 5)], 'ice'], [[w('heat', 1, 0, 3), w('thunder', 2, 1, 3)], 'storm'], [[w('wind', 3, 20, 30)], ''], [[w('wind', 3, -9, -1)], ''], [null, '']]) assert.equal(hazard(L, NOW), r);
  for(const k in KINDS) assert.ok(adviceOf({ k }).length > 10 && nameOf({ k, l: 3 })); assert.equal(Object.keys(LEVELS).length, 4);
});
