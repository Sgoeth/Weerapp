import { load, LOC } from './data.js';
import { story, daySummaries, dayLine, pressureTrend, hm, when, weekday, dayLabel, r0, nl1, bft, bftWord, DIR, dirI, ICE, STORM } from './text.js';

const $ = id => document.getElementById(id);
const HOR = [['1 uur', 1], ['3 uur', 3], ['8 uur', 8], ['12 uur', 12], ['24 uur', 24], ['48 uur', 48], ['7 dagen', 168], ['14 dagen', 336]];
let H = +(localStorage.getItem('weer:H') || 12), state = null;

// ---------- kleurstand ----------
function applyTheme(v) { v ? document.documentElement.dataset.theme = v : delete document.documentElement.dataset.theme; }
applyTheme(localStorage.getItem('weer:theme') || '');
function chips(el, items, isOn, click) {
  $(el).innerHTML = '';
  for (const [label, val] of items) {
    const b = document.createElement('button'); b.textContent = label; b.setAttribute('aria-pressed', isOn(val));
    b.onclick = () => click(val); $(el).appendChild(b);
  }
}
function controls() {
  const th = document.documentElement.dataset.theme || '';
  chips('theme', [['Automatisch', ''], ['Licht', 'light'], ['Donker', 'dark']], v => v === th, v => {
    localStorage.setItem('weer:theme', v); applyTheme(v); render();
  });
  chips('hor', HOR, v => v === H, v => { H = v; localStorage.setItem('weer:H', v); render(); });
}

// ---------- hulpjes ----------
const nowIndex = hours => { const t = Date.now(); let i = 0; while (i + 1 < hours.length && hours[i + 1].ts <= t) i++; return i; };
const age = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'net' : m < 60 ? m + ' min geleden' : m < 1440 ? Math.round(m / 60) + ' uur geleden' : Math.round(m / 1440) + ' dagen geleden'; };
const kv = rows => rows.map(([l, v, e]) => '<div><span>' + l + '</span><b>' + v + (e ? '<em>' + e + '</em>' : '') + '</b></div>').join('');
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function uvWord(u) { return u < 3 ? 'laag' : u < 6 ? 'matig' : u < 8 ? 'hoog' : 'zeer hoog'; }
function visWord(m) { return m < 200 ? 'dichte mist' : m < 1000 ? 'mist' : m < 5000 ? 'nevelig' : m < 10000 ? 'redelijk' : 'goed'; }
function rhWord(r) { return r >= 95 ? 'verzadigd' : r >= 80 ? 'vochtig' : r >= 50 ? 'normaal' : 'droog'; }
function cloudWord(c) { return c < 15 ? 'onbewolkt' : c < 40 ? 'licht bewolkt' : c < 75 ? 'half bewolkt' : c < 95 ? 'zwaar bewolkt' : 'geheel bewolkt'; }
const fmtVis = m => m == null ? '–' : m >= 10000 ? 'meer dan 10 km' : m >= 1000 ? nl1(m / 1000) + ' km' : r0(m / 10) * 10 + ' m';

// ---------- tekenen ----------
function render() {
  controls();
  if (!state?.model) return;
  const M = state.model, i0 = nowIndex(M.hours), label = HOR.find(h => h[1] === H)[0];
  const st = story(M, i0, H, label);
  $('head').textContent = st.head; $('head').classList.remove('skel'); $('talk').textContent = st.text;
  tiles(M, i0, label);
  chart(M, i0, label);
  nowCard(M, i0);
  daysCard(M);
  sources();
}

function tiles(M, i0, label) {
  if (H >= 168) return tilesDays(M, label);
  const a = M.hours[Math.min(M.hours.length - 1, i0 + H)], n = M.hours[i0];
  const win = M.hours.slice(i0 + 1, i0 + H + 1), tot = win.reduce((s, o) => s + (o.pr ?? 0), 0), snow = win.reduce((s, o) => s + (o.snow ?? 0), 0);
  const dp = (a.p ?? 0) - (n.p ?? 0);
  const t = [
    ['Over ' + label, r0(a.temp) + ' °C', 'voelt als ' + r0(a.feel) + ' °C'],
    [H >= 168 ? 'Neerslag in totaal' : 'Neerslag tot dan', snow > 0.2 ? nl1(snow) + ' cm' : tot < 0.1 ? 'droog' : nl1(tot) + ' mm', a.pop != null && H < 168 ? 'kans op dat uur ' + a.pop + '%' : snow > 0.2 ? 'sneeuw' : ''],
    ['Wind dan', DIR[dirI(a.wd)] + ' ' + bft(a.ws), bftWord(bft(a.ws)) + ', stoten ' + r0(a.wg) + ' km/u'],
    ['Luchtdruk dan', r0(a.p) + ' ' + (dp > 2 ? '↑' : dp < -2 ? '↓' : '→'), 'hPa, ' + (dp >= 0 ? '+' : '') + r0(dp) + ' t.o.v. nu']
  ];
  $('tiles').innerHTML = t.map(([l, v, s]) => '<div class="card">' + l + '<b>' + v + '</b><small>' + s + '</small></div>').join('');
}

function tilesDays(M, label) {
  const ds = daySummaries(M).slice(0, H / 24), dd = d => weekday(d.ts, 'short') + ' ' + new Date(d.ts).toLocaleDateString('nl-NL', { day: 'numeric', timeZone: 'Europe/Amsterdam' });
  const pick = (f, hi) => ds.reduce((a, b) => (hi ? f(b) > f(a) : f(b) < f(a)) ? b : a);
  const warm = pick(d => d.tmax, 1), cold = pick(d => d.tmin, 0), wet = pick(d => d.pr, 1), windy = pick(d => d.gmax, 1);
  const t = [
    ['Warmste dag', r0(warm.tmax) + ' °C', dd(warm)],
    ['Koudste nacht', r0(cold.tmin) + ' °C', dd(cold)],
    ['Natste dag', wet.pr < 0.3 ? 'droog' : r0(wet.pr) + ' mm', wet.pr < 0.3 ? 'alle ' + ds.length + ' dagen' : dd(wet)],
    ['Hardste wind', r0(windy.gmax) + ' km/u', 'stoten, ' + dd(windy)]
  ];
  $('tiles').innerHTML = t.map(([l, v, s]) => '<div class="card">' + l + '<b>' + v + '</b><small>' + s + '</small></div>').join('');
}

// Vier rijen onder elkaar, elk met een eigen schaal (geen dubbele assen).
function chart(M, i0, label) {
  const span = H < 6 ? 6 : H;
  const s = M.hours.slice(i0, i0 + span + 1), n = s.length - 1;
  $('ct').textContent = 'Verloop in Alkmaar, ' + (H < 6 ? 'komende 6 uur' : label);
  const W = 340, L = 30, R = 8, RH = 80, GAP = 30, rows = 4, top = 4;
  const X = i => L + i / n * (W - L - R);
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  let o = '';

  // tijdas: rasterlijnen op handige momenten
  const ticks = [];
  for (let i = 0; i <= n; i++) {
    const d = new Date(s[i].ts), hh = +d.toLocaleString('nl-NL', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' });
    if (span <= 12 ? hh % 2 === 0 : span <= 24 ? hh % 6 === 0 : span <= 48 ? hh % 12 === 0 : hh === 0) ticks.push(i);
  }
  const tickLabel = i => span <= 24 ? hm(s[i].ts) : span <= 48 ? (hm(s[i].ts) === '00:00' ? weekday(s[i].ts, 'short') : '12:00') : weekday(s[i].ts, 'short').slice(0, 2) + ' ' + new Date(s[i].ts).toLocaleDateString('nl-NL', { day: 'numeric', timeZone: 'Europe/Amsterdam' });
  const every = Math.ceil(ticks.length / 7);

  function row(k, title, unit, lines, bars) {
    const y0 = top + k * (RH + GAP) + 22, y1 = y0 + RH - 18;
    const step = Math.max(1, Math.ceil(n / 60)), agg = [];
    if (bars) for (let i = 1; i <= n; i += step) { const grp = s.slice(i, i + step); agg.push({ i, v: grp.reduce((a, x) => a + (bars.f(x) ?? 0), 0), sn: grp.some(x => x.snow > 0 && x.snow * 7 >= (x.pr ?? 0) / 2) }); }
    let vals = bars ? [0, Math.max(step > 1 ? 4 : 2, ...agg.map(a => a.v))] : lines.flatMap(l => s.map(l.f)).filter(v => v != null);
    if (!vals.length) vals = [0, 1]; // model levert deze waarde niet
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (!bars) { const pad = Math.max(1, (hi - lo) * 0.12); lo = Math.floor(lo - pad); hi = Math.ceil(hi + pad); }
    const Y = v => y1 - (v - lo) / (hi - lo) * (y1 - y0);
    let g = '<text class="ttl" x="0" y="' + (y0 - 9) + '">' + title + '</text>';
    for (const v of [lo, hi]) g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/><text x="' + (L - 4) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + r0(v) + '</text>';
    for (const i of ticks) g += '<line class="grid" x1="' + X(i) + '" x2="' + X(i) + '" y1="' + y0 + '" y2="' + y1 + '"/>';
    if (bars) {
      const bw = Math.max(1.5, (W - L - R) / (n / step + 1) - 2);
      for (const { i, v, sn } of agg) {
        if (v < 0.05) continue;
        const y = Y(v), h = Math.max(2, y1 - y);
        g += '<rect x="' + (X(i) - bw) + '" y="' + (y1 - h) + '" width="' + bw + '" height="' + h + '" rx="1.5" fill="' + (sn ? css('--snow') : css('--rain')) + '"/>';
      }
      if (step > 1) g += '<text x="' + (W - R) + '" y="' + (y0 - 9) + '" text-anchor="end">opgeteld per ' + step + ' uur</text>';
    }
    for (const l of lines) {
      const pts = s.map((x, i) => l.f(x) == null ? null : X(i).toFixed(1) + ',' + Y(l.f(x)).toFixed(1)).filter(Boolean).join(' ');
      g += '<polyline fill="none" stroke="' + l.c + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"' + (l.dash ? ' stroke-dasharray="4 3"' : '') + ' points="' + pts + '"/>';
    }
    return g;
  }
  const temp = css('--temp'), wind = css('--wind'), press = css('--press');
  o += row(0, 'Temperatuur °C', '°C', [{ f: x => x.feel, c: temp, dash: 1 }, { f: x => x.temp, c: temp }]);
  o += row(1, 'Neerslag mm', 'mm', [], { f: x => x.pr });
  o += row(2, 'Wind km/u', 'km/u', [{ f: x => x.wg, c: wind, dash: 1 }, { f: x => x.ws, c: wind }]);
  o += row(3, 'Luchtdruk hPa', 'hPa', [{ f: x => x.p, c: press }]);
  const yAx = top + rows * (RH + GAP) - 4;
  ticks.forEach((i, k) => { if (k % every === 0) o += '<text x="' + X(i) + '" y="' + yAx + '" text-anchor="middle">' + tickLabel(i) + '</text>'; });
  if (H < 6) o += '<line class="now" x1="' + X(H) + '" x2="' + X(H) + '" y1="' + top + '" y2="' + (yAx - 14) + '"/>';
  o += '<line class="cross" id="cross" x1="0" x2="0" y1="' + top + '" y2="' + (yAx - 14) + '" visibility="hidden"/>';
  const HT = yAx + 6;

  $('chart').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + HT + '" role="img" aria-label="Grafiek van temperatuur, neerslag, wind en luchtdruk in Alkmaar">' + o + '</svg>' +
    '<div class="key"><span><i style="color:' + temp + '"></i>temperatuur</span><span><i class="d" style="color:' + temp + '"></i>voelt als</span>' +
    '<span><i class="b" style="background:' + css('--rain') + '"></i>regen</span><span><i class="b" style="background:' + css('--snow') + '"></i>sneeuw</span>' +
    '<span><i style="color:' + wind + '"></i>wind</span><span><i class="d" style="color:' + wind + '"></i>stoten</span></div>' +
    '<div class="tip" id="tip" hidden></div>' + table(s, span);

  // aanraken of zweven: waarden op dat moment
  const box = $('chart'), svg = box.querySelector('svg');
  const show = e => {
    const r = svg.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width * W;
    if (fx < L - 6 || fx > W) return hide();
    const i = Math.max(0, Math.min(n, Math.round((fx - L) / (W - L - R) * n))), x = s[i];
    const cr = $('cross'); cr.setAttribute('x1', X(i)); cr.setAttribute('x2', X(i)); cr.setAttribute('visibility', 'visible');
    const tip = $('tip');
    tip.innerHTML = '<b>' + esc(when(x.ts)) + '</b><br>' + r0(x.temp) + ' °C (voelt ' + r0(x.feel) + ')<br>' +
      rainTxt(s[i + 1]) +
      '<br>' + DIR[dirI(x.wd)] + ' ' + bft(x.ws) + ' Bft, stoten ' + r0(x.wg) + ' km/u<br>' + r0(x.p) + ' hPa';
    tip.hidden = false;
    const px = X(i) / W * r.width, tw = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(r.width - tw, px - tw / 2)) + 'px';
    tip.style.top = '30px';
  };
  const hide = () => { $('tip').hidden = true; $('cross').setAttribute('visibility', 'hidden'); };
  box.onpointermove = show; box.onpointerdown = show; box.onpointerleave = hide;
}

// neerslag in het uur dat begint op het gekozen moment
const rainTxt = y => !y ? '' : (y.snow > 0 ? nl1(y.snow) + ' cm sneeuw' : y.pr >= 0.05 ? nl1(y.pr) + ' mm' : 'droog') + ' komend uur' + (y.pop != null ? ' (kans ' + y.pop + '%)' : '');

// Dezelfde cijfers als tabel, voor schermlezers en wie liever getallen leest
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
  const day = M.days.find(d => new Date(d.ts).toDateString() === new Date().toDateString()) || M.days[0];
  const type = (next.snow ?? 0) > 0 ? 'sneeuw' : (next.showers ?? 0) > (next.rain ?? 0) ? 'bui' : 'regen';
  const sunT = s => s == null ? '–' : hm(s * 1000);
  const fb = next.pop; // kans op neerslag in het komende uur
  const rows = [
    ['Temperatuur', r0(n.temp) + ' °C'],
    ['Gevoelstemperatuur', r0(n.feel) + ' °C'],
    ['Neerslag dit uur', (next.pr ?? 0) < 0.05 ? 'droog' : nl1(next.pr) + ' mm', (next.pr ?? 0) >= 0.05 ? type : ''],
    ['Kans op neerslag', fb == null ? 'niet beschikbaar' : fb + '%', 'komend uur'],
    ['Hagel', 'nog niet gekoppeld', 'komt van het KNMI (fase 3)'],
    ['Wind', DIR[dirI(n.wd)] + ' ' + bft(n.ws) + ' Bft', r0(n.ws) + ' km/u, ' + bftWord(bft(n.ws))],
    ['Windstoten', r0(n.wg) + ' km/u'],
    ['Luchtdruk', r0(n.p) + ' hPa ' + pt.arrow, pt.word === 'onbekend' ? '' : pt.word + ' (' + (pt.d >= 0 ? '+' : '') + nl1(pt.d) + ' in 3 uur)'],
    ['Onweer', STORM[h.storm], 'uit ECMWF en ICON'],
    ['Bliksem', 'nog niet gekoppeld', 'komt van het KNMI (fase 3)'],
    ['Bewolking', r0(n.cloud) + '%', cloudWord(n.cloud)],
    ['Luchtvochtigheid', r0(n.rh) + '%', rhWord(n.rh)],
    ['Dauwpunt', r0(h.dew) + ' °C'],
    ['Zicht', fmtVis(h.vis), h.vis == null ? '' : visWord(h.vis)],
    ['Gladheid', ICE[h.ice], 'afgeleid uit temperatuur, dauwpunt en neerslag'],
    ['Sneeuwdek', h.sd ? r0(h.sd * 100) + ' cm' : 'geen'],
    ['UV-index', h.uv == null ? '–' : nl1(h.uv), h.uv == null ? '' : uvWord(h.uv) + (day?.uvmax != null ? ', vandaag max ' + nl1(day.uvmax) : '')],
    ['Zon op', sunT(day?.sunrise)], ['Zon onder', sunT(day?.sunset)]
  ];
  $('now').innerHTML = kv(rows);
}

function daysCard(M) {
  const ds = daySummaries(M);
  $('days').innerHTML = ds.map(d => {
    const lbl = dayLabel(d.ts), dl = lbl === 'vandaag' || lbl === 'morgen' ? lbl : weekday(d.ts, 'short');
    return '<div class="day"><div class="d">' + dl[0].toUpperCase() + dl.slice(1) + '<small>' + new Date(d.ts).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' }) + '</small></div>' +
      '<div><span class="t">' + r0(d.tmin) + ' / ' + r0(d.tmax) + ' °C</span><div class="s">' + esc(dayLine(d)) + '</div></div>' +
      '<span class="badge ' + d.cert + '">' + d.cert + '</span><div class="why">' + esc(d.why) + '</div></div>';
  }).join('');
}

function sources() {
  const line = (name, s, what) => {
    if (!s || (!s.data && !s.error)) return '';
    const cls = s.error ? (s.data ? 'old' : 'fail') : 'ok';
    const txt = s.error ? (s.data ? 'niet bereikbaar (' + esc(s.error) + '), laatste van ' + hm(s.at) : 'niet bereikbaar: ' + esc(s.error)) : 'bijgewerkt ' + hm(s.at) + ', ' + age(s.at);
    return '<div><span class="' + cls + '">' + name + '<br><span class="tag">' + what + '</span></span><span style="text-align:right">' + txt + '</span></div>';
  };
  $('src').innerHTML = line('Verwachting', state.fc, 'Open-Meteo: KNMI, ECMWF, ICON') + line('Kans op neerslag en zekerheid', state.ens, 'Open-Meteo ensembles: ICON en ECMWF');
  const st = $('status');
  if (state.fc.error && state.fc.data) { st.className = 'status bad'; st.textContent = 'Geen nieuwe gegevens (' + state.fc.error + '). Je ziet de verwachting van ' + when(state.fc.at) + '.'; }
  else if (state.fc.error) { st.className = 'status bad'; st.textContent = 'De verwachting kon niet worden geladen: ' + state.fc.error + '.'; }
  else { st.className = 'status'; st.textContent = 'Bijgewerkt om ' + hm(state.fc.at) + ' · ' + LOC.name + ' (' + String(LOC.lat).replace('.', ',') + ', ' + String(LOC.lon).replace('.', ',') + ')'; }
}

async function refresh(force) {
  state = await load(force);
  if (!state.model) { controls(); sources(); $('head').textContent = 'Geen gegevens'; $('talk').textContent = 'Er zijn nog geen gegevens bewaard en de bron is niet bereikbaar. Probeer het later opnieuw.'; return; }
  render();
}

controls();
refresh();
// Terug in de app: ververs als de gegevens oud zijn (load() bepaalt of het echt nodig is)
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, 10 * 60e3);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
addEventListener('online', () => refresh(true));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* geen offline-modus, de app werkt verder gewoon */ });
