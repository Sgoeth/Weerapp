// Ophalen, samenvoegen en bewaren van de verwachting.
// Open-Meteo telt aanroepen per IP (10.000 per dag), dus we bewaren alles en vragen pas opnieuw als het oud is.

export const LOC = { name: 'Alkmaar', lat: 52.632, lon: 4.748 };
export const MODELS = ['knmi_seamless', 'ecmwf_ifs025', 'icon_seamless'];
export const MODEL_NAME = { knmi_seamless: 'KNMI', ecmwf_ifs025: 'ECMWF', icon_seamless: 'ICON' };

const HOURLY = ['temperature_2m', 'apparent_temperature', 'precipitation', 'rain', 'showers', 'snowfall',
  'weather_code', 'pressure_msl', 'cloud_cover', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m',
  'relative_humidity_2m', 'dew_point_2m', 'visibility', 'snow_depth', 'cape', 'lightning_potential', 'uv_index', 'is_day'];
const CURRENT = ['temperature_2m', 'apparent_temperature', 'precipitation', 'rain', 'showers', 'snowfall', 'weather_code',
  'pressure_msl', 'cloud_cover', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'relative_humidity_2m', 'is_day'];

const FRESH = { fc: 15 * 60e3, ens: 3 * 3600e3 }; // ensembles draaien hooguit elke 6 uur, vaker vragen heeft geen zin

const qs = o => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');

export function forecastUrl(loc = LOC) {
  return 'https://api.open-meteo.com/v1/forecast?' + qs({
    latitude: loc.lat, longitude: loc.lon, hourly: HOURLY.join(','), current: CURRENT.join(','),
    daily: 'sunrise,sunset,uv_index_max', models: MODELS.join(','), past_hours: 6, forecast_days: 15,
    timeformat: 'unixtime', timezone: 'Europe/Amsterdam'
  });
}
export function ensembleUrl(loc = LOC) {
  return 'https://ensemble-api.open-meteo.com/v1/ensemble?' + qs({
    latitude: loc.lat, longitude: loc.lon, hourly: 'precipitation,temperature_2m',
    models: 'icon_seamless,ecmwf_ifs025', forecast_days: 15, timeformat: 'unixtime', timezone: 'Europe/Amsterdam'
  });
}

import { cached } from './net.js';

export async function load(force = false, loc = LOC) {
  // Alkmaar houdt de korte sleutels, zodat bewaarde gegevens blijven werken
  const k = loc.key && loc.key !== 'alk' ? ':' + loc.key : '';
  const [fc, ens] = await Promise.all([
    cached('fc' + k, forecastUrl(loc), FRESH.fc, force),
    cached('ens' + k, ensembleUrl(loc), FRESH.ens, force)
  ]);
  return { fc, ens, model: fc.data ? build(fc.data, ens.data) : null };
}

// ---------- samenvoegen ----------

// Eén waarde per uur: eerst KNMI (zit zelf al door naar ECMWF na 2,5 dag), dan ECMWF, dan ICON.
function series(block, v, order) {
  const per = order.map(m => block[v + '_' + m] || (order.length === 1 ? block[v] : null));
  if (!per.some(Boolean) && block[v]) per.push(block[v]);
  const n = block.time.length, out = new Array(n).fill(null);
  for (let i = 0; i < n; i++) for (const a of per) if (a && a[i] != null) { out[i] = a[i]; break; }
  return out;
}

function currentVal(cur, v, order) {
  for (const m of order) { const x = cur[v + '_' + m]; if (x != null) return x; }
  return cur[v] ?? null;
}

export function build(fc, ens) {
  const h = fc.hourly, n = h.time.length;
  const S = (v, order = MODELS) => series(h, v, order);
  const col = {
    temp: S('temperature_2m'), feel: S('apparent_temperature'), pr: S('precipitation'), rain: S('rain'),
    showers: S('showers'), snow: S('snowfall'), code: S('weather_code'), p: S('pressure_msl'), cloud: S('cloud_cover'),
    ws: S('wind_speed_10m'), wd: S('wind_direction_10m'), wg: S('wind_gusts_10m'), rh: S('relative_humidity_2m'),
    dew: S('dew_point_2m'), vis: S('visibility'), sd: S('snow_depth'), uv: S('uv_index'), day: S('is_day'),
    // KNMI HARMONIE levert geen CAPE, dus onweer komt uit ECMWF en ICON
    cape: S('cape', ['ecmwf_ifs025', 'icon_seamless']), lpi: S('lightning_potential', ['icon_seamless'])
  };
  const perModel = {};
  for (const m of MODELS) perModel[m] = {
    temp: h['temperature_2m_' + m] || [], pr: h['precipitation_' + m] || [], wg: h['wind_gusts_10m_' + m] || []
  };

  const ensIdx = ens ? indexEnsemble(ens) : null;
  const hours = [];
  for (let i = 0; i < n; i++) {
    const ts = h.time[i] * 1000, o = { ts };
    for (const k in col) o[k] = col[k][i];
    o.m = {}; for (const m of MODELS) o.m[m] = { temp: perModel[m].temp[i] ?? null, pr: perModel[m].pr[i] ?? null, wg: perModel[m].wg[i] ?? null };
    const e = ensIdx && ensIdx.get(h.time[i]);
    o.pop = e ? e.pop : null; o.ens = e || null;
    hours.push(o);
  }
  for (let i = 0; i < n; i++) { hours[i].ice = iceRisk(hours, i); hours[i].storm = thunderRisk(hours[i]); }

  const d = fc.daily, days = d.time.map((t, i) => ({
    ts: t * 1000, sunrise: d.sunrise_knmi_seamless?.[i] ?? first(d, 'sunrise', i), sunset: d.sunset_knmi_seamless?.[i] ?? first(d, 'sunset', i),
    uvmax: first(d, 'uv_index_max', i)
  }));

  const cur = fc.current || {};
  const now = {
    ts: (cur.time || Date.now() / 1000) * 1000,
    temp: currentVal(cur, 'temperature_2m', MODELS), feel: currentVal(cur, 'apparent_temperature', MODELS),
    pr: currentVal(cur, 'precipitation', MODELS), rain: currentVal(cur, 'rain', MODELS), showers: currentVal(cur, 'showers', MODELS),
    snow: currentVal(cur, 'snowfall', MODELS), code: currentVal(cur, 'weather_code', MODELS), p: currentVal(cur, 'pressure_msl', MODELS),
    cloud: currentVal(cur, 'cloud_cover', MODELS), ws: currentVal(cur, 'wind_speed_10m', MODELS), wd: currentVal(cur, 'wind_direction_10m', MODELS),
    wg: currentVal(cur, 'wind_gusts_10m', MODELS), rh: currentVal(cur, 'relative_humidity_2m', MODELS), day: currentVal(cur, 'is_day', MODELS)
  };
  return { hours, days, now, ensemble: !!ensIdx };
}

// De eerste 2 uur weet de radar het beter dan het model. Eén keer hier samenvoegen, dan zeggen kop, uurstrook, tegels en dagen hetzelfde.
// Neerslag bij uur ts is gevallen in het uur vóór ts.
export function withRadar(M, nc) {
  const now = Date.now(), pts = (nc || []).filter(x => x.ts >= now - 5 * 60e3 && x.mm != null);
  if (pts.length < 12) return M;
  const end = pts[pts.length - 1].ts, dryCode = c => c == null ? 3 : c >= 80 ? 3 : c >= 45 ? 2 : 1;
  const hours = M.hours.map(o => {
    const from = Math.max(now, o.ts - 36e5), to = Math.min(end, o.ts); if (to - from < 5 * 60e3) return o;
    const mm = pts.filter(x => x.ts > from && x.ts <= to).reduce((s, x) => s + (x.mm >= 0.1 ? x.mm / 12 : 0), 0), rest = Math.max(0, o.ts - end) / 36e5, was = o.pr ?? 0;
    const pr = mm + was * rest, snowy = was > 0 ? (o.snow ?? 0) / was : o.temp <= 0.5 ? 0.7 : 0, showery = was > 0 ? (o.showers ?? 0) / was : 0;
    const wet = pr >= 0.05, isP = c => c >= 51 && c < 95;
    return { ...o, pr, snow: pr * snowy, showers: pr * showery, rain: snowy ? 0 : pr * (1 - showery), radar: rest < 0.25,
      code: wet && !(o.code >= 51) ? (snowy ? 71 : 61) : !wet && isP(o.code) ? dryCode(o.cloud) : o.code };
  });
  const wetNow = pts.slice(0, 2).some(x => x.mm >= 0.1), c = M.now.code;
  return { ...M, hours, now: { ...M.now, code: wetNow && !(c >= 51) ? (M.now.temp <= 0.5 ? 71 : 61) : !wetNow && c >= 51 && c < 95 ? dryCode(M.now.cloud) : c } };
}

function first(d, v, i) {
  for (const m of MODELS) { const a = d[v + '_' + m]; if (a && a[i] != null) return a[i]; }
  return d[v]?.[i] ?? null;
}

// Kans op neerslag = deel van de ensembleleden met minstens 0,1 mm in dat uur.
// ECMWF-ensemble heeft na een paar dagen alleen 3- of 6-uurswaarden; lege uren vullen we met de dichtstbijzijnde waarde ervoor.
function indexEnsemble(ens) {
  const h = ens.hourly, pr = [], tt = [];
  for (const k in h) {
    if (k.startsWith('precipitation')) pr.push(h[k]);
    else if (k.startsWith('temperature_2m')) tt.push(h[k]);
  }
  const map = new Map(); let last = null;
  for (let i = 0; i < h.time.length; i++) {
    let wet = 0, cnt = 0; const temps = [];
    for (const a of pr) if (a[i] != null) { cnt++; if (a[i] >= 0.1) wet++; }
    for (const a of tt) if (a[i] != null) temps.push(a[i]);
    let e = cnt >= 10 ? { pop: Math.round(100 * wet / cnt), members: cnt } : null;
    if (e) last = { ...e, age: 0 }; else if (last && last.age < 6) { last.age++; e = { pop: last.pop, members: last.members, filled: true }; }
    if (temps.length >= 10) {
      const mean = temps.reduce((s, x) => s + x, 0) / temps.length;
      const sd = Math.sqrt(temps.reduce((s, x) => s + (x - mean) ** 2, 0) / temps.length);
      e = { ...(e || {}), tmean: mean, tsd: sd };
    }
    if (e) map.set(h.time[i], e);
  }
  return map;
}

// ---------- afgeleide risico's (vuistregels uit de praktijk, geen officieel KNMI-product) ----------

// 0 nee, 1 kleine kans, 2 kans, 3 grote kans
export function iceRisk(H, i) {
  const o = H[i]; if (o.temp == null) return 0;
  const code = o.code;
  if ([56, 57, 66, 67].includes(code)) return 3;                       // (ijzel)regen die bevriest
  if (o.snow > 0 && o.temp <= 1) return 3;                             // sneeuw die blijft liggen
  if (o.pr >= 0.1 && o.temp <= 0.5) return 3;
  if (o.sd >= 0.01 && o.temp <= 0) return 2;                               // sneeuwdek dat aanvriest
  const wetBefore = H.slice(Math.max(0, i - 6), i).some(x => x.pr >= 0.1);
  if (wetBefore && o.temp <= 0.5) return 2;                             // opvriezen van natte wegen
  if (o.temp <= 1 && o.dew != null && o.temp - o.dew <= 1 && !o.day && (o.cloud ?? 100) < 50) return 1; // rijp/aanvriezen in heldere nacht
  if (o.temp <= 2 && o.pr >= 0.1) return 1;
  return 0;
}

// 0 geen, 1 klein, 2 kans, 3 grote kans
export function thunderRisk(o) {
  if ([95, 96, 99].includes(o.code)) return o.cape > 800 ? 3 : 2;
  const cape = o.cape ?? 0, lpi = o.lpi ?? 0;
  if (lpi >= 5 || (cape >= 800 && o.pr >= 1)) return 3;
  if (lpi >= 1 || (cape >= 300 && o.pr >= 0.3)) return 2;
  if (cape >= 100 && (o.showers ?? 0) >= 0.2) return 1;
  return 0;
}
