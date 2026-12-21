// Lucht (Open-Meteo Air Quality, CAMS) en zee bij Egmond (Open-Meteo Marine) met getijden IJmuiden (Rijkswaterstaat, via de hulpstap).
import { cached } from './net.js';
import { esc, kmTo } from './nl.js';
import { dayLabel, weekday, hm, nl1, r0, DIR, dirI } from './text.js';
import { I, trend } from './icons.js';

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

export function renderAirSea({ aq, sea }, tide, loc) {
  const coast = kmTo(loc, 52.62, 4.58) <= 60; // de zee bij Egmond zegt niets over een plek ver weg
  const el = $('airsea'); if (!el) return;
  const A = aq?.data, S = sea?.data;
  if (!A && (!coast || !S && !tide?.data)) { el.hidden = true; return; }
  el.hidden = false;
  const now = Date.now() / 1000;
  let h = '<div class="seg2">';
  // ---- lucht: woord, meter en trend; de stoffen zelf onder "Details" ----
  h += '<div>';
  if (A?.current?.european_aqi != null) {
    const c = A.current, [w, cls] = aqWord(c.european_aqi);
    const H = A.hourly, next = H.time.map((t, i) => [t, H.european_aqi[i]]).filter(([t, v]) => t > now && t < now + 86400 && v != null);
    const worst = next.reduce((m, x) => x[1] > m[1] ? x : m, [0, -1]);
    const m = new Date().getMonth() + 1, inSeason = POLLEN.filter(p => m >= p[2][0] && m <= p[2][1]);
    const pol = inSeason.map(([k, n, , lo, hi]) => {
      const v = Math.max(...(H[k] || []).filter((x, i) => x != null && H.time[i] > now && H.time[i] < now + 86400));
      return [n, !isFinite(v) ? 'geen verwachting' : v < lo ? 'weinig' : v < hi ? 'matig' : 'veel'];
    });
    // meter: index 0-100 (Europese luchtindex), boven 100 tegen de rand
    h += `<div class="ashead"><h2>${I('leaf', 'duotone', 'hi')}Lucht</h2><b class="aq ${cls}">${w}</b></div>`
      + `<div class="aqbar" role="img" aria-label="Europese luchtindex ${r0(c.european_aqi)}: ${w}"><i style="left:${Math.min(98, Math.max(0, c.european_aqi)).toFixed(0)}%"></i></div><div class="aqax"><span>goed</span><span>slecht</span></div>`
      + '<div class="asline">' + (worst[1] > 40 ? `<span>${I('arrow-up-right', '', 'tr')}rond ${hm(worst[0] * 1000)} ${aqWord(worst[1])[0]}</span>` : `<span>${I('arrow-right', '', 'tr')}blijft ${Math.max(...next.map(x => x[1])) <= 40 ? 'goed' : w}</span>`)
      + `<span class="mute">${I('plant')}${!inSeason.length ? 'geen pollen' : pol.map(([n, v]) => n.toLowerCase() + ' ' + v).join(', ')}</span></div>`
      + `<details class="asdet"><summary>Details</summary><div class="pairs"><span>Luchtindex</span><b>${r0(c.european_aqi)}</b><span>Fijnstof PM2,5</span><b>${c.pm2_5 == null ? '–' : nl1(c.pm2_5) + ' µg/m³'}</b><span>Stikstofdioxide</span><b>${c.nitrogen_dioxide == null ? '–' : r0(c.nitrogen_dioxide) + ' µg/m³'}</b><span>Ozon</span><b>${c.ozone == null ? '–' : r0(c.ozone) + ' µg/m³'}</b></div></details>`;
  } else h += `<h2>Lucht</h2><p class="tag">Niet beschikbaar${aq?.error ? ': ' + esc(aq.error) : ''}.</p>`;
  h += '</div>';
  if (!coast) { el.innerHTML = h + '</div>'; return; }
  // ---- zee: drie tegels en de getijdenlijn ----
  h += `<div><div class="ashead"><h2>${I('waves', 'duotone', 'hi')}Zee bij Egmond</h2></div>`;
  if (S?.current) {
    const c = S.current, H = S.hourly;
    const fut = H.wave_height.filter((v, i) => v != null && H.time[i] > now && H.time[i] < now + 86400);
    const mx = fut.length ? Math.max(...fut) : null;   // geen toekomstige uren in de bewaarde data: dan geen trend
    h += '<div class="stiles">'
      + `<div>${I('waves')}<b>${nl1(c.wave_height)} m</b><small>golven${mx == null ? '' : ' ' + trend(mx - c.wave_height, 0.25) + (Math.abs(mx - c.wave_height) > 0.25 ? nl1(mx) + ' m' : '')}</small></div>`
      + `<div>${I('thermometer')}<b>${r0(c.sea_surface_temperature)}°</b><small>zeewater</small></div>`
      + `<div>${I('wind')}<b>${DIR[dirI(c.wave_direction)]}</b><small>elke ${r0(c.wave_period)} s</small></div></div>`;
  } else h += `<p class="tag">Niet beschikbaar${sea?.error ? ': ' + esc(sea.error) : ''}.</p>`;
  const T = (tide?.data || []).filter(x => x.ts > Date.now() - 13 * 3600e3).slice(0, 6);
  if (T.length >= 2) h += tideCurve(T) + '<p class="tag">Getij IJmuiden (Rijkswaterstaat), cm ten opzichte van NAP. Harde wind kan het water hoger of lager zetten. <b>Niet bedoeld om op te varen.</b></p>';
  else h += '<p class="tag">Getijden IJmuiden: ' + (tide?.error ? 'niet bereikbaar.' : 'volgen zodra de app online staat.') + ' <b>Niet bedoeld om op te varen.</b></p>';
  h += '</div></div>';
  el.innerHTML = h;
}

// Getijdenlijn tussen hoog- en laagwater (halve cosinus, zoals het getij ongeveer loopt), met een streep voor nu.
function tideCurve(T) {
  const W = 320, Hh = 92, top = 18, bot = 70, t0 = Math.max(T[0].ts, Date.now() - 3 * 3600e3), t1 = Math.min(T[T.length - 1].ts, Date.now() + 15 * 3600e3);
  const cms = T.map(x => x.cm), lo = Math.min(...cms), hi = Math.max(...cms), X = t => (t - t0) / (t1 - t0) * W, Y = cm => bot - (cm - lo) / Math.max(1, hi - lo) * (bot - top);
  const at = t => { for (let k = 0; k + 1 < T.length; k++) { const a = T[k], b = T[k + 1]; if (t >= a.ts && t <= b.ts) { const f = (1 - Math.cos(Math.PI * (t - a.ts) / (b.ts - a.ts))) / 2; return a.cm + (b.cm - a.cm) * f; } } return null; };
  let pts = []; for (let k = 0; k <= 80; k++) { const t = t0 + (t1 - t0) * k / 80, v = at(t); if (v != null) pts.push(X(t).toFixed(1) + ',' + Y(v).toFixed(1)); }
  const nowX = X(Date.now()), nowV = at(Date.now());
  let o = `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--wind)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
  for (const x of T) { if (x.ts < t0 || x.ts > t1) continue; const xx = Math.min(W - 40, Math.max(40, X(x.ts))); o += `<text x="${xx}" y="${x.hw ? top - 6 : bot + 16}" text-anchor="middle">${x.hw ? 'hoog' : 'laag'} ${esc(dayTime(x.ts))}</text>`; }
  if (nowV != null) o += `<line x1="${nowX}" x2="${nowX}" y1="${top - 2}" y2="${bot + 2}" class="nowl"/><circle cx="${nowX}" cy="${Y(nowV)}" r="5" fill="var(--wind)"/><text x="${nowX + (nowX > W - 90 ? -8 : 8)}" text-anchor="${nowX > W - 90 ? 'end' : 'start'}" y="${Y(nowV) > (top + bot) / 2 ? top + 8 : bot}" class="mute">nu ${nowV > 0 ? '+' : ''}${r0(nowV)} cm</text>`;
  const aria = T.filter(x => x.ts > Date.now()).slice(0, 2).map(x => (x.hw ? 'hoogwater ' : 'laagwater ') + dayTime(x.ts) + ' ' + (x.cm > 0 ? '+' : '') + x.cm + ' cm').join(', ');
  return `<svg class="tide" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Getij: ${esc(aria)}">${o}</svg>`;
}
const dayTime = ts => (dayLabel(ts) === 'vandaag' ? '' : weekday(ts, 'short') + ' ') + hm(ts);
