// Erzeugt www/index.html, die Startseite der Android- und iPhone-App: den Lader (loader.mjs) samt der gerade gebauten Programmversion.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { loader, sum } from './loader.mjs';
import { appVersion } from './version.mjs';

const META = JSON.parse(readFileSync('data/app-meta.json', 'utf8'));
const SHELL = META.shell || META.minShell; // nativer Stand dieser App (Android und iPhone)
const html = readFileSync('dist-single/index.html', 'utf8'), page = loader(html, SHELL);
mkdirSync('www', { recursive: true });
writeFileSync('www/index.html', page);
copyFileSync('public/snapshot.json', 'www/snapshot.json');
console.log('www/index.html', page.length, 'Bytes, Version', appVersion(), '(' + sum(html) + '), Shell', SHELL);
