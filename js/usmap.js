// Tornadokaart VS: vloeiend bewegende NEXRAD-radar (NOAA), SPC-risico, NWS-waarschuwingen, meldingen (24 uur) en tornadosporen (schadeonderzoek).
import { createMap, restyle as restyleMap, firstLabel, weatherBefore, isDark } from './wmap.js';
import { esc } from './nl.js';
import { Scrub } from './scrub.js';
import { Reel, RadarLayer } from './radar.js';
import { usFrames, usReserve, areaFor, levRGBA, lev2z, dbzRGBA } from './nexrad.js';
import { I } from './icons.js';
import { hm } from './text.js';

const $ = id => document.getElementById(id);
const VIEWS = {
  us: ['Hele VS', [-96, 38.5], 3.1], alley: ['Tornado Alley', [-98, 37], 4.7], dixie: ['Dixie Alley', [-88.5, 33.4], 5],
  mid: ['Midwesten', [-89.5, 41.3], 4.8], gulf: ['Golfkust en Florida', [-86, 29.8], 4.9]
};
const RAD = ' Radar: NEXRAD-mozaïek van NOAA/NWS (MRMS), elke 5 tot 10 minuten een echt beeld; daartussen schuift de app de buien vloeiend door.';
const SRC = { tor: 'Tik op de kaart voor wat daar geldt.' + RAD + ' Risico: SPC. Waarschuwingen: NWS. Sporen: NWS-schadeonderzoek (DAT), dit jaar.', hur: 'Tik op de kaart voor uitleg. Het grijze vlak is waar het midden van de storm waarschijnlijk langskomt; ook daarbuiten kan het gevaarlijk zijn. Koers en kansen: NHC. De radar dekt alleen het vasteland van de VS en de kust.',
  win: 'Tik op de kaart voor wat daar geldt. Hinder: winterindex van WPC. Waarschuwingen: NWS.' + RAD, oth: 'Tik op de kaart voor wat daar geldt. Regenrisico: WPC. Waarschuwingen: NWS.' + RAD };
const WARN = { 'Tornado Warning': '#e0162b', 'Severe Thunderstorm Warning': '#f39c12', 'Tornado Watch': '#f5d90a', 'Particularly Dangerous Situation': '#c026d3' };
const LSR = [['TORNADO', 'Tornado', '#e0162b'], ['FUNNEL CLOUD', 'Trechterwolk', '#f39c12'], ['HAIL', 'Hagel', '#16a34a'], ['TSTM WND DMG', 'Windschade', '#2563eb']];
const CAT = { TSTM: 'gewone onweersbuien', MRGL: 'marginaal (1 van 5)', SLGT: 'licht (2 van 5)', ENH: 'verhoogd (3 van 5)', MDT: 'matig (4 van 5)', HIGH: 'hoog (5 van 5)' };
const EF = { 2: ['#f39c12', 2.5], 3: ['#e0162b', 3.5], 4: ['#9333ea', 4.5], 5: ['#111111', 5.5] };

// Uitsneden per soort storm
const USALL = ['Hele VS', [-96.5, 34], 2.15];
const VIEW2 = {
  hur: { atl: ['Atlantisch', [-68, 27], 2.5], gulf: VIEWS.gulf, east: ['Oostkust', [-76, 34.5], 4.2], pac: ['Grote Oceaan', [-112, 19], 3] },
  win: { us: USALL, ne: ['Noordoosten', [-74.5, 42.3], 4.9], mid: VIEWS.mid, roc: ['Rocky Mountains', [-109, 41], 4.5], west: ['Westkust', [-120, 41], 4.5] },
  oth: { us: USALL, west: ['Westkust', [-120, 39], 4.5], mid: VIEWS.mid, east: ['Oostkust', [-77, 37.5], 4.5], gulf: VIEWS.gulf }
};
let G = null, seen = {}; // G: wat storms.js op de kaart wil; null = tornado's
const views = () => G ? VIEW2[G.mode] : VIEWS;

let bar = null, map = null, D = null, view = localStorage.getItem('weer:usview') || 'alley', timer = null;
let layer = null, radar = null, pos = 0, fade = 1, seq = 0, inView = false, autoDone = false, noaaDown = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const on = JSON.parse(localStorage.getItem('weer:usmapon') || '{"radar":true,"risk":"cat","warn":true,"lsr":true,"tracks":true}');
const save = () => localStorage.setItem('weer:usmapon', JSON.stringify(on));

export async function init(data) {
  D = data;
  const card = $('usmapCard'); if (!card || map) { if (map) update(data); return; }
  card.hidden = false; card.classList.add('mapcard');
  card.innerHTML = `
   <div class="maphead"><h2>Kaart</h2></div>
   <div class="row pad" id="uView" style="margin-top:8px"></div>
   <div class="mapbox ovl"><div id="usmap" class="mapgl"></div><button class="fsbtn r" id="uFull" aria-label="Kaart op volledig scherm">${I('corners-out')}</button><div class="mapmsg" id="uMsg" role="status" hidden></div>
    <div class="rleg" id="uRleg" role="img" aria-label="Kleuren: blauw is lichte neerslag, geel stevig, rood zwaar, paars en wit kans op hagel" hidden><i></i><span>hagel</span><span>zwaar</span><span>licht</span></div>
    <button class="nowbtn" id="uNow" hidden>${I('clock')} Nu</button><div class="mbar" id="uScrub"></div></div>
   <div class="pad">
    <div id="uLeg"></div>
    <div class="row" id="uRisk" style="margin-top:8px"></div>
    <div class="row" id="uTog" style="margin-top:8px"></div>
    <div id="uInfo"></div>
    <p class="tag" style="margin-top:8px" id="uSrc">${SRC.tor}</p>
   </div>`;
  bar = new Scrub($('uScrub'), 'u', { onSeek: ts => { autoDone = true; stop(); seek(ts); }, onPlay: () => { autoDone = true; timer ? stop() : play(); } });
  $('uNow').onclick = () => { stop(); toNow(); };
  new ResizeObserver(() => card.querySelector('.mapbox').style.setProperty('--ovh', $('uScrub').offsetHeight + 16 + 'px')).observe($('uScrub'));
  chips();
  const v0 = views()[G ? seen[G.mode] || Object.keys(views())[0] : view];
  try { map = await createMap('usmap', { center: v0[1], zoom: v0[2], quiet: true }); }
  catch (e) { $('usmap').innerHTML = '<p class="status bad" style="padding:16px">De kaart kon niet laden: ' + esc(e.message) + '</p>'; return; }
  if (G) { place(); chips(); }
  addAll();
  map.on('click', e => info(e.lngLat, e.point));
  $('uFull').onclick = () => { card.classList.toggle('full'); document.body.classList.toggle('noscroll', card.classList.contains('full')); $('uFull').innerHTML = I(card.classList.contains('full') ? 'x' : 'corners-out'); setTimeout(() => map.resize(), 50); };
  map.on('moveend', () => { if (on.radar && radar && areaFor(bounds(), radar.box0) !== radar.box0) loadRadar(); });
  new IntersectionObserver(es => { inView = es[0].isIntersecting; if (inView) { autoplay(); freshen(); } }, { threshold: .35 }).observe(card.querySelector('.mapbox'));
  setInterval(freshen, 30e3); document.addEventListener('visibilitychange', () => { if (!document.hidden) freshen(); });
  legend(); loadRadar();
}

// Andere soort storm of nieuwe gegevens. Bij wisselen springt de kaart naar een passende uitsnede.
export function setMode(spec) {
  const was = G?.mode, now = spec?.mode; G = spec; if (!$('uView')) return;
  $('uInfo').innerHTML = ''; $('uSrc').textContent = SRC[now || 'tor'];
  if (was !== now) place();
  chips(); if (map?.getSource('garea')) { data2map(); vis(); legend(); }
}
function place() { // uitsnede die bij deze soort storm hoort; bij een orkaan: de storm zelf
  const k = G ? seen[G.mode] ||= Object.keys(VIEW2[G.mode])[0] : view, v = views()[k];
  if (!map) return; // nog aan het laden: init() roept dit straks aan
  map.jumpTo({ center: G?.go || v[1], zoom: G?.go ? 4 : v[2] }); if (G?.go) seen[G.mode] = '';
}
export function focus(b) { // vak in beeld brengen
  if (!map || b[0] > b[2]) return; $('usmapCard').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' });
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 40, left: 30, right: 60, bottom: $('uScrub').offsetHeight + 40 }, maxZoom: 6.5, duration: calm.matches ? 0 : 900 }); if (G) { seen[G.mode] = ''; chips(); }
}
export function update(data) { D = data; if (map?.isStyleLoaded()) data2map(); }
export async function restyle() { if (map) await restyleMap(map, addAll); }

function chips() {
  const row = (id, items, act, fn) => { $(id).innerHTML = items.map(([l, v]) => `<button class="chip${act(v) ? ' on' : ''}" data-v="${v}" aria-pressed="${act(v)}">${l}</button>`).join('');
    $(id).onclick = e => { const b = e.target.closest('button'); if (b) { fn(b.dataset.v); chips(); } }; };
  const V = views(), cur = G ? seen[G.mode] : view;
  row('uView', Object.entries(V).map(([k, v]) => [v[0], k]), v => v === cur, v => { if (G) seen[G.mode] = v; else { view = v; localStorage.setItem('weer:usview', v); } map?.flyTo({ center: V[v][1], zoom: V[v][2], duration: 900 }); });
  $('uRisk').hidden = !!G;
  if (G) return row('uTog', [['Radar', 'radar'], ['Waarschuwingen', 'warn'], [{ hur: 'Koers en kansen', win: 'Hinder', oth: 'Regenrisico' }[G.mode], 'area']], v => on[v] !== false, v => { on[v] = on[v] === false; save(); vis(); legend(); });
  row('uRisk', [['Risico: categorie', 'cat'], ['Tornadokans', 'torn'], ['Geen risico', 'none']], v => v === on.risk, v => { on.risk = v; save(); vis(); legend(); });
  row('uTog', [['Radar', 'radar'], ['Waarschuwingen', 'warn'], ['Meldingen 24 uur', 'lsr'], ['Tornadosporen', 'tracks']], v => on[v], v => { on[v] = !on[v]; save(); vis(); legend(); });
}

// ---------- lagen ----------
function addAll() {
  const before = weatherBefore(map), labels = firstLabel(map);
  layer = new RadarLayer('usradar', levRGBA); map.addLayer(layer, before); if (radar) layer.set(radar);
  const empty = { type: 'FeatureCollection', features: [] };
  for (const s of ['cat', 'torn', 'sig', 'warn', 'lsr', 'tracks']) map.addSource(s, { type: 'geojson', data: empty });
  // Risico onder de radar, zodat buien zichtbaar blijven
  map.addLayer({ id: 'cat', type: 'fill', source: 'cat', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': .38 } }, 'usradar');
  map.addLayer({ id: 'catl', type: 'line', source: 'cat', paint: { 'line-color': ['get', 'stroke'], 'line-width': 1.2 } }, 'usradar');
  map.addLayer({ id: 'torn', type: 'fill', source: 'torn', paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': .42 } }, 'usradar');
  map.addLayer({ id: 'tornl', type: 'line', source: 'torn', paint: { 'line-color': ['get', 'stroke'], 'line-width': 1.4 } }, 'usradar');
  map.addLayer({ id: 'sig', type: 'line', source: 'sig', paint: { 'line-color': isDark() ? '#fff' : '#000', 'line-width': 2, 'line-dasharray': [2, 2] } }, labels);
  map.addLayer({ id: 'tracks', type: 'line', source: 'tracks', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': ['get', 'w'] } }, labels);
  map.addLayer({ id: 'warnf', type: 'fill', source: 'warn', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['case', ['get', 'emerg'], .45, .16] } }, labels);
  map.addLayer({ id: 'warn', type: 'line', source: 'warn', paint: { 'line-color': ['get', 'c'], 'line-width': ['case', ['get', 'emerg'], 4, 2.4] } }, labels);
  map.addLayer({ id: 'lsr', type: 'circle', source: 'lsr', paint: { 'circle-color': ['get', 'c'], 'circle-radius': ['case', ['==', ['get', 'k'], 'TORNADO'], 6, 4], 'circle-stroke-color': isDark() ? '#031a1a' : '#fff', 'circle-stroke-width': 1.5 } });
  // Orkanen, winterweer en ander zwaar weer: algemene lagen, storms.js bepaalt de inhoud
  for (const s of ['garea', 'gwarn', 'gline', 'gpts']) map.addSource(s, { type: 'geojson', data: empty });
  const col = ['get', 'c'];
  map.addLayer({ id: 'garea', type: 'fill', source: 'garea', paint: { 'fill-color': col, 'fill-opacity': .38 } }, 'usradar');
  map.addLayer({ id: 'gareal', type: 'line', source: 'garea', paint: { 'line-color': col, 'line-width': 1.2 } }, 'usradar');
  map.addLayer({ id: 'gwarnf', type: 'fill', source: 'gwarn', paint: { 'fill-color': col, 'fill-opacity': .3, 'fill-antialias': false } }, 'usradar');
  map.addLayer({ id: 'gwarn', type: 'line', source: 'gwarn', paint: { 'line-color': col, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, .4, 7, 1.4], 'line-opacity': .7 } }, labels);
  map.addLayer({ id: 'gline', type: 'line', source: 'gline', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': col, 'line-width': ['get', 'w'] } }, labels);
  map.addLayer({ id: 'gpts', type: 'circle', source: 'gpts', paint: { 'circle-color': col, 'circle-radius': ['case', ['get', 'now'], 10, 6], 'circle-stroke-color': isDark() ? '#031a1a' : '#fff', 'circle-stroke-width': 2 } });
  const font = map.getStyle().layers.find(l => l.type === 'symbol' && Array.isArray(l.layout?.['text-font']))?.layout['text-font'];
  map.addLayer({ id: 'gname', type: 'symbol', source: 'gpts', filter: ['!=', ['get', 'n'], ''], layout: { 'text-field': ['get', 'n'], 'text-size': 15, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-allow-overlap': true, ...(font ? { 'text-font': font } : {}) }, paint: { 'text-color': isDark() ? '#fff' : '#0a2b2b', 'text-halo-color': isDark() ? '#031a1a' : '#fff', 'text-halo-width': 2 } });
  data2map(); vis();
}

function data2map() {
  const fc = f => ({ type: 'FeatureCollection', features: f || [] });
  for (const [s, k] of [['garea', 'area'], ['gwarn', 'warn'], ['gline', 'line'], ['gpts', 'pts']]) map.getSource(s)?.setData(G?.[k] || fc());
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
  set(['cat', 'catl'], !G && on.risk === 'cat'); set(['torn', 'tornl', 'sig'], !G && on.risk === 'torn');
  set(['warn', 'warnf'], !G && on.warn); set(['lsr'], !G && on.lsr); set(['tracks'], !G && on.tracks);
  set(['garea', 'gareal', 'gline', 'gpts', 'gname'], G && on.area !== false); set(['gwarn', 'gwarnf'], G && on.warn);
  if (!on.radar) stop();
  set(['usradar'], on.radar); $('uScrub').hidden = $('uRleg').hidden = !on.radar; if (!on.radar) { $('uNow').hidden = true; msg(''); }
  if (on.radar && map.getLayer('usradar')) { if (radar) { seek(pos); freshen(); } else if (seq) loadRadar(); }
}

// ---------- radar ----------
const bounds = () => map.getBounds().toArray().flat();
const msg = t => { const e = $('uMsg'); e.textContent = t; e.hidden = !t; };
async function loadRadar(quiet) {
  const my = ++seq, old = radar, box = areaFor(bounds(), quiet ? old?.box0 : null), stale = () => my !== seq || !on.radar;
  if (!quiet && !old) msg('Radarbeelden laden…');
  let r = null;
  if (Date.now() - noaaDown > 10 * 6e4) try { r = await usFrames(box); } catch { noaaDown = Date.now(); }
  if (!r) try { r = await usReserve(); } catch (e) { if (!stale() && !old) msg('Radar niet bereikbaar.'); return; }
  if (stale()) return;
  if (quiet && old?.now === r.now && old.src === r.src) { old.at = Date.now(); return; } // nog geen nieuw beeld
  const reel = new Reel(r.frames, r.bbox, r.now, null, { kmh: 220, fine: 450 }); reel.src = r.src; reel.box0 = box; reel.at = Date.now();
  let shown = false;
  // Eerste keer: tonen zodra het beeld van nu er is. Bij verversen of verschuiven: pas wisselen als de film weer speelbaar is.
  reel.onLoad = () => {
    if (stale()) { reel.dead = true; return; }
    if (!shown && (!old || reel.ready)) { shown = true; if (old) old.dead = true; show(reel, !!old); }
    if (shown) { bar.buffer(reel.done); autoplay(); }
  };
  reel.onVel = () => layer?.map?.triggerRepaint();
  reel.load(4).catch(() => { if (reel.dead || stale()) return; if (reel.src === 'NOAA') { noaaDown = Date.now(); loadRadar(quiet); } else if (!old) msg('Radar niet bereikbaar.'); });
}
function show(reel, keep) {
  const atNow = !keep || nearNow(pos); radar = reel; layer?.set(reel);
  msg(reel.src === 'NOAA' ? '' : 'NOAA-radar even niet bereikbaar, reserve: RainViewer.');
  const ticks = [], span = reel.t1 - reel.t0;
  for (let t = Math.ceil(reel.t0 / 18e5) * 18e5; t <= reel.t1; t += 18e5) if (reel.now - t > span * .11) ticks.push([t, hm(t)]);
  bar.range({ t0: reel.t0, t1: reel.t1, now: null, ticks: [...ticks, [reel.now, 'nu', 'n']] }); bar.buffer(reel.done);
  seek(atNow && !timer ? reel.now : Math.max(reel.t0, Math.min(reel.t1, pos)));
}
const nearNow = ts => radar && Math.abs(ts - radar.now) < 2.5 * 6e4;
function seek(ts) {
  if (!radar) return;
  pos = ts; layer?.at(ts, fade);
  const now = nearNow(ts), t = now ? radar.now : Math.round(ts / 3e5) * 3e5, m = Math.round((radar.now - t) / 3e5) * 5;
  const ago = m < 60 ? m + ' min' : Math.floor(m / 60) + ' uur' + (m % 60 ? ' ' + m % 60 : '');
  bar.at(ts, hm(t), '<em class="ms">Gemeten</em>' + (now ? 'laatste beeld' : ago + ' geleden') + ' · onze tijd', hm(t) + ' onze tijd, gemeten, ' + (now ? 'laatste beeld' : ago + ' geleden'));
  $('uNow').hidden = !!timer || now;
}
const toNow = () => { if (radar) seek(radar.now); };
function freshen() { if (map && inView && !document.hidden && on.radar && radar && Date.now() - radar.at > 5.2 * 6e4) { radar.at = Date.now(); loadRadar(true); } }
function autoplay() { if (autoDone || timer || !inView || calm.matches || !on.radar || !radar?.ready || document.hidden) return; autoDone = true; play(2); }
// Zelfde film als bij Nederland: 18 minuten per seconde, even stilstaan op het laatste beeld en zacht terug naar het begin
const SPEED = 18 * 6e4 / 1000, HOLD = 1300, FADE = 260;
function play(rounds = Infinity) {
  if (!radar) return;
  const run = timer = {}; bar.playing(true); $('uNow').hidden = true;
  let p = pos >= radar.t1 - 6e4 || rounds < Infinity ? radar.t0 : pos, last = 0, hold = 0, waiting = false;
  const tick = now => {
    if (timer !== run) return; run.raf = requestAnimationFrame(tick);
    if (!inView || document.hidden) { last = 0; return; }
    const dt = last ? Math.min(80, now - last) : 0; last = now;
    if (!radar.ready) { if (!waiting) { waiting = true; seek(pos); } return; } // nog aan het laden: de ring om de knop loopt vol
    if (p >= radar.t1) {
      hold += dt; fade = Math.max(0, Math.min(1, 1 - (hold - HOLD) / FADE)); layer.at(radar.t1, fade);
      if (hold >= HOLD + FADE) { if (--rounds <= 0) { stop(); toNow(); return; } p = radar.t0; hold = 0; run.in = 0; }
      return;
    }
    p = Math.max(radar.t0, Math.min(radar.t1, p + dt * SPEED));
    if (run.in != null) { run.in += dt; fade = Math.min(1, run.in / FADE); if (fade === 1) run.in = null; }
    seek(p);
  };
  run.raf = requestAnimationFrame(tick);
}
function stop() { if (!timer) return; cancelAnimationFrame(timer.raf); timer = null; fade = 1; bar?.playing(false); seek(pos); }

// ---------- legenda ----------
function legend() {
  let h = '';
  if (on.radar) { const at = z => ((z - 10) / 60 * 100).toFixed(1) + '%', g = []; for (let z = 10; z <= 70; z += 5) g.push('rgb(' + dbzRGBA(z).slice(0, 3).map(Math.round).join(',') + ') ' + at(z));
    h += '<div class="lgu">Radar, sterkte van de echo in dBZ</div><div class="lg"><i style="background:linear-gradient(90deg,' + g.join(',') + ')"></i></div><div class="ax abs"><span style="left:0">licht</span>' + [[35, '35'], [50, '50'], [60, '60+ (hagel)']].map(([z, t]) => '<span style="left:' + at(z) + ';transform:translateX(-50%)">' + t + '</span>').join('') + '</div>'; }
  const grp = (t, items) => '<div class="keys"><b>' + t + '</b>' + items.map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join('') + '</div>';
  if (G) { if (G.al && on.area !== false) h += grp(...G.al); if (on.warn && G.wl.length) h += grp('Waarschuwing', G.wl); $('uLeg').innerHTML = h; return; }
  if (on.warn) h += grp('Waarschuwing', [[WARN['Tornado Warning'], 'tornado'], [WARN['Severe Thunderstorm Warning'], 'zware bui'], [WARN['Tornado Watch'], 'watch'], [WARN['Particularly Dangerous Situation'], 'extra gevaarlijk']]);
  if (on.lsr) h += grp('Melding 24 uur', LSR.map(([, n, c]) => [c, n.toLowerCase()]));
  if (on.tracks) h += grp('Spoor dit jaar', [[EF[2][0], 'EF2'], [EF[3][0], 'EF3'], [EF[4][0], 'EF4'], [EF[5][0], 'EF5']]);
  if (on.risk === 'torn') h += grp('Gestreept', [[isDark() ? '#fff' : '#000', 'kans op zware tornado (EF2+)']]);
  $('uLeg').innerHTML = h;
}

// ---------- tikken ----------
function info(ll, pt) {
  const box = [[pt.x - 6, pt.y - 6], [pt.x + 6, pt.y + 6]];
  const lines = [], w = on.radar && radar?.around(pos), fr = w && (w.f < .5 ? w.a : w.b), l = fr ? radar.levAt(fr, ll.lng, ll.lat) : null;
  if (l != null) { const z = lev2z(l); lines.push('Radar om ' + hm(fr.ts) + ': ' + (z < 12 ? 'geen neerslag' : '<b>' + Math.round(z) + ' dBZ</b>, ' + (z < 25 ? 'lichte neerslag' : z < 38 ? 'matige neerslag' : z < 50 ? 'zware neerslag' : z < 60 ? 'zeer zware bui, hagel mogelijk' : 'zeer zware bui, grote kans op hagel'))); }
  const at = id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none' ? map.queryRenderedFeatures(id === 'lsr' || id === 'tracks' ? box : pt, { layers: [id] }) : [];
  if (G) for (const id of ['gpts', 'gline', 'gwarnf', 'garea']) for (const t of [...new Set((id === 'gwarnf' || id === 'garea' ? at(id) : map.getLayoutProperty(id, 'visibility') === 'none' ? [] : map.queryRenderedFeatures(box, { layers: [id] })).map(f => f.properties.t).filter(Boolean))].slice(0, 4)) lines.push(t);
  for (const f of at('warnf')) { const p = f.properties; lines.push(`<b style="color:${p.c}">${esc({ 'Tornado Warning': 'Tornadowaarschuwing', 'Severe Thunderstorm Warning': 'Waarschuwing zware onweersbui', 'Tornado Watch': 'Tornado-watch' }[p.ev] || p.ev)}</b>${p.emerg === true || p.emerg === 'true' ? ' (noodsituatie)' : ''}${p.det ? ', ' + esc(p.det.toLowerCase() === 'observed' ? 'tornado waargenomen' : 'radar wijst op tornado') : ''}${p.exp ? ', tot ' + new Date(p.exp).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) + ' NL-tijd' : ''}`); }
  for (const f of at('cat')) lines.push('SPC-risico: ' + esc(CAT[f.properties.LABEL] || f.properties.LABEL));
  for (const f of at('torn')) lines.push('Tornadokans binnen 40 km: ' + Math.round(+f.properties.LABEL * 100 || 0) + '%');
  for (const f of at('lsr').slice(0, 3)) { const p = f.properties; lines.push(`<b>${esc(p.n)}</b> bij ${esc(p.city)}, ${esc(p.st)} (${new Date(p.valid).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} NL-tijd)${p.mag ? ', ' + esc(String(p.mag)) : ''}`); }
  for (const f of at('tracks').slice(0, 2)) { const p = f.properties; lines.push(`<b>${esc(p.ef)}</b> op ${new Date(+p.date).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}: ${Math.round(p.len * 1.609)} km lang, ${Math.round(p.wid * 0.914)} m breed${p.wind ? ', wind tot ' + Math.round(p.wind * 1.609) + ' km/u' : ''}`); }
  $('uInfo').innerHTML = '<p style="margin:8px 0 0">' + lines.join('<br>') + (lines.length > (l != null) ? '' : (l != null ? '<br>' : '') + 'Hier geldt nu geen risico, waarschuwing of melding.') + '</p>';
}
