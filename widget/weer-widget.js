// Weer Alkmaar: widgets voor Scriptable (iPhone).
// Klein, middel, groot en vergrendelscherm. Zelfde bronnen als de weerapp; geen sleutels nodig.
// Andere plek: houd de widget ingedrukt > Wijzig widget > Parameter, bijvoorbeeld: 52.37,4.90,Amsterdam
const APP = 'https://sgoeth.github.io/Weerapp/';
const KNMI = 'https://anonymous.api.dataplatform.knmi.nl/wms/adaguc-server';

// ---------- plek ----------
let LAT = 52.632, LON = 4.748, NAME = 'Alkmaar';
const par = (args.widgetParameter || '').split(',').map(s => s.trim());
if (par.length >= 2 && !isNaN(+par[0]) && !isNaN(+par[1])) { LAT = +par[0]; LON = +par[1]; NAME = par[2] || 'Hier'; }

// ---------- kleuren (licht / donker, zoals de app) ----------
const C = (l, d) => Color.dynamic(new Color(l), new Color(d));
const BG = C('#D8F4F1', '#06302E'), INK = C('#0A2B2B', '#E8FBF9'), MUTE = C('#33585A', '#A8D1CD'), LINE = C('#0A2B2B', '#E8FBF9');
const LEVEL = { geel: '#E9C51D', oranje: '#F08A1C', rood: '#D0362F' };

// ---------- hulpjes ----------
const pad = n => String(n).padStart(2, '0');
const hm = ts => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const r0 = x => Math.round(x) === 0 ? 0 : Math.round(x);
const nl1 = x => x.toFixed(1).replace('.', ',');
const mm = x => x < 1 ? nl1(x) : String(r0(x));
const BFT = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118], bft = k => BFT.filter(v => k >= v).length;
const DIR = ['N', 'NO', 'O', 'ZO', 'Z', 'ZW', 'W', 'NW'], dir = d => DIR[Math.round(((d % 360) + 360) % 360 / 45) % 8];
const DAYS = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
const word = v => v < 0.5 ? 'lichte regen' : v < 2.5 ? 'regen' : v < 6 ? 'flinke regen' : 'zware regen';

async function json(url, t = 15) { const r = new Request(url); r.timeoutInterval = t; return r.loadJSON(); }
async function text(url, t = 15) { const r = new Request(url); r.timeoutInterval = t; return r.loadString(); }

// ---------- gegevens ----------
async function forecast() {
  const q = 'latitude=' + LAT + '&longitude=' + LON + '&timezone=Europe%2FAmsterdam&timeformat=unixtime&forecast_days=6&models=knmi_seamless,ecmwf_ifs025'
    + '&current=temperature_2m,apparent_temperature,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
    + '&hourly=temperature_2m,precipitation,snowfall,wind_gusts_10m,cloud_cover,visibility,weather_code'
    + '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,weather_code';
  const j = await json('https://api.open-meteo.com/v1/forecast?' + q);
  // eerst het KNMI-model, waar dat ophoudt ECMWF (net als de app)
  const pick = (o, k) => o[k + '_knmi_seamless'] ?? o[k + '_ecmwf_ifs025'] ?? o[k];
  const col = (o, k) => { const a = o[k + '_knmi_seamless'] || [], b = o[k + '_ecmwf_ifs025'] || []; return o.time.map((_, i) => a[i] ?? b[i] ?? null); };
  const H = j.hourly, D = j.daily;
  return {
    now: { temp: pick(j.current, 'temperature_2m'), feel: pick(j.current, 'apparent_temperature'), ws: pick(j.current, 'wind_speed_10m'), wd: pick(j.current, 'wind_direction_10m'), wg: pick(j.current, 'wind_gusts_10m') },
    hours: H.time.map((t, i) => ({ ts: t * 1000, temp: col(H, 'temperature_2m')[i], pr: col(H, 'precipitation')[i], snow: col(H, 'snowfall')[i], wg: col(H, 'wind_gusts_10m')[i], cloud: col(H, 'cloud_cover')[i], vis: col(H, 'visibility')[i], code: col(H, 'weather_code')[i] })),
    days: D.time.map((t, i) => ({ ts: t * 1000, tmax: col(D, 'temperature_2m_max')[i], tmin: col(D, 'temperature_2m_min')[i], pr: col(D, 'precipitation_sum')[i], snow: col(D, 'snowfall_sum')[i], code: col(D, 'weather_code')[i] }))
  };
}
// KNMI-radarverwachting voor deze plek, per 5 minuten (mm per uur)
async function nowcast() {
  const caps = await text(KNMI + '?DATASET=radar_forecast&SERVICE=WMS&REQUEST=GetCapabilities');
  const m = caps.match(/<Dimension name="reference_time"[^>]*default="([^"]+)"/); if (!m) return null;
  const ref = Date.parse(m[1]), iso = ts => new Date(ts).toISOString().replace('.000', '');
  const x = LON * 20037508.34 / 180, y = Math.log(Math.tan((90 + LAT) * Math.PI / 360)) * 6378137;
  const q = 'DATASET=radar_forecast&SERVICE=WMS&VERSION=1.3.0&REQUEST=GetFeatureInfo&LAYERS=precipitationfc&QUERY_LAYERS=precipitationfc&CRS=EPSG:3857'
    + '&BBOX=' + [x - 500, y - 500, x + 500, y + 500].join(',') + '&WIDTH=2&HEIGHT=2&I=1&J=1&INFO_FORMAT=application/json'
    + '&TIME=' + iso(ref) + '/' + iso(ref + 2 * 36e5) + '&DIM_REFERENCE_TIME=' + iso(ref);
  const j = await json(KNMI + '?' + q);
  const s = Object.values(j?.[0]?.data || {})[0] || {};
  // KNMI geeft soms 'inf' of 'Infinity' als waarde: die punten slaan we over
  return Object.entries(s).map(([t, v]) => ({ ts: Date.parse(t), mm: Math.max(0, parseFloat(v) || 0) })).filter(x => isFinite(x.mm) && x.mm < 300);
}
async function warnings() {
  const j = await json(APP + 'data/hulp.json?t=' + Date.now());
  const R = { rood: 3, oranje: 2, geel: 1 };
  const act = (j?.waarschuwingen?.data || []).filter(x => Date.parse(x.expires) > Date.now()).sort((a, b) => R[b.level] - R[a.level]);
  return act[0] || null;
}

// Alles ophalen; wat niet lukt, komt uit de vorige keer (met die tijd erbij). Nooit cijfers verzinnen.
const fm = FileManager.local(), CACHE = fm.joinPath(fm.documentsDirectory(), 'weer-widget-' + LAT + ',' + LON + '.json');
async function data() {
  const old = fm.fileExists(CACHE) ? JSON.parse(fm.readString(CACHE)) : {};
  const [f, n, w] = await Promise.allSettled([forecast(), inNL() ? nowcast() : Promise.resolve(null), warnings()]);
  const out = {
    fc: f.status === 'fulfilled' ? { at: Date.now(), v: f.value } : old.fc,
    nc: n.status === 'fulfilled' && n.value ? { at: Date.now(), v: n.value } : old.nc,
    warn: w.status === 'fulfilled' ? { at: Date.now(), v: w.value } : old.warn
  };
  if (f.status === 'fulfilled') fm.writeString(CACHE, JSON.stringify(out));
  return out;
}
function inNL() { return LAT > 50.6 && LAT < 53.7 && LON > 3.2 && LON < 7.3; }

// ---------- tekst, zoals in de app ----------
// Radar alleen als die vers genoeg is: minstens een uur vooruit
const radar = D => { const nc = (D.nc?.v || []).filter(x => x.ts >= Date.now() - 5 * 60e3); return nc.length >= 12 ? nc : null; };
// Neerslag in het uur vóór h.ts: radar waar die dat hele uur dekt, anders het model
function hourRain(D, h) {
  const nc = radar(D); if (!nc) return h.pr ?? 0;
  const pts = nc.filter(x => x.ts > h.ts - 36e5 && x.ts <= h.ts);
  // lopend uur: alleen wat nog komt, en dat zegt de radar
  return nc[0].ts < h.ts && nc[nc.length - 1].ts >= h.ts - 5 * 60e3 ? pts.reduce((a, x) => a + x.mm, 0) / 12 : h.pr ?? 0;
}
function rainLine(D) {
  const nc = radar(D);
  if (nc) {
    const end = nc[nc.length - 1].ts, span = end - Date.now() > 100 * 60e3 ? 'de komende 2 uur' : 'tot minstens ' + hm(end);
    const wet = x => x.mm >= 0.1, peak = Math.max(...nc.map(x => x.mm));
    if (nc.slice(0, 3).some(wet)) {
      const k = nc.findIndex((x, i) => i > 2 && !wet(x) && nc.slice(i, i + 3).every(y => !wet(y)));
      return 'Nu ' + word(peak) + (k > 0 ? ', droog rond ' + hm(nc[k].ts) : ', ' + span);
    }
    const f = nc.find(wet);
    return f ? 'Droog tot ' + hm(f.ts) + ', dan ' + word(peak) : span[0].toUpperCase() + span.slice(1) + ' droog';
  }
  // geen radar: uit het model (neerslag bij uur k valt in het uur ervoor)
  const hs = D.fc.v.hours.filter(h => h.ts > Date.now()).slice(0, 12), f = hs.findIndex(h => (h.pr ?? 0) >= 0.1);
  if (f < 0) return 'De komende 12 uur droog';
  return f === 0 ? 'Nu ' + word(hs[0].pr) : 'Droog tot ongeveer ' + hm(hs[f].ts - 36e5) + ', dan ' + word(Math.max(...hs.slice(f).map(h => h.pr)));
}
function headline(D) {
  const w = D.fc.v.hours.filter(h => h.ts > Date.now()).slice(0, 12);
  const g = Math.max(...w.map(h => h.wg ?? 0)), tot = w.reduce((a, h) => a + hourRain(D, h), 0), sn = w.reduce((a, h) => a + (h.snow ?? 0), 0);
  const tmin = Math.min(...w.map(h => h.temp)), cl = w.reduce((a, h) => a + (h.cloud ?? 0), 0) / w.length, vmin = Math.min(...w.map(h => h.vis ?? 99999));
  if (sn > 0.2) return 'Er valt sneeuw';
  if (w.some(h => h.code >= 95)) return 'Kans op onweer';
  if (g >= 75) return 'Zware windstoten';
  if (g >= 60) return 'Veel wind met harde stoten';
  if (vmin < 1000) return 'Kans op mist';
  if (tot < 0.1) return tmin < 0 ? 'Droog, wel vorst' : cl < 35 ? 'Droog en vaak zonnig' : cl > 75 ? 'Droog maar grijs' : 'Droog weer';
  const f = w.find(h => hourRain(D, h) >= 0.1), soon = !f || f.ts - 36e5 <= Date.now() + 30 * 60e3;
  const what = tot < 1 ? 'een beetje regen' : 'regen';
  return soon ? (tot < 1 ? 'Af en toe een beetje regen' : 'Regen, neem een regenjas mee') : 'Vanaf ongeveer ' + hm(f.ts - 36e5) + ' ' + what;
}
function dayWord(d) {
  if (d.snow > 0.2) return 'sneeuw';
  if (d.code >= 95) return 'onweer';
  if (d.pr >= 5) return 'veel regen'; if (d.pr >= 1) return 'regen'; if (d.pr >= 0.3) return 'beetje regen';
  return d.code <= 1 ? 'zonnig' : d.code === 2 ? 'zon en wolken' : d.code === 45 || d.code === 48 ? 'mist' : 'bewolkt';
}

// ---------- tekenen ----------
function t(st, s, size, weight = 'regular', color = INK) {
  const x = st.addText(s);
  x.font = { bold: Font.boldRoundedSystemFont, semibold: Font.semiboldRoundedSystemFont, medium: Font.mediumRoundedSystemFont, heavy: Font.heavyRoundedSystemFont }[weight]?.(size) ?? Font.regularRoundedSystemFont(size);
  x.textColor = color; return x;
}
// Regenbalk voor de komende 2 uur: blauw licht, donkerblauw matig, geel/oranje/rood zwaar
function rainBar(nc, w, h) {
  const dc = new DrawContext(); dc.size = new Size(w, h); dc.opaque = false; dc.respectScreenScale = true;
  const n = nc.length, gap = 2, bw = (w - gap * (n - 1)) / n;
  nc.forEach((x, i) => {
    const v = x.mm, hh = v < 0.1 ? 3 : Math.max(5, Math.min(1, Math.log(v / 0.1 + 1) / Math.log(41)) * h);
    dc.setFillColor(v < 0.1 ? new Color('#7f8f99', .45) : new Color(v < 0.5 ? '#82C3FF' : v < 2 ? '#2873E6' : v < 5 ? '#F5C22D' : v < 10 ? '#F5871A' : '#DC282D'));
    const p = new Path(); p.addRoundedRect(new Rect(i * (bw + gap), h - hh, bw, hh), 1.5, 1.5); dc.addPath(p); dc.fillPath();
  });
  return dc.getImage();
}
function stamp(w, D) {
  const at = D.fc?.at; const s = w.addStack(); s.addSpacer();
  const old = at && Date.now() - at > 90 * 60e3;
  t(s, (old ? 'laatst ' : 'bijgewerkt ') + (at ? hm(at) : '–'), 10, old ? 'semibold' : 'regular', old ? new Color(LEVEL.oranje) : MUTE).textOpacity = old ? 1 : .8;
}
function warnPill(st, D) {
  const x = D.warn?.v; if (!x) return;
  const p = st.addStack(); p.backgroundColor = new Color(LEVEL[x.level] || LEVEL.geel); p.cornerRadius = 9; p.setPadding(2, 7, 2, 7);
  const tx = t(p, 'Code ' + x.level + ': ' + (x.event || '').toLowerCase(), 11, 'bold', x.level === 'geel' ? new Color('#0A2B2B') : Color.white()); tx.lineLimit = 1;
}
function nowBlock(st, D, big) {
  const n = D.fc.v.now;
  t(st, NAME, 13, 'semibold', MUTE).lineLimit = 1;
  t(st, r0(n.temp) + '°', big ? 44 : 40, 'bold');
  const l = t(st, 'voelt als ' + r0(n.feel) + '° · ' + dir(n.wd) + ' ' + bft(n.ws) + (big ? ' Bft' : ''), 12, 'regular', MUTE); l.lineLimit = 1; l.minimumScaleFactor = .8;
  if (big) t(st, 'stoten ' + r0(n.wg) + ' km/u', 12, 'regular', MUTE);
}
function rainBlock(st, D, w) {
  const nc = (radar(D) || []).slice(0, 24);
  if (!nc.length) return;
  st.addImage(rainBar(nc, w, 26)).imageSize = new Size(w, 26);
  const ax = st.addStack(); ax.size = new Size(w, 0);
  [0, 1, 2].forEach(k => { if (k) ax.addSpacer(); const i = Math.min(nc.length - 1, k * 12); t(ax, k ? hm(nc[i].ts) : 'nu', 9.5, 'regular', MUTE); });
}

function small(w, D) {
  nowBlock(w, D, false); w.addSpacer(4);
  const r = t(w, rainLine(D), 13, 'semibold'); r.lineLimit = 3; r.minimumScaleFactor = .8;
  warnPill(w, D); w.addSpacer(); stamp(w, D);
}
function medium(w, D) {
  const row = w.addStack(); row.layoutHorizontally();
  const a = row.addStack(); a.layoutVertically(); a.size = new Size(135, 0); nowBlock(a, D, true); a.addSpacer(4); warnPill(a, D);
  row.addSpacer(10);
  const b = row.addStack(); b.layoutVertically();
  t(b, radar(D) ? 'Regen volgens de radar' : 'Regen', 13, 'semibold');
  const r = t(b, rainLine(D), 12, 'regular', MUTE); r.lineLimit = 2; b.addSpacer(6);
  if (radar(D)) rainBlock(b, D, 170); else { const h = t(b, headline(D), 12, 'semibold'); h.lineLimit = 2; }
  w.addSpacer(); stamp(w, D);
}
function large(w, D) {
  const row = w.addStack(); row.layoutHorizontally();
  const a = row.addStack(); a.layoutVertically(); a.size = new Size(130, 0); nowBlock(a, D, true);
  row.addSpacer(10);
  const b = row.addStack(); b.layoutVertically();
  const h = t(b, headline(D), 15, 'bold'); h.lineLimit = 2; h.minimumScaleFactor = .85;
  const r = t(b, rainLine(D), 12, 'regular', MUTE); r.lineLimit = 2; b.addSpacer(4); warnPill(b, D);
  w.addSpacer(8); rainBlock(w, D, 300);
  w.addSpacer(10);
  // komende 12 uur, per 2 uur: temperatuur en neerslag in die 2 uur
  const hs = D.fc.v.hours, i0 = hs.findIndex(x => x.ts > Date.now()), hr = w.addStack(); hr.layoutHorizontally();
  for (let k = 1; k <= 6; k++) {
    const x = hs[i0 + k * 2 - 1]; if (!x) break;
    const p = hourRain(D, x) + (hs[i0 + k * 2 - 2] ? hourRain(D, hs[i0 + k * 2 - 2]) : 0);
    const c = hr.addStack(); c.layoutVertically(); c.centerAlignContent(); c.size = new Size(50, 0);
    t(c, hm(x.ts), 10.5, 'regular', MUTE).centerAlignText(); t(c, r0(x.temp) + '°', 15, 'bold').centerAlignText(); t(c, p < 0.1 ? 'droog' : mm(p) + ' mm', 10.5, 'regular', MUTE).centerAlignText();
    if (k < 6) hr.addSpacer();
  }
  w.addSpacer(10);
  // volgende dagen (alleen dagen waarvoor het model echt cijfers heeft)
  const today = new Date().toDateString();
  D.fc.v.days.filter(d => new Date(d.ts).toDateString() !== today && d.tmax != null && d.tmin != null).slice(0, 5).forEach((d, k) => {
    const s = w.addStack(); s.layoutHorizontally(); s.centerAlignContent();
    const dd = new Date(d.ts), lbl = k === 0 ? 'Morgen' : DAYS[dd.getDay()] + ' ' + dd.getDate();
    const a1 = s.addStack(); a1.size = new Size(66, 0); t(a1, lbl, 13, 'semibold');
    const a2 = s.addStack(); a2.size = new Size(104, 0); t(a2, dayWord(d), 13, 'regular', MUTE).lineLimit = 1;
    s.addSpacer(); t(s, r0(d.tmin) + ' / ' + r0(d.tmax) + '°', 13, 'semibold');
    const a3 = s.addStack(); a3.size = new Size(58, 0); a3.addSpacer(); t(a3, d.snow > 0.2 ? nl1(d.snow) + ' cm' : d.pr >= 0.3 ? mm(d.pr) + ' mm' : '', 13, 'regular', MUTE);
    w.addSpacer(5);
  });
  w.addSpacer(); stamp(w, D);
}
// Vergrendelscherm: iOS kleurt dit zelf (grijstinten)
function lockCircle(w, D) {
  w.addAccessoryWidgetBackground = true;
  const s = w.addStack(); s.layoutVertically(); s.centerAlignContent();
  t(s, r0(D.fc.v.now.temp) + '°', 20, 'bold', Color.white()).centerAlignText();
  const nc = (D.nc?.v || []).filter(x => x.ts >= Date.now() - 5 * 60e3), wet = nc.slice(0, 3).some(x => x.mm >= 0.1) || (nc.length < 12 && (D.fc.v.hours.find(h => h.ts > Date.now())?.pr ?? 0) >= 0.1);
  t(s, wet ? 'regen' : 'droog', 10, 'medium', Color.white()).centerAlignText();
}
function lockRect(w, D) {
  const n = D.fc.v.now;
  t(w, NAME + ' ' + r0(n.temp) + '°', 14, 'bold', Color.white()).lineLimit = 1;
  t(w, rainLine(D), 12, 'regular', Color.white()).lineLimit = 1;
  t(w, dir(n.wd) + ' ' + bft(n.ws) + ' · stoten ' + r0(n.wg) + (D.warn?.v ? ' · code ' + D.warn.v.level : ''), 12, 'regular', Color.white()).lineLimit = 1;
}

async function build(fam) {
  const D = await data(), w = new ListWidget();
  w.url = APP; w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);
  if (!D.fc) { t(w, 'Nog geen weergegevens. Controleer de verbinding.', 13, 'semibold'); w.backgroundColor = BG; return w; }
  if (fam === 'accessoryCircular') lockCircle(w, D);
  else if (fam === 'accessoryRectangular') lockRect(w, D);
  else if (fam === 'accessoryInline') t(w, r0(D.fc.v.now.temp) + '° · ' + rainLine(D), 12);
  else {
    w.backgroundColor = BG; w.setPadding(14, 15, 10, 15);
    (fam === 'large' || fam === 'extraLarge' ? large : fam === 'medium' ? medium : small)(w, D);
  }
  return w;
}

const fam = config.widgetFamily || 'medium';
const widget = await build(fam);
if (config.runsInWidget) Script.setWidget(widget);
else if (fam === 'small') await widget.presentSmall(); else if (fam === 'large') await widget.presentLarge(); else await widget.presentMedium();
Script.complete();
