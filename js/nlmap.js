// Kaart in de Alkmaar-tab.
import { createMap, restyle, firstLabel, weatherBefore, SCALES, classColor, css2rgba, legendHtml, isDark, rainRGBA } from './wmap.js';
import { grid, sample, sampleS, nearestT, isobars, centres } from './grid.js';
import { radarTimes, frameUrl, recolor } from './knmi.js';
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
  cloud: 'Hoe dikker de kleur, hoe dikker de bewolking. Lage, grijze bewolking telt zwaar; hoge, dunne sluierbewolking (waar de zon vaak nog doorheen komt) licht. Zo zie je fronten en opklaringen.',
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
  const card = $('nlmapCard'); card.hidden = false; card.classList.add('mapcard'); card.classList.remove('maplazy');
  card.innerHTML = `
   <div class="maphead"><h2>Kaart</h2><div class="row" id="mView"></div></div>
   <div class="mapbox ovl"><div id="nlmap" class="mapgl" role="application" aria-label="Weerkaart, sleep en knijp om te bewegen"></div><canvas id="flowc" aria-hidden="true"></canvas>
    <button class="laybtn" id="mLay" aria-haspopup="dialog" aria-label="Kaartlaag kiezen"></button>
    <button class="fsbtn r" id="mFull" aria-label="Kaart op volledig scherm">⤢</button><div class="mapmsg" id="mMsg" hidden></div>
    <div class="mbar" id="mBar"><div id="mLegend"></div>
     <div class="time"><button id="mPlay" class="play" aria-label="Afspelen">▶</button><input id="mT" type="range" min="0" step="1" aria-label="Tijdstip op de kaart"><span id="mTl"></span></div></div></div>
   <div class="pad">
    <p class="tag" id="mNone" hidden></p>
    <div id="mRainG"></div>
    <div id="mInfo" class="tag">Tik op de kaart voor alle waarden op die plek.</div>
    <p class="tag" id="mExpl"></p>
    <figure id="mFronts" hidden><a target="_blank" rel="noopener"><img alt="Officiële analysekaart met fronten van de Deutscher Wetterdienst" src=""></a><figcaption class="tag">Fronten en luchtdruk: officiële analyse van de Deutscher Wetterdienst (Quelle: DWD). Driehoekjes: koufront, bolletjes: warmtefront, beide: occlusie. Tik op de kaart om hem groot te openen.</figcaption></figure>
   </div>`;
  // Lagenkeuze als paneel van onderen; los op body, want de kaart-card maakt 'fixed' anders relatief
  document.getElementById('mSheet')?.remove();
  const sh = document.createElement('div'); sh.id = 'mSheet'; sh.className = 'sheetwrap'; sh.hidden = true;
  sh.innerHTML = '<div class="sheet" role="dialog" aria-modal="true" aria-label="Kaartlaag kiezen"><div class="grab"></div><div class="shead"><h3>Kaartlaag</h3><button id="mClose" aria-label="Sluiten">Klaar</button></div><div id="mSheetBody"></div></div>';
  document.body.appendChild(sh);
  const close = () => { sh.hidden = true; document.body.classList.remove('noscroll2'); $('mLay').focus(); };
  sh.onclick = e => { if (e.target === sh) close(); };
  $('mClose').onclick = close;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sh.hidden) close(); });
  $('mLay').onclick = () => { sh.hidden = false; document.body.classList.add('noscroll2'); sheet(); $('mClose').focus(); };
  // Paginatijdbalk weg zolang de kaart in beeld is: anders twee tijdbalken door elkaar
  new IntersectionObserver(es => document.body.classList.toggle('mapview', es[0].isIntersecting), { threshold: 0.35 }).observe(card.querySelector('.mapbox'));
  new ResizeObserver(() => card.querySelector('.mapbox').style.setProperty('--ovh', $('mBar').offsetHeight + 16 + 'px')).observe($('mBar'));
  try {
    map = await createMap('nlmap', { center: VIEWS[view][1], zoom: VIEWS[view][2] });
  } catch (e) { $('nlmap').innerHTML = '<p class="status bad" style="padding:16px">De kaart kon niet laden: ' + esc(e.message) + '</p>'; return; }
  flow = new Flow(map, $('flowc'));
  map.on('click', e => { pick = [e.lngLat.lng, e.lngLat.lat]; info(); marker(); });
  map.on('moveend', () => { const r = wantRegion(); if (FIELDS[field][1] && field !== 'radar' && r === region && G) frame(); if (r !== region && FIELDS[field][1] && field !== 'radar') loadGrid(); else if (field === 'radar' && regionOf() !== radar?.where) loadRadar(); });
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
  $('mNone').hidden = true;
  chips('mView', Object.entries(VIEWS).map(([k, v]) => [v[0], k]), v => v === view, v => { view = v; localStorage.setItem('weer:view', v); map.flyTo({ center: VIEWS[v][1], zoom: VIEWS[v][2], duration: 900 }); controls(); });
  $('mLay').innerHTML = '<span aria-hidden="true">' + ICON[field] + '</span> ' + FIELDS[field][0] + ' <span aria-hidden="true">▾</span>';
  if (!$('mSheet').hidden) sheet();
  $('mLegend').innerHTML = legendHtml(FIELDS[field][1]) + (field === 'rain' ? '<div class="lg sn">' + SCALES.snow.stops.map(([, c]) => '<i style="background:' + c + '"></i>').join('') + '</div><div class="ax"><span>sneeuw: licht</span><span>zwaar</span></div>' : '');
  rainGraph();
  $('mExpl').innerHTML = '<b>' + FIELDS[field][0] + '</b>. ' + EXPL[field] + (on.iso ? ' <b>H</b> is hogedruk (rustig), <b>L</b> lagedruk (wind en regen); lijnen dicht op elkaar betekent veel wind.' : '');
}

// ---------- lagenpaneel ----------
const ICON = { radar: '☂︎', sat: '🛰️', light: 'ϟ', rain: '💧', temp: '🌡️', wind: '➶', gust: '💨', cloud: '☁︎', thunder: '⛈️', vis: '🌫️' };
const GROUPS = [['Nu gemeten', ['radar', 'sat', 'light']], ['Verwachting', ['rain', 'temp', 'wind', 'gust', 'cloud', 'thunder', 'vis']]];
const EXTRAS = [['iso', 'Luchtdruk (isobaren)'], ['flow', 'Windstromen'], ['vals', 'Waarden bij plaatsen'], ['fronts', 'Fronten (DWD, onder de kaart)']];
function sheet() {
  const b = $('mSheetBody');
  b.innerHTML = GROUPS.map(([h, ks]) => '<h4>' + h + '</h4><div class="laygrid">' + ks.map(k => '<button data-f="' + k + '" aria-pressed="' + (k === field) + '"><span aria-hidden="true">' + ICON[k] + '</span>' + FIELDS[k][0] + '</button>').join('') + '</div>').join('')
    + '<h4>Extra op de kaart</h4>' + EXTRAS.map(([k, t]) => '<label class="sw"><span>' + t + '</span><input type="checkbox" role="switch" data-x="' + k + '"' + (on[k] ? ' checked' : '') + '></label>').join('');
  b.querySelectorAll('[data-f]').forEach(x => x.onclick = () => { setField(x.dataset.f); $('mSheet').hidden = true; document.body.classList.remove('noscroll2'); });
  b.querySelectorAll('[data-x]').forEach(x => x.onchange = () => { const v = x.dataset.x; on[v] = x.checked ? 1 : 0; localStorage.setItem('weer:toggles', JSON.stringify(on)); controls(); if (v === 'fronts') fronts(); else frame(); });
}

// ---------- regengrafiek komende 2 uur (KNMI-radarverwachting voor de gekozen plek) ----------
let NC = null;
export function setNowcast(data, name) { NC = data?.length ? { data, name } : null; rainGraph(); }
const word = v => v < 0.1 ? 'droog' : v < 1 ? 'lichte regen' : v < 4 ? 'matige regen' : v < 16 ? 'zware regen' : 'zeer zware regen';
const mm1 = v => v < 0.05 ? '0' : v.toFixed(1).replace('.', ',');
function rainGraph() {
  const el = $('mRainG'); if (!el) return;
  if (field !== 'radar' || !NC) { el.innerHTML = ''; return; }
  const D = NC.data.filter(d => d.ts >= Date.now() - 6e5);
  if (D.length < 3) { el.innerHTML = ''; return; }
  const W = 360, H = 152, L0 = 30, R0 = 8, T = 24, B = 126, t0 = D[0].ts, t1 = D[D.length - 1].ts;
  const mx = Math.max(...D.map(d => d.mm)), ymax = mx < 1.6 ? 2 : mx < 4 ? 5 : mx < 9 ? 10 : Math.ceil(mx / 10) * 10;
  const X = t => L0 + (t - t0) / (t1 - t0) * (W - L0 - R0), Y = v => B - Math.min(v, ymax) / ymax * (B - T);
  // samenvatting in woorden
  const wet = D.filter(d => d.mm >= 0.1), tot = D.slice(1).reduce((a, d) => a + d.mm * 5 / 60, 0);
  let sum;
  if (!wet.length) sum = 'De komende 2 uur droog.';
  else if (D[0].mm >= 0.1) { const end = D.find(d => d.mm < 0.1); sum = (end ? 'Nu ' + word(D[0].mm) + ', droog vanaf ongeveer ' + hm(end.ts) + '.' : 'De komende 2 uur nat.') + ' Samen ongeveer ' + mm1(tot) + ' mm.'; }
  else sum = 'Droog tot ongeveer ' + hm(wet[0].ts) + ', dan ' + word(Math.max(...wet.map(d => d.mm))) + '. Samen ongeveer ' + mm1(tot) + ' mm.';
  // vlak met een verticaal kleurverloop in de regenkleuren
  const stops = [0.1, 0.5, 1, 2, 4, 8, 16, 40].filter(v => v <= ymax * 1.01).map(v => { const c = rainRGBA(v); return `<stop offset="${(1 - Math.min(v, ymax) / ymax).toFixed(3)}" stop-color="rgb(${c[0]},${c[1]},${c[2]})"/>`; }).reverse().join('');
  const pts = D.map(d => X(d.ts).toFixed(1) + ',' + Y(d.mm).toFixed(1));
  const ticks = []; for (let t = Math.ceil(t0 / 18e5) * 18e5; t <= t1; t += 18e5) ticks.push(t);
  const grid = [0, ymax / 2, ymax].map(v => `<line x1="${L0}" x2="${W - R0}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${L0 - 5}" y="${Y(v) + 4}" text-anchor="end">${mm1(v)}</text>`).join('');
  const cur = radar?.frames?.[ti]?.ts, mark = cur >= t0 && cur <= t1 ? `<line x1="${X(cur)}" x2="${X(cur)}" y1="${T - 4}" y2="${B}" class="cur"/>` : '';
  el.innerHTML = `<h3 class="rgh">Regen in ${esc(NC.name)}, komende 2 uur</h3><p class="tag" style="margin:2px 0 4px">${sum}</p>
   <div class="rgw"><svg viewBox="0 0 ${W} ${H}" class="rg" role="img" aria-label="Verwachte regen in mm per uur, komende 2 uur. ${esc(sum)}">
    <defs><linearGradient id="rgf" x1="0" y1="${T}" x2="0" y2="${B}" gradientUnits="userSpaceOnUse">${stops}</linearGradient></defs>
    ${grid}<text x="0" y="10">mm per uur</text>
    <polygon points="${X(t0)},${B} ${pts.join(' ')} ${X(t1)},${B}" fill="url(#rgf)" opacity=".9"/>
    <polyline points="${pts.join(' ')}" class="ln"/>
    ${ticks.map(t => `<text x="${X(t)}" y="${H - 10}" text-anchor="middle">${hm(t)}</text>`).join('')}
    ${mark}<line class="hv" y1="${T}" y2="${B}" visibility="hidden"/><rect x="${L0}" y="0" width="${W - L0 - R0}" height="${B}" fill="transparent" class="hit"/>
   </svg><div class="tip" hidden></div></div>
   <details class="more"><summary>Als tabel</summary><table class="tbl"><tr><th>Tijd</th><th>mm per uur</th><th></th></tr>${D.filter((d, k) => k % 2 === 0).map(d => `<tr><td>${hm(d.ts)}</td><td>${mm1(d.mm)}</td><td>${word(d.mm)}</td></tr>`).join('')}</table></details>`;
  const svg = el.querySelector('svg'), tip = el.querySelector('.tip'), hv = el.querySelector('.hv');
  const show = ev => {
    const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * W;
    const d = D.reduce((a, b) => Math.abs(X(b.ts) - x) < Math.abs(X(a.ts) - x) ? b : a);
    hv.setAttribute('x1', X(d.ts)); hv.setAttribute('x2', X(d.ts)); hv.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.innerHTML = `<b>${hm(d.ts)}</b> ${mm1(d.mm)} mm/u · ${word(d.mm)}`;
    tip.style.left = Math.min(r.width - 150, Math.max(0, X(d.ts) / W * r.width - 70)) + 'px';
  };
  svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', () => { tip.hidden = true; hv.setAttribute('visibility', 'hidden'); });
}

function msg(t) { $('mMsg').hidden = !t; $('mMsg').textContent = t || ''; }

async function setField(f) {
  stop(); field = f; localStorage.setItem('weer:field', f); controls();
  if (!map) return; // kaart laadt nog: init zet daarna zelf de gekozen laag
  pick && info();
  clearLayers();
  if (f === 'sat' || f === 'light') {
    const layer = f === 'sat' ? 'mtg_fd:rgb_geocolour' : 'mtg_fd:li_afa', t = await eumTime(layer);
    if (field !== f) return;
    addTiles(layer + (t ? '&time=' + t : ''), f === 'sat' ? 0.78 : 1);
    times = [t ? Date.parse(t) : Date.now()]; ti = 0; timeline(); frame();
    if (!G) loadGrid(true); // isobaren en windstromen blijven beschikbaar
    return;
  }
  if (f === 'radar') return loadRadar();
  return loadGrid();
}

async function loadGrid(quiet) {
  region = wantRegion();
  // Radar, satelliet en bliksem hebben het model niet nodig: dan geen melding over de kaart heen
  const needs = () => FIELDS[field][1] && field !== 'radar';
  if (!quiet && needs()) msg('Modelgegevens laden…');
  try { G = await grid(region); if (needs()) msg(G.error ? 'Geen nieuwe modelgegevens (' + G.error + '), je ziet die van ' + hm(G.at) + '.' : ''); }
  catch (e) { if (needs()) msg('Modelgegevens niet beschikbaar: ' + e.message); G = null; return; }
  if (FIELDS[field][1] && field !== 'radar') { times = G.time.filter(t => t >= Date.now() - 36e5); const k = nearestT(G, Date.now()); ti = Math.max(0, times.indexOf(G.time[k])); timeline(); }
  frame();
}

// Modellagen doorschijnend, zodat kust, wegen en plaatsen zichtbaar blijven
const FIELD_OP = { rain: .55, wind: .5, gust: .5, temp: .5, cloud: .85, thunder: .6, vis: .75 };
let knmiDown = 0; // tijdstip waarop KNMI weigerde (limiet); dan 15 minuten de reserve gebruiken
async function rainviewer(where) {
  const j = await (await fetch('https://api.rainviewer.com/public/weather-maps.json')).json();
  return { where, frames: j.radar.past.map(p => ({ ts: p.time * 1000, kind: 'meting', tiles: j.host + p.path + '/256/{z}/{x}/{y}/2/1_1.png' })), src: 'RainViewer' };
}
async function loadRadar() {
  const where = regionOf();
  msg('Radarbeelden laden…');
  try {
    if ((where === 'nl' || map.getZoom() >= 6) && Date.now() - knmiDown > 15 * 60e3) {
      try {
        const r = await radarTimes();
        if (!r.frames.length) throw new Error('geen beelden');
        radar = { where, frames: r.frames.map(f => ({ ...f, url: frameUrl(f, RADAR_BBOX, 900) })), bbox: RADAR_BBOX, src: 'KNMI' };
      } catch { knmiDown = Date.now(); radar = await rainviewer(where); radar.note = 'KNMI-radar even niet bereikbaar, reserve: RainViewer (zonder verwachting).'; }
    } else radar = await rainviewer(where);
  } catch (e) { msg('Radar niet bereikbaar: ' + e.message); return; }
  times = radar.frames.map(f => f.ts);
  ti = Math.max(0, radar.frames.findLastIndex(f => f.kind === 'meting'));
  timeline(); msg(radar.note || '');
  frame();
  if (!G) loadGrid(true);
  // alvast vooruit laden, netjes binnen 1 aanvraag per seconde
  // alvast vooruit laden en inkleuren (de wachtrij houdt 1 aanvraag per seconde aan); eerst rond 'nu'
  if (radar.src === 'KNMI') { const order = radar.frames.map((f, k) => [Math.abs(k - ti), f]).sort((a, b) => a[0] - b[0]); for (const [, f] of order) recolor(f.url).catch(() => {}); }
}

function timeline() {
  $('mT').max = Math.max(0, times.length - 1); $('mT').value = ti; $('mT').disabled = times.length < 2; $('mPlay').disabled = times.length < 2;
}
function label() {
  const t = times[ti]; if (t == null) return '';
  if (field === 'radar' && radar) { const f = radar.frames[ti]; return hm(t) + (f.kind === 'verwachting' ? ' verw.' : ''); }
  if (field === 'sat' || field === 'light') return hm(t);
  return when(t).replace(/^vandaag /, '');
}
function play() {
  if (times.length < 2) return; if (ti >= times.length - 1) ti = 0;
  $('mPlay').textContent = '❚❚'; $('mPlay').setAttribute('aria-label', 'Pauze');
  // Stap voor stap: de volgende stap begint pas als het beeld er staat, in een vast tempo
  const pace = field === 'radar' ? 400 : 700, run = timer = {};
  const step = async () => {
    if (timer !== run) return;
    ti++; if (ti >= times.length) { ti = times.length - 1; stop(); return; }
    $('mT').value = ti; const t0 = performance.now();
    await frame();
    if (timer === run) run.id = setTimeout(step, Math.max(60, pace - (performance.now() - t0)));
  };
  run.id = setTimeout(step, 0);
}
function stop() { if (timer) clearTimeout(timer.id); timer = null; if ($('mPlay')) { $('mPlay').textContent = '▶'; $('mPlay').setAttribute('aria-label', 'Afspelen'); } }

// ---------- lagen ----------
const before = () => weatherBefore(map);
function clearLayers() {
  for (const id of ['fA', 'fB', 'tiles', 'rv']) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }
  imgState = { cur: null };
}
// Laatste beeldtijd opvragen en vastzetten: anders komen tegels soms van verschillende beelden (naden)
async function eumTime(layer) {
  const [ns, name] = layer.split(':');
  try {
    const x = await (await fetch(`https://view.eumetsat.int/geoserver/${ns}/${name}/ows?service=WMS&version=1.3.0&request=GetCapabilities`)).text();
    return x.match(/<Dimension name="time" default="([^"]+)"/)?.[1] || null;
  } catch { return null; }
}
function addTiles(layer, op) {
  // Satelliet meet per ±2 km: niet verder ophalen dan zoom 7 en vloeiend vergroten (geen blokjes of naden)
  map.addSource('tiles', { type: 'raster', tiles: [EUM + layer], tileSize: 256, maxzoom: 7, attribution: 'EUMETSAT' });
  map.addLayer({ id: 'tiles', type: 'raster', source: 'tiles', paint: { 'raster-opacity': op, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, before());
}
// Twee beeldlagen die in elkaar overvloeien: zo verspringt de animatie niet.
let imgState = { cur: null };
function showImage(url, coords, op = .85) {
  const fade = { duration: timer ? 260 : 0, delay: 0 };
  if (!map.getSource('fA')) {
    for (const id of ['fA', 'fB']) {
      map.addSource(id, { type: 'image', url, coordinates: coords });
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': id === 'fA' ? op : 0, 'raster-opacity-transition': fade, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, before());
    }
    imgState.cur = 'fA'; return Promise.resolve();
  }
  // Pas wisselen als het nieuwe plaatje echt in de kaart staat; anders zie je op een trage telefoon niets veranderen
  const nxt = imgState.cur === 'fA' ? 'fB' : 'fA', st = imgState, my = ++imgSeq;
  return new Promise(ok => {
    let done = false;
    const swap = () => {
      if (done) return; done = true; map.off('data', onData); clearTimeout(to);
      if (my !== imgSeq || st !== imgState || !map.getLayer(nxt)) return ok(); // inmiddels een nieuwer beeld of een andere laag
      map.setPaintProperty(nxt, 'raster-opacity-transition', fade); map.setPaintProperty(st.cur, 'raster-opacity-transition', fade);
      map.setPaintProperty(nxt, 'raster-opacity', op); map.setPaintProperty(st.cur, 'raster-opacity', 0);
      st.cur = nxt; ok();
    };
    const onData = e => { if (e.sourceId === nxt && e.dataType === 'source') requestAnimationFrame(swap); };
    const to = setTimeout(swap, 2500);
    map.on('data', onData);
    map.getSource(nxt).updateImage({ url, coordinates: coords });
  });
}
let imgSeq = 0;
const corners = ([w, s, e, n]) => [[w, n], [e, n], [e, s], [w, s]];

// Modelveld als plaatje in Mercator (anders klopt de breedtegraad niet over Europa)
const work = document.createElement('canvas'), soft = document.createElement('canvas');
// Wolkendikte: lage bewolking telt vol, middelhoge voor 80%, hoge (dunne sluier) voor 35%. Vloeiend, geen klassen.
function cloudRGBA(g, t, lon, lat) {
  const has = g.v.cl, d = has ? Math.max(sampleS(g, 'cl', t, lon, lat), sampleS(g, 'cm', t, lon, lat) * .8, sampleS(g, 'ch', t, lon, lat) * .35) : sampleS(g, 'cloud', t, lon, lat) * .8;
  if (!(d > 8)) return [0, 0, 0, 0];
  const f = Math.min(1, (d - 8) / 92), a = Math.pow(f, .9) * 235;
  return isDark() ? [232, 238, 244, a] : [96, 110, 128, a * .8];
}
function fieldImage(key, t) {
  // Alleen het zichtbare stuk, op schermresolutie: zo blijft het scherp, ook ingezoomd.
  const g = G, gw = g.lons[0], gs = g.lats[0], ge = g.lons[g.nx - 1], gn = g.lats[g.ny - 1];
  const b = map.getBounds(), pad = 0.15;
  const bw = b.getWest(), be = b.getEast(), bs = b.getSouth(), bn = b.getNorth(), dx = (be - bw) * pad, dy = (bn - bs) * pad;
  const w = Math.max(gw, bw - dx), e = Math.min(ge, be + dx), s = Math.max(gs, bs - dy), n = Math.min(gn, bn + dy);
  if (!(e > w && n > s)) return null;
  const my = l => Math.log(Math.tan((90 + l) * Math.PI / 360)), y0 = my(s), y1 = my(n);
  const cw = map.getContainer().clientWidth * (1 + 2 * pad) * (e - w) / (be - bw + 2 * dx);
  const W = Math.round(Math.min(720, Math.max(200, cw * Math.min(1.5, devicePixelRatio || 1)))), H = Math.max(2, Math.round(W * (y1 - y0) / ((e - w) * Math.PI / 180)));
  work.width = W; work.height = H; const cx = work.getContext('2d'), im = cx.createImageData(W, H);
  const sc = SCALES[FIELDS[field][1]], cache = new Map();
  const col = c => { if (!cache.has(c)) cache.set(c, css2rgba(c)); return cache.get(c); };
  for (let py = 0; py < H; py++) {
    const lat = Math.atan(Math.sinh(y1 - (py + .5) / H * (y1 - y0))) * 180 / Math.PI;
    for (let px = 0; px < W; px++) {
      const lon = w + (px + .5) / W * (e - w);
      let c = null;
      if (field === 'rain') { const pr = sampleS(g, 'pr', t, lon, lat), sn = sampleS(g, 'snow', t, lon, lat); if (sn > 0.05 && sn * 7 >= pr * .5) c = classColor(SCALES.snow.stops, sn); else { const v = rainRGBA(pr); if (v[3]) im.data.set(v, (py * W + px) * 4); } }
      else if (field === 'thunder') { const cape = sampleS(g, 'cape', t, lon, lat), pr = sampleS(g, 'pr', t, lon, lat); const lvl = pr < 0.2 ? 0 : cape >= 2500 ? 5 : cape >= 1500 ? 4 : cape >= 800 ? 3 : cape >= 300 ? 2 : cape >= 100 ? 1 : 0; c = classColor(sc.stops, lvl); }
      else if (field === 'cloud') { const v = cloudRGBA(g, t, lon, lat); if (v[3]) im.data.set(v, (py * W + px) * 4); }
      else c = classColor(sc.stops, sampleS(g, { wind: 'ws', gust: 'wg', temp: 'temp', cloud: 'cloud', vis: 'vis' }[field], t, lon, lat));
      if (c) im.data.set(col(c), (py * W + px) * 4);
    }
  }
  if (field === 'thunder') { let any = false; for (let i = 3; i < im.data.length; i += 16) if (im.data[i]) { any = true; break; }
    $('mNone').hidden = any; $('mNone').textContent = 'Op dit tijdstip nergens in beeld kans op onweer.'; }
  // Klassegrenzen iets verzachten (geen trapjes), daarna pas naar een plaatje
  cx.putImageData(im, 0, 0);
  soft.width = W; soft.height = H; const sx = soft.getContext('2d');
  // ingezoomd is één rastervak groot op het scherm: verzachten over een deel van dat vak, anders zie je rechte randen
  const cellPx = W * (g.lons[1] - g.lons[0]) / (e - w);
  sx.filter = 'blur(' + Math.min(40, Math.max(1, W / 450, cellPx * 0.18)).toFixed(1) + 'px)'; sx.drawImage(work, 0, 0);
  return { url: soft.toDataURL(), coords: corners([w, s, e, n]) };
}

function frame() {
  if (!map) return Promise.resolve();
  let shown = Promise.resolve();
  $('mTl').textContent = label();
  const ts = times[ti] ?? Date.now();
  if (field === 'radar' && radar) {
    const f = radar.frames[ti];
    if (radar.src === 'KNMI') {
      const want = ti;
      shown = recolor(f.url).then(u => { if (field === 'radar' && ti === want) return showImage(u, corners(radar.bbox), 1); })
        .catch(() => { if (field === 'radar' && radar?.src === 'KNMI' && ti === want) { knmiDown = Date.now(); loadRadar(); } }); // KNMI weigert: over op de reserve
    }
    else {
      if (map.getLayer('rv')) { map.removeLayer('rv'); map.removeSource('rv'); }
      map.addSource('rv', { type: 'raster', tiles: [f.tiles], tileSize: 256, maxzoom: 7, attribution: 'RainViewer' });
      map.addLayer({ id: 'rv', type: 'raster', source: 'rv', paint: { 'raster-opacity': .85, 'raster-fade-duration': 0 } }, before());
    }
  } else if (G && FIELDS[field][1]) { const im = fieldFrame(nearestT(G, ts)); if (im) shown = showImage(im.url, im.coords, FIELD_OP[field] ?? .6); }
  overlays(ts);
  if (field === 'radar') { const c = $('mRainG')?.querySelector('.cur'); const cur = radar?.frames?.[ti]?.ts; if (c || cur) rainGraph(); }
  if (pick) info();
  return shown;
}
// Berekende kleurvlakken bewaren: terugspoelen en opnieuw afspelen hoeft dan niet opnieuw te rekenen
const frameCache = new Map();
function fieldFrame(t) {
  const b = map.getBounds(), k = [field, G.at, region, t, isDark(), ...[b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(2))].join('|');
  if (!frameCache.has(k)) { if (frameCache.size > 60) frameCache.delete(frameCache.keys().next().value); frameCache.set(k, fieldImage(FIELDS[field][1], t)); }
  return frameCache.get(k);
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
    const txt = { rain: v('pr') >= 0.1 ? nl1(v('pr')) + ' mm/u' : '', radar: r0(v('temp')) + '°', wind: DIR[dirI(v('wd'))] + ' ' + bft(v('ws')), gust: r0(v('wg')) + ' km/u', temp: r0(v('temp')) + '°',
      cloud: r0(v('cloud')) + '%' + (G.v.cl && v('cloud') >= 50 && v('cl') < 20 && v('cm') < 30 ? ' sluier' : ''), thunder: v('cape') >= 100 && v('pr') >= .2 ? 'kans' : '', vis: v('vis') < 10000 ? nl1(v('vis') / 1000) + ' km' : '10+ km', sat: r0(v('temp')) + '°', light: r0(v('temp')) + '°' }[field];
    // alleen tonen waar iets te melden is (geen 'droog' over de hele kaart)
    return txt ? { type: 'Feature', properties: { txt, prio }, geometry: { type: 'Point', coordinates: [lo, la] } } : null;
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
    ['Bewolking', r0(v('cloud')) + '%', G?.v.cl ? 'laag ' + r0(v('cl')) + '%, middel ' + r0(v('cm')) + '%, hoog ' + r0(v('ch')) + '%' : ''], ['Zicht', vis >= 10000 ? 'meer dan 10 km' : vis >= 1000 ? nl1(vis / 1000) + ' km' : r0(vis / 10) * 10 + ' m'], ['Onweer', pr >= .2 && cape >= 300 ? 'kans (CAPE ' + r0(cape) + ')' : cape >= 100 && pr >= .2 ? 'klein' : 'geen']];
  $('mInfo').innerHTML = '<b>' + nl1(pick[1]) + '° N, ' + nl1(pick[0]) + '° O · ' + esc(when(G.time[t])) + '</b><div class="kv">' + rows.map(([l, x, e]) => '<div><span>' + l + '</span><b>' + x + (e ? '<em>' + e + '</em>' : '') + '</b></div>').join('') + '</div><span class="tag">Uit het modelraster van Open-Meteo, afgerond op de dichtstbijzijnde rasterpunten.</span>';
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
