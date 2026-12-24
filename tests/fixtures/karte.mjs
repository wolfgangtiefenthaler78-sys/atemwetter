// Zwei kleine echte Kartendateien von GeoSphere Austria (CC BY 4.0), 22 km rund um Dornbirn vom 24.12.2026, auf „jetzt“ umdatiert:
// radar.nc = nowcast-v1-15min-1km (rr), regen.nc = ensemble-v2-1h-1km (tp_p50, tp_p90)
import { readFileSync } from 'node:fs';
const HOUR = 36e5, FILE = { radar: readFileSync('tests/fixtures/radar.nc'), regen: readFileSync('tests/fixtures/regen.nc') };
/** @param u Adresse der Abfrage (URL) */
export function karte(u){
  const now = u.pathname.includes('nowcast'), b = Buffer.from(FILE[now ? 'radar' : 'regen']), m = /(?:minutes|hours) since (?=(\d{4}-\d\d-\d\d.\d\d:\d\d))/.exec(b.toString('latin1'));
  const t = new Date(now ? Math.floor(Date.now() / (HOUR / 4)) * HOUR / 4 : (Math.floor(Date.now() / HOUR) + 1) * HOUR).toISOString();
  b.write(t.slice(0, 10) + ' ' + t.slice(11, 16), m.index + m[0].length, 'latin1'); return b;
}
