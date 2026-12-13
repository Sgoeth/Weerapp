// Modelraster voor de kaart. Open-Meteo telt elke plek als één aanroep (limiet 10.000 per dag),
// dus een grof raster en lang bewaren: Nederland elke 3 uur, Europa elke 6 uur.
import { getJson } from './net.js';

export const REGIONS = {
  nl: { bbox: [3.0, 50.6, 7.6, 53.9], dlon: 0.35, dlat: 0.25, maxAge: 3 * 3600e3, params: { forecast_hours: 48 } },
  eu: { bbox: [-24, 35, 40, 71], dlon: 3, dlat: 2, maxAge: 6 * 3600e3, params: { forecast_days: 7, temporal_resolution: 'hourly_3' } }
};
const VARS = ['temperature_2m', 'precipitation', 'snowfall', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'pressure_msl', 'visibility', 'cape'];
const KEY = { temperature_2m: 'temp', precipitation: 'pr', snowfall: 'snow', wind_speed_10m: 'ws', wind_direction_10m: 'wd', wind_gusts_10m: 'wg', cloud_cover: 'cloud', cloud_cover_low: 'cl', cloud_cover_mid: 'cm', cloud_cover_high: 'ch', pressure_msl: 'p', visibility: 'vis', cape: 'cape' };

function axes(r) {
  const [w, s, e, n] = r.bbox, lons = [], lats = [];
  for (let x = w; x <= e + 1e-9; x += r.dlon) lons.push(+x.toFixed(3));
  for (let y = s; y <= n + 1e-9; y += r.dlat) lats.push(+y.toFixed(3));
  return { lons, lats };
}

const mem = {};
export async function grid(name, force = false) {
  const r = REGIONS[name], { lons, lats } = axes(r);
  const key = 'https://weerapp.local/grid/' + name;
  const cache = 'caches' in self ? await caches.open('weer-data') : null;
  if (!force && mem[name] && Date.now() - mem[name].at < r.maxAge) return mem[name];
  let old = null;
  if (cache) { const res = await cache.match(key); if (res) old = await res.json(); }
  if (!force && old && Date.now() - old.at < r.maxAge) return (mem[name] = unpack(old));
  const la = [], lo = [];
  for (const y of lats) for (const x of lons) { la.push(y); lo.push(x); }
  try {
    const q = new URLSearchParams({ latitude: la.join(','), longitude: lo.join(','), hourly: VARS.join(','), timeformat: 'unixtime', ...r.params });
    const url = 'https://api.open-meteo.com/v1/forecast?' + q;
    // groot verzoek: bij een afgebroken verbinding één keer opnieuw proberen
    const j = await getJson(url, 45000).catch(() => new Promise(r => setTimeout(r, 2500)).then(() => getJson(url, 45000)));
    const arr = Array.isArray(j) ? j : [j];
    const packed = { at: Date.now(), lons, lats, time: arr[0].hourly.time, v: {} };
    for (const v of VARS) packed.v[KEY[v]] = arr.map(p => p.hourly[v]);
    if (cache) await cache.put(key, new Response(JSON.stringify(packed)));
    return (mem[name] = unpack(packed));
  } catch (e) {
    if (old) return (mem[name] = { ...unpack(old), error: e.message });
    throw e;
  }
}

// Naar snelle tabellen: v[key][t][j*nx+i]
function unpack(p) {
  const nx = p.lons.length, ny = p.lats.length, nt = p.time.length, v = {};
  // Bij stappen van 3 uur is neerslag de som over 3 uur: terug naar per uur, net als in Nederland
  const per = nt > 1 ? Math.max(1, Math.round((p.time[1] - p.time[0]) / 3600)) : 1;
  for (const k in p.v) {
    v[k] = []; const d = k === 'pr' || k === 'snow' ? per : 1;
    for (let t = 0; t < nt; t++) { const a = new Float32Array(nx * ny); for (let c = 0; c < nx * ny; c++) a[c] = (p.v[k][c]?.[t] ?? NaN) / d; v[k].push(a); }
  }
  return { at: p.at, lons: p.lons, lats: p.lats, nx, ny, time: p.time.map(t => t * 1000), v };
}

// Waarde op een willekeurige plek (bilineair)
export function sample(g, key, t, lon, lat) {
  const fx = (lon - g.lons[0]) / (g.lons[1] - g.lons[0]), fy = (lat - g.lats[0]) / (g.lats[1] - g.lats[0]);
  if (fx < 0 || fy < 0 || fx > g.nx - 1 || fy > g.ny - 1) return NaN;
  const i = Math.min(g.nx - 2, Math.floor(fx)), j = Math.min(g.ny - 2, Math.floor(fy)), a = fx - i, b = fy - j, A = g.v[key][t];
  const v00 = A[j * g.nx + i], v10 = A[j * g.nx + i + 1], v01 = A[(j + 1) * g.nx + i], v11 = A[(j + 1) * g.nx + i + 1];
  if (key === 'wd') { // richting: via vectoren middelen
    const u = [v00, v10, v01, v11].map(d => Math.sin(d * Math.PI / 180)), w = [v00, v10, v01, v11].map(d => Math.cos(d * Math.PI / 180));
    const mix = q => q[0] * (1 - a) * (1 - b) + q[1] * a * (1 - b) + q[2] * (1 - a) * b + q[3] * a * b;
    return (Math.atan2(mix(u), mix(w)) * 180 / Math.PI + 360) % 360;
  }
  return v00 * (1 - a) * (1 - b) + v10 * a * (1 - b) + v01 * (1 - a) * b + v11 * a * b;
}
// Vloeiender variant voor de kleurvlakken: bicubisch (Catmull-Rom), begrensd door de 4 buren.
// Zo krijg je ronde vormen in plaats van ruiten op het grove raster.
export function sampleS(g, key, t, lon, lat) {
  const fx = (lon - g.lons[0]) / (g.lons[1] - g.lons[0]), fy = (lat - g.lats[0]) / (g.lats[1] - g.lats[0]);
  if (fx < 0 || fy < 0 || fx > g.nx - 1 || fy > g.ny - 1) return NaN;
  const i = Math.min(g.nx - 2, Math.floor(fx)), j = Math.min(g.ny - 2, Math.floor(fy)), a = fx - i, b = fy - j, A = g.v[key][t];
  const at = (x, y) => A[Math.max(0, Math.min(g.ny - 1, y)) * g.nx + Math.max(0, Math.min(g.nx - 1, x))];
  const cr = (p0, p1, p2, p3, u) => p1 + .5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
  const row = y => cr(at(i - 1, y), at(i, y), at(i + 1, y), at(i + 2, y), a);
  const v = cr(row(j - 1), row(j), row(j + 1), row(j + 2), b);
  const q = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
  if (q.some(isNaN)) return sample(g, key, t, lon, lat);
  return Math.max(Math.min(...q), Math.min(Math.max(...q), v));
}
export const nearestT = (g, ts) => { let k = 0; for (let t = 0; t < g.time.length; t++) if (Math.abs(g.time[t] - ts) < Math.abs(g.time[k] - ts)) k = t; return k; };

// Isobaren via marching squares op een verfijnd raster; geeft GeoJSON-lijnen.
export function isobars(g, t, step) {
  const f = 3, nx = (g.nx - 1) * f + 1, ny = (g.ny - 1) * f + 1, P = new Float32Array(nx * ny);
  const lon = i => g.lons[0] + i / f * (g.lons[1] - g.lons[0]), lat = j => g.lats[0] + j / f * (g.lats[1] - g.lats[0]);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) P[j * nx + i] = sample(g, 'p', t, lon(i), lat(j)) / 1;
  let lo = Infinity, hi = -Infinity; for (const v of P) if (!isNaN(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const feats = [];
  for (let lv = Math.ceil(lo / step) * step; lv <= hi; lv += step) {
    const segs = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], e = [];
      for (let k = 0; k < 4; k++) {
        const [i1, j1] = q[k], [i2, j2] = q[(k + 1) % 4], p1 = P[j1 * nx + i1], p2 = P[j2 * nx + i2];
        if ((p1 < lv) !== (p2 < lv)) { const fr = (lv - p1) / (p2 - p1); e.push([+lon(i1 + (i2 - i1) * fr).toFixed(4), +lat(j1 + (j2 - j1) * fr).toFixed(4)]); }
      }
      if (e.length >= 2) segs.push([e[0], e[1]]); if (e.length === 4) segs.push([e[2], e[3]]);
    }
    if (segs.length) feats.push({ type: 'Feature', properties: { p: lv, label: lv + ' hPa' }, geometry: { type: 'MultiLineString', coordinates: join(segs) } });
  }
  return { type: 'FeatureCollection', features: feats };
}
// losse stukjes aan elkaar knopen, zodat labels langs de lijn passen
function join(segs) {
  const k = p => p[0] + ',' + p[1], ends = new Map(), used = new Array(segs.length).fill(false), out = [];
  segs.forEach((s, i) => { for (const p of s) { const key = k(p); if (!ends.has(key)) ends.set(key, []); ends.get(key).push(i); } });
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue; used[i] = true; const line = [...segs[i]];
    for (const dir of [1, 0]) {
      for (;;) {
        const tip = dir ? line[line.length - 1] : line[0], nb = (ends.get(k(tip)) || []).find(x => !used[x]);
        if (nb == null) break; used[nb] = true; const s = segs[nb], nxt = k(s[0]) === k(tip) ? s[1] : s[0];
        dir ? line.push(nxt) : line.unshift(nxt);
      }
    }
    out.push(line);
  }
  return out;
}

// Hoge- en lagedrukkernen: laagste/hoogste punt binnen een straal van 2 rastercellen
export function centres(g, t) {
  const A = g.v.p[t], out = [];
  for (let j = 2; j < g.ny - 2; j++) for (let i = 2; i < g.nx - 2; i++) {
    const v = A[j * g.nx + i]; if (isNaN(v)) continue;
    let isMin = true, isMax = true, sum = 0, n = 0;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { if (!di && !dj) continue; const w = A[(j + dj) * g.nx + i + di]; if (w <= v) isMin = false; if (w >= v) isMax = false; sum += w; n++; }
    const d = sum / n - v;
    if (isMin && d > 1.5) out.push({ type: 'Feature', properties: { kind: 'L', p: Math.round(v) + '' }, geometry: { type: 'Point', coordinates: [g.lons[i], g.lats[j]] } });
    if (isMax && d < -1.5) out.push({ type: 'Feature', properties: { kind: 'H', p: Math.round(v) + '' }, geometry: { type: 'Point', coordinates: [g.lons[i], g.lats[j]] } });
  }
  return { type: 'FeatureCollection', features: out };
}
