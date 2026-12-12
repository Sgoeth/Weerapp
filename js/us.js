// Tornado VS: risico (SPC), waarschuwingen (NWS), ingrediënten (HRRR), SPC-analyse, tornado's (meldingen en schadeonderzoek).
import { cached, getJson } from './net.js';
import { esc } from './nl.js';
import { nl1, r0 } from './text.js';

const $ = id => document.getElementById(id);
const CT = 'America/Chicago';
const SPC = 'https://www.spc.noaa.gov/products/outlook/';
const DAT = 'https://services.dat.noaa.gov/arcgis/rest/services/nws_damageassessmenttoolkit/DamageViewer/FeatureServer/1/query';
const PLACES = [['Oklahoma City', 35.47, -97.52], ['Wichita', 37.69, -97.34], ['Dallas', 32.78, -96.8], ['Omaha', 41.26, -95.94],
  ['Memphis', 35.15, -90.05], ['Jackson', 32.3, -90.18], ['Birmingham', 33.52, -86.8], ['Nashville', 36.16, -86.78], ['Chicago', 41.88, -87.63], ['Tampa', 27.95, -82.46]];
const RISK = { TSTM: ['#c1e9c1', 0, 'gewone onweersbuien'], MRGL: ['#66a366', 1, 'marginaal'], SLGT: ['#f6f67f', 2, 'licht'], ENH: ['#e6c27f', 3, 'verhoogd'], MDT: ['#e67f7f', 4, 'matig'], HIGH: ['#ff7fff', 5, 'hoog'] };
const HEADS = ['Geen zware onweersbuien verwacht', 'Marginaal risico op zware buien', 'Licht risico op zware buien', 'Verhoogd risico op zware buien', 'Matig risico: gevaarlijke buien', 'Hoog risico: uitbraak van zware buien'];

let day = 1, list = 'season', withEF2 = false, place = +(localStorage.getItem('weer:usplace') || 0), built = false, D = {};
export const ct = ts => new Date(ts).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: CT });
export const nlTime = ts => new Date(ts).toLocaleString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const both = ts => ct(ts) + ' daar (' + nlTime(ts) + ' bij jou)';

// ---------- staten (voor "waar") ----------
let STATES = null;
async function states() {
  if (STATES) return STATES;
  const topo = await (await fetch('data/states-10m.json')).json();
  const { scale, translate } = topo.transform;
  const arcs = topo.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * scale[0] + translate[0], y * scale[1] + translate[1]]; }); });
  const ring = ids => { const out = []; for (const i of ids) { const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i]; out.push(...(out.length ? a.slice(1) : a)); } return out; };
  STATES = topo.objects.states.geometries.map(g => ({ name: g.properties.name, polys: (g.type === 'Polygon' ? [g.arcs] : g.arcs).map(p => p.map(ring)) }));
  return STATES;
}
function inRing(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
const inPoly = (x, y, p) => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h));
export const stateOf = (lon, lat) => STATES ? (STATES.find(s => s.polys.some(p => inPoly(lon, lat, p))) || {}).name || '' : '';
const polysOf = g => g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : g.type === 'GeometryCollection' ? g.geometries.flatMap(polysOf) : [];
// Welke staten liggen (grotendeels) in deze vlakken? Raster van punten, geteld per staat.
function statesIn(features) {
  const cnt = {};
  for (const f of features) for (const p of polysOf(f.geometry)) {
    let [x0, y0, x1, y1] = [180, 90, -180, -90];
    for (const [x, y] of p[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const st = Math.max((x1 - x0) / 25, (y1 - y0) / 25, 0.15);
    for (let x = x0; x <= x1; x += st) for (let y = y0; y <= y1; y += st) if (inPoly(x, y, p)) { const s = stateOf(x, y); if (s) cnt[s] = (cnt[s] || 0) + 1; }
  }
  return Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(e => e[0]);
}
const listNL = a => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' en ' + a[a.length - 1];

// ---------- ophalen ----------
const valid = fc => fc?.features?.filter(f => !f.properties.EXPIRE_ISO || Date.parse(f.properties.EXPIRE_ISO) > Date.now()) || [];
async function loadAll(force) {
  await states();
  const jobs = {
    cat: cached('us:cat' + day, SPC + 'day' + day + 'otlk_cat.nolyr.geojson', 20 * 60e3, force),
    torn: cached('us:torn' + day, SPC + 'day' + day + 'otlk_torn.nolyr.geojson', 20 * 60e3, force),
    sig: cached('us:sig' + day, SPC + 'day' + day + 'otlk_sigtorn.nolyr.geojson', 20 * 60e3, force),
    alerts: cached('us:alerts', 'https://api.weather.gov/alerts/active?event=' + encodeURIComponent('Tornado Warning,Tornado Watch,Severe Thunderstorm Warning,Particularly Dangerous Situation'), 2 * 60e3, force),
    lsr: cached('us:lsr', 'https://mesonet.agron.iastate.edu/geojson/lsr.geojson?hours=24', 10 * 60e3, force),
    dat: cached('us:dat' + (withEF2 ? 2 : 3), DAT + '?' + new URLSearchParams({
      where: 'efnum>=' + (withEF2 ? 2 : 3) + " AND stormdate>=DATE '" + new Date().getFullYear() + "-01-01'",
      outFields: 'wfo,stormdate,efscale,efnum,length,width,fatalities,injuries,maxwind,startlat,startlon,endlat,endlon',
      returnGeometry: 'false', orderByFields: 'stormdate DESC', f: 'json'
    }), 6 * 3600e3, force)
  };
  const r = {}; await Promise.all(Object.entries(jobs).map(async ([k, p]) => { r[k] = await p; }));
  D = r;
}

// ---------- tekenen ----------
function skeleton() {
  $('p-us').innerHTML = `
  <section class="card" aria-live="polite">
   <div class="row seg" id="usDay" style="margin:0 0 8px"></div>
   <h2 id="usHead" class="skel">Even geduld</h2><p id="usText" style="margin:6px 0 0"></p>
   <div class="risk" id="usRisk"></div><div class="risklab"><span>onweer</span><span>marg.</span><span>licht</span><span>verh.</span><span>matig</span><span>hoog</span></div>
   <div id="usWarn"></div>
   <p class="status" id="usStatus"></p>
  </section>
  <section class="card" id="usmapCard" hidden><div id="usmap"></div></section>
  <section class="card"><h2>Ingrediënten</h2>
   <div class="row seg" id="usPlace"></div>
   <p class="tag" id="ingWhen"></p><div class="ing" id="ing"></div><p id="ingTxt" style="margin:8px 0 0;font-size:14.5px"></p>
   <details class="more"><summary>Wat betekenen deze waarden?</summary><div class="tag" style="font-size:13.5px">
    <p><b>CAPE</b>: energie in de lucht. Boven 1000 J/kg kunnen buien flink groeien, boven 2500 heel krachtig.</p>
    <p><b>CIN</b>: een deksel op de lucht. Tot −50 is dat geen probleem, onder −200 ontstaan meestal geen buien.</p>
    <p><b>Schering 0–6 km</b>: verschil in wind tussen de grond en 6 km hoogte. Vanaf 20 m/s gaan buien draaien (supercellen).</p>
    <p><b>SRH 0–1 km</b>: hoe sterk de wind vlak boven de grond draait. Boven 100 m²/s² gunstig voor tornado's, boven 250 sterk.</p>
    <p><b>LCL</b>: hoogte van de wolkenbasis. Onder 1000 m bereiken tornado's makkelijker de grond.</p>
    <p><b>STP</b>: alles samen in één getal. Boven 1 komen zware tornado's (EF2+) vaker voor, boven 4 is het uitzonderlijk.</p>
    <p>Berekend uit het HRRR-model van NOAA via Open-Meteo. Schering en SRH zijn benaderd uit drukniveaus en kunnen enkele tientallen procenten afwijken van de officiële SPC-analyse.</p></div></details>
  </section>
  <section class="card"><h2>Officiële SPC-analyse</h2><p class="tag">Elk uur ververst. Veeg voor de volgende kaart, tik om te vergroten.</p><div class="gal" id="gal"></div></section>
  <section class="card"><h2>Tornado's</h2>
   <div class="row seg" id="usList"></div><div class="counts" id="usCounts"></div><div id="usTor"></div>
   <button class="ghost wide" id="usMore" hidden>Toon alles</button>
   <p class="tag" id="usTorSrc"></p></section>
  <details class="card more"><summary><h2 style="display:inline">Bronnen</h2></summary><div class="src" id="usSrc"></div>
   <p class="tag">Storm Prediction Center (SPC) en National Weather Service (NWS), publiek domein. Meldingen via Iowa Environmental Mesonet. Schadeonderzoek: NWS Damage Assessment Toolkit (voorlopig). Model: HRRR via Open-Meteo (CC BY 4.0).</p></details>`;
  const g = [['stpc', 'STP: kans op zware tornado\'s'], ['srh1', 'SRH 0–1 km: draaiing vlak boven de grond'], ['mlcp', 'CAPE: energie voor onweer'], ['eshr', 'Windschering: of buien gaan roteren'], ['lclh', 'LCL: hoogte wolkenbasis']];
  $('gal').innerHTML = g.map(([k, t]) => '<figure><a href="https://www.spc.noaa.gov/exper/mesoanalysis/s19/' + k + '/' + k + '.gif" target="_blank" rel="noopener"><img loading="lazy" src="https://www.spc.noaa.gov/exper/mesoanalysis/s19/' + k + '/' + k + '.gif?t=' + Math.floor(Date.now() / 36e5) + '" alt="SPC-kaart: ' + t + '"></a><figcaption>' + t + '</figcaption></figure>').join('');
}

function chipRow(el, items, isOn, click) {
  $(el).innerHTML = '';
  for (const [l, v] of items) { const b = document.createElement('button'); b.textContent = l; b.setAttribute('aria-pressed', isOn(v)); b.onclick = () => click(v); $(el).appendChild(b); }
}

function render() {
  chipRow('usDay', [['Vandaag', 1], ['Morgen', 2]], v => v === day, async v => { day = v; await loadAll(); render(); });
  risk(); warnings(); tornados(); sources();
  chipRow('usPlace', PLACES.map((p, i) => [p[0], i]), v => v === place, v => { place = v; localStorage.setItem('weer:usplace', v); ingredients(); });
}

function risk() {
  const cat = valid(D.cat.data), torn = valid(D.torn.data), sig = valid(D.sig.data);
  const top = cat.map(f => f.properties.LABEL).filter(l => RISK[l]).sort((a, b) => RISK[b][1] - RISK[a][1])[0];
  const tp = Math.max(0, ...torn.map(f => parseFloat(f.properties.LABEL) || 0));
  const hatched = sig.some(f => /SIGN|CIG/.test(f.properties.LABEL || ''));
  $('usHead').classList.remove('skel');
  if (!D.cat.data) { $('usHead').textContent = 'Risico niet beschikbaar'; $('usText').textContent = 'De SPC-verwachting kon niet worden geladen.'; return; }
  const lvl = top ? RISK[top][1] : -1;
  $('usHead').textContent = (lvl >= 1 ? HEADS[lvl] : HEADS[0]) + (tp ? ', ' + Math.round(tp * 100) + '% tornadokans' : '');
  const s = [];
  if (lvl >= 1) {
    const where = statesIn(cat.filter(f => f.properties.LABEL === top));
    s.push('Het hoogste risico (' + RISK[top][2] + ') ligt ' + (where.length ? 'in ' + listNL(where.slice(0, 4)) : 'boven zee') + '.');
  } else if (lvl === 0) s.push('Er kunnen gewone onweersbuien vallen, maar zware buien worden niet verwacht.');
  else s.push(day === 1 ? 'Vandaag worden nergens in de VS onweersbuien van betekenis verwacht.' : 'Morgen worden nergens in de VS onweersbuien van betekenis verwacht.');
  if (tp) {
    const tw = statesIn(torn.filter(f => parseFloat(f.properties.LABEL) === tp));
    s.push('De kans op een tornado binnen 40 km van een plek is ' + Math.round(tp * 100) + '%' + (tw.length ? ' in ' + listNL(tw.slice(0, 3)) : '') + '.');
    s.push(hatched ? 'In het gearceerde gebied zijn zware tornado\'s (EF2 of sterker) mogelijk.' : 'Zware tornado\'s (EF2 of sterker) worden niet verwacht.');
  } else if (lvl >= 1) s.push('Tornado\'s worden niet verwacht; het risico gaat vooral over windstoten en hagel.');
  const iss = cat[0]?.properties?.ISSUE_ISO || cat[0]?.properties?.ISSUE;
  $('usText').textContent = s.join(' ');
  $('usRisk').innerHTML = Object.entries(RISK).map(([k, [c]]) => '<span style="background:' + c + '" class="' + (k === top ? 'on' : '') + '"></span>').join('');
  $('usStatus').textContent = 'SPC-verwachting ' + (day === 1 ? 'vandaag' : 'morgen') + (iss ? ', uitgegeven ' + both(Date.parse(iss.length === 12 ? iss.replace(/(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)/, '$1-$2-$3T$4:$5:00Z') : iss)) : '');
}

const DMG = { CONSIDERABLE: 'schade: aanzienlijk', CATASTROPHIC: 'schade: catastrofaal' };
function warnings() {
  const fs = (D.alerts.data?.features || []).filter(f => Date.parse(f.properties.expires || f.properties.ends) > Date.now());
  const tw = fs.filter(f => f.properties.event === 'Tornado Warning'), tws = fs.filter(f => f.properties.event === 'Tornado Watch'), sv = fs.filter(f => f.properties.event === 'Severe Thunderstorm Warning');
  if (!D.alerts.data) { $('usWarn').innerHTML = '<p class="status bad">Waarschuwingen niet bereikbaar.</p>'; return; }
  const sum = '<p style="margin:10px 0 0"><b>' + (tw.length ? tw.length + ' tornadowaarschuwing' + (tw.length > 1 ? 'en' : '') : 'Geen tornadowaarschuwingen') + '</b>' +
    (tws.length ? ' · ' + tws.length + ' tornado-watch' + (tws.length > 1 ? 'es' : '') : '') + (sv.length ? ' · ' + sv.length + ' onweerswaarschuwing' + (sv.length > 1 ? 'en' : '') : '') + '</p>';
  const card = f => {
    const p = f.properties, pr = p.parameters || {}, det = (pr.tornadoDetection || [])[0], dmg = (pr.tornadoDamageThreat || [])[0];
    const emerg = dmg === 'CATASTROPHIC', st = [...new Set((p.geocode?.UGC || []).map(u => u.slice(0, 2)))].join(', ');
    return '<details class="warncard' + (emerg ? ' emerg' : '') + '"><summary><b>' + (emerg ? 'Tornado-noodsituatie' : 'Tornadowaarschuwing') + ': ' + esc(p.areaDesc.split(';').slice(0, 3).join(', ')) + (st ? ' (' + esc(st) + ')' : '') + '</b>' +
      (det ? '<span class="pill' + (det === 'OBSERVED' ? '' : ' o') + '">' + (det === 'OBSERVED' ? 'tornado gezien' : 'rotatie op radar') + '</span>' : '') +
      (dmg ? '<span class="pill pds">' + DMG[dmg] + '</span>' : '') +
      '<div class="tag">Tot ' + esc(both(Date.parse(p.expires || p.ends))) + '</div></summary><p class="tag" style="white-space:pre-wrap">' + esc(p.description || '') + '</p></details>';
  };
  // ernstigste eerst
  const rank = f => { const d = (f.properties.parameters?.tornadoDamageThreat || [])[0]; return d === 'CATASTROPHIC' ? 0 : d === 'CONSIDERABLE' ? 1 : (f.properties.parameters?.tornadoDetection || [])[0] === 'OBSERVED' ? 2 : 3; };
  tw.sort((a, b) => rank(a) - rank(b));
  $('usWarn').innerHTML = sum + tw.slice(0, 3).map(card).join('') + (tw.length > 3 ? '<p class="tag">… en nog ' + (tw.length - 3) + ' andere. Alle waarschuwingen staan op de kaart.</p>' : '');
}

function tornados() {
  chipRow('usList', [['Afgelopen 24 uur', 'day'], [new Date().getFullYear() + ', zwaar', 'season']], v => v === list, v => { list = v; tornados(); });
  const km = mi => Math.round(mi * 1.609), kmh = mph => Math.round(mph * 1.609);
  if (list === 'day') {
    const fs = (D.lsr.data?.features || []).filter(f => f.properties.typetext === 'TORNADO').sort((a, b) => Date.parse(b.properties.valid) - Date.parse(a.properties.valid));
    $('usCounts').innerHTML = '';
    $('usTor').innerHTML = !D.lsr.data ? '<p class="status bad">Meldingen niet bereikbaar.</p>' : fs.length ? fs.slice(0, 5).map(f => { const p = f.properties; return '<div class="ef"><span class="e" style="background:#c25e00">?</span><b>' + esc(p.city) + ', ' + esc(p.st || p.state) + '</b><span class="tag">' + esc(ct(Date.parse(p.valid))) + '</span><span class="s">' + esc(p.remark || p.source || '') + '</span></div>'; }).join('')
      : '<p style="margin:8px 0 0">Geen tornadomeldingen in de afgelopen 24 uur.</p>';
    more(fs.length > 5, () => { $('usTor').innerHTML = fs.map(f => '<div class="ef"><span class="e" style="background:#c25e00">?</span><b>' + esc(f.properties.city) + ', ' + esc(f.properties.st) + '</b><span class="tag">' + esc(ct(Date.parse(f.properties.valid))) + '</span></div>').join(''); });
    $('usTorSrc').textContent = 'Eerste meldingen van de NWS (via Iowa Environmental Mesonet). De zwaarte (EF) volgt pas na het schadeonderzoek, vaak een paar dagen later.';
    return;
  }
  const all = (D.dat.data?.features || []).map(f => f.attributes);
  const c = n => all.filter(e => e.efnum === n).length, dead = all.reduce((a, e) => a + (e.fatalities || 0), 0);
  $('usCounts').innerHTML = (withEF2 ? '<div><b>' + c(2) + '</b>EF2</div>' : '') + '<div><b>' + c(3) + '</b>EF3</div><div><b>' + c(4) + '</b>EF4</div><div><b>' + c(5) + '</b>EF5</div><div><b>' + dead + '</b>doden</div>';
  const row = e => { const st = stateOf(e.startlon, e.startlat); return '<div class="ef"><span class="e ef' + e.efnum + '">' + esc(e.efscale) + '</span><b>' + new Date(e.stormdate).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: CT }) + ' · ' + esc(st || e.wfo) + '</b><span class="tag">' + kmh(e.maxwind) + ' km/u</span><span class="s">Spoor ' + km(e.length) + ' km, ' + Math.round(e.width * 0.9144) + ' m breed' + (e.fatalities ? ' · ' + e.fatalities + ' doden' : '') + ' · ' + (e.injuries || 0) + ' gewonden</span></div>'; };
  $('usTor').innerHTML = (!D.dat.data ? '<p class="status bad">Schadeonderzoek niet bereikbaar.</p>' : all.slice(0, 5).map(row).join('')) +
    '<label class="check"><input type="checkbox" id="ef2"' + (withEF2 ? ' checked' : '') + '> Ook EF2 tonen</label>';
  $('ef2').onchange = async e => { withEF2 = e.target.checked; await loadAll(); render(); us_map?.update?.(D); };
  more(all.length > 5, () => { $('usTor').innerHTML = all.map(row).join(''); });
  $('usTorSrc').textContent = 'Bevestigd door NWS-schadeonderzoek ter plekke (voorlopig). Lengte, breedte en windsnelheid volgens dat onderzoek.';
}
function more(show, fn) { const b = $('usMore'); b.hidden = !show; b.onclick = () => { fn(); b.hidden = true; }; }

function sources() {
  const line = (n, s) => { if (!s) return ''; const cls = s.error ? (s.data ? 'old' : 'fail') : 'ok'; return '<div><span class="' + cls + '">' + n + '</span><span>' + (s.error ? 'niet bereikbaar' + (s.data ? ', laatste ' + nlTime(s.at) : '') : nlTime(s.at)) + '</span></div>'; };
  $('usSrc').innerHTML = line('SPC-verwachting', D.cat) + line('NWS-waarschuwingen', D.alerts) + line('Meldingen 24 uur', D.lsr) + line('Schadeonderzoek', D.dat) + line('HRRR-ingrediënten', D.ing);
}

// ---------- ingrediënten uit HRRR ----------
const LV = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400];
function ingUrl(lat, lon) {
  const v = ['cape', 'convective_inhibition', 'temperature_2m', 'dew_point_2m', 'wind_speed_10m', 'wind_direction_10m'];
  for (const p of LV) v.push('wind_speed_' + p + 'hPa', 'wind_direction_' + p + 'hPa', 'geopotential_height_' + p + 'hPa');
  return 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({ latitude: lat, longitude: lon, hourly: v.join(','), models: 'gfs_hrrr', wind_speed_unit: 'ms', forecast_days: 2, timeformat: 'unixtime' });
}
const uv = (s, d) => [-s * Math.sin(d * Math.PI / 180), -s * Math.cos(d * Math.PI / 180)];
export function ingredientsAt(j, i) {
  const h = j.hourly, el = j.elevation ?? 0;
  const prof = [{ z: 10, w: uv(h.wind_speed_10m[i], h.wind_direction_10m[i]) }];
  for (const p of LV) { const z = h['geopotential_height_' + p + 'hPa']?.[i], s = h['wind_speed_' + p + 'hPa']?.[i], d = h['wind_direction_' + p + 'hPa']?.[i]; if (z != null && s != null && z - el > 10) prof.push({ z: z - el, w: uv(s, d) }); }
  prof.sort((a, b) => a.z - b.z);
  const at = z => { for (let k = 0; k + 1 < prof.length; k++) if (z <= prof[k + 1].z) { const a = prof[k], b = prof[k + 1], f = Math.max(0, (z - a.z) / (b.z - a.z)); return [a.w[0] + (b.w[0] - a.w[0]) * f, a.w[1] + (b.w[1] - a.w[1]) * f]; } return prof[prof.length - 1].w; };
  if (prof.length < 4 || prof[prof.length - 1].z < 6000) return null;
  // Bunkers-stormbeweging (rechtsdraaiende cel)
  let mu = 0, mv = 0, n = 0; for (let z = 0; z <= 6000; z += 250) { const w = at(z); mu += w[0]; mv += w[1]; n++; } mu /= n; mv /= n;
  const lo = at(250), hi = at(5750), S = [hi[0] - lo[0], hi[1] - lo[1]], sm = Math.hypot(...S) || 1;
  const cx = mu + 7.5 * S[1] / sm, cy = mv - 7.5 * S[0] / sm;
  let srh = 0; for (let z = 0; z < 1000; z += 50) { const a = at(z), b = at(z + 50); srh += (b[0] - cx) * (a[1] - cy) - (a[0] - cx) * (b[1] - cy); }
  const sfc = at(10), w6 = at(6000), shear = Math.hypot(w6[0] - sfc[0], w6[1] - sfc[1]);
  const cape = h.cape[i] ?? 0, cin = -Math.abs(h.convective_inhibition[i] ?? 0), lcl = Math.max(0, 125 * ((h.temperature_2m[i] ?? 0) - (h.dew_point_2m[i] ?? 0)));
  const t = { cape: cape / 1500, lcl: lcl < 1000 ? 1 : lcl > 2000 ? 0 : (2000 - lcl) / 1000, srh: Math.max(0, srh) / 150, shear: shear < 12.5 ? 0 : shear > 30 ? 1.5 : shear / 20, cin: cin > -50 ? 1 : cin < -200 ? 0 : (200 + cin) / 150 };
  return { ts: h.time[i] * 1000, cape, cin, lcl, srh, shear, stp: Math.max(0, t.cape * t.lcl * t.srh * t.shear * t.cin), terms: t };
}

async function ingredients() {
  const [name, lat, lon] = PLACES[place];
  $('ingWhen').textContent = 'Laden…';
  D.ing = await cached('us:ing:' + place, ingUrl(lat, lon), 60 * 60e3);
  sources();
  const j = D.ing.data;
  if (!j?.hourly) { $('ingWhen').textContent = 'HRRR-model niet bereikbaar' + (D.ing.error ? ': ' + D.ing.error : '') + '.'; $('ing').innerHTML = ''; $('ingTxt').textContent = ''; return; }
  const now = Date.now(), rows = [];
  for (let i = 0; i < j.hourly.time.length; i++) { const t = j.hourly.time[i] * 1000; if (t >= now - 36e5 && t <= now + 24 * 36e5) { const r = ingredientsAt(j, i); if (r) rows.push(r); } }
  if (!rows.length) { $('ingWhen').textContent = 'Geen modelgegevens voor deze plek.'; return; }
  const peak = rows.reduce((a, b) => b.stp > a.stp || (b.stp === a.stp && b.cape > a.cape) ? b : a);
  $('ingWhen').textContent = name + ' · gunstigste moment komende 24 uur: ' + both(peak.ts) + ' · HRRR';
  const g = (v, a, b, inv) => '<div class="gauge' + (inv ? ' inv' : '') + '"><i style="left:calc(' + Math.max(0, Math.min(100, (v - a) / (b - a) * 100)) + '% - 2px)"></i></div>';
  const T = [['CAPE', r0(peak.cape), 'J/kg', g(peak.cape, 0, 4000)], ['CIN', r0(peak.cin), 'J/kg', g(-peak.cin, 0, 250, 1)], ['Schering 0–6 km', r0(peak.shear), 'm/s', g(peak.shear, 0, 40)],
    ['SRH 0–1 km', r0(Math.max(0, peak.srh)), 'm²/s²', g(peak.srh, 0, 400)], ['LCL', r0(peak.lcl / 50) * 50, 'm', g(peak.lcl, 0, 2500, 1)], ['STP', nl1(peak.stp), '', g(peak.stp, 0, 6)]];
  $('ing').innerHTML = T.map(([n, v, u, gg]) => '<div class="card">' + n + '<b>' + v + ' <span class="u">' + u + '</span></b>' + gg + '</div>').join('');
  // wat ontbreekt er het meest?
  const lack = Object.entries(peak.terms).sort((a, b) => a[1] - b[1])[0][0];
  const LACK = { cape: 'te weinig energie (CAPE)', srh: 'te weinig draaiing vlak boven de grond (SRH)', shear: 'te weinig windschering', lcl: 'een te hoge wolkenbasis', cin: 'een te sterk deksel (CIN)' };
  $('ingTxt').textContent = peak.stp >= 4 ? 'Uitzonderlijk gunstig voor zware tornado\'s, als er buien ontstaan.'
    : peak.stp >= 1 ? 'Gunstig voor zware tornado\'s als er buien ontstaan. Het meest beperkend is ' + LACK[lack] + '.'
    : peak.stp >= 0.3 ? 'Enkele ingrediënten zijn aanwezig, maar zware tornado\'s zijn onwaarschijnlijk: ' + LACK[lack] + '.'
    : 'Geen tornadoweer hier: ' + LACK[lack] + '.';
}

let us_map = null;
export async function show() {
  if (!built) { skeleton(); built = true; }
  await loadAll(); render(); ingredients();
  try { us_map = us_map || await import('./usmap.js'); us_map.init?.(D); } catch { /* kaart volgt */ }
}
export async function refresh() { if (!built || $('p-us').hidden) return; await loadAll(); render(); us_map?.update?.(D); }
export function rerender() { if (built) { render(); us_map?.restyle?.(); } }
setInterval(() => refresh(), 2 * 60e3); // waarschuwingen veranderen snel
