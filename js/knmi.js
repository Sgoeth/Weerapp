import { rainRGBA } from './wmap.js';
// KNMI-radar via de anonieme WMS: verleden (radar_reflectivity_composites) en verwachting 2 uur (radar_forecast).
// Limiet: 1 aanvraag per seconde per IP. Alle aanvragen gaan daarom door één wachtrij.
const BASE = 'https://anonymous.api.dataplatform.knmi.nl/wms/adaguc-server';
let lastReq = 0, chain = Promise.resolve();
export function throttled(fn) {
  const run = chain.then(async () => {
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

async function caps(ds) {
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
// We lezen de KNMI-legenda één keer uit (kleur → mm per uur) en kleuren elk beeld opnieuw met de eigen regenschaal.
const LEG_TICKS = [[360, 0.1], [323, 0.2], [270, 0.5], [231, 1], [191, 2], [139, 5], [99, 10], [59, 20], [22, 40]];
let lutP = null;
function lut() {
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
      ok(samples);
    };
    im.onerror = () => no(new Error('legenda niet geladen'));
    im.src = BASE + '?' + new URLSearchParams({ DATASET: 'radar_reflectivity_composites', SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetLegendGraphic',
      LAYER: 'precipitation', STYLE: 'precip-smooth-white-to-purple/bilinear', FORMAT: 'image/png', WIDTH: 300, HEIGHT: 400 });
  }));
}
const recCache = new Map();
export function recolor(url) {
  if (recCache.has(url)) return recCache.get(url);
  const p = (async () => {
    const samples = await lut();
    const im = await throttled(() => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error('radarbeeld niet geladen')); i.src = url; }));
    const W = im.width, H = im.height, c = document.createElement('canvas'); c.width = W; c.height = H;
    const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0);
    const d = cx.getImageData(0, 0, W, H), px = d.data, memo = new Map();
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 4) { px[i + 3] = 0; continue; }
      const key = (px[i] >> 2) << 12 | (px[i + 1] >> 2) << 6 | px[i + 2] >> 2;
      let out = memo.get(key);
      if (!out) {
        let best = 1e9, mm = 0;
        for (const [r, g, b, v] of samples) { const e = (r - px[i]) ** 2 + (g - px[i + 1]) ** 2 + (b - px[i + 2]) ** 2; if (e < best) { best = e; mm = v; } }
        out = rainRGBA(mm); memo.set(key, out);
      }
      // randen zacht laten uitlopen zoals in het KNMI-beeld
      px[i + 3] = Math.round(out[3] * Math.min(1, px[i + 3] / 150)); px[i] = out[0]; px[i + 1] = out[1]; px[i + 2] = out[2];
    }
    cx.putImageData(d, 0, 0);
    // Licht verzachten: geen blokjes, wel scherpe buien
    const s = document.createElement('canvas'); s.width = W; s.height = H;
    const sx = s.getContext('2d'); sx.filter = 'blur(0.9px)'; sx.drawImage(c, 0, 0);
    return s.toDataURL();
  })();
  recCache.set(url, p);
  if (recCache.size > 60) recCache.delete(recCache.keys().next().value);
  p.catch(() => recCache.delete(url));
  return p;
}
