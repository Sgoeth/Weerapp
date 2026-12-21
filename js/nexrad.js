// Radar VS: het gecontroleerde mozaïek van alle NEXRAD-radars (MRMS, 1 km) van de Amerikaanse weerdienst NOAA/NWS.
// Elke 2 minuten een echt beeld, 2 uur terug. De beelden zijn gekleurd; we rekenen de kleuren terug naar dBZ.
import { rainviewerFrames } from './knmi.js';
const BASE = 'https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows';

// Reflectiviteit (dBZ) als veldwaarde 0-255
const Z0 = 5, ZS = 70;
const z2lev = z => z <= Z0 ? 0 : Math.min(255, Math.round((z - Z0) / ZS * 255));
export const lev2z = l => Z0 + l / 255 * ZS;

// Kleurschaal van NOAA, nagemeten tegen de ruwe MRMS-waarden (S3) tot 62 dBZ; daarboven volgens de legenda.
// Tussen 55-60 en 65-70 verandert de kleur niet: daar nemen we het midden.
const NOAA = [[-30, 132, 110, 145], [-20, 150, 145, 83], [-10, 210, 212, 180], [0, 148, 155, 181], [10, 67, 94, 159], [15, 94, 173, 207], [20, 82, 214, 162], [25, 14, 214, 20], [30, 11, 136, 15], [35, 9, 94, 9], [40, 255, 226, 0], [45, 255, 177, 0], [50, 255, 0, 0], [54.9, 178, 0, 0], [57.5, 176, 0, 0], [60, 255, 255, 255], [64.9, 255, 119, 255], [67.5, 255, 117, 255], [70, 170, 0, 255], [75, 90, 0, 214]];
// Overgangen met een harde kleursprong (57,5→60 en 67,5→70) niet invullen
const TABLE = []; NOAA.slice(1).forEach((b, i) => { const a = NOAA[i], jump = b[0] === 60 || b[0] === 70; for (let f = 0; f < 1; f += jump ? 1 : .05) TABLE.push(a.map((v, k) => v + f * (b[k] - v))); }); TABLE.push(NOAA[NOAA.length - 1]);

// Kleuren in de app: zelfde taal als de Nederlandse radar (blauw is licht), met de grenzen die stormjagers kennen: 35 geel, 50 rood, 65 paars
export const DBZ = [[10, 120, 196, 255, .5], [18, 74, 160, 248, .72], [26, 28, 92, 214, .88], [31, 20, 140, 150, .92], [35, 150, 200, 70, .94], [39, 252, 208, 48, .96], [45, 246, 134, 28, .97], [50, 222, 38, 48, .97], [57, 160, 16, 70, .97], [65, 196, 60, 220, .98], [75, 255, 225, 255, 1]];
export function dbzRGBA(z) {
  if (z <= DBZ[0][0]) return [...DBZ[0].slice(1, 4), 255 * DBZ[0][4]];
  const k = DBZ.findIndex(s => s[0] >= z), b = DBZ[k < 0 ? DBZ.length - 1 : k], a = DBZ[(k < 0 ? DBZ.length : k) - 1], f = Math.min(1, (z - a[0]) / (b[0] - a[0]));
  return [1, 2, 3, 4].map(i => (a[i] + f * (b[i] - a[i])) * (i === 4 ? 255 : 1));
}
// Veldwaarde → kleur voor de kaartlaag, met een zachte rand waar de neerslag begint
export const levRGBA = l => { const z = lev2z(l), c = dbzRGBA(z), x = Math.max(0, Math.min(1, (z - 8) / 9)); c[3] *= x * x * (3 - 2 * x); return c; };

const R = 20037508.34, mx = lon => lon * R / 180, my = lat => Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
const lonOf = x => x / R * 180, latOf = y => Math.atan(Math.sinh(y / 6378137)) * 180 / Math.PI;
export const USA = [-128, 21.5, -62, 54.5];
const RW = 28, RH = 20; // gebied bij inzoomen, in lengtegraden (Mercator)

// Welk gebied past bij de kaart: bij inzoomen een scherp deelgebied rond het midden, anders het hele land
export function areaFor([w, s, e, n], old) {
  const inside = b => w >= b[0] - .01 && e <= b[2] + .01 && s >= b[1] - .01 && n <= b[3] + .01, x = (w + e) / 2, y = lonOf((my(s) + my(n)) / 2);
  const small = e - w < RW * .9 && lonOf(my(n) - my(s)) < RH * .95;
  if (old && small === (old !== USA) && (old === USA || inside(old))) return old;
  if (!small) return USA;
  const cx = Math.max(USA[0] + RW / 2, Math.min(USA[2] - RW / 2, Math.round(x))), cy = Math.max(lonOf(my(USA[1])) + RH / 2, Math.min(lonOf(my(USA[3])) - RH / 2, Math.round(y)));
  return [cx - RW / 2, latOf(mx(cy - RH / 2)), cx + RW / 2, latOf(mx(cy + RH / 2))];
}

const memoC = new Map(), cache = new Map();
function decode(px, W, H) {
  const L = new Uint8Array(W * H), d = new Uint32Array(px.buffer);
  let lk = 0, lv = 0;
  for (let k = 0; k < d.length; k++) {
    const c = d[k]; if (c >>> 24 < 128) continue;
    if (c !== lk) {
      let v = memoC.get(c);
      if (v === undefined) {
        const r = c & 255, g = c >> 8 & 255, b = c >> 16 & 255; let best = 1e9, z = 0;
        for (const t of TABLE) { const e = (t[1] - r) ** 2 + (t[2] - g) ** 2 + (t[3] - b) ** 2; if (e < best) { best = e; z = t[0]; } }
        memoC.set(c, v = z2lev(z));
      }
      lk = c; lv = v;
    }
    L[k] = lv;
  }
  return { L, W, H };
}
const load = (url, W, H) => alive => {
  if (cache.has(url)) return cache.get(url);
  const p = new Promise((ok, no) => {
    if (!alive()) return no(new Error('niet meer nodig'));
    const i = new Image(); i.crossOrigin = 'anonymous'; i.onerror = () => no(new Error('radarbeeld niet geladen'));
    i.onload = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); ok(decode(x.getImageData(0, 0, W, H).data, W, H)); };
    i.src = url;
  });
  cache.set(url, p); if (cache.size > 40) cache.delete(cache.keys().next().value);
  p.catch(() => cache.delete(url)); return p;
};

// Beelden voor een gebied: elke 5 minuten (deelgebied) of elke 10 minuten (hele land), steeds het echte beeld dat het dichtst bij dat tijdstip ligt
export async function usFrames(box) {
  const r = await fetch(BASE + '?service=WMS&version=1.3.0&request=GetCapabilities', { signal: AbortSignal.timeout?.(15000) }); if (!r.ok) throw new Error('NOAA ' + r.status);
  const T = ((await r.text()).match(/<Dimension name="time"[^>]*>([^<]+)/)?.[1] || '').split(',').map(t => Date.parse(t.trim())).filter(isFinite).sort((a, b) => a - b);
  const now = T[T.length - 1]; if (!now || Date.now() - now > 30 * 6e4) throw new Error('NOAA-beelden zijn te oud');
  const step = (box === USA ? 10 : 5) * 6e4, ts = new Set([now]);
  for (let m = Math.floor((now - 3 * 6e4) / step) * step; m >= T[0]; m -= step) { const t = T.reduce((a, b) => Math.abs(b - m) < Math.abs(a - m) ? b : a); if (Math.abs(t - m) < 3 * 6e4) ts.add(t); }
  const [w, s, e, n] = box, W = box === USA ? 2000 : 1560, H = Math.round(W * (my(n) - my(s)) / (mx(e) - mx(w)));
  const q = BASE + '?service=WMS&version=1.1.1&request=GetMap&layers=conus_bref_qcd&styles=&srs=EPSG:3857&format=image/png&transparent=true&width=' + W + '&height=' + H + '&bbox=' + [mx(w), my(s), mx(e), my(n)].map(v => v.toFixed(1)).join(',');
  return { now, frames: [...ts].sort((a, b) => a - b).map(t => ({ ts: t, kind: 'meting', load: load(q + '&time=' + new Date(t).toISOString(), W, H) })), bbox: box, src: 'NOAA' };
}
export async function usReserve() {
  const r = await rainviewerFrames(4, [2, 5, 4, 6], z2lev);
  return { ...r, now: r.frames[r.frames.length - 1].ts, src: 'RainViewer' };
}
