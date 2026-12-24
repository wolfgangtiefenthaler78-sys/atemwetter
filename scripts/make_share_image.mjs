// Atemwetter – erzeugt public/teilen.png aus scripts/teilen.html: das Bild, das beim Teilen des Links erscheint (WhatsApp, Facebook, E-Mail).
// Aufruf: node scripts/make_share_image.mjs   (braucht Chrome)
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openChrome } from './chrome.mjs';

const chrome = await openChrome(), page = await chrome.page();
await page.size(1200, 630); await page.goto(pathToFileURL(resolve('scripts/teilen.html')).href); await page.eval('document.fonts.ready.then(() => 1)');
const png = await page.shot(); writeFileSync('public/teilen.png', png); await chrome.close();
console.log('public/teilen.png', png.length, 'Bytes');
