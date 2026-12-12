// Kaart in de Alkmaar-tab.
import { createMap, restyle, firstLabel, SCALES, classColor, css2rgba, legendHtml, isDark } from './wmap.js';
import { grid, sample, nearestT, isobars, centres } from './grid.js';
import { radarTimes, frameUrl, throttled } from './knmi.js';
import { bft, DIR, dirI, r0, nl1, hm, when } from './text.js';
import { esc } from './nl.js';

const $ = id => document.getElementById(id);
const VIEWS = { alk: ['Alkmaar', [4.75, 52.63], 9.3], nl: ['Nederland', [5.3, 52.15], 6.5], eu: ['Europa', [8, 51], 3.2] };
const FIELDS = {
  radar: ['Radar', 'rain'], rain: ['Regen en sneeuw', 'rain'], wind: ['Wind', 'wind'], gust: ['Windstoten', 'gust'], temp: ['Temperatuur', 'temp'],
  cloud: ['Wolken', 'cloud'], thunder: ['Onweer', 'thunder'], vis: ['Zicht en mist', 'vis'], sat: ['Satelliet', null], light: ['Bliksem', null]
};
const EXPL = {
  radar: 'Gemeten neerslag van de KNMI-radar (laatste uur) en de radarverwachting voor 2 uur. Blauw is licht, geel en rood zijn zware buien.',
  rain: 'Berekende neerslag per uur. Roze en paars is sneeuw.',
  wind: 'Gemiddelde wind. De kleurgrenzen zijn de Beaufort-klassen. De bewegende lijntjes tonen de richting.',
  gust: 'Windstoten: korte uithalen. Vanaf 75 km/u (rood) geeft het KNMI meestal code geel.',
  temp: 'Temperatuur op 2 meter. Kijk wat er achter een front binnenkomt.',
  cloud: 'Hoe witter, hoe dichter het wolkendek.',
  thunder: 'Kans op onweer, uit de energie in de lucht (CAPE) waar het regent.',
  vis: 'Grijs is mist of slecht zicht, vaak in rustig weer bij hoge druk.',
  sat: 'Satellietbeeld van EUMETSAT (MTG): overdag in echte kleuren, \'s nachts infrarood.',
  light: 'Bliksem van de afgelopen minuten, gezien door de Lightning Imager op satelliet MTG.'
};
const CITIES = [['Alkmaar', 4.748, 52.632, 0], ['Den Helder', 4.76, 52.96, 2], ['Hoorn', 5.06, 52.64, 2], ['Haarlem', 4.64, 52.38, 2], ['Amsterdam', 4.9, 52.37, 1], ['Den Haag', 4.3, 52.08, 2], ['Rotterdam', 4.48, 51.92, 1],
  ['Utrecht', 5.12, 52.09, 1], ['Leeuwarden', 5.8, 53.2, 2], ['Groningen', 6.57, 53.22, 1], ['Zwolle', 6.09, 52.51, 2], ['Enschede', 6.9, 52.22, 2], ['Arnhem', 5.9, 51.98, 2], ['Eindhoven', 5.48, 51.44, 1], ['Middelburg', 3.61, 51.5, 2], ['Maastricht', 5.69, 50.85, 2],
  ['Londen', -0.12, 51.5, 1], ['Parijs', 2.35, 48.86, 1], ['Berlijn', 13.4, 52.52, 1], ['Brussel', 4.35, 50.85, 1], ['Hamburg', 10, 53.55, 1], ['Kopenhagen', 12.57, 55.68, 1], ['Oslo', 10.75, 59.91, 1], ['Madrid', -3.7, 40.42, 1], ['Rome', 12.5, 41.9, 1], ['Warschau', 21, 52.23, 1], ['Wenen', 16.37, 48.21, 1], ['Dublin', -6.26, 53.35, 1], ['Stockholm', 18.07, 59.33, 1], ['Reykjavik', -21.9, 64.1, 1], ['Lissabon', -9.14, 38.72, 1], ['Edinburgh', -3.19, 55.95, 1]];
const RADAR_BBOX = [0.5, 49.3, 10.5, 55.8];
const EUM = 'https://view.eumetsat.int/geoserver/wms?service=WMS&version=1.3.0&request=GetMap&styles=&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/png&transparent=true&layers=';
const DWD_FRONTS = 'https://opendata.dwd.de/weather/charts/analysis/Z__C_EDZW_LATEST_tka01,ana_bwkman_dwdna_O_000000_000000_LATEST_WV12.png';

let map = null, view = localStorage.getItem('weer:view') || 'nl', field = localStorage.getItem('weer:field') || 'radar';
const on = JSON.parse(localStorage.getItem('weer:toggles') || '{"iso":1,"flow":1,"vals":1,"fronts":0}');
let G = null, region = null, times = [], ti = 0, timer = null, radar = null, pick = null, flow = null;

export async function init() {
  const card = $('nlmapCard'); card.hidden = false; card.classList.add('mapcard');
  card.innerHTML = `
   <div class="maphead"><h2>Kaart</h2><div class="row" id="mView"></div></div>
   <div class="row seg pad" id="mField" aria-label="Kaartlaag"></div>
   <div class="mapbox"><div id="nlmap" class="mapgl" role="application" aria-label="Weerkaart, sleep en knijp om te bewegen"></div><canvas id="flowc" aria-hidden="true"></canvas>
    <button class="fsbtn" id="mFull" aria-label="Kaart op volledig scherm">⤢</button><div class="mapmsg" id="mMsg" hidden></div></div>
   <div class="pad">
    <div id="mLegend"></div>
    <div class="time"><button id="mPlay">Afspelen</button><input id="mT" type="range" min="0" step="1" aria-label="Tijdstip op de kaart"><span id="mTl"></span></div>
    <div class="row seg" id="mTog" aria-label="Extra op de kaart"></div>
    <div id="mInfo" class="tag">Tik op de kaart voor alle waarden op die plek.</div>
    <p class="tag" id="mExpl"></p>
    <figure id="mFronts" hidden><a target="_blank" rel="noopener"><img alt="Officiële analysekaart met fronten van de Deutscher Wetterdienst" src=""></a><figcaption class="tag">Fronten en luchtdruk: officiële analyse van de Deutscher Wetterdienst (Quelle: DWD). Driehoekjes: koufront, bolletjes: warmtefront, beide: occlusie. Tik op de kaart om hem groot te openen.</figcaption></figure>
   </div>`;
  try {
    map = await createMap('nlmap', { center: VIEWS[view][1], zoom: VIEWS[view][2] });
  } catch (e) { $('nlmap').innerHTML = '<p class="status bad" style="padding:16px">De kaart kon niet laden: ' + esc(e.message) + '</p>'; return; }
  flow = new Flow(map, $('flowc'));
  map.on('click', e => { pick = [e.lngLat.lng, e.lngLat.lat]; info(); marker(); });
  map.on('moveend', () => { const r = wantRegion(); if (r !== region && FIELDS[field][1] && field !== 'radar') loadGrid(); else if (field === 'radar' && regionOf() !== radar?.where) loadRadar(); });
  $('mFull').onclick = () => { card.classList.toggle('full'); document.body.classList.toggle('noscroll', card.classList.contains('full')); setTimeout(() => map.resize(), 60); };
  $('mPlay').onclick = () => timer ? stop() : play();
  $('mT').oninput = e => { stop(); ti = +e.target.value; frame(); };
  controls();
  await setField(field);
}

const regionOf = () => { const b = map.getBounds(); return b.getWest() > 2.5 && b.getEast() < 8 && b.getSouth() > 50.3 && b.getNorth() < 54.2 ? 'nl' : 'eu'; };
const wantRegion = () => regionOf();

function chips(el, items, isOn, click) {
  $(el).innerHTML = '';
  for (const [l, v] of items) { const b = document.createElement('button'); b.textContent = l; b.setAttribute('aria-pressed', isOn(v)); b.onclick = () => click(v); $(el).appendChild(b); }
}
function controls() {
  chips('mView', Object.entries(VIEWS).map(([k, v]) => [v[0], k]), v => v === view, v => { view = v; localStorage.setItem('weer:view', v); map.flyTo({ center: VIEWS[v][1], zoom: VIEWS[v][2], duration: 900 }); controls(); });
  chips('mField', Object.entries(FIELDS).map(([k, v]) => [v[0], k]), v => v === field, v => setField(v));
  chips('mTog', [['Isobaren', 'iso'], ['Windstromen', 'flow'], ['Waarden', 'vals'], ['Fronten', 'fronts']], v => !!on[v], v => { on[v] = on[v] ? 0 : 1; localStorage.setItem('weer:toggles', JSON.stringify(on)); controls(); if (v === 'fronts') fronts(); else frame(); });
  $('mLegend').innerHTML = legendHtml(FIELDS[field][1]) + (field === 'rain' ? '<div class="lg sn">' + SCALES.snow.stops.map(([, c]) => '<i style="background:' + c + '"></i>').join('') + '</div><div class="ax"><span>sneeuw: licht</span><span>zwaar</span></div>' : '');
  $('mExpl').innerHTML = '<b>' + FIELDS[field][0] + '</b>. ' + EXPL[field] + (on.iso ? ' <b>H</b> is hogedruk (rustig), <b>L</b> lagedruk (wind en regen); lijnen dicht op elkaar betekent veel wind.' : '');
}

function msg(t) { $('mMsg').hidden = !t; $('mMsg').textContent = t || ''; }

async function setField(f) {
  stop(); field = f; localStorage.setItem('weer:field', f); controls(); pick && info();
  clearLayers();
  if (f === 'sat' || f === 'light') {
    addTiles(f === 'sat' ? 'mtg_fd:rgb_geocolour' : 'mtg_fd:li_afa', f === 'sat' ? 0.85 : 1);
    times = [Date.now()]; ti = 0; timeline(); frame();
    if (!G) loadGrid(true); // isobaren en windstromen blijven beschikbaar
    return;
  }
  if (f === 'radar') return loadRadar();
  return loadGrid();
}

async function loadGrid(quiet) {
  region = wantRegion();
  if (!quiet) msg('Modelgegevens laden…');
  try { G = await grid(region); msg(G.error ? 'Geen nieuwe modelgegevens (' + G.error + '), je ziet die van ' + hm(G.at) + '.' : ''); }
  catch (e) { msg('Modelgegevens niet beschikbaar: ' + e.message); G = null; return; }
  if (FIELDS[field][1] && field !== 'radar') { times = G.time.filter(t => t >= Date.now() - 36e5); const k = nearestT(G, Date.now()); ti = Math.max(0, times.indexOf(G.time[k])); timeline(); }
  frame();
}

async function loadRadar() {
  const where = regionOf();
  msg('Radarbeelden laden…');
  try {
    if (where === 'nl' || map.getZoom() >= 6) {
      const r = await radarTimes();
      radar = { where, frames: r.frames.map(f => ({ ...f, url: frameUrl(f, RADAR_BBOX, 900) })), bbox: RADAR_BBOX, src: 'KNMI' };
    } else {
      const j = await (await fetch('https://api.rainviewer.com/public/weather-maps.json')).json();
      radar = { where, frames: j.radar.past.map(p => ({ ts: p.time * 1000, kind: 'meting', tiles: j.host + p.path + '/256/{z}/{x}/{y}/2/1_1.png' })), src: 'RainViewer' };
    }
  } catch (e) { msg('Radar niet bereikbaar: ' + e.message); return; }
  times = radar.frames.map(f => f.ts);
  ti = Math.max(0, radar.frames.findLastIndex(f => f.kind === 'meting'));
  timeline(); msg('');
  frame();
  if (!G) loadGrid(true);
  // alvast vooruit laden, netjes binnen 1 aanvraag per seconde
  if (radar.src === 'KNMI') for (const f of radar.frames) throttled(() => new Promise(ok => { const im = new Image(); im.onload = im.onerror = ok; im.src = f.url; }));
}

function timeline() {
  $('mT').max = Math.max(0, times.length - 1); $('mT').value = ti; $('mT').disabled = times.length < 2; $('mPlay').disabled = times.length < 2;
}
function label() {
  const t = times[ti]; if (t == null) return '';
  if (field === 'radar' && radar) { const f = radar.frames[ti]; return hm(t) + (f.kind === 'verwachting' ? ' verw.' : ''); }
  if (field === 'sat' || field === 'light') return 'nu';
  return when(t).replace(/^vandaag /, '');
}
function play() {
  if (times.length < 2) return; if (ti >= times.length - 1) ti = 0;
  $('mPlay').textContent = 'Pauze';
  timer = setInterval(() => { ti++; if (ti >= times.length) { ti = times.length - 1; stop(); return; } $('mT').value = ti; frame(); }, field === 'radar' ? 350 : 500);
}
function stop() { clearInterval(timer); timer = null; $('mPlay') && ($('mPlay').textContent = 'Afspelen'); }

// ---------- lagen ----------
const before = () => firstLabel(map);
function clearLayers() {
  for (const id of ['fA', 'fB', 'tiles', 'rv']) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }
  imgState = { cur: null };
}
function addTiles(layer, op) {
  map.addSource('tiles', { type: 'raster', tiles: [EUM + layer], tileSize: 256, attribution: 'EUMETSAT' });
  map.addLayer({ id: 'tiles', type: 'raster', source: 'tiles', paint: { 'raster-opacity': op } }, before());
}
// Twee beeldlagen die in elkaar overvloeien: zo verspringt de animatie niet.
let imgState = { cur: null };
function showImage(url, coords) {
  const fade = { duration: timer ? 260 : 0, delay: 0 };
  if (!map.getSource('fA')) {
    for (const id of ['fA', 'fB']) {
      map.addSource(id, { type: 'image', url, coordinates: coords });
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': id === 'fA' ? 0.85 : 0, 'raster-opacity-transition': fade, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, before());
    }
    imgState.cur = 'fA'; return;
  }
  const nxt = imgState.cur === 'fA' ? 'fB' : 'fA';
  map.getSource(nxt).updateImage({ url, coordinates: coords });
  map.setPaintProperty(nxt, 'raster-opacity-transition', fade); map.setPaintProperty(imgState.cur, 'raster-opacity-transition', fade);
  map.setPaintProperty(nxt, 'raster-opacity', 0.85); map.setPaintProperty(imgState.cur, 'raster-opacity', 0);
  imgState.cur = nxt;
}
const corners = ([w, s, e, n]) => [[w, n], [e, n], [e, s], [w, s]];

// Modelveld als plaatje in Mercator (anders klopt de breedtegraad niet over Europa)
const work = document.createElement('canvas');
function fieldImage(key, t) {
  const g = G, [w, s, e, n] = [g.lons[0], g.lats[0], g.lons[g.nx - 1], g.lats[g.ny - 1]];
  const W = region === 'eu' ? 520 : 420, my = l => Math.log(Math.tan((90 + l) * Math.PI / 360)), y0 = my(s), y1 = my(n), H = Math.round(W * (y1 - y0) / ((e - w) * Math.PI / 180));
  work.width = W; work.height = H; const cx = work.getContext('2d'), im = cx.createImageData(W, H);
  const sc = SCALES[FIELDS[field][1]], cache = new Map();
  const col = c => { if (!cache.has(c)) cache.set(c, css2rgba(c)); return cache.get(c); };
  for (let py = 0; py < H; py++) {
    const lat = Math.atan(Math.sinh(y1 - (py + .5) / H * (y1 - y0))) * 180 / Math.PI;
    for (let px = 0; px < W; px++) {
      const lon = w + (px + .5) / W * (e - w);
      let c = null;
      if (field === 'rain') { const pr = sample(g, 'pr', t, lon, lat), sn = sample(g, 'snow', t, lon, lat); c = sn > 0.05 && sn * 7 >= pr * .5 ? classColor(SCALES.snow.stops, sn) : classColor(sc.stops, pr); }
      else if (field === 'thunder') { const cape = sample(g, 'cape', t, lon, lat), pr = sample(g, 'pr', t, lon, lat); const lvl = pr < 0.2 ? 0 : cape >= 2500 ? 5 : cape >= 1500 ? 4 : cape >= 800 ? 3 : cape >= 300 ? 2 : cape >= 100 ? 1 : 0; c = classColor(sc.stops, lvl); }
      else c = classColor(sc.stops, sample(g, { wind: 'ws', gust: 'wg', temp: 'temp', cloud: 'cloud', vis: 'vis' }[field], t, lon, lat));
      if (c) im.data.set(col(c), (py * W + px) * 4);
    }
  }
  cx.putImageData(im, 0, 0);
  return { url: work.toDataURL(), coords: corners([w, s, e, n]) };
}

function frame() {
  if (!map) return;
  $('mTl').textContent = label();
  const ts = times[ti] ?? Date.now();
  if (field === 'radar' && radar) {
    const f = radar.frames[ti];
    if (radar.src === 'KNMI') showImage(f.url, corners(radar.bbox));
    else {
      if (map.getLayer('rv')) { map.removeLayer('rv'); map.removeSource('rv'); }
      map.addSource('rv', { type: 'raster', tiles: [f.tiles], tileSize: 256, maxzoom: 7, attribution: 'RainViewer' });
      map.addLayer({ id: 'rv', type: 'raster', source: 'rv', paint: { 'raster-opacity': .85, 'raster-fade-duration': 0 } }, before());
    }
  } else if (G && FIELDS[field][1]) { const im = fieldImage(FIELDS[field][1], nearestT(G, ts)); showImage(im.url, im.coords); }
  overlays(ts);
  if (pick) info();
}

// Isobaren, H/L, waarden bij plaatsen
function overlays(ts) {
  const t = G ? nearestT(G, ts) : 0, empty = { type: 'FeatureCollection', features: [] };
  const set = (id, data) => { if (map.getSource(id)) map.getSource(id).setData(data); else map.addSource(id, { type: 'geojson', data }); };
  const dark = isDark(), ink = dark ? '#eafffc' : '#0a2b2b', halo = dark ? 'rgba(3,26,26,.9)' : 'rgba(255,255,255,.95)';
  set('iso', on.iso && G ? isobars(G, t, region === 'eu' ? 4 : 2) : empty);
  set('hl', on.iso && G ? centres(G, t) : empty);
  set('vals', on.vals ? valuePoints(t) : empty);
  if (!map.getLayer('iso')) {
    map.addLayer({ id: 'iso', type: 'line', source: 'iso', paint: { 'line-color': ink, 'line-opacity': .55, 'line-width': ['case', ['==', ['%', ['get', 'p'], 20], 0], 1.8, 1.1] } });
    map.addLayer({ id: 'isolab', type: 'symbol', source: 'iso', layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['to-string', ['get', 'p']], 'text-font': ['Noto Sans Bold'], 'text-size': 11 }, paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 2 } });
    map.addLayer({ id: 'hl', type: 'symbol', source: 'hl', layout: { 'text-field': ['format', ['get', 'kind'], { 'font-scale': 2.2 }, '\n', {}, ['get', 'p'], { 'font-scale': .8 }], 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-allow-overlap': true }, paint: { 'text-color': ['case', ['==', ['get', 'kind'], 'L'], dark ? '#ff8a7e' : '#c0262c', dark ? '#7db4ff' : '#1553b7'], 'text-halo-color': halo, 'text-halo-width': 2 } });
    map.addLayer({ id: 'vals', type: 'symbol', source: 'vals', filter: ['<=', ['get', 'prio'], ['step', ['zoom'], 1, 5, 2, 8, 3]], layout: { 'text-field': ['get', 'txt'], 'text-font': ['Noto Sans Bold'], 'text-size': 12.5, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'symbol-sort-key': ['get', 'prio'] }, paint: { 'text-color': ink, 'text-halo-color': halo, 'text-halo-width': 2.2 } });
  }
  flow.set(on.flow && G ? { g: G, t } : null);
}
function valuePoints(t) {
  const ts = times[ti] ?? Date.now();
  return { type: 'FeatureCollection', features: G ? CITIES.map(([n, lo, la, prio]) => {
    const v = k => sample(G, k, t, lo, la); if (isNaN(v('temp'))) return null;
    const txt = { rain: v('pr') >= 0.1 ? nl1(v('pr')) + ' mm' : 'droog', radar: r0(v('temp')) + '°', wind: DIR[dirI(v('wd'))] + ' ' + bft(v('ws')), gust: r0(v('wg')) + ' km/u', temp: r0(v('temp')) + '°',
      cloud: r0(v('cloud')) + '%', thunder: v('cape') >= 100 && v('pr') >= .2 ? 'kans' : '–', vis: v('vis') < 10000 ? nl1(v('vis') / 1000) + ' km' : '10+ km', sat: r0(v('temp')) + '°', light: r0(v('temp')) + '°' }[field];
    return { type: 'Feature', properties: { txt, prio }, geometry: { type: 'Point', coordinates: [lo, la] } };
  }).filter(Boolean) : [] };
}

// ---------- tik: alle waarden op die plek ----------
let mk = null;
async function marker() {
  const ml = window.maplibregl; if (!mk) { const el = document.createElement('div'); el.className = 'pickdot'; mk = new ml.Marker({ element: el }); }
  mk.setLngLat(pick).addTo(map);
}
function info() {
  if (!pick || !G) return;
  const t = nearestT(G, times[ti] ?? Date.now()), v = k => sample(G, k, t, pick[0], pick[1]);
  if (isNaN(v('temp'))) { $('mInfo').innerHTML = 'Geen modelgegevens voor deze plek. Kies "Europa" om verder weg te kijken.'; return; }
  const cape = v('cape'), pr = v('pr'), sn = v('snow'), vis = v('vis');
  const rows = [['Temperatuur', r0(v('temp')) + ' °C'], [sn > 0.05 ? 'Sneeuw' : 'Neerslag', sn > 0.05 ? nl1(sn) + ' cm/u' : pr >= 0.05 ? nl1(pr) + ' mm/u' : 'droog'],
    ['Wind', DIR[dirI(v('wd'))] + ' ' + bft(v('ws')) + ' Bft, ' + r0(v('ws')) + ' km/u'], ['Windstoten', r0(v('wg')) + ' km/u'], ['Luchtdruk', r0(v('p')) + ' hPa'],
    ['Bewolking', r0(v('cloud')) + '%'], ['Zicht', vis >= 10000 ? 'meer dan 10 km' : vis >= 1000 ? nl1(vis / 1000) + ' km' : r0(vis / 10) * 10 + ' m'], ['Onweer', pr >= .2 && cape >= 300 ? 'kans (CAPE ' + r0(cape) + ')' : cape >= 100 && pr >= .2 ? 'klein' : 'geen']];
  $('mInfo').innerHTML = '<b>' + nl1(pick[1]) + '° N, ' + nl1(pick[0]) + '° O · ' + esc(when(G.time[t])) + '</b><div class="kv">' + rows.map(([l, x]) => '<div><span>' + l + '</span><b>' + x + '</b></div>').join('') + '</div><span class="tag">Uit het modelraster van Open-Meteo, afgerond op de dichtstbijzijnde rasterpunten.</span>';
}

function fronts() {
  const f = $('mFronts'); f.hidden = !on.fronts;
  if (on.fronts) { const u = DWD_FRONTS + '?t=' + Math.floor(Date.now() / 36e5); f.querySelector('img').src = u; f.querySelector('a').href = u; }
}

// ---------- bewegende windstromen ----------
class Flow {
  constructor(map, cv) { this.map = map; this.cv = cv; this.data = null; this.parts = []; this.raf = 0; this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    map.on('movestart', () => this.clear()); map.on('moveend', () => this.reseed()); new ResizeObserver(() => this.size()).observe(map.getContainer()); this.size(); }
  size() { const r = this.map.getContainer().getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); this.W = r.width; this.H = r.height; this.cv.width = r.width * d; this.cv.height = r.height * d; this.cv.style.width = r.width + 'px'; this.cv.style.height = r.height + 'px'; this.cx = this.cv.getContext('2d'); this.cx.setTransform(d, 0, 0, d, 0, 0); this.reseed(); }
  set(d) { this.data = d; this.reseed(); }
  clear() { this.cx?.clearRect(0, 0, this.W, this.H); }
  reseed() { cancelAnimationFrame(this.raf); this.clear(); if (!this.data) return; const n = Math.round(this.W * this.H / 900); this.parts = Array.from({ length: n }, () => this.spawn()); this.loop(); }
  spawn() { return { x: Math.random() * this.W, y: Math.random() * this.H, age: Math.random() * 80 }; }
  step() {
    const { g, t } = this.data, cx = this.cx, m = this.map;
    cx.globalCompositeOperation = 'destination-in'; cx.fillStyle = 'rgba(0,0,0,.86)'; cx.fillRect(0, 0, this.W, this.H); cx.globalCompositeOperation = 'source-over';
    cx.strokeStyle = isDark() ? 'rgba(255,255,255,.55)' : 'rgba(14,111,107,.5)'; cx.lineWidth = 1; cx.beginPath();
    for (const p of this.parts) {
      const ll = m.unproject([p.x, p.y]), ws = sample(g, 'ws', t, ll.lng, ll.lat), wd = sample(g, 'wd', t, ll.lng, ll.lat);
      if (isNaN(ws)) { Object.assign(p, this.spawn(), { age: 0 }); continue; }
      const sp = 0.35 + ws / 22, a = (wd + 180) * Math.PI / 180, nx = p.x + Math.sin(a) * sp, ny = p.y - Math.cos(a) * sp;
      cx.moveTo(p.x, p.y); cx.lineTo(nx, ny); p.x = nx; p.y = ny;
      if (++p.age > 90 || nx < 0 || ny < 0 || nx > this.W || ny > this.H) Object.assign(p, this.spawn(), { age: 0 });
    }
    cx.stroke();
  }
  loop() { if (this.calm.matches) { for (let i = 0; i < 25; i++) this.step(); return; } const go = () => { if (document.hidden) { this.raf = requestAnimationFrame(go); return; } this.step(); this.raf = requestAnimationFrame(go); }; go(); }
}

export async function themeChanged() {
  if (!map) return;
  await restyle(map, () => { imgState = { cur: null }; const f = field; field = null; setField(f); });
}
