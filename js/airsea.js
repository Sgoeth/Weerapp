// Lucht (Open-Meteo Air Quality, CAMS) en zee bij Egmond (Open-Meteo Marine) met getijden IJmuiden (Rijkswaterstaat, via de hulpstap).
import { cached } from './net.js';
import { esc } from './nl.js';
import { hm, dirLong, nl1, r0 } from './text.js';

const $ = id => document.getElementById(id);
const AQ = loc => 'https://air-quality-api.open-meteo.com/v1/air-quality?' + new URLSearchParams({
  latitude: loc.lat, longitude: loc.lon, timezone: 'Europe/Amsterdam', timeformat: 'unixtime', forecast_days: 2,
  current: 'european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone',
  hourly: 'european_aqi,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,ragweed_pollen'
});
const SEA = 'https://marine-api.open-meteo.com/v1/marine?' + new URLSearchParams({
  latitude: 52.62, longitude: 4.58, timezone: 'Europe/Amsterdam', timeformat: 'unixtime', forecast_days: 2,
  current: 'wave_height,wave_direction,wave_period,sea_surface_temperature', hourly: 'wave_height'
});
// Pollen: seizoen (maanden 1-12) en grenzen weinig / matig / veel in korrels per m³
const POLLEN = [['alder_pollen', 'Els', [1, 4], 10, 100], ['birch_pollen', 'Berk', [3, 5], 10, 100], ['grass_pollen', 'Gras', [5, 8], 10, 50],
  ['mugwort_pollen', 'Bijvoet', [7, 9], 10, 30], ['ragweed_pollen', 'Ambrosia', [8, 10], 5, 20]];

export async function loadAirSea(force, loc = { key: 'alk', lat: 52.632, lon: 4.748 }) {
  const [aq, sea] = await Promise.all([cached('aq' + (loc.key === 'alk' ? '' : ':' + loc.key), AQ(loc), 60 * 60e3, force), cached('sea', SEA, 60 * 60e3, force)]);
  return { aq, sea };
}

const aqWord = v => v <= 40 ? ['goed', 'goed'] : v <= 60 ? ['matig', 'redelijk'] : ['slecht', 'slecht'];

export function renderAirSea({ aq, sea }, tide) {
  const el = $('airsea'); if (!el) return;
  const A = aq?.data, S = sea?.data;
  if (!A && !S && !tide?.data) { el.hidden = true; return; }
  el.hidden = false;
  let h = '<div class="seg2">';
  // ---- lucht ----
  h += '<div><h2>Lucht</h2>';
  if (A?.current) {
    const c = A.current, [w, cls] = aqWord(c.european_aqi);
    const H = A.hourly, now = Date.now() / 1000, next = H.time.map((t, i) => [t, H.european_aqi[i]]).filter(([t, v]) => t > now && t < now + 86400 && v != null);
    const worst = next.reduce((m, x) => x[1] > m[1] ? x : m, [0, -1]);
    h += `<p class="big2"><span class="dot ${cls}"></span>${w}</p><p class="tag">Europese luchtindex ${r0(c.european_aqi)}`
      + (worst[1] > 40 ? `. Rond ${hm(worst[0] * 1000)} ${aqWord(worst[1])[0]} (${r0(worst[1])})` : '. Komende 24 uur blijft het ' + (Math.max(...next.map(x => x[1])) <= 40 ? 'goed' : w)) + '.</p>'
      + `<div class="pairs"><span>Fijnstof PM2,5</span><b>${nl1(c.pm2_5)} µg/m³</b><span>Stikstofdioxide</span><b>${r0(c.nitrogen_dioxide)} µg/m³</b><span>Ozon</span><b>${r0(c.ozone)} µg/m³</b></div>`;
    const m = new Date().getMonth() + 1, H2 = A.hourly;
    const inSeason = POLLEN.filter(p => m >= p[2][0] && m <= p[2][1]);
    if (!inSeason.length) h += '<p class="tag">Pollen: geen verwachting, buiten het seizoen.</p>';
    else h += '<div class="pairs">' + inSeason.map(([k, n, , lo, hi]) => {
      const v = Math.max(...(H2[k] || []).filter((x, i) => x != null && H2.time[i] > now && H2.time[i] < now + 86400));
      return `<span>${n}</span><b>${!isFinite(v) ? 'geen verwachting' : v < lo ? 'weinig' : v < hi ? 'matig' : 'veel'}</b>`;
    }).join('') + '</div>';
  } else h += `<p class="tag">Niet beschikbaar${aq?.error ? ': ' + esc(aq.error) : ''}.</p>`;
  h += '</div>';
  // ---- zee ----
  h += '<div><h2>Zee bij Egmond</h2>';
  if (S?.current) {
    const c = S.current, H = S.hourly, now = Date.now() / 1000;
    const mx = Math.max(...H.wave_height.filter((v, i) => v != null && H.time[i] > now && H.time[i] < now + 86400));
    h += `<p class="big2">${nl1(c.wave_height)} m golven</p><p class="tag">Uit het ${dirLong(c.wave_direction)}, elke ${r0(c.wave_period)} seconden. Komende 24 uur tot ${nl1(mx)} m.</p>`
      + `<div class="pairs"><span>Zeewater</span><b>${nl1(c.sea_surface_temperature)} °C</b></div>`;
  } else h += `<p class="tag">Niet beschikbaar${sea?.error ? ': ' + esc(sea.error) : ''}.</p>`;
  const T = (tide?.data || []).filter(x => x.ts > Date.now() - 30 * 60e3).slice(0, 4);
  if (T.length) h += '<div class="pairs">' + T.map(x => `<span>${x.hw ? 'Hoogwater' : 'Laagwater'} ${esc(dayTime(x.ts))}</span><b>${x.cm > 0 ? '+' : ''}${x.cm} cm</b>`).join('') + '</div>'
    + '<p class="tag">Getij IJmuiden buitenhaven (Rijkswaterstaat), ten opzichte van NAP. Dit is het astronomische getij: harde wind kan het water hoger of lager zetten.</p>';
  else h += '<p class="tag">Getijden IJmuiden: ' + (tide?.error ? 'niet bereikbaar.' : 'volgen zodra de app online staat.') + '</p>';
  h += '<p class="tag"><b>Niet bedoeld om op te varen.</b></p></div></div>';
  el.innerHTML = h;
}
const dayTime = ts => { const d = new Date(ts), t = new Date(); return (d.toDateString() === t.toDateString() ? '' : d.toLocaleDateString('nl-NL', { weekday: 'short' }) + ' ') + hm(ts); };
