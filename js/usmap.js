// Tornadokaart VS: NEXRAD-radar (IEM) met animatie, SPC-risico, NWS-waarschuwingen, meldingen (24 uur) en tornadosporen (schadeonderzoek).
import { createMap, restyle as restyleMap, firstLabel, weatherBefore, isDark } from './wmap.js';
import { esc } from './nl.js';
import { Scrub } from './scrub.js';
import { I } from './icons.js';
import { hm } from './text.js';

const $ = id => document.getElementById(id);
const VIEWS = {
  us: ['Hele VS', [-96, 38.5], 3.1], alley: ['Tornado Alley', [-98, 37], 4.7], dixie: ['Dixie Alley', [-88.5, 33.4], 5],
  mid: ['Midwesten', [-89.5, 41.3], 4.8], gulf: ['Golfkust en Florida', [-86, 29.8], 4.9]
};
// IEM bewaart de NEXRAD-mozaïek per 5 minuten; we tonen de laatste 50 minuten in stappen van 10.
const FRAMES = [50, 40, 30, 20, 10, 0];
const tileUrl = m => 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913' + (m ? '-m' + String(m).padStart(2, '0') + 'm' : '') + '/{z}/{x}/{y}.png';
// Standaard NWS-kleuren voor reflectiviteit (dBZ)
const DBZ = [['#04e9e7', 5], ['#019ff4', 10], ['#0300f4', 15], ['#02fd02', 20], ['#01c501', 25], ['#008e00', 30], ['#fdf802', 35], ['#e5bc00', 40], ['#fd9500', 45], ['#fd0000', 50], ['#d40000', 55], ['#bc0000', 60], ['#f800fd', 65], ['#9854c6', 70]];
const WARN = { 'Tornado Warning': '#e0162b', 'Severe Thunderstorm Warning': '#f39c12', 'Tornado Watch': '#f5d90a', 'Particularly Dangerous Situation': '#c026d3' };
const LSR = [['TORNADO', 'Tornado', '#e0162b'], ['FUNNEL CLOUD', 'Trechterwolk', '#f39c12'], ['HAIL', 'Hagel', '#16a34a'], ['TSTM WND DMG', 'Windschade', '#2563eb']];
const CAT = { TSTM: 'gewone onweersbuien', MRGL: 'marginaal (1 van 5)', SLGT: 'licht (2 van 5)', ENH: 'verhoogd (3 van 5)', MDT: 'matig (4 van 5)', HIGH: 'hoog (5 van 5)' };
const EF = { 2: ['#f39c12', 2.5], 3: ['#e0162b', 3.5], 4: ['#9333ea', 4.5], 5: ['#111111', 5.5] };

let bar = null, map = null, D = null, view = localStorage.getItem('weer:usview') || 'alley', frame = FRAMES.length - 1, timer = 0;
const on = JSON.parse(localStorage.getItem('weer:usmapon') || '{"radar":true,"risk":"cat","warn":true,"lsr":true,"tracks":true}');
const save = () => localStorage.setItem('weer:usmapon', JSON.stringify(on));

export async function init(data) {
  D = data;
  const card = $('usmapCard'); if (!card || map) { if (map) update(data); return; }
  card.hidden = false; card.classList.add('mapcard');
  card.innerHTML = `
   <div class="maphead"><h2>Kaart</h2></div>
   <div class="row pad" id="uView" style="margin-top:8px"></div>
   <div class="mapbox ovl"><div id="usmap" class="mapgl"></div><button class="fsbtn r" id="uFull" aria-label="Kaart op volledig scherm">${I('corners-out')}</button><div class="mbar" id="uScrub"></div></div>
   <div class="pad">
    <div id="uLeg"></div>
    <div class="row" id="uRisk" style="margin-top:8px"></div>
    <div class="row" id="uTog" style="margin-top:8px"></div>
    <div id="uInfo"></div>
    <p class="tag" style="margin-top:8px">Tik op de kaart voor wat daar geldt. Radar: NEXRAD-mozaïek via Iowa State (IEM). Risico: SPC. Waarschuwingen: NWS. Sporen: NWS-schadeonderzoek (DAT), dit jaar.</p>
   </div>`;
  // Tijd als minuten ten opzichte van nu: het mozaïek van IEM kent alleen '10 minuten geleden', '20 minuten geleden'
  bar = new Scrub($('uScrub'), 'u', { onSeek: t => { stop(); showFrame(FRAMES.reduce((m, v, k) => Math.abs(-v - t) < Math.abs(-FRAMES[m] - t) ? k : m, 0)); }, onPlay: () => timer ? stop() : play() });
  bar.range({ t0: -FRAMES[0], t1: 0, step: 10, ticks: FRAMES.map(m => [-m, m ? '−' + m : 'nu', m ? '' : 'n']) }); bar.buffer(1);
  new ResizeObserver(() => card.querySelector('.mapbox').style.setProperty('--ovh', $('uScrub').offsetHeight + 16 + 'px')).observe($('uScrub'));
  chips();
  try { map = await createMap('usmap', { center: VIEWS[view][1], zoom: VIEWS[view][2], quiet: true }); }
  catch (e) { $('usmap').innerHTML = '<p class="status bad" style="padding:16px">De kaart kon niet laden: ' + esc(e.message) + '</p>'; return; }
  addAll();
  map.on('click', e => info(e.lngLat, e.point));
  $('uFull').onclick = () => { card.classList.toggle('full'); document.body.classList.toggle('noscroll', card.classList.contains('full')); $('uFull').innerHTML = I(card.classList.contains('full') ? 'x' : 'corners-out'); setTimeout(() => map.resize(), 50); };
  legend(); showFrame(frame);
}

export function update(data) { D = data; if (map?.isStyleLoaded()) data2map(); }
export async function restyle() { if (map) await restyleMap(map, addAll); }

function chips() {
  const row = (id, items, act, fn) => { $(id).innerHTML = items.map(([l, v]) => `<button class="chip${act(v) ? ' on' : ''}" data-v="${v}" aria-pressed="${act(v)}">${l}</button>`).join('');
    $(id).onclick = e => { const b = e.target.closest('button'); if (b) { fn(b.dataset.v); chips(); } }; };
  row('uView', Object.entries(VIEWS).map(([k, v]) => [v[0], k]), v => v === view, v => { view = v; localStorage.setItem('weer:usview', v); map?.flyTo({ center: VIEWS[v][1], zoom: VIEWS[v][2], duration: 900 }); });
  row('uRisk', [['Risico: categorie', 'cat'], ['Tornadokans', 'torn'], ['Geen risico', 'none']], v => v === on.risk, v => { on.risk = v; save(); vis(); legend(); });
  row('uTog', [['Radar', 'radar'], ['Waarschuwingen', 'warn'], ['Meldingen 24 uur', 'lsr'], ['Tornadosporen', 'tracks']], v => on[v], v => { on[v] = !on[v]; save(); vis(); legend(); });
}

// ---------- lagen ----------
function addAll() {
  const before = weatherBefore(map), labels = firstLabel(map);
  FRAMES.forEach((m, i) => {
    map.addSource('nx' + i, { type: 'raster', tiles: [tileUrl(m)], tileSize: 256, maxzoom: 8, attribution: 'Radar: NWS NEXRAD via Iowa State (IEM)' });
    map.addLayer({ id: 'nx' + i, type: 'raster', source: 'nx' + i, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 250 }, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, before);
  });
  const empty = { type: 'FeatureCollection', features: [] };
  for (const s of ['cat', 'torn', 'sig', 'warn', 'lsr', 'tracks']) map.addSource(s, { type: 'geojson', data: empty });
  // Risico onder de radar, zodat buien zichtbaar blijven
  map.addLayer({ id: 'cat', type: 'fill', source: 'cat', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': .38 } }, 'nx0');
  map.addLayer({ id: 'catl', type: 'line', source: 'cat', paint: { 'line-color': ['get', 'stroke'], 'line-width': 1.2 } }, 'nx0');
  map.addLayer({ id: 'torn', type: 'fill', source: 'torn', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': .42 } }, 'nx0');
  map.addLayer({ id: 'tornl', type: 'line', source: 'torn', paint: { 'line-color': ['get', 'stroke'], 'line-width': 1.4 } }, 'nx0');
  map.addLayer({ id: 'sig', type: 'line', source: 'sig', paint: { 'line-color': isDark() ? '#fff' : '#000', 'line-width': 2, 'line-dasharray': [2, 2] } }, labels);
  map.addLayer({ id: 'tracks', type: 'line', source: 'tracks', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': ['get', 'w'] } }, labels);
  map.addLayer({ id: 'warnf', type: 'fill', source: 'warn', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['case', ['get', 'emerg'], .45, .16] } }, labels);
  map.addLayer({ id: 'warn', type: 'line', source: 'warn', paint: { 'line-color': ['get', 'c'], 'line-width': ['case', ['get', 'emerg'], 4, 2.4] } }, labels);
  map.addLayer({ id: 'lsr', type: 'circle', source: 'lsr', paint: { 'circle-color': ['get', 'c'], 'circle-radius': ['case', ['==', ['get', 'k'], 'TORNADO'], 6, 4], 'circle-stroke-color': isDark() ? '#031a1a' : '#fff', 'circle-stroke-width': 1.5 } });
  data2map(); vis(); showFrame(frame, true);
}

function data2map() {
  const fc = f => ({ type: 'FeatureCollection', features: f || [] });
  // Verlopen SPC-vlakken niet tonen (het bestand voor zware tornado's blijft soms staan)
  const ok = k => (D?.[k]?.data?.features || []).filter(f => !f.properties?.EXPIRE_ISO || new Date(f.properties.EXPIRE_ISO) > Date.now());
  map.getSource('cat')?.setData(fc(ok('cat')));
  map.getSource('torn')?.setData(fc(ok('torn')));
  map.getSource('sig')?.setData(fc((ok('sig') || []).filter(f => f.properties?.LABEL === 'SIGN')));
  map.getSource('warn')?.setData(fc((ok('alerts') || []).filter(f => f.geometry).map(f => ({ type: 'Feature', geometry: f.geometry, properties: {
    c: WARN[f.properties.event] || '#888', ev: f.properties.event, emerg: /CATASTROPHIC/i.test(f.properties.parameters?.tornadoDamageThreat?.[0] || ''),
    det: f.properties.parameters?.tornadoDetection?.[0] || '', area: f.properties.areaDesc || '', exp: f.properties.expires || '' } }))));
  map.getSource('lsr')?.setData(fc((ok('lsr') || []).map(f => { const t = LSR.find(x => x[0] === f.properties.typetext); return t && { type: 'Feature', geometry: f.geometry,
    properties: { k: t[0], n: t[1], c: t[2], city: f.properties.city, st: f.properties.st, valid: f.properties.valid, mag: f.properties.magnitude, remark: f.properties.remark || '' } }; }).filter(Boolean)));
  map.getSource('tracks')?.setData(fc((D?.dat?.data?.features || []).map(f => f.attributes).filter(a => a.startlat && a.endlat).map(a => ({ type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[a.startlon, a.startlat], [a.endlon, a.endlat]] },
    properties: { c: (EF[a.efnum] || EF[2])[0], w: (EF[a.efnum] || EF[2])[1], ef: a.efscale, date: a.stormdate, len: a.length, wid: a.width, wind: a.maxwind } }))));
}

function vis() {
  if (!map?.getLayer('cat')) return;
  const set = (ids, v) => ids.forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none'));
  set(['cat', 'catl'], on.risk === 'cat'); set(['torn', 'tornl', 'sig'], on.risk === 'torn');
  set(['warn', 'warnf'], on.warn); set(['lsr'], on.lsr); set(['tracks'], on.tracks);
  showFrame(frame, true);
}

// ---------- radar-animatie ----------
function showFrame(i, instant) {
  frame = i;
  const m = FRAMES[i], u = Date.now() - m * 6e4; bar?.at(-m, hm(Math.floor(u / 3e5) * 3e5), '<em class="ms">Gemeten</em>' + (m ? m + ' min geleden' : 'laatste beeld') + ' · onze tijd', m ? m + ' minuten geleden' : 'nu');
  if (!map?.getLayer('nx0')) return;
  FRAMES.forEach((_, k) => map.setPaintProperty('nx' + k, 'raster-opacity', on.radar && k === i ? .72 : 0));
}
function play() { // loopt rond, met even rust op het laatste beeld
  bar.playing(true); const run = timer = {}; let i = frame >= FRAMES.length - 1 ? 0 : frame;
  const step = () => { if (timer !== run) return; showFrame(i); const last = i === FRAMES.length - 1; i = last ? 0 : i + 1; run.id = setTimeout(step, last ? 1500 : 480); };
  step();
}
function stop() { if (!timer) return; clearTimeout(timer.id); timer = null; bar?.playing(false); }

// ---------- legenda ----------
function legend() {
  let h = '';
  if (on.radar) h += '<div class="lgu">Radar, neerslagintensiteit in dBZ</div><div class="lg">' + DBZ.map(([c]) => `<i style="background:${c}"></i>`).join('') + '</div><div class="ax abs"><span style="left:0">licht</span><span style="left:' + (6 / 14 * 100).toFixed(1) + '%">35</span><span style="left:' + (9 / 14 * 100).toFixed(1) + '%">50</span><span style="left:' + (12 / 14 * 100).toFixed(1) + '%">65 (hagel)</span></div>';
  const grp = (t, items) => '<div class="keys"><b>' + t + '</b>' + items.map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join('') + '</div>';
  if (on.warn) h += grp('Waarschuwing', [[WARN['Tornado Warning'], 'tornado'], [WARN['Severe Thunderstorm Warning'], 'zware bui'], [WARN['Tornado Watch'], 'watch'], [WARN['Particularly Dangerous Situation'], 'extra gevaarlijk']]);
  if (on.lsr) h += grp('Melding 24 uur', LSR.map(([, n, c]) => [c, n.toLowerCase()]));
  if (on.tracks) h += grp('Spoor dit jaar', [[EF[2][0], 'EF2'], [EF[3][0], 'EF3'], [EF[4][0], 'EF4'], [EF[5][0], 'EF5']]);
  if (on.risk === 'torn') h += grp('Gestreept', [[isDark() ? '#fff' : '#000', 'kans op zware tornado (EF2+)']]);
  $('uLeg').innerHTML = h;
}

// ---------- tikken ----------
function info(ll, pt) {
  const box = [[pt.x - 6, pt.y - 6], [pt.x + 6, pt.y + 6]];
  const lines = [];
  const at = id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none' ? map.queryRenderedFeatures(id === 'lsr' || id === 'tracks' ? box : pt, { layers: [id] }) : [];
  for (const f of at('warnf')) { const p = f.properties; lines.push(`<b style="color:${p.c}">${esc({ 'Tornado Warning': 'Tornadowaarschuwing', 'Severe Thunderstorm Warning': 'Waarschuwing zware onweersbui', 'Tornado Watch': 'Tornado-watch' }[p.ev] || p.ev)}</b>${p.emerg === true || p.emerg === 'true' ? ' (noodsituatie)' : ''}${p.det ? ', ' + esc(p.det.toLowerCase() === 'observed' ? 'tornado waargenomen' : 'radar wijst op tornado') : ''}${p.exp ? ', tot ' + new Date(p.exp).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) + ' NL-tijd' : ''}`); }
  for (const f of at('cat')) lines.push('SPC-risico: ' + esc(CAT[f.properties.LABEL] || f.properties.LABEL));
  for (const f of at('torn')) lines.push('Tornadokans binnen 40 km: ' + Math.round(+f.properties.LABEL * 100 || 0) + '%');
  for (const f of at('lsr').slice(0, 3)) { const p = f.properties; lines.push(`<b>${esc(p.n)}</b> bij ${esc(p.city)}, ${esc(p.st)} (${new Date(p.valid).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} NL-tijd)${p.mag ? ', ' + esc(String(p.mag)) : ''}`); }
  for (const f of at('tracks').slice(0, 2)) { const p = f.properties; lines.push(`<b>${esc(p.ef)}</b> op ${new Date(+p.date).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}: ${Math.round(p.len * 1.609)} km lang, ${Math.round(p.wid * 0.914)} m breed${p.wind ? ', wind tot ' + Math.round(p.wind * 1.609) + ' km/u' : ''}`); }
  $('uInfo').innerHTML = '<p style="margin:8px 0 0">' + (lines.length ? lines.join('<br>') : 'Hier geldt nu geen risico, waarschuwing of melding.') + '</p>';
}
