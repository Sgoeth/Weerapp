// Weerpraatje en dagteksten uit vaste regels. Geen AI: dezelfde cijfers geven altijd dezelfde tekst.
import { MODELS } from './data.js';

const TZ = 'Europe/Amsterdam';
export const hm = ts => new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const ymd = ts => new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ });
export const weekday = (ts, style = 'long') => new Date(ts).toLocaleDateString('nl-NL', { weekday: style, timeZone: TZ });
export const dayLabel = ts => {
  const diff = Math.round((Date.parse(ymd(ts)) - Date.parse(ymd(Date.now()))) / 864e5);
  return diff === 0 ? 'vandaag' : diff === 1 ? 'morgen' : diff === 2 ? 'overmorgen' : weekday(ts);
};
// "15:00", "morgen 03:00", "zondag 15:00"
export const when = ts => {
  const d = dayLabel(ts), h = +hm(ts).slice(0, 2);
  if (d === 'morgen' && h < 6) return 'vannacht ' + hm(ts); // "morgen 03:00" leest als morgenmiddag-dag
  return (d === 'vandaag' ? '' : d + ' ') + hm(ts);
};
// "rond 15:00", "vannacht rond 03:00", "morgen rond 15:00"
export const about = ts => { const w = when(ts), i = w.lastIndexOf(' '); return i < 0 ? 'rond ' + w : w.slice(0, i) + ' rond ' + w.slice(i + 1); };
export const r0 = x => Math.round(x) === 0 ? 0 : Math.round(x); // geen "-0"
export const nl1 = x => x.toFixed(1).replace('.', ',');

export const BFT = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
export const bft = kmh => BFT.filter(v => kmh >= v).length;
const BFT_WORD = ['windstil', 'zwak', 'zwak', 'matig', 'matig', 'vrij krachtig', 'krachtig', 'hard', 'stormachtig', 'storm', 'zware storm', 'zeer zware storm', 'orkaan'];
export const bftWord = b => BFT_WORD[b];
export const DIR = ['N', 'NO', 'O', 'ZO', 'Z', 'ZW', 'W', 'NW'];
const DIR_LONG = ['noorden', 'noordoosten', 'oosten', 'zuidoosten', 'zuiden', 'zuidwesten', 'westen', 'noordwesten'];
export const dirI = deg => Math.round(((deg % 360) + 360) % 360 / 45) % 8;
export const dirLong = deg => DIR_LONG[dirI(deg)];

export const ICE = ['nee', 'kleine kans', 'kans', 'grote kans'];
export const STORM = ['geen', 'klein', 'kans', 'grote kans'];

const sum = (a, f) => a.reduce((s, x) => s + (f(x) ?? 0), 0);
const max = (a, f) => Math.max(...a.map(x => f(x) ?? -Infinity));
const min = (a, f) => Math.min(...a.map(x => f(x) ?? Infinity));
const wet = o => (o.pr ?? 0) >= 0.1;

function precipKind(a) {
  const snow = sum(a, o => o.snow), rain = sum(a, o => o.rain), showers = sum(a, o => o.showers);
  if (snow > 0.2 && snow * 7 >= rain + showers) return 'sneeuw';
  if (snow > 0.2) return 'regen en natte sneeuw';
  return showers > rain ? 'buien' : 'regen';
}
function intensity(mm) { return mm < 0.5 ? 'lichte ' : mm < 2.5 ? '' : mm < 6 ? 'flinke ' : 'zware '; }

// Druktendens over 3 uur, zoals op een barometer
export function pressureTrend(hours, i) {
  const a = hours[i], b = hours[i - 3];
  if (!a || !b || a.p == null || b.p == null) return { d: 0, word: 'onbekend', arrow: '' };
  const d = a.p - b.p, ad = Math.abs(d);
  const word = ad < 0.5 ? 'gelijk' : (d > 0 ? 'stijgend' : 'dalend') + (ad >= 3.5 ? ', snel' : ad < 1.5 ? ', langzaam' : '');
  return { d, word, arrow: ad < 0.5 ? '→' : d > 0 ? '↑' : '↓' };
}

// ---------- weerpraatje ----------
// Zin over de komende 2 uur uit de KNMI-radarverwachting (stappen van 5 minuten). Geeft null zonder radar.
function radarSentence(nc) {
  nc = (nc || []).filter(x => x.ts >= Date.now() - 5 * 60e3 && x.mm != null); // oude radarbeelden tellen niet mee
  if (nc.length < 12) return null;
  const isWet = x => x.mm >= 0.1, end = nc[nc.length - 1].ts, now = nc.slice(0, 3).some(isWet);
  const hhmm = ts => new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
  const peak = Math.max(...nc.map(x => x.mm)), word = intensity(peak) + 'regen';
  if (now) {
    const k = nc.findIndex((x, i) => i > 2 && !isWet(x) && nc.slice(i, i + 3).every(y => !isWet(y)));
    return { wet: true, end, main: 'Nu ' + word, sub: k > 0 ? 'droog rond ' + hhmm(nc[k].ts) : 'de komende 2 uur', text: 'Nu valt er ' + word + (k > 0 ? '. Volgens de radar is het rond ' + hhmm(nc[k].ts) + ' droog.' : ', en volgens de radar houdt dat de komende 2 uur aan.') };
  }
  const f = nc.find(isWet);
  return { wet: !!f, end, main: f ? 'Droog tot ' + hhmm(f.ts) : 'Droog', sub: f ? 'dan ' + word : 'de komende 2 uur, volgens de radar', text: f ? 'Volgens de radar droog tot ongeveer ' + hhmm(f.ts) + ', dan ' + word + '.' : 'Volgens de radar blijft het de komende 2 uur droog.' };
}
// Let op: de neerslag bij uur k is gevallen in het uur vóór k (zo levert Open-Meteo het).
const period = (H, label) => H === 1 ? 'het komende uur' : 'de komende ' + label;
const cap = t => t[0].toUpperCase() + t.slice(1);
export function story(model, i0, H, label, nc) {
  const hrs = model.hours, win = hrs.slice(i0, i0 + Math.max(H, 1) + 1);
  if (H >= 168) return storyDays(model, i0, H, label);

  const now = win[0], end = win[win.length - 1];
  const tmin = min(win, o => o.temp), tmax = max(win, o => o.temp), fmin = min(win, o => o.feel);
  const gmax = max(win, o => o.wg), wmax = max(win, o => o.ws), atMax = win.find(o => o.ws === wmax) || now;
  const total = sum(win.slice(1), o => o.pr), snowSum = sum(win.slice(1), o => o.snow);
  const ice = max(win, o => o.ice), storm = max(win, o => o.storm), vmin = min(win, o => o.vis);
  const popMax = max(win, o => o.pop ?? -1);
  const lit = win.filter(o => o.day), night = lit.length < 2, sky = night ? win : lit, cloud = sum(sky, o => o.cloud) / sky.length;
  const kind = precipKind(win.slice(1));

  // kop: het belangrijkste eerst
  let head;
  const code = ice >= 2 ? (snowSum > 0.2 ? 73 : 'warning') : snowSum > 0.2 ? 73 : storm >= 2 ? 95 : gmax >= 60 ? 'wind' : vmin < 1000 ? 45 : win.slice(1).some(wet) ? 61 : cloud < 35 ? 1 : cloud > 75 ? 3 : 2;
  if (ice >= 2) head = snowSum > 0.2 ? 'Sneeuw en kans op gladheid' : 'Kans op gladheid, kijk uit op de fiets';
  else if (snowSum > 0.2) head = 'Er valt sneeuw';
  else if (storm >= 2) head = 'Kans op onweer';
  else if (gmax >= 75) head = 'Zware windstoten, pas op met fietsen';
  else if (gmax >= 60) head = 'Veel wind met harde stoten';
  else if (vmin < 1000) head = 'Kans op mist';
  else if (!win.slice(1).some(wet)) head = tmin < 0 ? 'Droog, wel vorst' : cloud < 35 ? (night ? 'Droog en helder' : 'Droog en vaak zonnig') : cloud > 75 ? (night ? 'Droog en bewolkt' : 'Droog maar grijs') : 'Droog weer';
  else head = total < 1 ? 'Af en toe een beetje ' + (kind === 'buien' ? 'regen' : kind) : (kind === 'buien' ? 'Buien' : kind[0].toUpperCase() + kind.slice(1)) + ', neem een regenjas mee';

  const s = [];
  // neerslag in de tijd
  // rn[k] is de neerslag in het uur dat begint op win[k].ts
  const rn = win.slice(1), wetIdx = rn.map((o, k) => wet(o) ? k : -1).filter(k => k >= 0);
  const rs = radarSentence(nc), F = [];   // F: korte feiten met een icoon, voor wie niet de hele tekst leest
  let rain;
  if (rs) {
    rain = { main: rs.main, sub: rs.sub };
    // De eerste 2 uur weet de KNMI-radar het beter dan een model; daarna geeft het model de trend.
    s.push(rs.text);
    const later = rn.filter(o => o.ts - 3600e3 >= rs.end && wet(o));
    if (H > 2 && later.length && !rs.wet && rs.main === 'Droog') rain = { main: 'Droog tot ' + hm(later[0].ts - 3600e3), sub: 'daarna ' + intensity(max(later, o => o.pr)) + kind };
    if (H > 2 && later.length) s.push('Daarna geven de modellen ' + (rs.wet ? 'nog ' : '') + intensity(max(later, o => o.pr)) + kind + ', vooral ' + about(later[0].ts - 3600e3) + '.');
  } else if (!wetIdx.length) {
    rain = { main: 'Droog', sub: popMax >= 30 ? popMax + '% kans op een bui' : period(H, label) };
    s.push(cap(period(H, label)) + ' blijft het droog' + (popMax >= 30 ? ', al is er ' + popMax + '% kans op een bui.' : '.'));
  } else if (wetIdx[0] === 0) {
    const dry = rn.findIndex((o, k) => k > 0 && !wet(o) && (!rn[k + 1] || !wet(rn[k + 1])));
    rain = { main: 'Nu ' + (rn[0].snow > 0 ? 'sneeuw' : 'regen'), sub: dry > 0 ? 'droog ' + about(win[dry].ts) : 'dat houdt aan' };
    s.push('Op dit moment valt er ' + (rn[0].snow > 0 ? 'sneeuw' : 'regen') + '. ' +
      (dry > 0 ? cap(about(win[dry].ts)) + ' wordt het droog.' : 'Dat houdt ' + period(H, label) + ' aan.'));
  } else {
    rain = { main: 'Droog tot ' + about(win[wetIdx[0]].ts).replace('rond ', ''), sub: 'daarna ' + intensity(max(rn, o => o.pr)) + kind };
    s.push('Droog tot ' + about(win[wetIdx[0]].ts) + ', daarna ' + intensity(max(rn, o => o.pr)) + kind + '.');
  }
  if (total >= 0.3) rain.sub += ' · samen ' + (snowSum > 0.2 ? nl1(snowSum) + ' cm' : nl1(total) + ' mm');
  F.push({ icon: 'umbrella', ...rain });
  if (total >= 0.3) s.push('In totaal ' + (snowSum > 0.2 ? nl1(snowSum) + ' cm sneeuw' : nl1(total) + ' mm') + '.');

  // temperatuur
  const t = r0(tmin) === r0(tmax) ? 'De temperatuur blijft rond ' + r0(tmin) + ' graden' : 'De temperatuur ligt tussen ' + r0(tmin) + ' en ' + r0(tmax) + ' graden';
  F.unshift({ icon: 'thermometer', main: r0(tmin) === r0(tmax) ? 'Rond ' + r0(tmin) + '°' : r0(tmin) + ' tot ' + r0(tmax) + '°', sub: fmin < tmin - 2 ? 'voelt als ' + r0(fmin) + '°' : '' });
  F.push({ icon: 'wind', wd: atMax.wd, main: DIR[dirI(atMax.wd)] + ' ' + bft(wmax), sub: gmax >= 40 ? 'stoten tot ' + r0(gmax) + ' km/u' : bftWord(bft(wmax)) });
  s.push(t + (fmin < tmin - 2 ? ', door de wind voelt het als ' + r0(fmin) + '.' : '.'));

  // wind
  s.push('De wind komt uit het ' + dirLong(atMax.wd) + ', ' + bftWord(bft(wmax)) + ' (kracht ' + bft(wmax) + ')' +
    (gmax >= 40 ? ', met stoten tot ' + r0(gmax) + ' km/u.' : '.'));

  // luchtdruk: verandering over de periode, of de barometer als de periode kort is
  if (H >= 8) {
    const dp = (end.p ?? 0) - (now.p ?? 0);
    F.push({ icon: 'gauge', trend: dp, main: r0(now.p) + ' hPa', sub: dp <= -6 ? 'daalt flink, onrustiger' : dp <= -3 ? 'daalt, wisselvalliger' : dp >= 3 ? 'stijgt, rustiger' : 'blijft gelijk' });
    s.push(dp <= -6 ? 'De luchtdruk daalt flink: er komt onrustig weer aan.' : dp <= -3 ? 'De luchtdruk daalt: het weer wordt wisselvalliger.'
      : dp >= 6 ? 'De luchtdruk stijgt flink: het wordt rustiger.' : dp >= 3 ? 'De luchtdruk stijgt: het wordt rustiger.' : 'De luchtdruk verandert weinig.');
  } else {
    const pt = pressureTrend(hrs, i0);
    if (pt.d <= -3.5) { s.push('De luchtdruk daalt snel, de wind kan nog aantrekken.'); F.push({ icon: 'gauge', trend: pt.d, main: r0(now.p) + ' hPa', sub: 'daalt snel' }); }
  }
  if (ice >= 1) F.push({ icon: 'warning', warn: 1, main: cap(ICE[ice]) + ' op gladheid', sub: '' });
  if (storm >= 1) F.push({ icon: 'warning', warn: 1, main: storm === 1 ? 'Enkele onweersbui mogelijk' : 'Kans op onweer', sub: '' });
  if (vmin < 1000) F.push({ icon: 'eye', warn: 1, main: 'Plaatselijk mist', sub: 'zicht onder ' + (vmin < 200 ? '200 m' : '1 km') });
  if (ice >= 1 && head.indexOf('glad') < 0) s.push('Let op: ' + ICE[ice] + ' op gladheid.');
  if (storm === 1) s.push('Een enkele onweersbui is niet uitgesloten.');
  if (vmin < 1000 && head !== 'Kans op mist') s.push('Plaatselijk mist, zicht soms onder ' + (vmin < 200 ? '200 meter' : '1 kilometer') + '.');
  if (H >= 48) s.push(spreadNote(win));
  return { head, code, day: !night, text: s.filter(Boolean).join(' '), facts: F };
}

function spreadNote(win) {
  const late = win.slice(-12), sp = late.map(o => o.ens?.tsd).filter(x => x != null);
  if (!sp.length) return '';
  const a = sp.reduce((x, y) => x + y, 0) / sp.length;
  return a > 2 ? 'Aan het eind van de periode lopen de berekeningen uiteen, dus de details kunnen nog veranderen.' : '';
}

function storyDays(model, i0, H, label) {
  const ds = daySummaries(model).slice(0, H / 24);
  const wetDays = ds.filter(d => d.pr >= 1), dry = ds.filter(d => d.pr < 1);
  const frost = ds.filter(d => d.tmin < 0), windy = ds.filter(d => d.gmax >= 60);
  const tmaxs = ds.map(d => d.tmax);
  const firstHalf = tmaxs.slice(0, Math.ceil(tmaxs.length / 2)), secondHalf = tmaxs.slice(Math.ceil(tmaxs.length / 2));
  const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
  const trend = avg(secondHalf) - avg(firstHalf);
  const wettest = wetDays.slice().sort((a, b) => b.pr - a.pr)[0];
  const snowDays = ds.filter(d => d.snow > 0.2);

  const head = snowDays.length ? 'Kans op sneeuw in de komende ' + label
    : wetDays.length >= ds.length * 0.7 ? 'Wisselvallig, vaak nat'
    : wetDays.length <= ds.length * 0.3 ? (frost.length > 2 ? 'Vooral droog, nachten met vorst' : 'Vooral droog weer')
    : 'Afwisselend droog en nat';
  const s = [];
  s.push('Van de komende ' + ds.length + ' dagen zijn er ' + wetDays.length + ' met regen of sneeuw' +
    (wettest ? ', de natste is ' + weekday(wettest.ts) + ' ' + new Date(wettest.ts).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: TZ }) + ' (ongeveer ' + r0(wettest.pr) + ' mm).' : '.'));
  const lo = r0(Math.min(...tmaxs)), hi = r0(Math.max(...tmaxs));
  s.push('Overdag wordt het ' + (lo === hi ? 'rond ' + lo : lo + ' tot ' + hi) + ' graden' +
    (Math.abs(trend) >= 2 ? ', ' + (trend > 0 ? 'later in de periode zachter' : 'later in de periode kouder') + '.' : '.'));
  const F = [{ icon: 'drop', main: wetDays.length + ' van de ' + ds.length + ' dagen nat', sub: wettest ? 'natst: ' + weekday(wettest.ts) + ', ongeveer ' + r0(wettest.pr) + ' mm' : '' },
    { icon: 'thermometer', trend: trend, main: (lo === hi ? 'Rond ' + lo : lo + ' tot ' + hi) + '° overdag', sub: Math.abs(trend) >= 2 ? (trend > 0 ? 'later zachter' : 'later kouder') : 'weinig verandering' }];
  if (frost.length) F.push({ icon: 'snowflake', main: frost.length === 1 ? '1 nacht vorst' : frost.length + ' nachten vorst', sub: 'koudste ' + r0(Math.min(...frost.map(d => d.tmin))) + '°' });
  if (windy.length) F.push({ icon: 'wind', main: windy.length + (windy.length === 1 ? ' dag' : ' dagen') + ' harde stoten', sub: '60 km/u of meer' });
  if (frost.length) s.push(frost.length === 1 ? 'Eén nacht met lichte vorst.' : frost.length + ' nachten met vorst, de koudste tot ' + r0(Math.min(...frost.map(d => d.tmin))) + ' graden.');
  if (windy.length) s.push('Op ' + windy.length + (windy.length === 1 ? ' dag' : ' dagen') + ' stoten van 60 km/u of meer.');
  s.push(H > 168 ? 'Na een week is dit alleen een trend: de modellen lopen dan te ver uiteen voor details.' : 'Na een dag of vijf wordt de verwachting onzekerder.');
  const sunAvg = avg(ds.map(d => d.sun)), code = snowDays.length ? 73 : wetDays.length > ds.length * 0.3 ? 61 : sunAvg >= 60 ? 1 : sunAvg >= 30 ? 2 : 3;
  return { head, code, day: true, text: s.join(' '), facts: F };
}

// ---------- per dag ----------
export function daySummaries(model) {
  const byDay = new Map();
  for (const o of model.hours) { const k = ymd(o.ts); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(o); }
  const today = ymd(Date.now());
  const out = [];
  for (let [k, a] of byDay) {
    if (k < today || (k > today && a.length < 20)) continue; // gisteren en een halve laatste dag niet tonen
    if (k === today) { const t = Date.now() - 3600e3; const rest = a.filter(o => o.ts >= t); if (rest.length) a = rest; }
    const d = {
      key: k, ts: a[12]?.ts ?? a[0].ts, hours: a,
      tmin: min(a, o => o.temp), tmax: max(a, o => o.temp), pr: sum(a, o => o.pr), snow: sum(a, o => o.snow),
      gmax: max(a, o => o.wg), wmax: max(a, o => o.ws), wdir: a.find(o => o.ws === max(a, x => x.ws))?.wd,
      pop: max(a, o => o.pop ?? -1), ice: max(a, o => o.ice), storm: max(a, o => o.storm),
      sun: a.filter(o => o.day).reduce((s, o) => s + (100 - (o.cloud ?? 100)), 0) / Math.max(1, a.filter(o => o.day).length),
      wetHours: a.filter(wet).length
    };
    d.lead = out.length; // 0 = vandaag
    Object.assign(d, certainty(d));
    out.push(d);
  }
  return out;
}

// Zekerheid uit twee dingen: verschil tussen de drie modellen en de spreiding in het ensemble.
function certainty(d) {
  const per = MODELS.map(m => {
    const t = d.hours.map(o => o.m[m]?.temp).filter(x => x != null), p = d.hours.map(o => o.m[m]?.pr).filter(x => x != null), g = d.hours.map(o => o.m[m]?.wg).filter(x => x != null);
    return t.length >= Math.min(18, d.hours.length - 2) ? { model: m, tmin: Math.min(...t), tmax: Math.max(...t), pr: p.reduce((s, x) => s + x, 0), gmax: g.length ? Math.max(...g) : null } : null;
  }).filter(Boolean);
  const tsd = d.hours.map(o => o.ens?.tsd).filter(x => x != null);
  const ensSd = tsd.length ? tsd.reduce((s, x) => s + x, 0) / tsd.length : null;

  let tRange = null, rainSplit = false;
  if (per.length >= 2) {
    tRange = Math.max(...per.map(x => x.tmax)) - Math.min(...per.map(x => x.tmax));
    const cls = per.map(x => x.pr < 1 ? 0 : x.pr < 5 ? 1 : 2);
    rainSplit = Math.max(...cls) - Math.min(...cls) >= 2 || (cls.includes(0) && cls.includes(1) && Math.max(...per.map(x => x.pr)) >= 3);
  }
  const why = [];
  let score = 0; // 0 goed, 1 redelijk, 2 trend
  if (tRange != null) { if (tRange > 4) { score = 2; why.push('modellen verschillen ' + r0(tRange) + ' graden'); } else if (tRange > 2) { score = Math.max(score, 1); why.push('temperatuur verschilt ' + r0(tRange) + ' graden tussen modellen'); } }
  if (rainSplit) { score = Math.max(score, 1); why.push('modellen twijfelen over regen'); }
  if (ensSd != null) { if (ensSd > 3) { score = 2; why.push('grote spreiding in het ensemble'); } else if (ensSd > 1.6) score = Math.max(score, 1); }
  if (d.lead >= 7) { score = 2; if (!why.length) why.push('meer dan een week vooruit'); }
  else if (d.lead >= 4) score = Math.max(score, 1);
  if (per.length < 2 && d.lead >= 3) score = Math.max(score, 1);
  if (!why.length) why.push(per.length >= 2 ? 'modellen zijn het eens' : 'alleen één model beschikbaar');
  return { cert: ['goed', 'redelijk', 'trend'][score], why: why.join(', '), models: per };
}

export function dayLine(d) {
  const parts = [];
  if (d.snow > 0.2) parts.push(nl1(d.snow) + ' cm sneeuw');
  else if (d.pr >= 0.3) parts.push((d.pr < 1 ? 'beetje regen' : r0(d.pr) + ' mm ' + (d.hours.reduce((s, o) => s + (o.showers ?? 0), 0) > d.pr / 2 ? 'in buien' : 'regen')));
  else parts.push(d.sun > 60 ? 'droog, zonnig' : d.sun > 30 ? 'droog, af en toe zon' : 'droog, bewolkt');
  if (d.pop >= 0 && d.pr < 1) { if (d.pop >= 30) parts.push(d.pop + '% kans op een bui'); }
  parts.push(DIR[dirI(d.wdir ?? 0)] + ' ' + bft(d.wmax) + ' Bft' + (d.gmax >= 50 ? ', stoten ' + r0(d.gmax) + ' km/u' : ''));
  if (d.storm >= 2) parts.push('kans op onweer');
  if (d.ice >= 2) parts.push('kans op gladheid');
  return parts.join(' · ');
}

// Eén of twee woorden voor de dagregel
export function dayWord(d) {
  if (d.snow > 0.2) return 'sneeuw';
  if (d.storm >= 2) return 'onweersbuien';
  if (d.pr >= 5) return 'veel regen';
  if (d.pr >= 1) return d.hours.reduce((s, o) => s + (o.showers ?? 0), 0) > d.pr / 2 ? 'buien' : 'regen';
  if (d.pr >= 0.3) return 'beetje regen';
  return d.sun > 60 ? 'zonnig' : d.sun > 30 ? 'zon en wolken' : 'bewolkt';
}
