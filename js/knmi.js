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

// Tijdlijn: laatste uur gemeten (per 5 min) en 2 uur verwachting (per 5 min).
export async function radarTimes() {
  const [past, fc] = await Promise.all([caps('radar_reflectivity_composites'), caps('radar_forecast')]);
  const frames = [];
  if (past.time) for (let k = 12; k >= 0; k--) frames.push({ ts: past.time - k * 3e5, kind: 'meting' });
  if (fc.ref) for (let k = 1; k <= 24; k++) { const ts = fc.ref + k * 3e5; if (!past.time || ts > past.time) frames.push({ ts, kind: 'verwachting', ref: fc.ref }); }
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
  return { ref: fc.ref, data: Object.entries(series).map(([t, v]) => ({ ts: Date.parse(t), mm: Math.max(0, parseFloat(v) || 0) })) };
}
