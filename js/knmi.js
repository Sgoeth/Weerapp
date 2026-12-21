import { mm2lev } from './radar.js';
// KNMI-radar via de anonieme WMS: verleden (radar_reflectivity_composites) en verwachting 2 uur (radar_forecast).
// Limiet: 1 aanvraag per seconde per IP. Alle aanvragen gaan daarom door één wachtrij.
const BASE = 'https://anonymous.api.dataplatform.knmi.nl/wms/adaguc-server';
let lastReq = 0, chain = Promise.resolve();
export function throttled(fn, alive) {
  const run = chain.then(async () => {
    if (alive && !alive()) throw new Error('niet meer nodig');
    const wait = lastReq + 1100 - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastReq = Date.now();
    return fn();
  });
  chain = run.catch(() => {});
  return run;
}

const iso = ts => new Date(ts).toISOString().replace('.000', '');
const merc = (lon, lat) => [lon * 20037508.34 / 180, Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137];

const capMemo = {};
const caps = ds => { const m = capMemo[ds]; if (m && Date.now() - m.at < 60e3) return m.p; const p = caps0(ds); capMemo[ds] = { p, at: Date.now() }; p.catch(() => delete capMemo[ds]); return p; };
async function caps0(ds) {
  const t = await throttled(() => fetch(BASE + '?DATASET=' + ds + '&SERVICE=WMS&REQUEST=GetCapabilities').then(r => { if (!r.ok) throw new Error('KNMI ' + r.status); return r.text(); }));
  const dim = name => { const m = t.match(new RegExp('<Dimension name="' + name + '"[^>]*default="([^"]+)"')); return m ? Date.parse(m[1]) : null; };
  return { time: dim('time'), ref: dim('reference_time') };
}

// Tijdlijn: laatste uur gemeten (per 5 min) en 2 uur verwachting (per 10 min).
export async function radarTimes() {
  const [past, fc] = await Promise.all([caps('radar_reflectivity_composites'), caps('radar_forecast')]);
  const frames = [];
  if (past.time) for (let k = 12; k >= 0; k--) frames.push({ ts: past.time - k * 3e5, kind: 'meting' });
  // verwachting per 10 minuten: minder aanvragen
  if (fc.ref) for (let k = 2; k <= 24; k += 2) { const ts = fc.ref + k * 3e5; if (!past.time || ts > past.time) frames.push({ ts, kind: 'verwachting', ref: fc.ref }); }
  return { frames, now: past.time, ref: fc.ref };
}

// URL voor één radarbeeld over een gebied in lon/lat.
export function frameUrl(f, [w, s, e, n], px = 900) {
  const [x0, y0] = merc(w, s), [x1, y1] = merc(e, n), h = Math.round(px * (y1 - y0) / (x1 - x0));
  const fc = f.kind === 'verwachting';
  const q = new URLSearchParams({ DATASET: fc ? 'radar_forecast' : 'radar_reflectivity_composites', SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap',
    LAYERS: fc ? 'precipitationfc' : 'precipitation', STYLES: 'precip-smooth-white-to-purple/bilinear', CRS: 'EPSG:3857', BBOX: [x0, y0, x1, y1].join(','),
    WIDTH: px, HEIGHT: h, FORMAT: 'image/png', TRANSPARENT: 'TRUE', TIME: iso(f.ts) });
  if (fc) q.set('DIM_REFERENCE_TIME', iso(f.ref));
  return BASE + '?' + q;
}

// Radarverwachting voor één punt, per 5 minuten: [{ts, mm}] (mm per uur).
export async function nowcast(lat, lon) {
  const fc = await caps('radar_forecast');
  if (!fc.ref) return null;
  const [x, y] = merc(lon, lat);
  const q = new URLSearchParams({ DATASET: 'radar_forecast', SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetFeatureInfo', LAYERS: 'precipitationfc', QUERY_LAYERS: 'precipitationfc',
    CRS: 'EPSG:3857', BBOX: [x - 500, y - 500, x + 500, y + 500].join(','), WIDTH: 2, HEIGHT: 2, I: 1, J: 1, INFO_FORMAT: 'application/json',
    TIME: iso(fc.ref) + '/' + iso(fc.ref + 2 * 36e5), DIM_REFERENCE_TIME: iso(fc.ref) });
  const j = await throttled(() => fetch(BASE + '?' + q).then(r => { if (!r.ok) throw new Error('KNMI ' + r.status); return r.json(); }));
  const series = Object.values(j?.[0]?.data || {})[0] || {};
  return { ref: fc.ref, data: Object.entries(series).map(([t, v]) => ({ ts: Date.parse(t), mm: Math.max(0, parseFloat(v) || 0) })).filter(x => isFinite(x.mm) && x.mm < 300) }; // KNMI geeft soms 'inf'/'Infinity': die punten overslaan
}

// ---------- radar opnieuw inkleuren ----------
// KNMI levert een vloeiende schaal (wit → blauw → groen → geel → rood → paars). Wit is op de kaart slecht te zien.
// We lezen de KNMI-legenda één keer uit (kleur → mm per uur); js/radar.js kleurt met de eigen regenschaal.
const LEG_TICKS = [[360, 0.1], [323, 0.2], [270, 0.5], [231, 1], [191, 2], [139, 5], [99, 10], [59, 20], [22, 40]];
let lutP = null;
function lut() {
  try { const c = JSON.parse(localStorage.getItem('weer:lut1')); if (c?.length > 300) return lutP ||= Promise.resolve(c); } catch { /* opnieuw ophalen */ }
  return lutP ||= throttled(() => new Promise((ok, no) => {
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const cx = c.getContext('2d'); cx.drawImage(im, 0, 0);
      const samples = [];
      for (let y = 22; y <= 360; y++) {
        const [r, g, b] = cx.getImageData(10, y, 1, 1).data;
        let k = 0; while (k < LEG_TICKS.length - 2 && LEG_TICKS[k + 1][0] >= y) k++;
        const [y0, v0] = LEG_TICKS[k], [y1, v1] = LEG_TICKS[k + 1], f = (y0 - y) / (y0 - y1);
        samples.push([r, g, b, Math.exp(Math.log(v0) + f * (Math.log(v1) - Math.log(v0)))]);
      }
      try { localStorage.setItem('weer:lut1', JSON.stringify(samples.map(x => [x[0], x[1], x[2], +x[3].toFixed(3)]))); } catch { /* vol: dan zonder */ }
      ok(samples);
    };
    im.onerror = () => no(new Error('legenda niet geladen'));
    im.src = BASE + '?' + new URLSearchParams({ DATASET: 'radar_reflectivity_composites', SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetLegendGraphic',
      LAYER: 'precipitation', STYLE: 'precip-smooth-white-to-purple/bilinear', FORMAT: 'image/png', WIDTH: 300, HEIGHT: 400 });
  }));
}
const levCache = new Map();
// Eén radarbeeld als veld met regensterkte. alive(): vraag vervalt als de kaart intussen iets anders toont.
export function levels(url, alive) {
  if (levCache.has(url)) return levCache.get(url);
  const p = (async () => {
    const samples = await lut();
    const im = await throttled(() => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error('radarbeeld niet geladen')); i.src = url; }), alive);
    const W = im.width, H = im.height, c = document.createElement('canvas'); c.width = W; c.height = H;
    const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0);
    const px = cx.getImageData(0, 0, W, H).data, memo = new Map(), L = new Uint8Array(W * H);
    for (let i = 0, k = 0; i < px.length; i += 4, k++) {
      const a = px[i + 3]; if (a < 4) continue;
      const key = (px[i] >> 2) << 12 | (px[i + 1] >> 2) << 6 | px[i + 2] >> 2;
      let v = memo.get(key);
      if (v === undefined) {
        let best = 1e9, mm = 0;
        for (const [r, g, b, x] of samples) { const e = (r - px[i]) ** 2 + (g - px[i + 1]) ** 2 + (b - px[i + 2]) ** 2; if (e < best) { best = e; mm = x; } }
        memo.set(key, v = mm2lev(mm));
      }
      L[k] = a < 150 ? v * a / 150 : v; // randen zacht laten uitlopen zoals in het KNMI-beeld
    }
    return { L, W, H };
  })();
  levCache.set(url, p);
  if (levCache.size > 45) levCache.delete(levCache.keys().next().value);
  p.catch(() => levCache.delete(url));
  return p;
}

// ---------- reserve en Europa: RainViewer ----------
// Vaste kleurtabel 'Universal Blue' van RainViewer: 1 dBZ per kleur. Regensterkte volgens Marshall-Palmer, net als het KNMI.
const UB = '88ddee 6cd1eb 51c5e8 36bae5 1baee2 00a3e0 009ad5 0091ca 0088bf 007fb4 0077aa 0070a3 00699c 006295 005b8e 005588 005180 004e78 004a70 004768 ffee00 ffe000 ffd200 ffc500 ffb700 ffaa00 ff9f00 ff9500 ff8b00 ff8100 ff4400 f23600 e62800 d91b00 cd0d00 c10000 a80000 8f0000 760000 5d0000 ffaaff ff9fff ff95ff ff8bff ff81ff ff77ff ff6cff ff62ff ff58ff ff4dff ffffff'.split(' ');
const dbz2lev = z => mm2lev((10 ** (z / 10) / 200) ** (1 / 1.6));
// toLev: van dBZ naar veldwaarde (Nederland en Europa: regensterkte, VS: dBZ)
export async function rainviewerFrames(z, [x0, y0, x1, y1], toLev = dbz2lev) {
  const j = await (await fetch('https://api.rainviewer.com/public/weather-maps.json')).json(), S = 512, W = (x1 - x0 + 1) * S, H = (y1 - y0 + 1) * S;
  const ubMap = new Map(UB.map((h, i) => [parseInt(h, 16), toLev(15 + i)])), key = '/' + z + '/' + x0 + '/' + y0;
  const tile = u => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error('radarbeeld niet geladen')); i.src = u; });
  const n = 2 ** z, lon = x => x / n * 360 - 180, lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
  const load = path => async () => {
    if (levCache.has(path + key)) return levCache.get(path + key);
    const c = document.createElement('canvas'); c.width = W; c.height = H; const cx = c.getContext('2d', { willReadFrequently: true }), jobs = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push(tile(j.host + path + '/512/' + z + '/' + x + '/' + y + '/2/0_0.png').then(i => cx.drawImage(i, (x - x0) * S, (y - y0) * S)));
    await Promise.all(jobs);
    const px = cx.getImageData(0, 0, W, H).data, L = new Uint8Array(W * H);
    for (let i = 0, k = 0; i < px.length; i += 4, k++) { const a = px[i + 3]; if (a < 100) continue; L[k] = a === 255 ? ubMap.get(px[i] << 16 | px[i + 1] << 8 | px[i + 2]) || 0 : toLev(5 + (a - 100) / 10); }
    const r = { L, W, H }; levCache.set(path + key, r); return r;
  };
  return { frames: j.radar.past.map(p => ({ ts: p.time * 1000, kind: 'meting', load: load(p.path) })), bbox: [lon(x0), lat(y1 + 1), lon(x1 + 1), lat(y0)] };
}
