// Stormen VS, naast tornado's: orkanen (NHC), winterweer (WPC en NWS) en ander zwaar weer (NWS).
// Alles komt van de kaartdienst van NOAA. Bij 'geen gegevens' zeggen we dat eerlijk; een lege lijst telt nooit als 'veilig'.
import { getJson } from './net.js';
import { esc } from './nl.js';
import { I } from './icons.js';
import { states, stateOf, statesIn, listNL, boxOf, polysOf, inPoly } from './states.js';

const M = 'https://mapservices.weather.noaa.gov/';
const NHC = M + 'tropical/rest/services/tropical/NHC_tropical_weather_summary/MapServer/', WWA = M + 'eventdriven/rest/services/WWA/watch_warn_adv/MapServer/1',
  WSSI = M + 'vector/rest/services/outlooks/wpc_wssi/MapServer/', ERO = M + 'vector/rest/services/hazards/wpc_precip_hazards/MapServer/', SNOW = M + 'vector/rest/services/precip/wpc_prob_winter_precip/MapServer/';
export const MODES = [['tor', 'Tornado\'s', 'tornado'], ['hur', 'Orkanen', 'hurricane'], ['win', 'Winter', 'snowflake'], ['oth', 'Zwaar weer', 'wind']];

// ---------- ophalen (alleen in het geheugen: te groot voor de vaste opslag) ----------
const mem = new Map();
async function arc(url, where, fields, off, min, extra = {}) {
  const k = url + where, old = mem.get(k);
  if (old && Date.now() - old.at < min * 6e4) return old;
  const get = () => getJson(url + '/query?' + new URLSearchParams({ where, outFields: fields, f: 'geojson', geometryPrecision: 2, maxAllowableOffset: off, ...extra })).then(j => { if (!Array.isArray(j.features)) throw new Error('onleesbaar antwoord'); return j.features; });
  try {
    let v = { f: await get(), at: Date.now() };
    // NOAA leegt een tabel soms een kwart minuut tijdens het verversen. Leeg geloven we pas als we het twee keer zien, met minstens 25 seconden ertussen.
    if (!v.f.length && !old?.empty) v = { f: old?.f || v.f, at: Date.now() - min * 6e4 + 25e3, next: Date.now() + 25.5e3, empty: true };
    else if (!v.f.length) v.empty = v.sure = true;
    mem.set(k, v); return v;
  } catch (e) { return old ? { ...old, error: e.message } : { f: null, error: e.message }; }
}

// Waarschuwingen per soort: [groep, icoon, naam, kleur, zwaarte]. Zwaarte 3 = gevaar, 2 = waarschuwing, 1 = mogelijk of licht
const HAZ = {
  'BZ.W': ['win', 'snowflake', 'Sneeuwstorm (blizzard)', '#c026d3', 3], 'IS.W': ['win', 'snowflake', 'IJzelstorm', '#9333ea', 3], 'WS.W': ['win', 'snowflake', 'Winterstorm', '#db2777', 2], 'LE.W': ['win', 'snowflake', 'Zware sneeuwbuien bij de Grote Meren', '#0891b2', 2],
  'SQ.W': ['win', 'snowflake', 'Plotselinge sneeuwbuien', '#0891b2', 2], 'EC.W': ['win', 'thermometer', 'Extreme kou', '#2563eb', 2], 'BZ.A': ['win', 'snowflake', 'Sneeuwstorm mogelijk', '#65a30d', 1], 'WS.A': ['win', 'snowflake', 'Winterstorm mogelijk', '#4682b4', 1],
  'LE.A': ['win', 'snowflake', 'Zware sneeuwbuien mogelijk', '#4682b4', 1], 'EC.A': ['win', 'thermometer', 'Extreme kou mogelijk', '#4682b4', 1], 'WW.Y': ['win', 'snowflake', 'Sneeuw of gladheid, lichter', '#7b68ee', 1],
  'HU.W': ['hur', 'hurricane', 'Orkaan', '#dc143c', 3], 'EW.W': ['hur', 'wind', 'Extreme wind, orkaankracht', '#ff8c00', 3], 'SS.W': ['hur', 'waves', 'Levensgevaarlijke stormvloed', '#b524f7', 3], 'TR.W': ['hur', 'hurricane', 'Tropische storm', '#b22222', 2],
  'HU.A': ['hur', 'hurricane', 'Orkaan mogelijk', '#d946ef', 2], 'SS.A': ['hur', 'waves', 'Stormvloed mogelijk', '#c084fc', 1], 'TR.A': ['hur', 'hurricane', 'Tropische storm mogelijk', '#f08080', 1],
  'TS.W': ['oth', 'waves', 'Tsunami', '#fd6347', 3], 'FF.W': ['oth', 'waves', 'Plotselinge overstroming', '#8b0000', 3], 'XH.W': ['oth', 'thermometer-hot', 'Extreme hitte', '#c71585', 3], 'EH.W': ['oth', 'thermometer-hot', 'Extreme hitte', '#c71585', 3],
  'HW.W': ['oth', 'wind', 'Zware windstoten', '#b8860b', 2], 'FW.W': ['oth', 'fire', 'Groot brandgevaar', '#ff1493', 2], 'DS.W': ['oth', 'wind', 'Stofstorm', '#a16207', 2], 'FA.W': ['oth', 'waves', 'Overstroming', '#15803d', 2], 'CF.W': ['oth', 'waves', 'Overstroming aan de kust', '#228b22', 2],
  'FL.W': ['oth', 'waves', 'Rivier buiten de oevers', '#16a34a', 2], 'FF.A': ['oth', 'waves', 'Plotselinge overstroming mogelijk', '#2e8b57', 1], 'FA.A': ['oth', 'waves', 'Overstroming mogelijk', '#2e8b57', 1], 'HW.A': ['oth', 'wind', 'Zware windstoten mogelijk', '#ca8a04', 1],
  'FW.A': ['oth', 'fire', 'Brandgevaar mogelijk', '#d8a166', 1], 'XH.A': ['oth', 'thermometer-hot', 'Extreme hitte mogelijk', '#9f1239', 1], 'EH.A': ['oth', 'thermometer-hot', 'Extreme hitte mogelijk', '#9f1239', 1]
};
const ORDER = Object.values(HAZ); // bij gelijke zwaarte telt de volgorde hierboven
const wwaWhere = Object.entries(Object.keys(HAZ).reduce((o, k) => { const [p, s] = k.split('.'); (o[s] ||= []).push(p); return o; }, {})).map(([s, p]) => `(sig='${s}' AND phenom IN ('${p.join("','")}'))`).join(' OR ');
async function wwa() {
  const v = await arc(WWA, wwaWhere, 'phenom,sig,ends,expiration', .015, 4);
  // Bij het verversen is deze tabel soms even leeg. In heel de VS geldt altijd wel iets, dus leeg betekent: niet gelukt.
  if (v.f && !v.f.length) { mem.delete(WWA + wwaWhere); return D.wwa?.f?.length ? { ...D.wwa, error: 'even leeg' } : { f: null, error: 'even leeg' }; }
  return v;
}

let NEED = [], D = {}, dayW = 1, dayO = 1, mode = 'tor';
export async function load(m) {
  mode = m; await states();
  const nhc = (n, off = .02) => arc(NHC + n, '1=1', '*', off, 10);
  const j = { wwa: wwa(), areas: nhc(3, .05), pts: nhc(5) };
  // De winterindex staat ook in het menu: morgen en overmorgen laden we pas als je ze kiest
  if (m === 'hur') Object.assign(j, { track: nhc(6), cone: nhc(7, .03), coast: nhc(8), past: nhc(11) });
  if (m === 'win') { j['wssi' + dayW] = arc(WSSI + dayW, "impact<>'WINTER WEATHER AREA' AND st_area(shape)>200000000", 'impact,start_time,end_time', .05, 30, { orderByFields: 'st_area(shape) DESC' }); [1, 6, 11].forEach((n, i) => { j['snow' + i] = arc(SNOW + n, '1=1', 'dn,start_time,end_time', .04, 60); }); }
  if (m === 'oth') j['ero' + dayO] = arc(ERO + (dayO - 1), '1=1', 'dn,start_time,end_time', .03, 30);
  const keys = Object.keys(j), r = await Promise.all(Object.values(j)); NEED = keys; keys.forEach((k, i) => { D[k] = r[i]; });
}

// ---------- waarschuwingen samenvatten ----------
const live = f => { const t = Date.parse(f.properties.ends) || Date.parse(f.properties.expiration); return !t || t > Date.now(); };
const mid = f => { const b = boxOf(polysOf(f.geometry)[0]?.[0] || []); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
function groups(m) {
  const g = {};
  for (const f of D.wwa?.f || []) {
    const k = f.properties.phenom + '.' + f.properties.sig, h = HAZ[k]; if (!h || h[0] !== m || !f.geometry || !live(f)) continue;
    const x = g[h[2]] ||= { h, st: {}, box: [180, 90, -180, -90], f: [] }, s = f._st ??= stateOf(...mid(f)), b = f._b ||= polysOf(f.geometry).map(p => boxOf(p[0])).reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[2]), Math.max(a[3], c[3])]);
    x.f.push(f); if (s) x.st[s] = (x.st[s] || 0) + 1; if (b[0] > -130) x.box = [Math.min(x.box[0], b[0]), Math.min(x.box[1], b[1]), Math.max(x.box[2], b[2]), Math.max(x.box[3], b[3])];
  }
  return Object.values(g).map(x => ({ ...x, st: Object.entries(x.st).sort((a, b) => b[1] - a[1]).map(e => e[0]) })).sort((a, b) => b.h[4] - a.h[4] || ORDER.indexOf(a.h) - ORDER.indexOf(b.h));
}
const some = (a, n = 3) => a.length <= n + 1 ? listNL(a) : a.slice(0, n).join(', ') + ' en ' + (a.length - n) + ' andere staten';
let shown = [];
function warnHtml(m) {
  if (!D.wwa?.f) return '<p class="wok neu">' + I('warning') + '<span>Waarschuwingen even niet bereikbaar. De app probeert het vanzelf opnieuw.</span></p>';
  shown = groups(m);
  if (!shown.length) return '<p class="wok">' + I('check-circle', 'fill') + '<span>Geen officiële waarschuwingen</span></p>';
  const row = (x, i) => `<button class="hz" data-i="${i}">${I(x.h[1])}<span><b>${x.h[2]}</b><small>${esc(x.st.length ? some(x.st) : 'voor de kust')}</small></span><i style="background:${x.h[3]}"></i>${I('caret-right')}</button>`;
  const now = shown.map((x, i) => x.h[4] >= 2 ? row(x, i) : '').join(''), may = shown.map((x, i) => x.h[4] < 2 ? row(x, i) : '').join('');
  return (now ? '<h3 class="hzh">Waarschuwing</h3>' + now : '') + (may ? '<h3 class="hzh">Lichter of nog onzeker</h3>' + may : '');
}

// ---------- tijd ----------
const utc = s => { let m = /^(\d\d)Z (\d{4})\/(\d\d)\/(\d\d)/.exec(s || ''); if (m) return Date.UTC(+m[2], m[3] - 1, +m[4], +m[1]); m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(s || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) : NaN; };
const at = ts => new Date(ts).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
const period = f => { const a = utc(f?.properties.start_time), b = utc(f?.properties.end_time); return a && b ? 'Geldt van ' + at(a) + ' tot ' + at(b) + ', onze tijd' : ''; };
const strip = (cols, on, labs) => '<div class="risk">' + cols.map((c, i) => `<span style="background:${c}"${i === on ? ' class="on"' : ''}></span>`).join('') + '</div><div class="risklab">' + labs.map(l => '<span>' + l + '</span>').join('') + '</div>';

// ---------- orkanen ----------
const KT = 1.852, CAT = [64, 83, 96, 113, 137]; // knopen, Saffir-Simpson
const catOf = kt => CAT.filter(v => kt >= v).length;
const CATC = ['#3b82f6', '#facc15', '#fb923c', '#f0592a', '#dc2626', '#a21caf'];
const kind = (kt, type) => /post/i.test(type || '') ? 'Voormalige tropische storm' : kt >= 64 ? 'Orkaan' : kt >= 34 ? 'Tropische storm' : 'Tropische depressie';
const WIND = ['noorden', 'noordoosten', 'oosten', 'zuidoosten', 'zuiden', 'zuidwesten', 'westen', 'noordwesten'];
const basin = b => /^(al|atl)/i.test(b || '') ? 'Atlantische Oceaan' : /^(ep|east)/i.test(b || '') ? 'oostelijke Grote Oceaan' : 'midden van de Grote Oceaan';
function storms() {
  const g = {};
  for (const f of D.pts?.f || []) { const p = f.properties; (g[p.stormname + '|' + p.basin] ||= []).push({ kt: +p.maxwind || 0, tau: +p.tau || 0, mb: +p.mslp, dir: +p.tcdir, spd: +p.tcspd, type: p.tcdvlp || p.stormtype, name: p.stormname, basin: p.basin, xy: f.geometry?.coordinates, at: p.idp_filedate }); }
  return Object.values(g).map(a => { a.sort((x, y) => x.tau - y.tau); return { ...a[0], pts: a, max: a.reduce((m, x) => x.kt > m.kt ? x : m) }; }).sort((a, b) => b.kt - a.kt);
}
const freshArea = () => (D.areas?.f || []).filter(f => Date.now() - f.properties.idp_filedate < 48 * 36e5).map(f => ({ f, p: parseInt(f.properties.prob7day) || 0, b: f.properties.basin })).sort((a, b) => b.p - a.p);
const inTau = t => t < 36 ? 'over ' + t + ' uur' : 'over ' + Math.round(t / 24) + ' dagen';
function hurHtml() {
  // Wel een koers of orkaanwaarschuwing maar geen storm: dan is de lijst nog niet compleet
  const half = D.pts?.f && !D.pts.f.length && (D.cone?.f?.length || D.track?.f?.length || groups('hur').some(x => x.h[1] === 'hurricane'));
  if (!D.pts?.f || half) return '<h2>Orkanen niet beschikbaar</h2><p class="status bad">De gegevens van het National Hurricane Center zijn even niet compleet. De app probeert het vanzelf opnieuw.</p>' + (half ? warnHtml('hur') : '');
  const s = storms(), ar = freshArea(), title = x => kind(x.kt, x.type) + ' ' + esc(x.name) + (x.kt >= 64 ? ', categorie ' + catOf(x.kt) : '');
  const look = ar.length ? 'Het orkaancentrum houdt ' + (ar.length === 1 ? 'één gebied' : ar.length + ' gebieden') + ' in de gaten. ' + 'De kans dat daar binnen 7 dagen een tropische storm ontstaat, is ' + (ar.length === 1 ? '' : 'het grootst ') + 'op de ' + basin(ar[0].b) + ': <b>' + ar[0].p + '%</b>.' : 'Er zijn ook geen gebieden waar de komende 7 dagen een tropische storm wordt verwacht.';
  if (!s.length) return '<h2>Nu geen orkanen</h2><p>' + (ar.length ? look : look.replace('ook ', '')) + '</p>' + warnHtml('hur');
  const card = (x, i) => { const c = catOf(x.kt), up = x.max.kt >= x.kt + 10;
    return `<div class="hur">${i ? '<h3>' + title(x) + '</h3>' : ''}<p class="tag">${basin(x.basin)}</p>` + (x.kt >= 34 ? strip(CATC, c, ['storm', '1', '2', '3', '4', '5']) : '') +
      '<div class="facts">' + [['wind', `<b>${Math.round(x.kt * KT / 5) * 5} km/u</b> wind rond het midden`], x.mb > 800 && x.mb < 1050 && ['gauge', `<b>${x.mb} hPa</b> luchtdruk`],
        x.spd >= 0 && x.spd < 90 && ['navigation-arrow', x.spd < 1 ? '<b>Ligt stil</b>' : `<b>Naar het ${WIND[Math.round(((x.dir % 360) + 360) % 360 / 45) % 8]}</b> met ${Math.round(x.spd * KT)} km/u`],
        up ? ['arrow-up-right', `<b>Wordt sterker</b> ${inTau(x.max.tau)} naar verwachting ${Math.round(x.max.kt * KT / 5) * 5} km/u${x.max.kt >= 64 ? ' (categorie ' + catOf(x.max.kt) + ')' : ''}`] : ['arrow-right', '<b>Wordt niet meer sterker</b> volgens de verwachting']].filter(Boolean).map(([ic, t]) => '<div class="fact">' + I(ic, '', 'fi') + '<span>' + t + '</span></div>').join('') + '</div></div>'; };
  return '<h2>' + title(s[0]) + '</h2>' + s.map(card).join('') + (ar.length ? '<p>' + look + '</p>' : '') + warnHtml('hur');
}
function seasonHtml() {
  const m = new Date().getMonth(), L = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'], inS = m >= 5 && m <= 10;
  return '<h2>Orkaanseizoen</h2><div class="seas" role="img" aria-label="Seizoen van juni tot en met november, drukst van augustus tot en met oktober">' + L.map((l, i) => `<span class="${i >= 7 && i <= 9 ? 'pk' : i >= 5 && i <= 10 ? 'se' : ''}${i === m ? ' nu' : ''}"><i></i>${l}</span>`).join('') + '</div><p>' +
    (inS ? 'Het is nu orkaanseizoen op de Atlantische Oceaan. Het loopt tot en met 30 november.' : 'Het is nu buiten het seizoen. Het Atlantische orkaanseizoen loopt van 1 juni tot en met 30 november, met de piek rond 10 september.') + '</p>' +
    '<details class="more"><summary>Hoe zwaar is een categorie?</summary><table class="tbl"><tbody>' + [['1', '119 tot 153', 'dakpannen en takken'], ['2', '154 tot 177', 'veel schade aan daken'], ['3', '178 tot 208', 'verwoestend, dagen zonder stroom'], ['4', '209 tot 251', 'huizen zwaar beschadigd'], ['5', '252 of meer', 'gebied weken onbewoonbaar']].map(([c, w, t]) => `<tr><th><span class="cat" style="background:${CATC[c]};color:${c > 3 ? '#fff' : '#111'}">${c}</span></th><td>${w} km/u</td><td>${t}</td></tr>`).join('') + '</tbody></table><p class="tag">De schaal gaat alleen over wind. Het meeste gevaar komt vaak van water: stormvloed en regen.</p></details>';
}

// ---------- winterweer ----------
const IMP = { MINOR: ['#f5e663', 'kleine'], MODERATE: ['#f7962f', 'matige'], MAJOR: ['#e61f26', 'grote'], EXTREME: ['#7853a1', 'extreme'] }, IK = Object.keys(IMP);
const CITY = [['Minneapolis', 44.98, -93.27], ['Chicago', 41.88, -87.63], ['Buffalo', 42.89, -78.88], ['Boston', 42.36, -71.06], ['New York', 40.71, -74.01], ['Washington', 38.9, -77.04], ['Denver', 39.74, -104.99], ['Salt Lake City', 40.76, -111.89], ['Lake Tahoe', 39.1, -120.03], ['Seattle', 47.61, -122.33]];
const dayWord = d => ['Vandaag', 'Morgen', 'Overmorgen'][d - 1];
function winHtml() {
  const w = D['wssi' + dayW], f = w?.f, chips = '<div class="row seg" id="stDay" style="margin:0 0 8px">' + [1, 2, 3].map(d => `<button data-d="${d}" aria-pressed="${d === dayW}">${dayWord(d)}</button>`).join('') + '</div>';
  if (!f) return chips + '<h2>Winterweer niet beschikbaar</h2><p class="status bad">De verwachting is even niet bereikbaar.</p>' + warnHtml('win');
  const top = IK.filter(k => f.some(x => x.properties.impact === k)).pop(), st = top ? statesIn(f.filter(x => x.properties.impact === top)) : [];
  const T = { MINOR: 'Vooral gladde wegen en wat vertraging.', MODERATE: 'Reken daar op gladde wegen en vertraging.', MAJOR: 'Reizen is daar gevaarlijk of soms onmogelijk; wegen en scholen kunnen dichtgaan.', EXTREME: 'Reizen is daar levensgevaarlijk; lange stroomuitval en afgesloten wegen zijn mogelijk.' };
  return chips + '<h2>' + (top ? IMP[top][1][0].toUpperCase() + IMP[top][1].slice(1) + ' hinder door winterweer' : 'Geen hinder door winterweer') + '</h2><p>' + (top ? (st.length ? 'Het ergst in ' + some(st) + '. ' : '') + T[top] : dayWord(dayW) + ' wordt nergens hinder door sneeuw of ijzel verwacht.') + '</p>' +
    strip(IK.map(k => IMP[k][0]), IK.indexOf(top), ['klein', 'matig', 'groot', 'extreem']) + '<p class="status">' + period(f[0]) + '</p>' + warnHtml('win');
}
function snowHtml() {
  const S = [0, 1, 2].map(i => D['snow' + i]); if (S.every(s => !s?.f)) return '<h2>Kans op 10 cm sneeuw</h2><p class="status bad">Even niet bereikbaar.</p>';
  const ok = S.map(s => s?.f), lab = ok.map(f => { const t = f?.[0] && utc(f[0].properties.start_time); return t ? new Date(t + 18 * 36e5).toLocaleDateString('nl-NL', { weekday: 'short', timeZone: 'America/Chicago' }) : ''; });
  const p = ok.map(f => f && CITY.map(([, la, lo]) => Math.max(0, ...f.filter(x => x.geometry && polysOf(x.geometry).some(q => inPoly(lo, la, q))).map(x => +x.properties.dn || 0))));
  const W = ['', '10–40%', '40–70%', '70%+'], rows = CITY.map((c, i) => ({ n: c[0], v: p.map(x => x ? x[i] : null) })).sort((a, b) => Math.max(...b.v) - Math.max(...a.v)), any = rows.some(r => r.v.some(v => v > 0));
  return '<h2>Kans op 10 cm sneeuw</h2><p class="tag">' + (any ? 'Van tien bekende plekken. Wat er niet bij staat, heeft minder dan 10% kans.' : 'Op tien bekende plekken, van Seattle tot Boston, is de kans de komende 3 dagen overal kleiner dan 10%.') + '</p>' + (any ? '<table class="tbl snow"><thead><tr><th></th>' + lab.map((l, i) => '<th>' + (l || ['dag 1', 'dag 2', 'dag 3'][i]) + '</th>').join('') + '</tr></thead><tbody>' + rows.filter(r => r.v.some(v => v > 0)).map(r => '<tr><td>' + r.n + '</td>' + r.v.map(v => v == null ? '<td>?</td>' : '<td class="p' + v + '">' + (v ? W[v] : '<span class="nil">&lt;10%</span>') + '</td>').join('') + '</tr>').join('') + '</tbody></table>' : '');
}

// ---------- zwaar weer ----------
const RAIN = [['#56a800', 'marginaal'], ['#eab308', 'licht'], ['#e11d1d', 'matig'], ['#e64bb0', 'hoog']];
function othHtml(us) {
  if (!D.wwa?.f) return '<h2>Zwaar weer</h2>' + warnHtml('oth');
  const w = groups('oth').filter(x => x.h[4] >= 2), low = s => s[0].toLowerCase() + s.slice(1), sv = us?.sv || 0;
  const h = w.length ? w[0].h[2] + (w[1] ? ' en ' + low(w[1].h[2]) : '') : sv ? 'Zware onweersbuien' : 'Nu geen zwaar weer';
  return '<h2>' + h + '</h2><p>' + (w.length ? 'Tik op een regel om het gebied op de kaart te zien.' : sv ? '' : 'Er gelden nu geen zware waarschuwingen voor wind, water, hitte of brand.') + '</p>' + (sv ? '<p class="tag">' + I('cloud-lightning') + ' Ook ' + sv + ' waarschuwing' + (sv > 1 ? 'en' : '') + ' voor zware onweersbuien, zie Tornado\'s.</p>' : '') + warnHtml('oth');
}
function rainHtml() {
  const e = D['ero' + dayO], f = e?.f, chips = '<h2>Overstroming door zware regen</h2><div class="row seg" id="stDay" style="margin:8px 0">' + [1, 2, 3].map(d => `<button data-d="${d}" aria-pressed="${d === dayO}">${dayWord(d)}</button>`).join('') + '</div>';
  if (!f) return chips + '<p class="status bad">Even niet bereikbaar.</p>';
  const top = Math.max(0, ...f.map(x => +x.properties.dn || 0)), st = top ? statesIn(f.filter(x => +x.properties.dn === top)) : [];
  return chips + '<p>' + (top ? '<b>' + RAIN[top - 1][1][0].toUpperCase() + RAIN[top - 1][1].slice(1) + ' risico</b>' + (st.length ? ' in ' + some(st) : '') + '.' : dayWord(dayO) + ' geen verhoogd risico.') + '</p>' + strip(RAIN.map(r => r[0]), top - 1, RAIN.map(r => r[1])) + '<p class="status">' + period(f[0]) + '</p>';
}

// ---------- menu: per soort in één woord hoe het ervoor staat ----------
export function levels(us) {
  const g = m => D.wwa?.f ? Math.max(0, ...groups(m).map(x => x.h[4])) : null, s = storms(), hu = Math.max(g('hur') ?? 0, s[0]?.kt >= 64 ? 3 : s.length ? 2 : (freshArea()[0]?.p || 0) >= 40 ? 1 : 0);
  return { tor: us?.tor ?? null, hur: D.pts?.f ? hu : null, win: g('win'), oth: g('oth') == null ? null : Math.max(g('oth'), us?.sv ? 2 : 0) };
}
export const WORD = l => l == null ? 'onbekend' : ['rustig', 'let op', 'actief', 'gevaar'][l];

// ---------- tekenen ----------
export function render(us, redraw, focus) {
  if (mode === 'tor') return;
  const [a, b] = mode === 'hur' ? [hurHtml(), seasonHtml()] : mode === 'win' ? [winHtml(), snowHtml()] : [othHtml(us), rainHtml()];
  const el = document.getElementById('stHead'), mo = document.getElementById('stMore'), open = mo.querySelector('details')?.open;
  el.innerHTML = a; mo.innerHTML = b; if (open) mo.querySelector('details').open = true;
  el.querySelectorAll('.hz').forEach(x => x.onclick = () => focus(shown[+x.dataset.i].box));
  document.getElementById('stDay')?.addEventListener('click', e => { const d = +e.target.dataset.d; if (d) { if (mode === 'win') dayW = d; else dayO = d; redraw(); } });
}
export function sourceLines() {
  const n = { wwa: 'NWS-waarschuwingen (kaart)', pts: 'Orkaancentrum (NHC)', ['wssi' + dayW]: 'Winterindex (WPC)', snow0: 'Sneeuwkans (WPC)', ['ero' + dayO]: 'Overstromingsrisico (WPC)' };
  return Object.entries(n).filter(([k]) => D[k]).map(([k, l]) => [l, { ...D[k], data: D[k].f }]);
}

// ---------- wat er op de kaart komt ----------
const fc = features => ({ type: 'FeatureCollection', features }), ft = (f, properties) => ({ type: 'Feature', geometry: f.geometry, properties });
export function mapSpec() {
  if (mode === 'tor') return null;
  const G = groups(mode), warn = [...G].reverse().flatMap(x => x.f.map(f => ft(f, { c: x.h[3], t: x.h[2] + (Date.parse(f.properties.ends) ? ', tot ' + at(Date.parse(f.properties.ends)) + ' onze tijd' : '') }))), wl = G.slice(0, 6).map(x => [x.h[3], x.h[2]]);
  const o = { mode, warn: fc(warn), area: fc([]), line: fc([]), pts: fc([]), wl, al: null };
  if (mode === 'win') { const f = D['wssi' + dayW]?.f || []; o.area = fc(IK.flatMap(k => f.filter(x => x.properties.impact === k).map(x => ft(x, { c: IMP[k][0], t: IMP[k][1][0].toUpperCase() + IMP[k][1].slice(1) + ' hinder door winterweer' })))); o.al = ['Hinder ' + dayWord(dayW).toLowerCase(), IK.map(k => [IMP[k][0], ['klein', 'matig', 'groot', 'extreem'][IK.indexOf(k)]])]; }
  if (mode === 'oth') { const f = [...(D['ero' + dayO]?.f || [])].sort((a, b) => a.properties.dn - b.properties.dn); o.area = fc(f.map(x => ft(x, { c: RAIN[x.properties.dn - 1]?.[0] || '#888', t: 'Overstromingsrisico door regen: ' + (RAIN[x.properties.dn - 1]?.[1] || '') }))); o.al = ['Regenrisico ' + dayWord(dayO).toLowerCase(), RAIN]; }
  if (mode === 'hur') {
    const s = storms();
    o.area = fc([...freshArea().map(a => ft(a.f, { c: a.p >= 70 ? '#e60000' : a.p >= 40 ? '#e69800' : '#eab308', t: a.p + '% kans op een tropische storm binnen 7 dagen' })), ...(D.cone?.f || []).map(f => ft(f, { c: '#94a3b8', t: 'Hier komt het midden van ' + esc(f.properties.stormname || 'de storm') + ' waarschijnlijk langs' }))]);
    const TC = { HWR: ['#dc143c', 'Orkaanwaarschuwing'], HWA: ['#d946ef', 'Orkaan mogelijk'], TWR: ['#1d4ed8', 'Waarschuwing tropische storm'], TWA: ['#eab308', 'Tropische storm mogelijk'] };
    o.line = fc([...(D.past?.f || []).map(f => ft(f, { c: '#64748b', w: 2 })), ...(D.track?.f || []).map(f => ft(f, { c: '#7b8ba1', w: 3 })), ...(D.coast?.f || []).map(f => { const c = TC[f.properties.tcww] || ['#888', '']; return ft(f, { c: c[0], w: 5, t: c[1] }); })]);
    o.pts = fc(s.flatMap(x => x.pts.filter(p => p.xy).map(p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p.xy }, properties: { c: CATC[catOf(p.kt)], n: p.tau === x.pts[0].tau ? x.name : '', now: p.tau === x.pts[0].tau, t: esc(x.name) + (p.tau === x.pts[0].tau ? ' nu: ' : ' ' + inTau(p.tau) + ': ') + kind(p.kt, p.type).toLowerCase() + (p.kt >= 64 ? ' categorie ' + catOf(p.kt) : '') + ', ' + Math.round(p.kt * KT / 5) * 5 + ' km/u' } }))));
    o.al = s.length ? ['Kracht', [[CATC[0], 'storm'], ...[1, 2, 3, 4, 5].map(i => [CATC[i], 'cat. ' + i])]] : ['Kans in 7 dagen', [['#eab308', 'klein'], ['#e69800', 'matig'], ['#e60000', 'groot']]];
    o.go = s[0]?.xy || null;
  }
  return o;
}
// Hoe snel opnieuw kijken? Waarschuwingen even leeg: na 6 seconden. Iets anders leeg en nog niet bevestigd: na 26 seconden.
export function recheck() {
  const t = NEED.filter(k => D[k]?.empty && !D[k].sure).map(k => Math.max(1e3, D[k].next - Date.now())); if (D.wwa?.error) t.push(6e3);
  return t.length ? Math.min(...t) : 0;
}
