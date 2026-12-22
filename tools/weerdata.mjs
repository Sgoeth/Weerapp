// Verwachting voor de artifact-versie van de app in Claude. Die mag zelf niets ophalen, dus staat alles in één bestand.
// Draait via .github/workflows/weerdata.yml en komt op de losse branch weer-data (één commit, dus de geschiedenis groeit niet).
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { forecastUrl, ensembleUrl } from '../js/data.js';

const q = o => new URLSearchParams({ timezone: 'Europe/Amsterdam', timeformat: 'unixtime', ...o });
// Zelfde vragen als in js/airsea.js
const AQ = 'https://air-quality-api.open-meteo.com/v1/air-quality?' + q({ latitude: 52.632, longitude: 4.748, forecast_days: 2,
  current: 'european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone', hourly: 'european_aqi,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,ragweed_pollen' });
const SEA = 'https://marine-api.open-meteo.com/v1/marine?' + q({ latitude: 52.62, longitude: 4.58, forecast_days: 2,
  current: 'wave_height,wave_direction,wave_period,sea_surface_temperature', hourly: 'wave_height' });

async function haal(url) {
  for (let k = 0; ; k++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(45000) }); if (!r.ok) throw new Error(new URL(url).host + ' ' + r.status); return await r.json(); }
    catch (e) { if (k >= 2) throw e; await new Promise(r => setTimeout(r, 5000 * (k + 1))); }
  }
}
const out = {};
for (const [k, u] of [['fc', forecastUrl()], ['ens', ensembleUrl()], ['aq', AQ], ['sea', SEA]]) {
  try { out[k] = { at: Date.now(), data: await haal(u) }; } catch (e) { console.error(k, e); out[k] = { error: String(e.message || e) }; }
}
if (!out.fc.data) process.exit(1); // zonder verwachting niets overschrijven
out.hulp = { at: Date.now(), data: JSON.parse(await readFile(new URL('../data/hulp.json', import.meta.url), 'utf8')) };
await mkdir('uit', { recursive: true });
await writeFile('uit/weer.json', JSON.stringify(out));
