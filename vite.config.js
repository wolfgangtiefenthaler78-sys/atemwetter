import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { SUPABASE_URL, SUPABASE_ANON_KEY, DEFAULT_PLACE } from './src/config.js';
import { CACHE_KEY, Q } from './src/queries.js';
import { appVersion } from './scripts/version.mjs';

/* Website: Was sofort gebraucht wird, gleich mit der Seite anfordern, nicht erst nach dem Laden des Programms:
   die beiden sichtbaren Schriften, die Verbindungen zu Datenbank und GeoSphere und – wenn auf dem Gerät noch nichts für heute liegt –
   die Werte selbst. src/data.js übernimmt diese Abfragen (window.__AW_PRE). */
const FIRST_FONTS = /(atkinson-hyperlegible-latin-400|familjen-grotesk-latin-700)-normal-.+\.woff2$/;
const js = s => JSON.stringify(s);
const PRE = '(function(){try{var S=localStorage,p=encodeURIComponent(S.getItem("aw-place")||' + js(DEFAULT_PLACE) + '),d=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Vienna"}),c=JSON.parse(S.getItem(' + js(CACHE_KEY) + ')||"{}")||{},e=(c.days||{})[p],w=window.__AW_PRE={};'
  + 'function g(q){(w[q]=fetch(' + js(SUPABASE_URL + '/rest/v1/') + '+q,{headers:{apikey:' + js(SUPABASE_ANON_KEY) + '}})).catch(function(){})}'
  + 'if(!c.places)g(' + js(Q.places) + ');if(!c.state)g(' + js(Q.state) + ');'
  + 'if(!e||!(e.days||[]).some(function(x){return x.date===d})){g(' + js(Q.days('@p@', '@d@')).replace('@p@', '"+p+"').replace('@d@', '"+d+"') + ');g(' + js(Q.tip('@p@')).replace('@p@', '"+p+"') + ')}}catch(x){}})()';
const early = () => ({
  name: 'atemwetter-early', enforce: 'post',
  transformIndexHtml: { order: 'post', handler: (html, ctx) => ({ html: SUPABASE_URL ? html.replace('<meta charset="utf-8">\n', '$&<script>' + PRE + '</script>\n') : html, tags: [
    ...Object.keys(ctx.bundle || {}).filter(f => FIRST_FONTS.test(f)).map(f => ({ tag: 'link', attrs: { rel: 'preload', href: './' + f, as: 'font', type: 'font/woff2', crossorigin: true }, injectTo: 'head' })),
    { tag: 'link', attrs: { rel: 'preconnect', href: 'https://dataset.api.hub.geosphere.at', crossorigin: true }, injectTo: 'head' },
    ...(SUPABASE_URL ? [{ tag: 'link', attrs: { rel: 'preconnect', href: SUPABASE_URL, crossorigin: true }, injectTo: 'head' }] : [])
  ] }) }
});

// Zwei Builds:
//  - normal  → dist/        (Website auf GitHub Pages)
//  - single  → dist-single/ (eine einzige HTML-Datei für die Android- und iPhone-App und deren Selbst-Update)
const define = { __VERSION_NAME__: JSON.stringify(appVersion()) };   // steht im Fußbereich
export default defineConfig(({ mode }) => mode === 'single'
  ? { base: './', define, plugins: [viteSingleFile()], publicDir: false, build: { outDir: 'dist-single', emptyOutDir: true } }
  : { base: './', define, plugins: [early()], build: { outDir: 'dist', emptyOutDir: true } });
