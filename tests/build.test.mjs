// Die gebauten Dateien (npm run build): Website dist/, App-Version dist/app.html, Service Worker dist/sw.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const built = existsSync('dist/sw.js') && existsSync('dist/app.html');
if(!built && process.env.CI) throw new Error('dist/ fehlt: zuerst „npm run build“.');
const opt = { skip: built ? false : 'zuerst „npm run build“' };
const read = f => readFileSync('dist/' + f, 'utf8'), kb = f => gzipSync(readFileSync('dist/' + f)).length / 1024;

test('Website: alle genannten Dateien gibt es', opt, () => {
  const page = read('index.html');
  for(const m of page.matchAll(/(?:src|href)="\.?\/?([^":#]+\.[a-z0-9]+)"/g)) assert.ok(existsSync('dist/' + m[1]), m[1]);
  const share = /og:image" content="[^"]+\/([^"/]+)"/.exec(page); assert.ok(existsSync('dist/' + share[1]), share[1]);
  const mf = JSON.parse(read('manifest.webmanifest')); mf.icons.forEach(i => assert.ok(existsSync('dist/' + i.src), i.src));
  for(const f of ['datenschutz.html', 'impressum.html', 'android.html', 'iphone.html', 'snapshot.json']) assert.ok(existsSync('dist/' + f), f);
});
test('Größe: Die Startseite bleibt klein (Handy mit schwachem Netz)', opt, () => {
  const page = read('index.html'), start = ['index.html', ...readdirSync('dist/assets').filter(f => page.includes('assets/' + f) && /\.(js|css)$/.test(f)).map(f => 'assets/' + f)];
  const sum = start.reduce((s, f) => s + kb(f), 0); assert.ok(sum < 75, Math.round(sum) + ' KB – Programmteile, die nicht jeder braucht, erst bei Bedarf laden (import())');
  assert.ok(kb('app.html') < 230, Math.round(kb('app.html')) + ' KB');
});
test('App-Version: ohne Nachladen, ohne Anmelde-Bibliothek, mit den Kennzeichen für installierte Apps', opt, () => {
  const html = read('app.html'), v = JSON.parse(read('version.json'));
  assert.ok(html.includes('<title>Atemwetter') && html.includes('aw-root')); assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+stylesheet/); assert.ok(!html.includes('GoTrueClient'));
  assert.match(v.version, /^[0-9a-f]{12}$/); assert.ok(v.shell >= v.minShell && v.minShell >= 1); assert.match(v.apkUrl, /^https:/);
  assert.match(v.name, /^2\.0(\.\d+)?$/); assert.ok(html.includes(v.name)); assert.ok(readdirSync('dist/assets').some(f => f.endsWith('.js') && read('assets/' + f).includes('Version ') && read('assets/' + f).includes(v.name)), 'gleiche Nummer auf der Website');
});
test('Service Worker: Platzhalter ersetzt, jede Datei zum Speichern vorhanden', opt, () => {
  const sw = read('sw.js'); assert.doesNotMatch(sw, /__VERSION__|__FILES__/);
  const files = [...sw.matchAll(/"((?:assets\/|manifest|favicon|icon-)[^"]+)"/g)].map(m => m[1]); assert.ok(files.length >= 8, String(files.length));
  files.forEach(f => assert.ok(existsSync('dist/' + f), f));
});
test('Keine geheimen Schlüssel in den veröffentlichten Dateien', opt, () => {
  const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]);
  for(const f of walk('dist').filter(f => /\.(js|html|json|css|webmanifest)$/.test(f))){
    const s = readFileSync(f, 'utf8'); assert.ok(!/sb_secret_[\w-]{12}|BEGIN [A-Z ]*PRIVATE KEY|github_pat_\w{12}|ghp_\w{20}/.test(s), f);
    for(const m of s.matchAll(/eyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g)) assert.notEqual(JSON.parse(Buffer.from(m[1], 'base64url')).role, 'service_role', f);
  }
});
