// Gedeelde kaart: MapLibre met de gedetailleerde OpenFreeMap-stijl "Liberty", in donker zelf omgekleurd.
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
let styleCache = null;
export const isDark = () => { const a = document.documentElement.dataset.theme; return a ? a === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };

export async function loadLib() {
  if (window.maplibregl) return window.maplibregl;
  await new Promise((ok, fail) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/maplibre-gl.css'; document.head.appendChild(l);
    const s = document.createElement('script'); s.src = 'vendor/maplibre-gl.js'; s.onload = ok; s.onerror = () => fail(new Error('kaartbibliotheek niet geladen')); document.head.appendChild(s);
  });
  return window.maplibregl;
}

// ---------- kleuren omzetten voor donker ----------
function parse(c) {
  let m = c.match(/^#([0-9a-f]{3,8})$/i);
  if (m) { let h = m[1]; if (h.length <= 4) h = [...h].map(x => x + x).join(''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1]; }
  m = c.match(/^rgba?\(([^)]+)\)$/); if (m) { const p = m[1].split(',').map(parseFloat); return [p[0], p[1], p[2], p[3] ?? 1]; }
  m = c.match(/^hsla?\(([^)]+)\)$/); if (m) { const p = m[1].split(',').map(parseFloat); return [...hsl2rgb(p[0], p[1] / 100, p[2] / 100), p[3] ?? 1]; }
  return null;
}
function rgb2hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; if (mx === mn) return [0, 0, l]; const d = mx - mn, s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, s, l]; }
function hsl2rgb(h, s, l) { const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return [f(0) * 255, f(8) * 255, f(4) * 255].map(Math.round); }
// Licht wordt donker met een vleugje aqua; kleur blijft herkenbaar (water blauw, bos groen, wegen licht).
function darken(c) {
  const p = parse(c); if (!p) return c;
  let [h, s, l] = rgb2hsl(p[0], p[1], p[2]);
  l = 0.08 + (1 - l) * 0.55; s = s * 0.55;
  if (s < 0.08) { h = 175; s = 0.18; } // grijstinten krijgen de aqua-tint van de app
  const [r, g, b] = hsl2rgb(h, s, Math.min(.92, l));
  return 'rgba(' + r + ',' + g + ',' + b + ',' + p[3] + ')';
}
function lightText(c) { const p = parse(c); if (!p) return c; const [h, s] = rgb2hsl(p[0], p[1], p[2]); const [r, g, b] = hsl2rgb(h, s * .4, .85); return 'rgba(' + r + ',' + g + ',' + b + ',' + p[3] + ')'; }
const deep = (v, f) => typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map(x => deep(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x, f)])) : v;

// Rustige ondergrond: land en water bijna effen, wegen dun en grijs, geen winkels en bushaltes. Dan vallen de buien op.
function quieten(st, dark) {
  const land = dark ? '#0d1f22' : '#f3f5f4', water = dark ? '#06141a' : '#d3e2ea', green = dark ? '#122a2a' : '#e6ede6', town = dark ? '#16292c' : '#e7eae9';
  const road = dark ? 'rgba(150,185,190,.13)' : '#ffffff', big = dark ? 'rgba(160,195,200,.24)' : '#c9d2d4', cas = dark ? 'rgba(0,0,0,0)' : 'rgba(190,200,203,.55)';
  st.layers = st.layers.filter(l => !/^(poi_|highway-shield|road_shield|natural_earth|landcover_wetland|building-3d|road_area_pattern)/.test(l.id));
  for (const l of st.layers) {
    const p = l.paint ||= {}, id = l.id;
    if (id === 'background') p['background-color'] = land;
    else if (id === 'water') p['fill-color'] = water;
    else if (/^waterway_/.test(id) && l.type === 'line') { p['line-color'] = dark ? '#0b2029' : '#c3d6e0'; }
    else if (/^(park|landcover|landuse_(pitch|track|cemetery))/.test(id)) { if (l.type === 'fill') { p['fill-color'] = green; delete p['fill-outline-color']; } else p['line-opacity'] = 0; }
    else if (/^(landuse|building|aeroway)/.test(id)) { if (l.type === 'fill') { p['fill-color'] = town; delete p['fill-outline-color']; } else p['line-color'] = town; }
    else if (/^(road|bridge|tunnel)_/.test(id) && l.type === 'line') p['line-color'] = /casing/.test(id) ? cas : /motorway|trunk/.test(id) ? big : road;
    else if (/^boundary/.test(id)) { p['line-color'] = dark ? 'rgba(190,220,225,.45)' : 'rgba(60,80,90,.45)'; }
    else if (l.type === 'symbol' && p['text-color'] && /^label_/.test(id)) { p['text-color'] = dark ? (/city|country/.test(id) ? '#e6f3f4' : '#a9c2c5') : (/city|country/.test(id) ? '#16302f' : '#52696b'); p['text-halo-color'] = dark ? 'rgba(6,20,26,.8)' : 'rgba(255,255,255,.85)'; }
  }
}
export async function style(quiet) {
  if (!styleCache) styleCache = await (await fetch(STYLE_URL)).json();
  const st = structuredClone(styleCache), dark = isDark();
  for (const l of st.layers) {
    if (l.type === 'symbol' && l.layout?.['text-field']) l.layout['text-field'] = ['coalesce', ['get', 'name:nl'], ['get', 'name:latin'], ['get', 'name']];
    if (quiet || !dark || !l.paint) continue;
    for (const k of Object.keys(l.paint)) {
      if (k === 'text-color') l.paint[k] = deep(l.paint[k], lightText);
      else if (k === 'text-halo-color') l.paint[k] = 'rgba(3,26,26,.85)';
      else if (/color$/.test(k)) l.paint[k] = deep(l.paint[k], darken);
    }
    if (l.type === 'raster') l.paint['raster-brightness-max'] = 0.35;
  }
  if (quiet) quieten(st, dark);
  return st;
}
export const firstLabel = map => map.getStyle().layers.find(l => l.type === 'symbol')?.id;
// Weerlagen gaan ónder wegen, grenzen en plaatsnamen, met een dunne kustlijn erboven:
// zo blijft de kaart leesbaar onder regen en wolken.
export function weatherBefore(map) {
  if (!map.getLayer('wx-coast')) {
    const first = map.getStyle().layers.find(l => /^(tunnel_|road_|bridge_|boundary)/.test(l.id))?.id || firstLabel(map);
    const dark = isDark();
    map.addLayer({ id: 'wx-coast', type: 'line', source: 'openmaptiles', 'source-layer': 'water', filter: map._quiet ? ['match', ['get', 'class'], ['ocean'], true, ['lake'], ['<', ['zoom'], 9], false] : ['!=', ['get', 'class'], 'swimming_pool'],
      paint: { 'line-color': map._quiet ? (dark ? 'rgba(170,215,225,.5)' : 'rgba(70,110,130,.55)') : dark ? 'rgba(190,230,240,.55)' : 'rgba(20,70,110,.5)', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, .5, 9, 1.1, 12, 1.4] } }, first);
  }
  return 'wx-coast';
}

export async function createMap(el, opt) {
  const ml = await loadLib();
  const map = new ml.Map({ container: el, style: await style(opt.quiet), center: opt.center, zoom: opt.zoom, attributionControl: { compact: true },
    dragRotate: false, pitchWithRotate: false, touchPitch: false, maxZoom: 13, fadeDuration: 0, ...opt.extra });
  map._quiet = opt.quiet; map.touchZoomRotate.disableRotation();
  map.addControl(new ml.NavigationControl({ showCompass: false }), 'bottom-right');
  await new Promise(r => map.once('load', r));
  // Bronvermelding ingeklapt starten (i-knopje), anders bedekt die een deel van de kaart
  map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  return map;
}
// Na een thema-wissel de stijl opnieuw zetten en eigen lagen terugzetten.
export async function restyle(map, readd) { map.setStyle(await style(map._quiet), { diff: false }); map.once('style.load', readd); }

// ---------- kleurschalen in duidelijke klassen ----------
// Lichte regen bewust doorzichtig: motregen mag de kaart niet wegdrukken.
const RAIN = [[0.1, [120, 196, 255, .42]], [0.3, [74, 160, 248, .62]], [1, [34, 112, 230, .8]], [2, [22, 74, 196, .88]], [2.9, [20, 140, 150, .9]], [3.6, [150, 200, 70, .92]], [4.4, [252, 208, 48, .94]], [8, [246, 134, 28, .95]], [16, [222, 38, 48, .95]], [40, [150, 28, 168, .95]]];
export const rainWord = v => v < 0.1 ? 'droog' : v < 1 ? 'lichte regen' : v < 4 ? 'matige regen' : v < 16 ? 'zware regen' : 'zeer zware regen';
const L = Math.log;
// mm per uur → [r, g, b, a 0-255], vloeiend op een logschaal
export function rainRGBA(mm) {
  if (!(mm >= 0.08)) return [0, 0, 0, 0];
  if (mm <= RAIN[0][0]) { const c = RAIN[0][1]; return [c[0], c[1], c[2], Math.round(c[3] * 255 * (mm - 0.08) / 0.02)]; }
  for (let k = 0; k < RAIN.length - 1; k++) {
    const [v0, a] = RAIN[k], [v1, b] = RAIN[k + 1];
    if (mm <= v1) { const f = (L(mm) - L(v0)) / (L(v1) - L(v0)); return [0, 1, 2, 3].map(i => i < 3 ? Math.round(a[i] + f * (b[i] - a[i])) : Math.round((a[3] + f * (b[3] - a[3])) * 255)); }
  }
  const c = RAIN[RAIN.length - 1][1]; return [c[0], c[1], c[2], Math.round(c[3] * 255)];
}
export const SCALES = {
  // Vloeiende regenschaal (log): lichtblauw → donkerblauw → geel → oranje → rood → paars. Gebruikt voor radar én model.
  rain: { unit: 'mm per uur', smooth: true, stops: RAIN.map(([v, c]) => [v, 'rgba(' + c.join(',') + ')']), labels: [[0.1, '0,1'], [1, '1'], [4, '4'], [16, '16'], [40, '40']] },
  snow: { stops: [[0.05, '#f3c9f3'], [0.3, '#d98ad9'], [1, '#b04fc0'], [3, '#7a1f8f']] },
  wind: { unit: 'km/u (Beaufort-grenzen)', stops: [[0, 'rgba(230,245,243,.1)'], [12, 'rgba(191,232,208,.5)'], [20, 'rgba(134,208,160,.78)'], [29, '#46ad64'], [39, '#f2d33a'], [50, '#f39c34'], [62, '#e0552f'], [75, '#c4213b'], [89, '#8b1fa2'], [103, '#4b0f6b']], labels: ['3 Bft', '5', '7', '9', '11'] },
  gust: { unit: 'km/u', stops: [[0, 'rgba(230,245,243,.1)'], [30, 'rgba(191,232,208,.5)'], [40, 'rgba(134,208,160,.78)'], [50, '#f2d33a'], [62, '#f39c34'], [75, '#e0552f'], [90, '#c4213b'], [100, '#8b1fa2'], [120, '#4b0f6b']], labels: ['30', '60', '90', '120 km/u'] },
  temp: { unit: '°C', stops: [[-15, '#3b1d8f'], [-10, '#5b3cc4'], [-5, '#3d6fe0'], [0, '#6fb1f2'], [5, '#8fd6cf'], [10, '#a8e08a'], [15, '#f2e35a'], [20, '#f5a63a'], [25, '#e8602c'], [30, '#c4213b'], [35, '#7a0f3a']], labels: ['-15', '0', '15', '30 °C'] },
  cloud: { unit: 'dikte van de bewolking', grad: () => isDark() ? 'linear-gradient(90deg,rgba(232,238,244,.05),rgba(232,238,244,.45),rgba(232,238,244,.95))' : 'linear-gradient(90deg,rgba(96,110,128,.05),rgba(96,110,128,.4),rgba(96,110,128,.8))', labels: ['helder', 'dunne sluier', 'dik en grijs'] },
  thunder: { unit: 'kans op onweer', stops: [[1, '#f9e79f'], [2, '#f5c242'], [3, '#f08a1c'], [4, '#d0362f'], [5, '#8b1fa2']], labels: ['klein', 'matig', 'groot'] },
  vis: { unit: 'zicht', stops: [[0, 'rgba(105,110,122,.9)'], [200, 'rgba(140,145,156,.8)'], [1000, 'rgba(175,180,190,.65)'], [3000, 'rgba(205,208,215,.45)'], [5000, 'rgba(225,228,232,0)']], labels: ['<200 m', '1 km', '5 km'] }
};
export const css2rgba = c => { const p = parse(c); return p ? [p[0], p[1], p[2], Math.round(p[3] * 255)] : [0, 0, 0, 0]; };
// Klasse kiezen (geen vloeiend verloop: zo zijn de klassen goed te onderscheiden)
export function classColor(stops, v) { let c = null; for (const [t, col] of stops) if (v >= t) c = col; return c; }
export function legendHtml(key) {
  const s = SCALES[key]; if (!s) return '';
  if (s.grad) return '<div class="lgu">' + s.unit + '</div><div class="lg" style="background:' + s.grad() + '"></div><div class="ax">' + s.labels.map(l => '<span>' + l + '</span>').join('') + '</div>';
  if (s.smooth) { // vloeiende balk op logschaal
    const lo = L(s.stops[0][0]), hi = L(s.stops[s.stops.length - 1][0]), pos = v => ((L(v) - lo) / (hi - lo) * 100).toFixed(1);
    return '<div class="lgu">' + s.unit + '</div><div class="lg" style="background:linear-gradient(90deg,' + s.stops.map(([v, c]) => c + ' ' + pos(v) + '%').join(',') + ')"></div>'
      + '<div class="ax abs">' + s.labels.map(([v, t], i) => '<span style="left:' + pos(v) + '%' + (i === s.labels.length - 1 ? ';transform:translateX(-100%)' : '') + '">' + t + '</span>').join('') + '</div>';
  }
  const n = s.stops.length, LB = s.labels || [];
  // Labels als [klasse, tekst] staan precies onder het begin van die klasse
  const ax = Array.isArray(LB[0])
    ? '<div class="ax abs">' + LB.map(([i, t]) => '<span style="left:' + (i / n * 100).toFixed(1) + '%">' + t + '</span>').join('') + '</div>'
    : '<div class="ax">' + LB.map(l => '<span>' + l + '</span>').join('') + '</div>';
  return (s.unit ? '<div class="lgu">' + s.unit + '</div>' : '') + '<div class="lg">' + s.stops.map(([, c]) => '<i style="background:' + c + '"></i>').join('') + '</div>' + ax;
}
