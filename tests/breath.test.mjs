// Atemübungen (src/breath.js): Aufbau, Takt, Belege, feste Zeilen in den Ansichten
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { EX, GOALS, exById, goalOf, plan, roundOf, timesOf, tuned } from '../src/breath.js';
import { exerciseFor } from '../src/tips.js';
const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('Atemübungen: jede gehört zu genau einem Ziel, hat Anleitung, Takt und geprüfte Quellen', () => {
  assert.deepEqual(GOALS.flatMap(g => g.ex).sort(), EX.map(e => e.id).sort());
  for(const e of EX){
    assert.ok(e.name && e.short && e.use && e.desc && e.level && e.steps.length >= 4, e.id); assert.ok(e.phases.every(([w, s, z]) => w && s >= 1 && z >= .5 && z <= 1), e.id);
    assert.ok(e.src.length && e.src.every(([t, d]) => /\d{4}, /.test(t) && /^10\.\d{4,}\/\S+$/.test(d)), e.id + ': Quelle mit Jahr und DOI');
    assert.match(e.ev, /nicht|kein|gleich|Erfahrungsbericht/, e.id + ': sagt auch, was offen ist oder nicht gewirkt hat'); assert.ok(e.dur == null || page.includes('<option value="' + e.dur + '"'), e.id + ': Dauer wählbar');
  }
  for(const p of [{}, { asthma: true }, { copd: true }, { allergy: true }]) assert.equal(exById(exerciseFor(p).id).name, exerciseFor(p).name, 'Übung des Tages gibt es wirklich');
});
test('Atemübungen: enden immer nach einer ganzen Runde und nahe an der gewählten Dauer', () => {
  for(const e of EX) for(const s of [60, 180, 300, 600]){ const d = plan(e, s), r = roundOf(e); assert.equal(d % r, 0); assert.ok(d >= r && Math.abs(d - s) <= Math.max(r / 2, r - s), e.id + ' ' + s); }
  assert.ok(roundOf(exById('schleim')) < 90, 'auch die längste Runde bleibt überschaubar');
});
test('Atemübungen: Einschlaf-Atmung doppelt so lang aus wie ein, „Ha“ statt Fachwort, sanft statt klein', () => {
  const [a, b] = exById('schlaf').phases; assert.equal(b[1], 2 * a[1]); assert.ok(exById('schlaf').steps.some(s => s.startsWith(a[1] + ' Sekunden')) && exById('schlaf').steps.some(s => s.startsWith(b[1] + ' Sekunden')), 'Anleitung nennt denselben Takt');
  assert.doesNotMatch(JSON.stringify(EX), /Huff/); assert.doesNotMatch(exById('nase').use + exById('nase').desc, /klein/); assert.match(exById('seufzer').steps.join(' '), /Ton/);
});
test('Summen: Vorgabe im besten Bereich der Studie, eigene Zeiten nur im geprüften Rahmen, Anleitung und Takt immer gleich', () => {
  const e = exById('summen'), [a, b] = e.fit.set.map(k => [k.min, k.max]); assert.deepEqual(timesOf(e), [4, 8]); assert.equal(roundOf(e), 12); assert.ok(e.gain.length >= 2 && e.gain.every(([w, s]) => w && s.length < 110), 'Nutzen kurz');
  for(let i = a[0]; i <= a[1]; i++) for(let o = b[0]; o <= b[1]; o++){ const t = tuned(e, [i, o]); assert.deepEqual(timesOf(t), [i, o]); assert.ok(o >= i && roundOf(t) >= 8 && roundOf(t) <= 14, 'geprüft sind 8 bis 14 Sekunden');
    assert.ok(t.steps[1].startsWith(i + ' Sekunden') && t.steps[2].startsWith(o + ' Sekunden')); assert.match(e.fit.tell(t), roundOf(t) >= 12 ? /beste/ : /kürzer als empfohlen/); assert.equal(plan(t, 60) % roundOf(t), 0); }
  for(const [own, want] of [[null, [4, 8]], [undefined, [4, 8]], ['x', [4, 8]], [[], [4, 8]], [[1, 99], [3, 9]], [['a', 6], [4, 6]]]) assert.deepEqual(timesOf(tuned(e, own)), want, JSON.stringify(own));
  assert.deepEqual(timesOf(e), [4, 8], 'Vorgabe bleibt unverändert');
});
test('Atemzeiten: bei jeder Übung einstellbar, in jeder Stellung stimmen Takt, Anleitung und Rahmen', () => {
  const vals = k => Array.from({ length: k.max - k.min + 1 }, (_, i) => k.min + i), all = ks => ks.reduce((r, k) => r.flatMap(x => vals(k).map(v => [...x, v])), [[]]);
  for(const e of EX){
    const std = timesOf(e), before = JSON.stringify(e); assert.deepEqual(timesOf(tuned(e, null)), std); assert.deepEqual(tuned(e, null).steps, e.steps, e.id + ': Anleitung nennt die Vorgabe'); assert.deepEqual(tuned(e, null).phases, e.phases);
    e.fit.set.forEach((k, i) => { assert.ok(k.min <= std[i] && std[i] <= k.max && k.min < k.max, e.id + ': Vorgabe im Rahmen'); assert.ok(k.at.every(n => e.phases[n][1] === std[i])); });
    for(const own of all(e.fit.set)){ const t = tuned(e, own), got = timesOf(t), id = e.id + ' ' + own;
      got.forEach((n, i) => { const k = e.fit.set[i]; assert.ok(n >= k.min && n <= k.max, id); for(const p of k.at) assert.equal(t.phases[p][1], n); for(const s of k.step) assert.match(t.steps[s], new RegExp('^' + n + ' (Sekunden|Schritte)'), id); });
      assert.equal(got[0], own[0], id + ': Einatmen bleibt wie gewählt'); if(e.fit.need) assert.ok(got[1] >= e.fit.need(got[0]) && got[1] > got[0], id + ': Ausatmen bleibt lang genug');
      if(['schlaf', 'lippen', 'gehen'].includes(e.id)) assert.ok(got[1] >= 2 * got[0], id + ': mindestens doppelt'); if(e.id === 'ruhig') assert.ok(60 / roundOf(t) < 10, id); if(e.id === 'seufzer') assert.ok(got[1] > got[0] + 1, id); if(e.id === 'schleim') assert.ok(got[1] <= 3 && roundOf(t) < 100, id);
      for(const s of [60, 180, 300, 600]) assert.equal(plan(t, s) % roundOf(t), 0); for(const x of e.fit.tell(t).split(/[.?!] /)) assert.ok(x.split(' ').length <= 16, x); assert.doesNotMatch(e.fit.tell(t), /undefined|NaN/); }
    assert.equal(JSON.stringify(e), before, e.id + ': Vorgabe bleibt unverändert');
  }
  assert.equal(tuned(exById('gehen'), [3, 6]).phases.map(p => p[0]).join(', '), 'Ein: 3 Schritte, Aus: 6 Schritte'); assert.match(exById('lippen').fit.tell(exById('lippen')), /doppelt so lang/); assert.match(exById('schlaf').fit.tell(exById('schlaf')), /atme normal weiter/); assert.match(exById('schlaf').fit.tell(tuned(exById('schlaf'), [4, 8])), /kürzere Zeiten/);
});
test('Atemübungen: Beim Ausatmen mit Lungenkrankheit kein langes Luftanhalten, Warnungen stehen sichtbar', () => {
  for(const id of ['lippen', 'gehen', 'bauch', 'nase']) assert.ok(!exById(id).phases.some(p => /Halten/.test(p[0])), id);
  assert.match(exById('gehen').warn, /Lungenfibrose/); assert.match(exById('schleim').warn, /Blut/); assert.match(exById('box').warn, /Halten weglassen/); assert.ok(page.indexOf('id="ex-warn"') < page.indexOf('id="ex-more"'));
});
test('Atemübungen: Die Zeilen unter Asthma, COPD und Allergie passen zu den Übungen', () => {
  const rows = [...page.matchAll(/data-ex="(\w+)"><span><b>([^<]+)<\/b><small>([^<]+)</g)].map(m => m.slice(1)); assert.equal(rows.length, 6);
  for(const [id, name, use] of rows) assert.deepEqual([name, use], [exById(id).name, exById(id).use]);
  for(const g of GOALS.filter(g => g.view)) for(const id of g.ex) assert.ok(page.slice(page.indexOf('id="v-' + g.view + '"')).split('</main>')[0].includes('data-ex="' + id + '"'), id + ' unter ' + g.view); assert.equal(goalOf('summen').view, 'allergie');
});
