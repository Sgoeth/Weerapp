// Alkmaar-tab: praatje, tegels, grafiek (één onderwerp tegelijk), nu, per dag.
import { story, daySummaries, dayLine, dayWord, pressureTrend, dirLong, hm, when, weekday, dayLabel, r0, nl1, bft, bftWord, DIR, dirI, ICE, STORM } from './text.js';
import { MODEL_NAME, withRadar } from './data.js';
import { I, sky, windArrow, trend } from './icons.js';

const $ = id => document.getElementById(id);
// Kort op de knop (voluit in de kop erboven): zo passen alle 8 knoppen in beeld, even breed
const SHORT = { 1: '1', 3: '3', 8: '8', 12: '12', 24: '24', 48: '48', 168: '7 dg', 336: '14 dg' };
export const HOR = [['1 uur', 1], ['3 uur', 3], ['8 uur', 8], ['12 uur', 12], ['24 uur', 24], ['48 uur', 48], ['7 dagen', 168], ['14 dagen', 336]];
const TOPICS = [['Temperatuur', 'temp'], ['Neerslag', 'rain'], ['Wind', 'wind'], ['Luchtdruk', 'press']];
const TZ = 'Europe/Amsterdam';
let H = +(localStorage.getItem('weer:H') || 12), topic = localStorage.getItem('weer:topic') || 'temp', allDays = false, openDay = null;

const nowIndex = hours => { const t = Date.now(); let i = 0; while (i + 1 < hours.length && hours[i + 1].ts <= t) i++; return i; };
const age = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'net' : m < 60 ? m + ' min geleden' : m < 1440 ? Math.round(m / 60) + ' uur geleden' : Math.round(m / 1440) + ' dagen geleden'; };
const kv = rows => rows.map(([l, v, e]) => '<div><span>' + l + '</span><b>' + v + (e ? '<em>' + e + '</em>' : '') + '</b></div>').join('');
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

function uvWord(u) { return u < 3 ? 'laag' : u < 6 ? 'matig' : u < 8 ? 'hoog' : 'zeer hoog'; }
function visWord(m) { return m < 200 ? 'dichte mist' : m < 1000 ? 'mist' : m < 5000 ? 'nevelig' : m < 10000 ? 'redelijk' : 'goed'; }
function rhWord(r) { return r >= 95 ? 'verzadigd' : r >= 80 ? 'vochtig' : r >= 50 ? 'normaal' : 'droog'; }
function cloudWord(c) { return c < 15 ? 'onbewolkt' : c < 40 ? 'licht bewolkt' : c < 75 ? 'half bewolkt' : c < 95 ? 'zwaar bewolkt' : 'geheel bewolkt'; }
const fmtVis = m => m == null ? '–' : m >= 10000 ? 'meer dan 10 km' : m >= 1000 ? nl1(m / 1000) + ' km' : r0(m / 10) * 10 + ' m';

export function chips(el, items, isOn, click) {
  $(el).innerHTML = '';
  for (const [label, val, aria] of items) {
    const b = document.createElement('button'); b.textContent = label; if (aria) b.setAttribute('aria-label', aria); b.setAttribute('aria-pressed', isOn(val));
    b.onclick = () => click(val); $(el).appendChild(b);
  }
}

let last = null; // { state, extra }
export function renderNL(state, extra = {}) {
  last = { state, extra };
  $('horL').textContent = 'Vooruitkijken · ' + HOR.find(h => h[1] === H)[0];
  chips('hor', HOR.map(([l, v]) => [SHORT[v], v, l]), v => v === H, v => { H = v; localStorage.setItem('weer:H', v); renderNL(state, extra); });
  chips('topic', TOPICS, v => v === topic, v => { topic = v; localStorage.setItem('weer:topic', v); renderNL(state, extra); });
  sources(state, extra);
  warnings(extra.warnings, extra.loc); // ook zonder verwachting tonen
  if (!state?.model) return;
  const M = withRadar(state.model, extra.nowcast), i0 = nowIndex(M.hours), label = HOR.find(h => h[1] === H)[0];
  const n = M.now;
  $('nowT').textContent = r0(n.temp) + '°';
  $('nowF').textContent = 'voelt als ' + r0(n.feel) + '°';
  $('nowSky').innerHTML = sky(n.code, n.day !== 0);
  // trend: hoe warm over 3 uur, vergeleken met nu
  const in3 = M.hours[i0 + 3], dT = in3 ? in3.temp - n.temp : 0;
  $('nowTrend').hidden = !in3;
  $('nowTrend').innerHTML = trend(dT, 0.9) + (dT > 0.9 ? 'warmer' : dT < -0.9 ? 'kouder' : 'gelijk');
  $('nowTrend').setAttribute('aria-label', 'Over 3 uur ' + (dT > 0.9 ? 'warmer' : dT < -0.9 ? 'kouder' : 'ongeveer even warm') + ': ' + r0(in3?.temp ?? n.temp) + ' graden');
  const st = story(M, i0, H, label, extra.nowcast);
  $('head').innerHTML = (typeof st.code === 'string' ? I(st.code, st.code === 'warning' ? 'fill' : '', 'hs') : sky(st.code, st.day, 'sky hs')) + esc(st.head); $('head').classList.remove('skel'); $('talk').textContent = st.text;
  $('facts').innerHTML = (st.facts || []).map(f => '<div class="fact' + (f.warn ? ' fwarn' : '') + '">' + I(f.icon, '', 'fi') + '<span><b>' + esc(f.main) + '</b>' +
    (f.icon === 'wind' && f.wd != null ? windArrow(f.wd) : '') + (f.trend != null ? trend(f.trend, 1.5) : '') + (f.sub ? ' <span class="mute">' + esc(f.sub) + '</span>' : '') + '</span></div>').join('');
  hoursStrip(M, i0);
  dryWindow(M, i0, extra.nowcast);
  tiles(M, i0, label);
  chart(M, i0, label);
  nowCard(M, i0);
  daysCard(M);
}

// ---------- waarschuwingen (KNMI via MeteoAlarm, klaargezet door de GitHub-taak) ----------
const KNMI = '<a href="https://www.knmi.nl/nederland-nu/weer/waarschuwingen" target="_blank" rel="noopener">knmi.nl</a>';
// Afstand in km, voor wat alleen rond Alkmaar geldt (waarschuwingen Noord-Holland, zee bij Egmond)
export const kmTo = (loc, lat, lon) => loc ? Math.hypot((loc.lat - lat) * 111, (loc.lon - lon) * 111 * Math.cos(lat * Math.PI / 180)) : 0;
function warnings(w, loc) {
  const el = $('warn');
  if (!w) { el.innerHTML = ''; return; }
  const RANK = { rood: 3, oranje: 2, geel: 1 };
  const act = (w.items || []).filter(x => Date.parse(x.expires) > Date.now()).sort((a, b) => RANK[b.level] - RANK[a.level] || Date.parse(a.onset) - Date.parse(b.onset));
  // Altijd zeggen wanneer er voor het laatst is gekeken: de hulpstap op GitHub loopt soms uren achter
  if (kmTo(loc, 52.65, 4.85) > 60) { el.innerHTML = '<p class="wok neu">' + I('warning') + '<span>De app volgt alleen waarschuwingen voor Noord-Holland. ' + (loc.lat > 50.7 && loc.lat < 53.6 && loc.lon > 3.3 && loc.lon < 7.3 ? 'Voor deze plek: ' + KNMI : 'Kijk voor deze plek bij de weerdienst van dat land') + '.</span></p>'; return; }
  const at = +w.at, old = at && Date.now() - at > 8 * 36e5; // de hulpstap loopt meestal elke 3 tot 7 uur
  const checked = at ? (old ? ' <b>Let op: laatst gecontroleerd ' + esc(when(at)) + '.</b> Kijk bij twijfel op ' + KNMI + '.' : ' Gecontroleerd om ' + hm(at) + '.') : '';
  if (!act.length) {
    el.innerHTML = w.error && !w.items ? '<p class="wok neu">' + I('warning') + '<span>Waarschuwingen nu niet beschikbaar, kijk op ' + KNMI + '</span></p>' : old
      ? '<p class="wok old">' + I('warning', 'fill') + '<span>Geen code · <b>laatst gecheckt ' + esc(when(at)) + '</b> · kijk ook op ' + KNMI + '</span></p>'
      : '<p class="wok">' + I('check-circle', 'fill') + '<span>Geen waarschuwing voor Noord-Holland' + (at ? ' <span class="mute">· gecheckt ' + hm(at) + '</span>' : '') + '</span></p>';
    return;
  }
  el.innerHTML = act.map(x => '<details class="wcard ' + x.level + '"><summary><span class="wpill ' + x.level + '">Code ' + x.level + '</span><b>' + esc(x.event) + '</b> '
    + (Date.parse(x.onset) <= Date.now() ? 'nu, tot ' + esc(when(Date.parse(x.expires))) : esc(when(Date.parse(x.onset))) + ' tot ' + esc(when(Date.parse(x.expires)))) + '</summary>'
    + '<p>' + esc(x.text || x.headline || '') + '</p><p class="tag">Gebied: ' + esc(x.area || 'Noord-Holland') + '. Bron: ' + esc(x.sender || 'KNMI') + ' via MeteoAlarm.' + checked + '</p></details>').join('');
}

// ---------- droogvenster: komende 12 uur, per half uur ----------
function dryWindow(M, i0, nowcast) {
  // nowcast: [{ts, mm}] per 5 minuten uit de KNMI-radarverwachting (eerste 2 uur). Daarna uurwaarden van het model.
  const slots = [], t0 = Math.ceil(Date.now() / 18e5) * 18e5;
  for (let k = 0; k < 24; k++) {
    const a = t0 + k * 18e5, b = a + 18e5;
    let mm = null, src = 'model';
    if (nowcast?.length) {
      const in5 = nowcast.filter(x => x.ts >= a && x.ts < b);
      if (in5.length) { mm = in5.reduce((s, x) => s + x.mm, 0) / in5.length; src = 'radar'; } // mm/u gemiddeld
    }
    if (mm == null) { const h = M.hours.find(o => o.ts >= b) ; mm = h ? (h.pr ?? 0) : 0; }
    const hr = M.hours.find(o => o.ts >= b);
    slots.push({ a, mm, pop: hr?.pop ?? null, src });
  }
  const wet = s => s.mm >= 0.1 || (s.src === 'model' && s.pop != null && s.pop >= 60);
  const cls = s => !wet(s) ? 'd0' : s.mm < 0.5 ? 'd1' : s.mm < 2 ? 'd2' : 'd3';
  // langste droge periode die nu of straks begint
  let best = null, cur = null;
  slots.forEach((s, k) => { if (!wet(s)) { cur = cur || { from: k, to: k }; cur.to = k; if (!best || cur.to - cur.from > best.to - best.from) best = { ...cur }; } else cur = null; });
  let txt;
  if (!slots.some(wet)) txt = '<b>De komende 12 uur droog.</b> Fietsen kan wanneer je wilt.';
  else if (!best) txt = '<b>Geen droog moment</b> in de komende 12 uur. Neem een regenpak mee.';
  else {
    const from = slots[best.from].a, to = slots[best.to].a + 18e5;
    const nowDry = best.from === 0;
    txt = '<b>' + (nowDry ? 'Nu droog tot ' + hm(to) : 'Droog van ' + hm(from) + ' tot ' + hm(to)) + '</b>' +
      (best.to < 23 ? ', daarna ' + (slots[best.to + 1].mm >= 0.5 ? 'regen' : 'af en toe regen') + '.' : '.');
    const firstWet = slots.findIndex(wet);
    if (nowDry && firstWet > 0 && firstWet <= 2) txt += ' Wil je droog aankomen, vertrek dan nu.';
  }
  $('dry').innerHTML = '<div class="drystrip" role="img" aria-label="Droog en nat per half uur, komende 12 uur">' + slots.map(s => '<span class="' + cls(s) + '" title="' + hm(s.a) + '"></span>').join('') + '</div>' +
    '<div class="dryax"><span>nu</span><span>' + hm(t0 + 6 * 18e5) + '</span><span>' + hm(t0 + 12 * 18e5) + '</span><span>' + hm(t0 + 18 * 18e5) + '</span><span>' + hm(t0 + 24 * 18e5) + '</span></div>' +
    '<p class="sr">Droogvenster: ' + txt.replace(/<[^>]+>/g, '') + '</p>';
}

function tiles(M, i0, label) {
  if (H >= 168) {
    const ds = daySummaries(M).slice(0, H / 24), dd = d => weekday(d.ts, 'short') + ' ' + new Date(d.ts).toLocaleDateString('nl-NL', { day: 'numeric', timeZone: TZ });
    const pick = (f, hi) => ds.reduce((a, b) => (hi ? f(b) > f(a) : f(b) < f(a)) ? b : a);
    const warm = pick(d => d.tmax, 1), cold = pick(d => d.tmin, 0), wet = pick(d => d.pr, 1), windy = pick(d => d.gmax, 1);
    $('tilesH').textContent = 'Komende ' + label;
    return put([['Warmst', r0(warm.tmax) + '°', dd(warm), 'thermometer'], ['Koudst', r0(cold.tmin) + '°', dd(cold), 'snowflake'],
      ['Natst', wet.pr < 0.3 ? 'droog' : r0(wet.pr) + ' mm', wet.pr < 0.3 ? '' : dd(wet), 'drop'], ['Stoten', r0(windy.gmax), 'km/u, ' + dd(windy), 'wind']]);
  }
  const a = M.hours[Math.min(M.hours.length - 1, i0 + H)], n = M.hours[i0];
  const win = M.hours.slice(i0 + 1, i0 + H + 1), tot = win.reduce((s, o) => s + (o.pr ?? 0), 0), snow = win.reduce((s, o) => s + (o.snow ?? 0), 0);
  const dp = (a.p ?? 0) - (n.p ?? 0);
  $('tilesH').textContent = 'Over ' + label;
  const dt = a.temp - n.temp;
  put([['Temp', r0(a.temp) + '°' + trend(dt, 0.9), 'voelt ' + r0(a.feel) + '°', 'thermometer'],
    ['Regen', snow > 0.2 ? nl1(snow) : tot < 0.1 ? 'droog' : nl1(tot), snow > 0.2 ? 'cm sneeuw, samen' : tot < 0.1 ? 'tot dan' : 'mm, samen', snow > 0.2 ? 'snowflake' : 'umbrella'],
    ['Wind', DIR[dirI(a.wd)] + ' ' + bft(a.ws), windArrow(a.wd) + 'stoten ' + r0(a.wg), 'wind'],
    ['Druk', r0(a.p) + trend(dp, 2), dp > 2 ? 'stijgt' : dp < -2 ? 'daalt' : 'gelijk', 'gauge']]);
  function put(t) { $('tiles').innerHTML = t.map(([l, v, s, ic]) => '<div class="card"><span class="tl">' + I(ic, '', 'ti') + l + '</span><b>' + v + '</b><small>' + s + '</small></div>').join(''); }
}

// Eén onderwerp tegelijk, met een eigen schaal.
function chart(M, i0, label) {
  const span = H < 6 ? 6 : H;
  const s = M.hours.slice(i0, i0 + span + 1), n = s.length - 1;
  $('ct').textContent = 'Verloop, ' + (H < 6 ? 'komende 6 uur' : label);
  const W = 340, L = 30, R = 8, T = 24, B = 180, yAx = B + 18;
  const X = i => L + i / n * (W - L - R);
  const ticks = [];
  for (let i = 0; i <= n; i++) {
    const hh = +new Date(s[i].ts).toLocaleString('nl-NL', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ });
    if (span <= 12 ? hh % 2 === 0 : span <= 24 ? hh % 6 === 0 : span <= 48 ? hh % 12 === 0 : hh === 0) ticks.push(i);
  }
  const tickLabel = i => span <= 24 ? hm(s[i].ts) : span <= 48 ? (hm(s[i].ts) === '00:00' ? weekday(s[i].ts, 'short') : '12:00') : weekday(s[i].ts, 'short').slice(0, 2) + ' ' + new Date(s[i].ts).toLocaleDateString('nl-NL', { day: 'numeric', timeZone: TZ });
  const every = Math.ceil(ticks.length / 7);
  const temp = css('--temp'), wind = css('--wind'), press = css('--press');
  const cfg = {
    temp: { lines: [{ f: x => x.feel, c: temp, dash: 1 }, { f: x => x.temp, c: temp }], key: [['temperatuur', temp], ['voelt als', temp, 1]], unit: '°C' },
    rain: { bars: { f: x => x.pr }, pop: true, key: [['regen', css('--rain'), 'b'], ['sneeuw', css('--snow'), 'b'], ['kans %', css('--mute'), 1]], unit: 'mm' },
    wind: { lines: [{ f: x => x.wg, c: wind, dash: 1 }, { f: x => x.ws, c: wind }], key: [['wind', wind], ['stoten', wind, 1]], unit: 'km/u' },
    press: { lines: [{ f: x => x.p, c: press }], key: [['luchtdruk', press]], unit: 'hPa' }
  }[topic];

  const step = Math.max(1, Math.ceil(n / 60)), agg = [];
  if (cfg.bars) for (let i = 1; i <= n; i += step) { const grp = s.slice(i, i + step); agg.push({ i, v: grp.reduce((a, x) => a + (x.pr ?? 0), 0), sn: grp.some(x => x.snow > 0 && x.snow * 7 >= (x.pr ?? 0) / 2) }); }
  let vals = cfg.bars ? [0, Math.max(step > 1 ? 4 : 2, ...agg.map(a => a.v))] : cfg.lines.flatMap(l => s.map(l.f)).filter(v => v != null);
  if (!vals.length) vals = [0, 1];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (!cfg.bars) { const pad = Math.max(1, (hi - lo) * 0.12); lo = Math.floor(lo - pad); hi = Math.ceil(hi + pad); }
  const Y = v => B - (v - lo) / (hi - lo) * (B - T);
  let o = '<text x="0" y="10">' + cfg.unit + '</text>';
  const mid = (lo + hi) / 2;
  for (const v of [lo, mid, hi]) o += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/><text x="' + (L - 4) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + (Math.abs(v) < 10 && v % 1 ? nl1(v) : r0(v)) + '</text>';
  for (const i of ticks) o += '<line class="grid" x1="' + X(i) + '" x2="' + X(i) + '" y1="' + T + '" y2="' + B + '"/>';
  if (cfg.bars) {
    const bw = Math.max(1.5, (W - L - R) / (n / step + 1) - 2);
    for (const { i, v, sn } of agg) {
      if (v < 0.05) continue;
      const h = Math.max(2, B - Y(v));
      o += '<rect x="' + (X(i) - bw) + '" y="' + (B - h) + '" width="' + bw + '" height="' + h + '" rx="1.5" fill="' + (sn ? css('--snow') : css('--rain')) + '"/>';
    }
    if (s.some(x => x.pop != null)) { // kans als dunne lijn op een eigen 0–100%-schaal rechts
      const Yp = p => B - p / 100 * (B - T);
      o += '<polyline fill="none" stroke="' + css('--mute') + '" stroke-width="1.5" stroke-dasharray="2 3" points="' + s.map((x, i) => x.pop == null ? '' : X(i).toFixed(1) + ',' + Yp(x.pop).toFixed(1)).filter(Boolean).join(' ') + '"/>';
      o += '<text x="' + (W - R) + '" y="10" text-anchor="end">stippel: kans op neerslag</text>';
    }
    if (step > 1) o += '<text x="' + (L + 4) + '" y="' + (T + 12) + '">opgeteld per ' + step + ' uur</text>';
  }
  for (const l of cfg.lines || []) {
    const pts = s.map((x, i) => l.f(x) == null ? null : X(i).toFixed(1) + ',' + Y(l.f(x)).toFixed(1)).filter(Boolean).join(' ');
    o += '<polyline fill="none" stroke="' + l.c + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"' + (l.dash ? ' stroke-dasharray="4 3"' : '') + ' points="' + pts + '"/>';
  }
  ticks.forEach((i, k) => { if (k % every === 0) o += '<text x="' + X(i) + '" y="' + yAx + '" text-anchor="middle">' + tickLabel(i) + '</text>'; });
  if (H < 6) o += '<line class="now" x1="' + X(H) + '" x2="' + X(H) + '" y1="' + T + '" y2="' + B + '"/>';
  o += '<line class="cross" id="cross" x1="0" x2="0" y1="' + T + '" y2="' + B + '" visibility="hidden"/>';
  const names = { temp: 'temperatuur en gevoelstemperatuur', rain: 'neerslag', wind: 'wind en windstoten', press: 'luchtdruk' };
  $('chart').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + (yAx + 4) + '" role="img" aria-label="Grafiek van de ' + names[topic] + ' in ' + esc(M.place || 'Alkmaar') + '">' + o + '</svg>' +
    (cfg.key.length > 1 ? '<div class="key">' + cfg.key.map(([t, c, d]) => '<span><i class="' + (d === 'b' ? 'b' : d ? 'd' : '') + '" style="' + (d === 'b' ? 'background:' : 'color:') + c + '"></i>' + t + '</span>').join('') + '</div>' : '') +
    '<div class="tip" id="tip" hidden></div>' + table(s, span);

  const box = $('chart'), svg = box.querySelector('svg');
  const hide = () => { $('tip').hidden = true; $('cross').setAttribute('visibility', 'hidden'); };
  const show = e => {
    const r = svg.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width * W;
    if (fx < L - 6 || fx > W || e.clientY > r.bottom) return hide();
    const i = Math.max(0, Math.min(n, Math.round((fx - L) / (W - L - R) * n))), x = s[i];
    const cr = $('cross'); cr.setAttribute('x1', X(i)); cr.setAttribute('x2', X(i)); cr.setAttribute('visibility', 'visible');
    const tip = $('tip');
    tip.innerHTML = '<b>' + esc(when(x.ts)) + '</b><br>' + r0(x.temp) + ' °C (voelt ' + r0(x.feel) + ')<br>' + rainTxt(s[i + 1]) +
      '<br>' + DIR[dirI(x.wd)] + ' ' + bft(x.ws) + ' Bft, stoten ' + r0(x.wg) + ' km/u<br>' + r0(x.p) + ' hPa';
    tip.hidden = false;
    const px = X(i) / W * r.width, tw = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(r.width - tw, px - tw / 2)) + 'px'; tip.style.top = '20px';
  };
  box.onpointermove = show; box.onpointerdown = show; box.onpointerleave = hide;
}
const rainTxt = y => !y ? '' : (y.snow > 0 ? nl1(y.snow) + ' cm sneeuw' : y.pr >= 0.05 ? nl1(y.pr) + ' mm' : 'droog') + ' komend uur' + (y.radar ? ' (radar)' : y.pop != null ? ' (kans ' + y.pop + '%)' : '');

function table(s, span) {
  const step = span <= 12 ? 1 : span <= 48 ? 3 : 6;
  let t = '<details class="tbl"><summary>Toon als tabel</summary><table><thead><tr><th>Tijd</th><th>°C</th><th>Neerslag</th><th>Wind</th><th>hPa</th></tr></thead><tbody>';
  for (let i = 0; i < s.length - 1; i += step) {
    const x = s[i], grp = s.slice(i + 1, i + 1 + step), pr = grp.reduce((a, y) => a + (y.pr ?? 0), 0);
    t += '<tr><td>' + esc(when(x.ts)) + '</td><td>' + r0(x.temp) + '</td><td>' + (pr < 0.05 ? '–' : nl1(pr) + ' mm') + '</td><td>' + DIR[dirI(x.wd)] + ' ' + bft(x.ws) + ', ' + r0(x.wg) + '</td><td>' + r0(x.p) + '</td></tr>';
  }
  return t + '</tbody></table><p class="tag">Neerslag: opgeteld over ' + (step === 1 ? 'het uur' : 'de ' + step + ' uur') + ' na het tijdstip. Wind: richting, Beaufort, stoten in km/u.</p></details>';
}

function nowCard(M, i0) {
  const n = M.now, h = M.hours[i0], next = M.hours[i0 + 1] || h, pt = pressureTrend(M.hours, i0);
  const day = M.days.find(d => dayLabel(d.ts) === 'vandaag') || M.days[0];
  const type = (next.snow ?? 0) > 0 ? 'sneeuw' : (next.showers ?? 0) > (next.rain ?? 0) ? 'bui' : 'regen';
  const sunT = s => s == null ? '–' : hm(s * 1000);
  const main = [
    ['Wind', DIR[dirI(n.wd)] + ' ' + bft(n.ws) + ' Bft', bftWord(bft(n.ws))],
    ['Windstoten', r0(n.wg) + ' km/u', ''],
    ['Luchtdruk', r0(n.p) + ' ' + pt.arrow, pt.word === 'onbekend' ? 'hPa' : pt.word.split(',')[0]],
    ['Kans op regen', next.pop == null ? '–' : next.pop + '%', 'komend uur'],
    ['Zicht', fmtVis(h.vis), h.vis == null ? '' : visWord(h.vis)],
    ['Zon', sunT(day?.sunrise) + '–' + sunT(day?.sunset), 'op en onder']
  ];
  const chip = (ic, txt, aria) => '<span class="nchip" role="img" aria-label="' + aria + '">' + ic + '<span aria-hidden="true">' + txt + '</span></span>';
  $('nowLine').innerHTML = [chip(windArrow(n.wd), DIR[dirI(n.wd)] + ' ' + bft(n.ws), 'Wind uit het ' + dirLong(n.wd) + ', kracht ' + bft(n.ws)),
    chip(I('wind'), 'stoten ' + r0(n.wg), 'Windstoten ' + r0(n.wg) + ' km/u'),
    next.radar ? chip(I('umbrella'), (next.pr ?? 0) < 0.05 ? 'droog' : nl1(next.pr) + ' mm', 'Volgens de radar de rest van dit uur ' + ((next.pr ?? 0) < 0.05 ? 'droog' : nl1(next.pr) + ' millimeter')) : next.pop == null ? '' : chip(I('umbrella'), next.pop + '%', 'Kans op regen komend uur ' + next.pop + ' procent'),
    chip(I('eye'), h.vis >= 10000 ? '>10 km' : fmtVis(h.vis), 'Zicht ' + fmtVis(h.vis))].join('');
  $('nowMain').innerHTML = main.map(([l, v, e]) => '<div>' + l + '<b>' + v + '</b>' + e + '</div>').join('');
  $('now').innerHTML = kv([
    ['Temperatuur', r0(n.temp) + ' °C'], ['Gevoelstemperatuur', r0(n.feel) + ' °C'],
    ['Neerslag dit uur', (next.pr ?? 0) < 0.05 ? 'droog' : nl1(next.pr) + ' mm', (next.pr ?? 0) >= 0.05 ? type : ''],
    ['Windsnelheid', r0(n.ws) + ' km/u'],
    ['Luchtdruk', r0(n.p) + ' hPa', pt.word === 'onbekend' ? '' : pt.word + ' (' + (pt.d >= 0 ? '+' : '') + nl1(pt.d) + ' in 3 uur)'],
    ['Onweer', STORM[h.storm], 'uit ECMWF en ICON'],
    ['Bewolking', r0(n.cloud) + '%', cloudWord(n.cloud)],
    ['Luchtvochtigheid', r0(n.rh) + '%', rhWord(n.rh)],
    ['Dauwpunt', r0(h.dew) + ' °C'],
    ['Gladheid', ICE[h.ice], 'afgeleid uit temperatuur, dauwpunt en neerslag'],
    ['Sneeuwdek', h.sd >= 0.005 ? r0(h.sd * 100) + ' cm' : 'geen'],
    ['UV-index', h.uv == null ? '–' : nl1(h.uv), h.uv == null ? '' : uvWord(h.uv) + (day?.uvmax != null ? ', vandaag max ' + nl1(day.uvmax) : '')]
  ]);
}

function daysCard(M) {
  const ds = daySummaries(M), shown = allDays ? ds : ds.slice(0, 7);
  const lo = Math.min(...shown.map(d => d.tmin)), hi = Math.max(...shown.map(d => d.tmax)), span = Math.max(1, hi - lo);
  $('days').innerHTML = shown.map((d, k) => {
    const lbl = dayLabel(d.ts), dl = lbl === 'vandaag' ? 'Vandaag' : lbl === 'morgen' ? 'Morgen' : weekday(d.ts, 'short') + ' ' + new Date(d.ts).toLocaleDateString('nl-NL', { day: 'numeric', timeZone: TZ });
    const mm = d.snow > 0.2 ? nl1(d.snow) + ' cm' : d.pr >= 0.3 ? (d.pr < 1 ? nl1(d.pr) : r0(d.pr)) + ' mm' : '';
    const open = openDay === d.key;
    const ic = d.snow > 0.2 ? 'cloud-snow' : d.storm >= 2 ? 'cloud-lightning' : d.pr >= 1 ? 'cloud-rain' : d.pr >= 0.3 ? 'cloud-rain' : d.sun >= 60 ? 'sun' : d.sun >= 30 ? 'cloud-sun' : 'cloud';
    return '<button class="dayrow" data-k="' + d.key + '" aria-expanded="' + open + '"><span class="dn">' + dl + '</span>' + I(ic, 'duotone', 'sky dsky s-' + ic) + '<span class="sr">' + dayWord(d) + '</span>' +
      '<span class="tlo">' + r0(d.tmin) + '°</span><span class="rng" aria-hidden="true"><i style="left:' + ((d.tmin - lo) / span * 100).toFixed(1) + '%;width:' + Math.max(4, (d.tmax - d.tmin) / span * 100).toFixed(1) + '%"></i></span><span class="tt">' + r0(d.tmax) + '°</span>' +
      '<span class="mm">' + (mm ? I(d.snow > 0.2 ? 'snowflake' : 'drop', d.snow > 0.2 ? '' : 'fill') + mm.replace(' mm', '') : '') + '</span><span class="dot ' + d.cert + '" title="zekerheid: ' + d.cert + '"></span></button>' +
      (open ? '<div class="daydet">' + esc(dayLine(d)) + '<br>Zekerheid <b>' + d.cert + '</b>: ' + esc(d.why) + '.' + modelTable(d) + '</div>' : '');
  }).join('') + '<p class="tag" style="margin-top:6px">Balkje: laagste tot hoogste temperatuur · druppel: regen in mm · bolletje: zekerheid (<span class="dot goed" style="display:inline-block"></span> goed, <span class="dot redelijk" style="display:inline-block"></span> redelijk, <span class="dot trend" style="display:inline-block"></span> trend). Tik op een dag voor meer.</p>';
  for (const b of $('days').querySelectorAll('.dayrow')) b.onclick = () => { openDay = openDay === b.dataset.k ? null : b.dataset.k; daysCard(M); };
  $('moreDays').textContent = allDays ? 'Toon 7 dagen' : 'Toon 14 dagen';
  $('moreDays').onclick = () => { allDays = !allDays; daysCard(M); };
}

function modelTable(d) {
  if (!d.models?.length) return '';
  return '<table><thead><tr><th>Model</th><th>min / max</th><th>neerslag</th><th>stoten</th></tr></thead><tbody>' +
    d.models.map(m => '<tr><td>' + MODEL_NAME[m.model] + '</td><td>' + r0(m.tmin) + ' / ' + r0(m.tmax) + '°</td><td>' + nl1(m.pr) + ' mm</td><td>' + (m.gmax == null ? '–' : r0(m.gmax) + ' km/u') + '</td></tr>').join('') +
    '</tbody></table>';
}

function sources(state, extra) {
  const line = (name, s, what) => {
    if (!s || (!s.data && !s.error)) return '';
    const cls = s.error ? (s.data ? 'old' : 'fail') : 'ok';
    const txt = s.error ? (s.data ? 'niet bereikbaar (' + esc(s.error) + '), laatste van ' + hm(s.at) : 'niet bereikbaar: ' + esc(s.error)) : 'bijgewerkt ' + hm(s.at) + ', ' + age(s.at);
    return '<div><span class="' + cls + '">' + name + '<br><span class="tag">' + what + '</span></span><span style="text-align:right">' + txt + '</span></div>';
  };
  const S = extra.sources || {};
  $('src').innerHTML = line('Verwachting', state?.fc, 'Open-Meteo: KNMI, ECMWF, ICON') + line('Kans op neerslag en zekerheid', state?.ens, 'Open-Meteo ensembles: ICON en ECMWF') +
    Object.values(S).map(x => line(x.name, x.s, x.what)).join('');
  const st = $('status'), fc = state?.fc;
  if (!fc) return;
  if (fc.error && fc.data) { st.className = 'status bad'; st.textContent = 'Geen nieuwe gegevens (' + fc.error + '). Verwachting van ' + when(fc.at) + '.'; }
  else if (fc.error) { st.className = 'status bad'; st.textContent = 'Kon niet laden: ' + fc.error + '.'; }
  else { st.className = 'status'; st.textContent = 'Bijgewerkt ' + hm(fc.at); }
  // een bron die uitvalt, ook melden bovenaan
  const down = Object.values(S).filter(x => x.s?.error).map(x => x.name[0].toLowerCase() + x.name.slice(1));
  if (down.length && !fc.error) st.textContent += ' · ' + (down.length > 1 ? down.length + ' bronnen niet bereikbaar, zie Bronnen onderaan' : down[0] + ' niet bereikbaar');
}

// Uurstrook: 24 uur vooruit, opzij te vegen. Regen als staafje (neerslag in dat uur).
function hoursStrip(M, i0) {
  const s = M.hours.slice(i0, i0 + 25), mx = Math.max(2, ...s.map(o => o.pr ?? 0));
  $('hours').classList.toggle('dry', !s.slice(1).some(o => (o.pr ?? 0) >= 0.05)); // de hele dag droog: geen lege staafjes
  $('hours').innerHTML = s.slice(0, 24).map((o, k) => {
    const nx = s[k + 1] || o, mm = nx.pr ?? 0, sn = (nx.snow ?? 0) > 0;
    const t = k === 0 ? 'nu' : new Date(o.ts).toLocaleTimeString('nl-NL', { hour: '2-digit', timeZone: TZ });
    const mid = k > 0 && hm(o.ts) === '00:00';
    return '<div class="hr' + (mid ? ' mid' : '') + '"><span class="' + (mid ? 'dn' : 'mute') + '">' + (mid ? weekday(o.ts, 'short') : t) + '</span>' + sky(o.code, o.day !== 0, 'sky hsk') + '<b>' + r0(o.temp) + '°</b>' +
      '<span class="hb">' + (mm >= 0.05 ? '<i class="' + (sn ? 'sn' : '') + '" style="height:' + Math.min(36, 6 + mm / mx * 30).toFixed(0) + 'px"></i>' : '<i class="dry"></i>') + '</span>' +
      '<span class="hmm">' + (mm >= 0.05 ? nl1(mm) : '') + '</span></div>';
  }).join('');
}

export const rerenderNL = () => last && renderNL(last.state, last.extra);
