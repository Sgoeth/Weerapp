// SynthScope: zie wat je S-1 en T-8 doen.
// Live golf, spectrogram, spectrum, vorm herkennen, A/B vergelijken, beat-view en opnemen.
// Deze webversie is het werkende prototype voor de latere iPhone-app.
const $ = (id) => document.getElementById(id);
const NOTES_S = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const NOTES_F = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const nn = (m) => (S.names === 'flat' ? NOTES_F : NOTES_S)[(m + 1200) % 12] + (Math.floor(m / 12) - 1);
const USB_HINT = /s-?1|t-?8|roland|usb|aira/i;

// ---------- instellingen (bewaard op het toestel) ----------
const DEF = {
  theme: 'auto', accent: 'amber', text: 'normaal', layout: 'stage', strip: true,
  speed: 'snel', zoom: 3, hist: 3, scale: 'auto', range: 'vol', explain: true,
  lineW: 'normaal', specStyle: 'bars', peakLine: true, trackSec: 4, a4: 440, names: 'sharp', wake: true,
  // indeling per tab: eerste = groot, dan de twee kleine
  slots: { synth: ['wave', 'spec', 'ptrack'], beat: ['kick', 'lanes', 'bands'], ab: ['spec', 'wave', 'change'] },
  show: { wave: true, shape: true, ptrack: true, sgram: true, spec: true, tiles: true, ab: true, change: true, btiles: true, lanes: true, kick: true, bands: true },
};
// snel = direct reageren, rustig = makkelijker aflezen
const SPEEDS = {
  snel: { smooth: 0.15, hold: 400, pitchEvery: 50, shapeMix: 0.6, label: 'Snel' },
  normaal: { smooth: 0.45, hold: 800, pitchEvery: 80, shapeMix: 0.4, label: 'Normaal' },
  rustig: { smooth: 0.75, hold: 1500, pitchEvery: 120, shapeMix: 0.25, label: 'Rustig' },
};
const RANGES = { vol: [30, 16000], bas: [30, 2000] };
let S = load('ss-settings', DEF);
S = Object.assign({}, DEF, S, { show: Object.assign({}, DEF.show, S.show || {}), slots: JSON.parse(JSON.stringify(Object.assign({}, DEF.slots, S.slots || {}))) });
const PANELS = { wave: 'Golf', shape: 'Vorm', ptrack: 'Toonhoogte over tijd', sgram: 'Spectrogram', spec: 'Spectrum', change: 'Wat veranderde', lanes: 'Wie speelt wanneer', kick: 'Kicks', bands: 'Laag / midden / hoog' };
const SYNTH_P = ['wave', 'shape', 'ptrack', 'sgram', 'spec', 'change'];
const VIEW_PANELS = { synth: SYNTH_P, ab: SYNTH_P, beat: ['kick', 'lanes', 'bands'] };
for (const v in DEF.slots) { // kapotte of oude indeling herstellen
  const s = S.slots[v];
  if (!Array.isArray(s) || s.length !== 3 || new Set(s).size !== 3 || !s.every((k) => VIEW_PANELS[v].includes(k))) S.slots[v] = DEF.slots[v].slice();
}
const LW = () => ({ dun: 0.6, normaal: 1, dik: 1.7 })[S.lineW] || 1;
const TS = () => (S.text === 'groot' ? 1.25 : 1);
function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }
function save() { try { localStorage.setItem('ss-settings', JSON.stringify(S)); } catch (e) {} }

// ---------- kleuren en weergave ----------
const C = {};
let LUT = null; // kleurenschaal voor het spectrogram
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['acc', 'acc2', 'purple', 'ink', 'mute', 'accrgb', 'linergb', 'bg2']) C[k] = cs.getPropertyValue('--' + k).trim();
  LUT = buildLut();
  sgramReset = true;
  if (typeof drawShapeIcons === 'function') requestAnimationFrame(drawShapeIcons);
}
function hexRgb(h) { h = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)); }
function buildLut() {
  const light = document.documentElement.dataset.theme === 'light' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: light)').matches);
  const stops = light
    ? [[0, hexRgb(C.bg2 || '#E8EBEF')], [0.35, hexRgb(C.acc2)], [0.7, hexRgb(C.acc)], [1, [20, 23, 26]]]
    : [[0, hexRgb(C.bg2 || '#121417')], [0.35, hexRgb(C.acc2)], [0.72, hexRgb(C.acc)], [1, [255, 246, 228]]];
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255; let k = 0; while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [t0, c0] = stops[k], [t1, c1] = stops[k + 1], f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    for (let j = 0; j < 3; j++) out[i * 3 + j] = c0[j] + (c1[j] - c0[j]) * f;
  }
  return out;
}
function applyTheme() {
  const de = document.documentElement;
  if (S.theme === 'auto') delete de.dataset.theme; else de.dataset.theme = S.theme;
  if (S.accent === 'amber') delete de.dataset.accent; else de.dataset.accent = S.accent;
  const tc = { black: '#000000', dark: '#121417', light: '#F7F8FA' }[S.theme];
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => (tc ? m.setAttribute('content', tc) : m.setAttribute('content', m.media.includes('light') ? '#F7F8FA' : '#121417')));
  readColors();
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', readColors);

// ---------- audio ----------
let ctx, stream, src, anT, an, anM, anFine, anLong, demoNodes = null, raf = 0;
let view = 'synth', frozen = false;
let tdW, tdLong, spec, specView, specLin, specFine, specOld = null, specOldAt = 0, lastChangeAt = 0;
const recs = [];

async function setupCtx() {
  if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); ctx.onstatechange = recover; }
  if (ctx.state === 'suspended') await ctx.resume();
  // drie 'meters' op hetzelfde signaal:
  anT = ctx.createAnalyser(); anT.fftSize = 8192; // golf, piek, toonhoogte: altijd de nieuwste samples
  // METEN: vaste, geteste instellingen. Niet aan de snelheidsknop koppelen: dan worden de meetwaarden slechter.
  anM = ctx.createAnalyser(); anM.fftSize = 8192; anM.smoothingTimeConstant = 0.6;
  anFine = anM; // boventonen voor vorm herkennen: zelfde geteste meter
  // BEELD: spectrum en spectrogram mogen sneller reageren
  an = ctx.createAnalyser(); an.fftSize = 4096; an.smoothingTimeConstant = SPEEDS[S.speed].smooth;
  anLong = ctx.createAnalyser(); anLong.fftSize = 32768; anLong.smoothingTimeConstant = 0; // hele kick
  tdW = new Float32Array(anT.fftSize); tdLong = new Float32Array(anLong.fftSize);
  spec = new Float32Array(anM.frequencyBinCount); specLin = new Float32Array(anM.frequencyBinCount);
  specView = new Float32Array(an.frequencyBinCount); specFine = spec;
}
function connectAll(node) { [anT, an, anM, anLong].forEach((a) => node.connect(a)); }

async function openInput(deviceId) {
  stopAll();
  if ('audioSession' in navigator) { try { navigator.audioSession.type = 'play-and-record'; } catch (e) {} }
  const a = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 }, latency: { ideal: 0 } };
  if (deviceId) a.deviceId = { exact: deviceId };
  stream = await navigator.mediaDevices.getUserMedia({ audio: a });
  await setupCtx();
  src = ctx.createMediaStreamSource(stream);
  connectAll(src);
  const track = stream.getAudioTracks()[0], label = track.label || 'Ingang';
  curInput = { id: deviceId || track.getSettings().deviceId || null, label };
  track.onended = () => lostInput();
  setDevice(label, USB_HINT.test(label) ? 'usb' : 'mic');
  go();
}

// ---------- onderbrekingen en losgekoppelde ingang ----------
// iOS pauzeert het geluid bij een telefoontje, Siri, vergrendelen of een andere app.
let curInput = null, recovering = false;
async function recover() {
  if (!ctx || recovering || document.visibilityState !== 'visible' || !document.body.classList.contains('live')) return;
  recovering = true;
  try {
    if (stream && stream.getAudioTracks().some((t) => t.readyState === 'ended')) await openInput(curInput && curInput.id).catch(() => lostInput());
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  } finally { recovering = false; }
  $('pausedNote').hidden = ctx.state === 'running';
}
document.addEventListener('visibilitychange', recover);
addEventListener('pageshow', recover);
document.addEventListener('pointerdown', () => { if (ctx && ctx.state !== 'running') recover(); }); // soms mag hervatten pas na een tik
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', async () => {
  if (!stream || !curInput) return;
  let devs = []; try { devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch (e) { return; }
  const usb = USB_HINT.test(curInput.label);
  const still = devs.some((d) => (usb ? d.label === curInput.label : d.deviceId === curInput.id || !curInput.id));
  if (!still) lostInput();
});
function lostInput() {
  if (!stream) return;
  if (rec) rec.stop();
  stopAll(); curInput = null;
  document.body.classList.remove('live');
  $('stage').hidden = true; $('tabs').hidden = true; $('dock').hidden = true; $('ab').hidden = true; $('sTiles').hidden = true; $('bTiles').hidden = true; $('stageHint').hidden = true;
  $('connect').hidden = false; $('connectMsg').hidden = false;
  $('connectMsg').textContent = 'De ingang is weggevallen (kabel los of apparaat uit). Sluit opnieuw aan en tik op Start.' + (recs.length ? ' Je opnames staan nog onder Opnames.' : '');
  setDevice('Geen ingang', '');
  cancelAnimationFrame(raf); keepAwake();
}

async function openDemo() {
  stopAll();
  await setupCtx();
  const out = ctx.createGain(); out.gain.value = 0.5;
  connectAll(out); out.connect(ctx.destination);
  demoNodes = { out, timer: 0, step: 0, start: ctx.currentTime };
  const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const spb = 60 / 124 / 4; // zestiende noten op 124 BPM
  const seq = [33, 33, 45, 33, 36, 33, 40, 33]; // A1-baslijn
  let next = ctx.currentTime + 0.05;
  const tick = () => {
    while (next < ctx.currentTime + 0.2) {
      const s = demoNodes.step++, t = next, beat = view === 'beat';
      if (beat && s % 4 === 0) { // kick
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.09);
        g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        o.connect(g).connect(out); o.start(t); o.stop(t + 0.45);
      }
      if (beat && s % 8 === 4) { // clap
        const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        n.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 1.2;
        g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        n.connect(f).connect(g).connect(out); n.start(t);
      }
      if (beat && (s % 4 === 2 || s % 16 === 15)) { // hats
        const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        n.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = 8000;
        g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        n.connect(f).connect(g).connect(out); n.start(t);
      }
      if (s % (beat ? 2 : 4) === 0) { // bas-synth, filter gaat langzaam open en dicht
        const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        const DEMO = ['sawtooth', 'square', 'triangle', 'sine', 'pulse', 'p33', 'p16', 'p12', 's12', 's135', 'noise'];
        const shp = beat ? 'sawtooth' : DEMO[Math.floor(s / 32) % DEMO.length];
        if (shp === 'pulse') o.setPeriodicWave(pulseWave());
        else if (shp[0] === 'p') o.setPeriodicWave(pulseWave(+shp.slice(1) / 100));
        else if (shp === 's12') o.setPeriodicWave(partialWave('s12', [1, 0.5]));
        else if (shp === 's135') o.setPeriodicWave(partialWave('s135', [1, 0, 1 / 3, 0, 1 / 5]));
        else if (shp === 'noise') { o.type = 'sine'; const n = ctx.createBufferSource(), ng = ctx.createGain(); n.buffer = noiseBuf; n.loop = true; ng.gain.value = 0.5; n.connect(ng).connect(f); n.start(t); n.stop(t + spb * 3.7); }
        else o.type = shp;
        o.frequency.value = 440 * Math.pow(2, (seq[(s / 2) % 8] - 69) / 12);
        const sweep = 0.5 + 0.5 * Math.sin((t - demoNodes.start) * 0.35);
        f.type = 'lowpass';
        if (beat) { f.Q.value = 9; f.frequency.value = 200 + sweep * 2600; } else { f.Q.value = 1; f.frequency.value = 2500 + sweep * 6000; }
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.005);
        const len = beat ? spb * 1.8 : spb * 3.6;
        g.gain.exponentialRampToValueAtTime(0.001, t + len);
        o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
      }
      next += spb;
    }
  };
  tick(); demoNodes.timer = setInterval(tick, 50);
  setDevice('Demo', 'demo');
  go();
}

const _waves = {};
function pulseWave(d = 0.25) {
  // pulsgolf: de browser heeft die niet ingebouwd, dus zelf opbouwen uit boventonen
  if (_waves[d]) return _waves[d];
  const N = 64, re = new Float32Array(N), im = new Float32Array(N);
  for (let n = 1; n < N; n++) re[n] = (2 / (n * Math.PI)) * Math.sin(Math.PI * n * d);
  return (_waves[d] = ctx.createPeriodicWave(re, im));
}
function partialWave(key, amps) { // sinussen opgeteld, bijv. Sine 1,3,5
  if (_waves[key]) return _waves[key];
  const re = new Float32Array(amps.length + 1), im = new Float32Array(amps.length + 1);
  amps.forEach((a, i) => (im[i + 1] = a));
  return (_waves[key] = ctx.createPeriodicWave(re, im));
}

function stopAll() {
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  if (src) { src.disconnect(); src = null; }
  if (demoNodes) { clearInterval(demoNodes.timer); demoNodes.out.disconnect(); demoNodes = null; }
}

function setDevice(name, kind) { $('devName').textContent = name; $('dot').className = kind; }

function go() {
  $('connect').hidden = true; $('connectMsg').hidden = true; $('pausedNote').hidden = true;
  $('tabs').hidden = false; $('dock').hidden = false; $('stage').hidden = false;
  document.body.classList.add('live'); keepAwake();
  showView(view);
  shapeSmooth = null; waveHist.length = 0; kickHist.length = 0; specOld = null; hits.length = 0; kickOnsets.length = 0;
  sgramReset = true; specPeak = null;
  cancelAnimationFrame(raf); loop();
}

// ---------- analyse ----------
function pitch(buf, sr, lo = 30, hi = 1000, off = 0, n = 2048) {
  // McLeod-methode (NSDF): betrouwbaar, weinig octaaffouten
  let rms = 0;
  for (let i = off; i < off + n; i++) rms += buf[i] * buf[i];
  if (Math.sqrt(rms / n) < 0.01) return 0;
  const minL = Math.floor(sr / hi), maxL = Math.min(Math.floor(sr / lo), n - 2);
  const ns = new Float32Array(maxL + 2);
  for (let l = 1; l <= maxL + 1; l++) {
    let ac = 0, m = 0;
    for (let i = off; i < off + n - l; i++) { ac += buf[i] * buf[i + l]; m += buf[i] * buf[i] + buf[i + l] * buf[i + l]; }
    ns[l] = m > 0 ? (2 * ac) / m : 0;
  }
  let l = 1; while (l < maxL && ns[l] > 0) l++;
  const peaks = []; let best = 0;
  for (; l < maxL; l++) if (l >= minL && ns[l] > 0 && ns[l] > ns[l - 1] && ns[l] >= ns[l + 1]) { peaks.push(l); best = Math.max(best, ns[l]); }
  pitchClarity = best;
  if (best < 0.6) return 0;
  const L = peaks.find((x) => ns[x] >= best * 0.9);
  if (!L) return 0;
  const a = ns[L - 1], b = ns[L], d = ns[L + 1];
  return sr / (L + ((a - d) / (2 * (a - 2 * b + d)) || 0));
}
function noteOf(f) {
  const m = 69 + 12 * Math.log2(f / S.a4), r = Math.round(m);
  return { name: nn(r), cents: Math.round((m - r) * 100) };
}
function fmtHz(f) { return f >= 1000 ? (f / 1000).toFixed(1).replace('.', ',') + ' kHz' : Math.round(f) + ' Hz'; }
function bandEnergy(lo, hi) {
  const bw = ctx.sampleRate / anM.fftSize;
  let s = 0; const a = Math.max(1, Math.floor(lo / bw)), b = Math.min(specLin.length - 1, Math.ceil(hi / bw));
  for (let i = a; i <= b; i++) s += specLin[i];
  return s / (b - a + 1);
}

const env = { level: -120, peak: 0, peakAt: 0, decayMs: 0, armed: false };
const hits = [], kickOnsets = [];
const bands = { low: { avg: 0, last: 0 }, mid: { avg: 0, last: 0 }, high: { avg: 0, last: 0 } };
let peakHold = -Infinity, peakHoldAt = 0, kickShot = null, kickHz = 0, kickDecay = 0;
const FAST = 2048; // nieuwste ±43 ms voor piek en niveau

function analyse(now) {
  anT.getFloatTimeDomainData(tdW);
  anM.getFloatFrequencyData(spec);
  an.getFloatFrequencyData(specView);
  for (let i = 0; i < spec.length; i++) specLin[i] = Math.pow(10, spec[i] / 20);

  let pk = 0, rms = 0;
  for (let i = 0; i < tdW.length; i++) { const v = Math.abs(tdW[i]); if (v > pk) pk = v; rms += tdW[i] * tdW[i]; }
  rms = Math.sqrt(rms / tdW.length);
  const pdb = pk > 0 ? 20 * Math.log10(pk) : -Infinity;
  if (pdb > peakHold || now - peakHoldAt > 1500) { peakHold = pdb; peakHoldAt = now; }

  // decay: van piek tot 20 dB eronder
  const ldb = rms > 0 ? 20 * Math.log10(rms) : -120;
  if (ldb > env.level + 6 && ldb > -45) { env.peak = ldb; env.peakAt = now; env.armed = true; }
  if (env.armed && ldb > env.peak) env.peak = ldb;
  if (env.armed && ldb < env.peak - 20) { env.decayMs = now - env.peakAt; env.armed = false; }
  if (env.armed && now - env.peakAt > 3000) { env.decayMs = 3000; env.armed = false; }
  env.level = ldb;

  const e = { low: bandEnergy(30, 150), mid: bandEnergy(300, 3000), high: bandEnergy(6000, 16000) };
  for (const k of ['low', 'mid', 'high']) {
    const b = bands[k];
    const db = 20 * Math.log10(e[k] + 1e-12), avgDb = 20 * Math.log10(b.avg + 1e-12);
    if (db > avgDb + 6 && db > -95 && now - b.last > 110) {
      b.last = now; hits.push({ k, t: now, v: e[k] });
      if (k === 'low' && view === 'beat') onKick(now); // in Synth zijn lage tonen basnoten, geen kicks
    }
    b.avg = b.avg * 0.92 + e[k] * 0.08; b.now = e[k];
  }
  while (hits.length && now - hits[0].t > 4000) hits.shift();
}

function onKick(now) {
  kickOnsets.push(now); while (kickOnsets.length > 12) kickOnsets.shift();
  setTimeout(() => { // na 450 ms zit de hele kick in de lange buffer
    anLong.getFloatTimeDomainData(tdLong);
    const sr = ctx.sampleRate, len = Math.floor(sr * 0.45);
    let start = tdLong.length - Math.floor(sr * 0.55), mx = 0;
    for (let i = start; i < start + Math.floor(sr * 0.2); i++) mx = Math.max(mx, Math.abs(tdLong[i]));
    for (let i = start; i < tdLong.length; i++) if (Math.abs(tdLong[i]) > mx * 0.3) { start = Math.max(0, i - 40); break; }
    kickShot = tdLong.slice(start, start + len);
    kickHist.unshift(snapshot(kickShot, 0, kickShot.length)); if (kickHist.length > 16) kickHist.pop();
    kickHz = pitch(kickShot, sr, 30, 200, Math.floor(sr * 0.09), Math.floor(sr * 0.1));
    let p = 0; for (let i = 0; i < kickShot.length; i++) p = Math.max(p, Math.abs(kickShot[i]));
    const win = Math.floor(sr * 0.01); kickDecay = 450;
    for (let i = 0; i + win < kickShot.length; i += win) {
      let m = 0; for (let j = i; j < i + win; j++) m = Math.max(m, Math.abs(kickShot[j]));
      if (i > sr * 0.02 && m < p * 0.1) { kickDecay = Math.round((i / sr) * 1000); break; }
    }
  }, 450);
}

function bpm() {
  if (kickOnsets.length < 4) return 0;
  const d = []; for (let i = 1; i < kickOnsets.length; i++) d.push(kickOnsets[i] - kickOnsets[i - 1]);
  d.sort((a, b) => a - b);
  let b = 60000 / d[Math.floor(d.length / 2)];
  while (b < 75) b *= 2; while (b > 170) b /= 2;
  return Math.round(b);
}

// ---------- tekenen: basis ----------
function prep(c) {
  const dpr = window.devicePixelRatio || 1, w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d'); g.clearRect(0, 0, w, h); return { g, w, h, dpr };
}
const visible = (id) => { const el = $(id); return el && el.offsetParent !== null; };
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.fill(); }

// trigger vanaf het nieuwste stuk, zodat je ziet wat er NU klinkt
function triggerEnd(buf, n) {
  for (let i = buf.length - n; i > 1; i--) if (buf[i - 1] < 0 && buf[i] >= 0) return i;
  return buf.length - n;
}

// ---------- golf: gestapelde historie ----------
const waveHist = []; let waveHistAt = 0, waveNorm = 0.02;
const STACK = 32, PTS = 256;

function snapshot(buf, start, n, norm) {
  let pk = 0.02; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(buf[start + i] || 0));
  if (norm) pk = norm;
  const out = new Float32Array(PTS);
  for (let i = 0; i < PTS; i++) out[i] = (buf[start + Math.floor((i / (PTS - 1)) * (n - 1))] || 0) / pk;
  return out;
}

function drawStack(c, hist, maxLines, overlay) {
  const { g, w, h, dpr } = prep(c);
  const single = maxLines <= 1;
  const base = single ? h / 2 : h * 0.8, amp = single ? h * 0.42 : h * 0.17, rise = single ? 0 : (h * 0.62) / maxLines;
  g.lineJoin = 'round';
  if (single) { g.strokeStyle = 'rgba(' + C.linergb + ',.14)'; g.lineWidth = dpr; g.beginPath(); g.moveTo(0, base); g.lineTo(w, base); g.stroke(); }
  for (let k = Math.min(hist.length, maxLines) - 1; k >= 0; k--) {
    const line = hist[k], y0 = base - k * rise, newest = k === 0, fade = 1 - k / maxLines;
    g.strokeStyle = newest ? C.acc : 'rgba(' + C.linergb + ',' + (0.08 + 0.42 * fade * fade).toFixed(3) + ')';
    g.lineWidth = (newest ? 2.5 : 1) * LW() * dpr;
    g.beginPath();
    for (let i = 0; i < PTS; i++) { const x = (i / (PTS - 1)) * w, y = y0 - Math.max(-1.6, Math.min(1.6, line[i])) * amp; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  if (overlay) { // bewaarde klank (A/B) als stippellijn over de nieuwste lijn
    g.strokeStyle = C.ink; g.globalAlpha = 0.7; g.lineWidth = 1.5 * dpr; g.setLineDash([5 * dpr, 4 * dpr]); g.beginPath();
    for (let i = 0; i < PTS; i++) { const x = (i / (PTS - 1)) * w, y = base - overlay[i] * amp; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
  }
}

function waveWindow(f0) {
  const sr = ctx.sampleRate;
  return Math.round(Math.min(tdW.length * 0.7, f0 ? (sr / f0) * S.zoom : 340 * S.zoom));
}

function drawWave(f0, now) {
  const n = waveWindow(f0), start = triggerEnd(tdW, n);
  let pk = 0; for (let i = start; i < start + n; i++) pk = Math.max(pk, Math.abs(tdW[i]));
  waveNorm = Math.max(pk, waveNorm * 0.96, 0.02);
  const lines = S.hist ? STACK : 1;
  const interval = S.hist ? (S.hist * 1000) / STACK : 0;
  const ov = abSel() ? abSel().wave : null;
  if (pk < 0.03) { // stilte: historie niet vervuilen met opgeblazen ruis
    if (waveHist.length) drawStack($('cWave'), waveHist, lines, ov); else prep($('cWave'));
    return;
  }
  const norm = S.scale === 'echt' ? 1 : Math.max(pk, waveNorm * 0.35);
  const snap = snapshot(tdW, start, n, norm);
  if (!waveHist.length || now - waveHistAt > interval) { waveHist.unshift(snap); waveHistAt = now; }
  else waveHist[0] = snap;
  while (waveHist.length > lines) waveHist.pop();
  drawStack($('cWave'), waveHist, lines, ov);
}

// ---------- spectrum met piekhoudlijn ----------
const fAt = (t) => { const [a, b] = RANGES[S.range]; return a * Math.pow(b / a, t); };
const tOf = (f) => { const [a, b] = RANGES[S.range]; return Math.log(f / a) / Math.log(b / a); };
let specPeak = null;

function binsMax(arr, bw, f0, f1) {
  let m = -140; for (let i = Math.floor(f0 / bw); i <= Math.ceil(f1 / bw) && i < arr.length; i++) if (arr[i] > m) m = arr[i];
  return m;
}
const norm01 = (db) => Math.max(0, Math.min(1, (db + 100) / 80));

function axisLabels(g, w, h, dpr) {
  const marks = S.range === 'bas' ? [50, 100, 200, 500, 1000] : [50, 100, 200, 500, 1000, 2000, 5000, 10000];
  g.fillStyle = C.mute; g.font = 11 * TS() * dpr + 'px Figtree, sans-serif'; g.textBaseline = 'bottom';
  let last = -1e9;
  for (const f of marks) {
    const x = tOf(f) * w; if (x < 14 * dpr || x > w - 20 * dpr || x - last < 30 * dpr) continue; // klein beeld: labels niet over elkaar
    g.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), x - 8 * dpr, h); last = x;
  }
}

function drawSpec(res, saved) {
  const c = $('cSpec'), { g, w, h, dpr } = prep(c);
  const bw = ctx.sampleRate / an.fftSize, cols = Math.max(24, Math.floor(w / (6 * dpr))), ch = h - 14 * dpr;
  if (!specPeak || specPeak.length !== cols) specPeak = new Float32Array(cols);
  const fall = (S.speed === 'rustig' ? 0.004 : S.speed === 'normaal' ? 0.008 : 0.015) * (frameDt / 16.7);
  const line = S.specStyle === 'line', pts = [];
  for (let c2 = 0; c2 < cols; c2++) {
    const f0 = fAt(c2 / cols), f1 = fAt((c2 + 1) / cols);
    const v = Math.max(0.02, norm01(binsMax(specView, bw, f0, f1))), bh = v * ch;
    specPeak[c2] = Math.max(v, specPeak[c2] - fall);
    if (line) pts.push(ch - bh);
    else { g.fillStyle = res && f1 > res * 0.85 && f0 < res * 1.15 ? C.acc2 : C.acc; rr(g, (c2 / cols) * w, ch - bh, (w / cols) * 0.7, bh, 2 * dpr); }
    if (S.peakLine) { g.fillStyle = C.ink; g.fillRect((c2 / cols) * w, ch - specPeak[c2] * ch - dpr, (w / cols) * 0.7, 1.5 * dpr); }
  }
  if (line) { // vloeiende lijn met vulling
    const X = (i) => ((i + 0.35) / cols) * w;
    g.beginPath(); g.moveTo(X(0), ch); pts.forEach((y, i) => g.lineTo(X(i), y)); g.lineTo(X(cols - 1), ch); g.closePath();
    g.fillStyle = 'rgba(' + C.accrgb + ',.25)'; g.fill();
    g.beginPath(); pts.forEach((y, i) => (i ? g.lineTo(X(i), y) : g.moveTo(X(i), y)));
    g.strokeStyle = C.acc; g.lineWidth = 2 * LW() * dpr; g.lineJoin = 'round'; g.stroke();
    if (res) { const x = tOf(res) * w; g.strokeStyle = C.acc2; g.lineWidth = 1.5 * dpr; g.setLineDash([3 * dpr, 3 * dpr]); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, ch); g.stroke(); g.setLineDash([]); }
  }
  if (saved) { // bewaarde klank (A/B)
    g.strokeStyle = C.ink; g.globalAlpha = 0.75; g.lineWidth = 1.5 * dpr; g.setLineDash([5 * dpr, 4 * dpr]); g.beginPath();
    for (let i = 0; i < 160; i++) {
      const f = 30 * Math.pow(16000 / 30, i / 159); const t = tOf(f); if (t < 0 || t > 1) continue;
      const y = ch - norm01(saved[i]) * ch; i ? g.lineTo(t * w, y) : g.moveTo(t * w, y);
    }
    g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
  }
  axisLabels(g, w, h, dpr);
}

// ---------- spectrogram (waterval) ----------
let sgramReset = true, sgImg = null, sgAcc = 0;
function drawSgram() {
  const c = $('cSgram'), dpr = window.devicePixelRatio || 1;
  const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
  if (!w || !h) return;
  const g = c.getContext('2d');
  if (c.width !== w || c.height !== h || sgramReset) {
    c.width = w; c.height = h; sgramReset = false;
    g.fillStyle = 'rgb(' + LUT[0] + ',' + LUT[1] + ',' + LUT[2] + ')'; g.fillRect(0, 0, w, h);
    sgImg = g.createImageData(1, h);
  }
  sgAcc += (frameDt / 1000) * 60 * Math.max(1, Math.round(dpr)); // vaste snelheid in pixels per seconde
  const step = Math.floor(sgAcc); if (!step) return; sgAcc -= step;
  g.drawImage(c, -step, 0);
  const bw = ctx.sampleRate / an.fftSize, d = sgImg.data;
  for (let y = 0; y < h; y++) {
    const t0 = 1 - (y + 1) / h, t1 = 1 - y / h;
    const v = norm01(binsMax(specView, bw, fAt(t0), fAt(t1)));
    const li = Math.round(v * 255) * 3;
    d[y * 4] = LUT[li]; d[y * 4 + 1] = LUT[li + 1]; d[y * 4 + 2] = LUT[li + 2]; d[y * 4 + 3] = 255;
  }
  for (let x = w - step; x < w; x++) g.putImageData(sgImg, x, 0);
}

// ---------- 'wat veranderde' ----------
function drawDiff(old) {
  const { g, w, h, dpr } = prep($('cDiff'));
  const bw = ctx.sampleRate / anM.fftSize, cols = 90;
  const path = (arr) => { g.beginPath(); g.moveTo(0, h); for (let i = 0; i <= cols; i++) { const f = fAt(i / cols); g.lineTo((i / cols) * w, h - norm01(binsMax(arr, bw, f * 0.95, f * 1.05)) * h); } g.lineTo(w, h); };
  path(old); g.fillStyle = 'rgba(' + C.linergb + ',.12)'; g.fill(); g.strokeStyle = 'rgba(' + C.linergb + ',.45)'; g.lineWidth = 1.5 * dpr; g.stroke();
  path(spec); g.fillStyle = 'rgba(' + C.accrgb + ',.28)'; g.fill(); g.strokeStyle = C.acc; g.lineWidth = 2.5 * dpr; g.stroke();
}
function explainChange(before, after, now) {
  if (!before || !after || env.level < -70) return;
  const r = after / before; let t = '';
  if (r > 1.35) t = 'Er komt meer hoog bij: het klinkt <b>helderder</b>. Dat doet de cutoff (filter) open draaien, of een fellere golfvorm.';
  else if (r < 0.74) t = 'Er gaat hoog af: het klinkt <b>doffer en ronder</b>. Typisch voor de cutoff dichtdraaien.';
  if (t) { $('diffText').innerHTML = t; lastChangeAt = now; }
  else if (now - lastChangeAt > 6000) $('diffText').textContent = 'Stabiel. Draai aan een knop en kijk hier.';
}

// ---------- beat ----------
function drawLanes(now) {
  const { g, w, h, dpr } = prep($('cLanes'));
  const rows = [['low', 'Kick', C.acc], ['mid', 'Clap', C.acc2], ['high', 'Hats', C.purple]];
  const lw = 54 * dpr, rh = h / 3;
  g.font = '600 ' + 13 * TS() * dpr + 'px Figtree, sans-serif'; g.textBaseline = 'middle';
  rows.forEach(([k, name, col], r) => {
    const y = r * rh + rh / 2;
    g.fillStyle = C.ink; g.fillText(name, 0, y);
    g.strokeStyle = 'rgba(' + C.linergb + ',.14)'; g.lineWidth = dpr; g.beginPath(); g.moveTo(lw, y); g.lineTo(w, y); g.stroke();
    g.fillStyle = col;
    hits.filter((x) => x.k === k).forEach((x) => {
      const xp = lw + (1 - (now - x.t) / 4000) * (w - lw);
      const bh = Math.min(rh * 0.8, rh * 0.35 + Math.min(1, x.v * 40) * rh * 0.45);
      rr(g, xp - 5 * dpr, y - bh / 2, 10 * dpr, bh, 4 * dpr);
    });
  });
}
const kickHist = [];
function drawKick() {
  const c = $('cKick');
  if (!kickHist.length) { const { g, h, dpr } = prep(c); g.fillStyle = C.mute; g.font = 13 * dpr + 'px Figtree, sans-serif'; g.fillText('Wacht op een kick…', 8 * dpr, h / 2); return; }
  drawStack(c, kickHist, 16);
}

// ---------- meetwaarden ----------
function centroid() {
  const bw = ctx.sampleRate / anM.fftSize; let s = 0, m = 0;
  for (let i = 2; i < specLin.length; i++) { const p = specLin[i] * specLin[i]; s += p * i * bw; m += p; }
  return m > 1e-9 ? s / m : 0;
}
function resonance() {
  const bw = ctx.sampleRate / anM.fftSize; let best = 0, at = 0;
  for (let i = Math.floor(150 / bw); i < Math.floor(8000 / bw); i++) {
    const k = Math.max(3, Math.round(i * 0.15)), d = spec[i] - (spec[i - k] + spec[i + k]) / 2;
    if (d > best && spec[i] > -60) { best = d; at = i * bw; }
  }
  return best > 12 ? at : 0;
}
function setPeak(el, sub) {
  if (!isFinite(peakHold)) { el.textContent = 'stil'; el.className = ''; return; }
  el.textContent = peakHold.toFixed(1).replace('.', ',') + ' dB';
  el.className = peakHold > -1 ? 'bad' : peakHold > -6 ? 'warn' : '';
  if (sub) sub.textContent = peakHold > -1 ? 'te hard: zachter zetten' : 'goed niveau';
}

let smooth = { f0: 0, cent: 0 }, lastF0 = 0, lastPitchAt = 0, pitchClarity = 0;
function updateSynth(now) {
  if (now - lastPitchAt > 100) { lastF0 = pitch(tdW, ctx.sampleRate); lastPitchAt = now; trackPush(now); } // geteste manier: zelfde tijdvenster als de boventonen-meting
  const f0 = lastF0;
  if (f0) smooth.f0 = smooth.f0 && Math.abs(f0 / smooth.f0 - 1) < 0.03 ? smooth.f0 * 0.7 + f0 * 0.3 : f0;
  const c = centroid(); smooth.cent = smooth.cent ? smooth.cent * 0.85 + c * 0.15 : c;
  const res = resonance(), sel = abSel();

  if (vis('wave')) drawWave(smooth.f0, now); // laatst bekende toon bepaalt de breedte van het venster
  updateShape(f0 ? smooth.f0 : 0, now); // altijd: A/B gebruikt de herkende vorm
  if (vis('ptrack')) drawTrack(now);
  if (vis('sgram')) drawSgram();
  if (vis('spec')) drawSpec(res, sel ? sel.spec : null);

  if (f0) {
    const n = noteOf(smooth.f0), sign = n.cents > 0 ? '+' : '';
    $('tNote').innerHTML = n.name + '<em class="' + (Math.abs(n.cents) < 10 ? 'ok' : 'warn') + '">' + sign + n.cents + ' ct</em>';
    $('tNoteSub').textContent = fmtHz(smooth.f0) + (Math.abs(n.cents) < 10 ? ', zuiver' : ', iets ernaast');
    $('noteSmall').textContent = n.name + ' · ' + fmtHz(smooth.f0) + (shapeBest ? ' · ' + shapeShort : '');
  }
  if (smooth.cent && env.level > -70) {
    $('tBright').textContent = fmtHz(smooth.cent);
    $('tBrightSub').textContent = brightWord(smooth.cent);
  }
  $('centSmall').textContent = res ? 'resonantie ≈ ' + fmtHz(res) : '';
  if (env.decayMs) $('tDecay').textContent = env.decayMs >= 3000 ? 'lang' : Math.round(env.decayMs) + ' ms';
  setPeak($('tPeak'), $('tPeakSub'));

  if (!specOld || now - specOldAt > 2000) {
    if (specOld) explainChange(specOld.cent, smooth.cent, now);
    specOld = { s: spec.slice(), cent: smooth.cent }; specOldAt = now;
  }
  if (vis('change')) drawDiff(specOld.s);
  if (view === 'ab') updateAB(now);
}
const brightWord = (c) => (c < 400 ? 'dof en rond' : c < 1500 ? 'warm' : c < 4000 ? 'helder' : 'scherp');

function updateBeat(now) {
  if (vis('lanes')) drawLanes(now);
  if (vis('kick')) drawKick();
  const b = bpm(); $('bBpm').textContent = b || '–';
  $('bKick').textContent = kickHz > 25 && kickHz < 200 ? Math.round(kickHz) + ' Hz' : '–';
  $('bDecay').textContent = kickShot ? 'decay ' + kickDecay + ' ms' : '–';
  setPeak($('bPeak'));
  const m = (v) => Math.max(0, Math.min(100, ((20 * Math.log10(v || 1e-9) + 90) / 70) * 100)) + '%';
  $('mLow').style.width = m(bands.low.now); $('mMid').style.width = m(bands.mid.now); $('mHigh').style.width = m(bands.high.now);
}

let lastFrame = 0, frameDt = 16.7;
function loop() {
  const now = performance.now();
  if (now - lastFrame >= 12) { // 120 Hz-scherm: elk tweede beeld, zodat alles even snel loopt als getest (60 per sec) en de batterij spaart
    frameDt = Math.min(100, now - lastFrame); lastFrame = now;
    if (!frozen) { analyse(now); view === 'beat' ? updateBeat(now) : updateSynth(now); }
  }
  raf = requestAnimationFrame(loop);
}

// ---------- golfvorm herkennen ----------
// Elke basisvorm heeft een eigen patroon van boventonen:
// sinus: geen · driehoek: alleen oneven, zakt snel (1/n²) · blok: alleen oneven (1/n)
// zaag: alle (1/n) · puls (25%): alle, maar elke 4e valt weg.
const SHAPES = {
  sine: { name: 'Sinus', h: (n) => (n === 1 ? 1 : 0), say: 'Zuiver, geen boventonen. Zacht en rond, zoals een sub-bas.', f: (t) => Math.sin(2 * Math.PI * t) },
  triangle: { name: 'Driehoek', h: (n) => (n % 2 ? 1 / (n * n) : 0), say: 'Weinig boventonen, alleen oneven. Zacht, een beetje fluitachtig.', f: (t) => 1 - 4 * Math.abs(((t + 0.25) % 1) - 0.5) },
  square: { name: 'Blok', h: (n) => (n % 2 ? 1 / n : 0), say: 'Alleen oneven boventonen. Hol en houterig, klassiek voor bas en lead.', f: (t) => (t % 1 < 0.5 ? 1 : -1) },
  pulse: { name: 'Puls 25%', h: (n) => Math.abs(Math.sin(Math.PI * n * 0.25)) / n, say: 'Puls van 25%: elke 4e boventoon valt weg. Dunner en nasaler dan een blok. Draai aan PW om te schuiven.', f: (t) => (t % 1 < 0.25 ? 1 : -1) },
  saw: { name: 'Zaag', h: (n) => 1 / n, say: 'Alle boventonen. Fel en vol: de basis van veel techno-bassen en pads.', f: (t) => 1 - 2 * (t % 1) },
  // extra vormen: alleen in de tweede stap, zodat de geteste basisherkenning niet verandert
  p33: { x: 1, name: 'Puls 33%', h: pw(0.33), say: 'Puls van 33%: elke 3e boventoon valt weg. Net iets dunner dan een blok.' },
  p16: { x: 1, name: 'Puls 16%', h: pw(0.16), say: 'Smalle puls (16%): rond de 6e boventoon wordt het stil. Dun en nasaal.' },
  p12: { x: 1, name: 'Puls 12%', h: pw(0.12), say: 'Heel smalle puls (12%): rond de 8e boventoon wordt het stil. Dun, bijna zoemend.' },
  s12: { x: 1, name: 'Sine 1,2', h: (n) => [0, 1, 0.5][n] || 0, say: 'Sinus plus zijn octaaf. Zacht, maar voller dan een sinus. Een beetje orgel.' },
  s135: { x: 1, name: 'Sine 1,3,5', h: (n) => [0, 1, 0, 1 / 3, 0, 1 / 5][n] || 0, say: 'Sinus met de 3e en 5e boventoon. Klinkt als een zacht, rond blok.' },
};
function pw(d) { return (n) => Math.abs(Math.sin(Math.PI * n * d)) / (n * Math.sin(Math.PI * d)); }
const PW_KEYS = { square: '50', p33: '33', pulse: '25', p16: '16', p12: '12' };
const HN = 10;
let shapeSmooth = null, shapeAt = 0, shapeBest = null, shapeShort = '';

function harmonics(f0) {
  const bw = ctx.sampleRate / anFine.fftSize, out = [];
  for (let n = 1; n <= HN; n++) {
    const c = Math.round((n * f0) / bw);
    let m = -160; for (let i = c - 2; i <= c + 2; i++) if (specFine[i] > m) m = specFine[i];
    out.push(m);
  }
  return out.map((d) => Math.max(-50, d - out[0]));
}
function matchShape(rel) {
  const toDb = (v) => (v > 0 ? Math.max(-50, 20 * Math.log10(v)) : -50);
  const res = [];
  for (const k in SHAPES) {
    if (SHAPES[k].x) continue;
    let err = 0, wsum = 0;
    for (let n = 2; n <= 7; n++) {
      const w = 1 / (n - 1), d = Math.abs(Math.max(rel[n - 1], -40) - Math.max(toDb(SHAPES[k].h(n)), -40));
      err += w * d; wsum += w;
    }
    res.push({ k, err: err / wsum });
  }
  res.sort((a, b) => a.err - b.err);
  const conf = Math.max(0, Math.min(1, 1 - res[0].err / 14)) * Math.min(1, 0.5 + (res[1].err - res[0].err) / 10);
  return { k: res[0].k, conf };
}
// tweede stap: pulsbreedte, Sine 1,2 en Sine 1,3,5 (vergelijkt boventoon 2 t/m 9, genormaliseerd)
function shapeErr(rel, k) {
  const h = SHAPES[k].h, h1 = h(1) || 1;
  let err = 0, wsum = 0;
  for (let n = 2; n <= 9; n++) {
    const v = h(n) / h1, w = 1 / (n - 1);
    err += w * Math.abs(Math.max(rel[n - 1], -40) - Math.max(v > 0 ? 20 * Math.log10(v) : -50, -40)); wsum += w;
  }
  return err / wsum;
}
function refineShape(rel, k) {
  const quiet = (list) => list.every((n) => rel[n - 1] < -30);
  if (rel[1] > -10 && rel[1] < -2 && quiet([3, 4, 5, 6, 7])) return 's12';
  if (Math.abs(rel[2] + 9.5) < 4 && Math.abs(rel[4] + 14) < 4 && quiet([2, 4, 6, 7, 8, 9])) return 's135';
  if (k === 'square' || k === 'pulse' || k === 'saw') {
    let best = null, be = 1e9;
    for (const c of ['square', 'p33', 'pulse', 'p16', 'p12']) { const e = shapeErr(rel, c); if (e < be) { be = e; best = c; } }
    if (k !== 'saw') return best;
    if (best !== 'square' && be < shapeErr(rel, 'saw') - 3) return best; // een puls kan op een zaag lijken
  }
  return k;
}
// ruis: een schone toon herhaalt zich bijna perfect (zuiverheid ~0,98). Ruis maakt elke periode anders.
// Mediaan van de laatste 9 metingen, zodat het begin van een noot geen vals alarm geeft.
let clarHist = [];
function noiseScore() {
  clarHist.push(pitchClarity); if (clarHist.length > 9) clarHist.shift();
  const a = clarHist.slice().sort((x, y) => x - y);
  return a[a.length >> 1];
}
function filteredHint(rel, k) {
  let drop = 0, cnt = 0;
  for (let n = 5; n <= 9; n++) { const t = SHAPES[k].h(n); if (!t) continue; drop += Math.max(-50, 20 * Math.log10(t)) - rel[n - 1]; cnt++; }
  return cnt && drop / cnt > 12;
}
function updateShape(f0, now) {
  if (!f0 || env.level < -55 || now - shapeAt < 120) return;
  shapeAt = now;
  const rel = harmonics(f0), mix = 0.4;
  shapeSmooth = shapeSmooth ? shapeSmooth.map((v, i) => v * (1 - mix) + rel[i] * mix) : rel;
  const m = matchShape(shapeSmooth); let pct = Math.round(m.conf * 100);
  let k = refineShape(shapeSmooth, m.k);
  if (pct < 35 && k !== 's12' && k !== 's135') k = m.k;
  const ruleOnly = pct < 35 && k !== m.k; // herkend via de vaste regel, niet via het percentage
  if (ruleOnly) pct = 35;
  const filt = filteredHint(shapeSmooth, k) && k !== 'sine';
  shapeBest = pct >= 35 ? k : null;
  const clar = noiseScore(), noisy = pct >= 35 && clarHist.length >= 5 && clar < 0.95;
  const chip = PW_KEYS[k] ? (k === 'square' ? 'square' : 'pulse') : SHAPES[k].x ? '' : k;
  document.querySelectorAll('#shapeChips div').forEach((d) => d.classList.toggle('on', d.dataset.s === chip));
  const pwOn = pct >= 35 && PW_KEYS[k] && !(filt && (k === 'p16' || k === 'p12'));
  $('pwRow').classList.toggle('dim', !pwOn);
  document.querySelectorAll('#pwRow span').forEach((s) => s.classList.toggle('on', !!pwOn && s.dataset.w === PW_KEYS[k]));
  $('tagS12').classList.toggle('on', pct >= 35 && k === 's12');
  $('tagS135').classList.toggle('on', pct >= 35 && k === 's135');
  $('tagNoise').classList.toggle('on', noisy);
  const name = filt && (k === 'p16' || k === 'p12') ? 'Smalle puls' : SHAPES[k].name;
  shapeShort = pct < 35 ? '' : name + (ruleOnly ? '' : ' ' + pct + '%'); // ook boven de golf tonen
  $('shapeConf').textContent = pct < 35 ? 'twijfel: gemengd of sterk gefilterd' : name + (noisy ? ' + ruis' : '') + (ruleOnly ? '' : ' · ' + pct + '% zeker');
  $('shapeText').textContent = SHAPES[k].say + (noisy ? ' Er zit ook ruis bij.' : '') + (filt ? ' Het filter staat flink dicht, dus de hoge boventonen zijn weg' + (k === 'p16' || k === 'p12' ? ': de precieze breedte is dan niet te zien.' : '.') : '');
  if (vis('shape')) drawHarm(shapeSmooth, k);
}
function drawHarm(rel, k) {
  const { g, w, h, dpr } = prep($('cHarm'));
  const cw = w / HN, y = (db) => h - ((Math.max(-50, db) + 50) / 50) * (h - 6 * dpr);
  for (let n = 1; n <= HN; n++) {
    const x = (n - 1) * cw, top = y(rel[n - 1]);
    g.fillStyle = n % 2 ? C.acc : C.acc2; rr(g, x + cw * 0.2, top, cw * 0.6, h - top, 3 * dpr);
    const t = SHAPES[k].h(n), tdb = t > 0 ? 20 * Math.log10(t) : -50;
    g.fillStyle = C.ink; g.beginPath(); g.arc(x + cw / 2, y(tdb), 3.5 * dpr, 0, Math.PI * 2); g.fill();
  }
}
function drawShapeIcons() {
  document.querySelectorAll('#shapeChips div').forEach((d) => {
    const c = d.querySelector('canvas'); if (!c.clientWidth) return;
    const { g, w, h, dpr } = prep(c), f = SHAPES[d.dataset.s].f;
    g.strokeStyle = C.ink; g.lineWidth = 1.8 * dpr; g.lineJoin = 'round'; g.beginPath();
    for (let i = 0; i <= 80; i++) { const t = (i / 80) * 2, x = (i / 80) * w, yy = h / 2 - f(t) * h * 0.38; i ? g.lineTo(x, yy) : g.moveTo(x, yy); }
    g.stroke();
  });
}

// ---------- toonhoogte en helderheid over tijd (LFO's en patronen) ----------
let VIEW_MS = 4000, TRACK_MS = 8000; // ingesteld via S.trackSec
let track = [], trackLabelAt = 0;
function trackPush(now) {
  const ok = lastF0 && env.level > -55;
  track.push({ t: now, m: ok ? 69 + 12 * Math.log2(lastF0 / S.a4) : null, c: env.level > -60 ? centroid() : null });
  while (track.length && now - track[0].t > TRACK_MS) track.shift();
}
const noteName = nn;
function trackRuns() { // één noot = stuk zonder stilte en zonder sprong van meer dan 1,5 halve toon
  const runs = []; let cur = null;
  const end = () => { if (cur) { cur.sort((a, b) => a - b); runs.push(Math.round(cur[cur.length >> 1])); } cur = null; };
  for (const p of track) {
    if (p.m == null) { end(); continue; }
    if (cur && Math.abs(p.m - cur[cur.length - 1]) > 1.5) end();
    (cur = cur || []).push(p.m);
  }
  end();
  return runs;
}
function trackLabel() {
  const pts = track.filter((p) => p.m != null);
  if (pts.length < 8) return { text: 'speel een paar noten', notes: [] };
  let glide = 0; for (let i = 1; i < pts.length; i++) { const d = Math.abs(pts[i].m - pts[i - 1].m); if (d > 0.12 && d < 1) glide++; }
  const notes = trackRuns().filter((n, i, a) => i === 0 || n !== a[i - 1]), uniq = [...new Set(notes)];
  if (glide > pts.length * 0.4) return { text: 'glijdend: LFO op de toonhoogte', notes: uniq };
  if (uniq.length === 1) return { text: 'vaste toon: ' + noteName(uniq[0]), notes: uniq };
  for (let p = 2; p <= 6; p++) { // kleinste herhaling zoeken
    if (notes.length < p * 2) break;
    const tail = notes.slice(-p * 2);
    if (tail.slice(0, p).every((n, i) => n === tail[p + i]) && new Set(tail.slice(0, p)).size > 1) {
      const cyc = tail.slice(p), lo = cyc.indexOf(Math.min(...cyc)), ordered = cyc.slice(lo).concat(cyc.slice(0, lo));
      return { text: 'patroon: ' + ordered.map(noteName).join(' · '), notes: uniq };
    }
  }
  if (uniq.length >= 4) return { text: 'willekeurig: wisselende noten', notes: uniq };
  return { text: uniq.map(noteName).join(' · '), notes: uniq };
}
let trackInfo = { text: '', notes: [] };
function drawTrack(now) {
  const { g, w, h, dpr } = prep($('cTrack'));
  if (now - trackLabelAt > 300) { trackLabelAt = now; trackInfo = trackLabel(); $('trackText').textContent = trackInfo.text; }
  const vis = track.filter((p) => now - p.t <= VIEW_MS), ms = vis.filter((p) => p.m != null).map((p) => p.m);
  const padT = 8 * dpr, padB = 16 * dpr, H = h - padT - padB, X = (t) => w - ((now - t) / VIEW_MS) * w;
  // helderheid: dunne lijn, logaritmisch 100 Hz tot 10 kHz
  g.strokeStyle = C.acc2; g.globalAlpha = 0.8; g.lineWidth = 1.4 * dpr; g.beginPath();
  let pen = false;
  for (const p of track) {
    if (p.c == null) { pen = false; continue; }
    const y = padT + H - Math.max(0, Math.min(1, Math.log10(p.c / 100) / 2)) * H;
    pen ? g.lineTo(X(p.t), y) : g.moveTo(X(p.t), y); pen = true;
  }
  g.stroke(); g.globalAlpha = 1;
  g.font = 10 * TS() * dpr + 'px system-ui, sans-serif'; g.fillStyle = C.mute;
  g.fillText('−' + S.trackSec + ' s', 2 * dpr, h - 3 * dpr); g.fillText('nu', w - 16 * dpr, h - 3 * dpr);
  if (!ms.length) return;
  let lo = Math.floor(Math.min(...ms)), hi = Math.ceil(Math.max(...ms));
  if (hi - lo < 7) { const mid = (lo + hi) / 2; lo = Math.floor(mid - 3.5); hi = Math.ceil(mid + 3.5); }
  lo -= 1; hi += 1;
  const Y = (m) => padT + H - ((m - lo) / (hi - lo)) * H;
  g.strokeStyle = 'rgba(' + C.linergb + ',.12)'; g.lineWidth = dpr;
  for (const n of trackInfo.notes.slice(0, 8)) {
    if (n < lo || n > hi) continue;
    g.beginPath(); g.moveTo(0, Y(n)); g.lineTo(w, Y(n)); g.stroke();
    g.fillText(noteName(n), 3 * dpr, Y(n) - 3 * dpr);
  }
  // toonhoogte: trappen, onderbroken bij stilte
  g.strokeStyle = C.acc; g.lineWidth = 2.4 * LW() * dpr; g.lineJoin = 'round'; g.beginPath(); pen = false;
  let lastT = -1e9, prevY = 0;
  for (let i = 0; i < track.length; i++) {
    const p = track[i];
    if (p.m == null) { if (p.t - lastT > 350) pen = false; continue; } // korte stilte tussen noten: trap doorlopen
    const x = X(p.t), y = Y(p.m), x2 = i + 1 < track.length ? X(track[i + 1].t) : w;
    if (pen) { g.lineTo(x, prevY); g.lineTo(x, y); } else g.moveTo(x, y);
    g.lineTo(x2, y); pen = true; lastT = p.t; prevY = y;
  }
  g.stroke();
}

// ---------- A/B: klank bewaren en vergelijken ----------
let AB = load('ss-ab', []), abIdx = -1, abMatch = 0;
function abSel() { return abIdx >= 0 ? AB[abIdx] : null; }
function specLog() { // 160 punten, 30 Hz tot 16 kHz, in dB
  const bw = ctx.sampleRate / anM.fftSize, out = [];
  for (let i = 0; i < 160; i++) { const f = 30 * Math.pow(16000 / 30, i / 159); out.push(Math.round(binsMax(spec, bw, f * 0.891, f * 1.122))); }
  return out;
}
function abSave() {
  if (!ctx || env.level < -70) { $('abInfo').textContent = 'speel eerst een klank'; return; }
  const f0 = smooth.f0 || 0, n = waveWindow(f0), start = triggerEnd(tdW, n);
  const wave = Array.from(snapshot(tdW, start, n)).map((v) => Math.round(v * 1000) / 1000);
  const num = AB.reduce((m, x) => Math.max(m, x.num || 0), 0) + 1;
  AB.unshift({ num, name: 'Klank ' + num, spec: specLog(), wave, f0, cent: Math.round(smooth.cent), shape: shapeBest, decay: Math.round(env.decayMs), at: Date.now() });
  if (AB.length > 8) AB.pop();
  try { localStorage.setItem('ss-ab', JSON.stringify(AB)); } catch (e) {}
  abIdx = 0; renderAB();
}
function renderAB() {
  const box = $('abList'); box.innerHTML = '';
  AB.forEach((x, i) => {
    const b = document.createElement('button'); b.textContent = x.name; b.setAttribute('aria-pressed', i === abIdx);
    b.onclick = () => { abIdx = abIdx === i ? -1 : i; renderAB(); };
    const del = document.createElement('button'); del.className = 'x'; del.setAttribute('aria-label', x.name + ' verwijderen'); del.textContent = '×';
    del.onclick = () => { AB.splice(i, 1); if (abIdx >= AB.length) abIdx = AB.length - 1; if (abIdx === i) abIdx = -1; try { localStorage.setItem('ss-ab', JSON.stringify(AB)); } catch (e) {} renderAB(); };
    box.append(b, del);
  });
  $('abCmp').hidden = abIdx < 0;
  $('abInfo').textContent = abIdx < 0 ? (AB.length ? 'tik een klank om te vergelijken' : 'bewaar een klank') : 'stippellijn = ' + AB[abIdx].name;
}
function updateAB(now) {
  const x = abSel(); if (!x) return;
  if (env.level < -70) { $('abPct').textContent = 'stil'; return; }
  // hoe dicht zit je erbij: vorm van het spectrum (klankkleur), los van het volume
  const live = specLog();
  const rel = (arr) => { const mx = Math.max(...arr); return arr.map((v) => Math.max(-60, v - mx)); };
  const L = rel(live), R = rel(x.spec); let d = 0, n = 0;
  for (let i = 0; i < 160; i++) { if (L[i] <= -60 && R[i] <= -60) continue; d += Math.abs(L[i] - R[i]); n++; }
  const pct = n ? Math.max(0, Math.min(100, 100 - (d / n) * 4)) : 0;
  abMatch = abMatch * 0.8 + pct * 0.2;
  $('abMeter').style.width = abMatch.toFixed(0) + '%';
  $('abMeter').style.background = abMatch > 85 ? 'var(--acc2)' : 'var(--acc)';
  $('abPct').textContent = Math.round(abMatch) + '%';
  const rows = [
    ['Helderheid', x.cent ? fmtHz(x.cent) : '–', smooth.cent ? fmtHz(smooth.cent) + (x.cent ? (smooth.cent > x.cent * 1.15 ? ' · te helder' : smooth.cent < x.cent * 0.87 ? ' · te dof' : ' · goed') : '') : '–'],
    ['Vorm', x.shape ? SHAPES[x.shape].name : '–', shapeBest ? SHAPES[shapeBest].name : '–'],
    ['Noot', x.f0 ? noteOf(x.f0).name : '–', smooth.f0 ? noteOf(smooth.f0).name : '–'],
    ['Decay', x.decay ? x.decay + ' ms' : '–', env.decayMs ? Math.round(env.decayMs) + ' ms' : '–'],
  ];
  if (now - (updateAB.t || 0) > 200) {
    updateAB.t = now;
    $('abRows').innerHTML = rows.map((r) => '<span>' + r[0] + '</span><b>' + r[1] + '</b><i>nu</i><b>' + r[2] + '</b>').join('');
  }
}

// ---------- opnemen ----------
let rec = null, recParts = [], recStart = 0, recDest = null, recUrls = [];
function toggleRec() {
  if (rec) { rec.stop(); return; }
  if (!ctx) return;
  const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  let s = stream;
  if (!s) { recDest = ctx.createMediaStreamDestination(); anT.connect(recDest); s = recDest.stream; } // demo opnemen
  rec = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 256000 } : undefined);
  recParts = []; recStart = Date.now();
  rec.ondataavailable = (e) => e.data.size && recParts.push(e.data);
  rec.onstop = () => {
    const blob = new Blob(recParts, { type: rec.mimeType || mime });
    const ext = blob.type.includes('webm') ? 'webm' : 'm4a';
    recs.unshift({ blob, name: 'synthscope-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.' + ext, secs: Math.round((Date.now() - recStart) / 1000) });
    if (recDest) { try { anT.disconnect(recDest); } catch (e) {} recDest = null; }
    rec = null; $('rec').classList.remove('on'); $('rec').setAttribute('aria-label', 'Opnemen');
    renderRecs(); $('recs').hidden = false;
  };
  rec.start(); $('rec').classList.add('on'); $('rec').setAttribute('aria-label', 'Stop opname');
}
function renderRecs() {
  const ul = $('recList'); ul.innerHTML = '';
  recUrls.forEach((u) => URL.revokeObjectURL(u)); recUrls = [];
  if (!recs.length) { ul.innerHTML = '<li>Nog geen opnames. Tik op de rode knop.</li>'; return; }
  recs.forEach((r) => {
    const li = document.createElement('li');
    const a = document.createElement('audio'); a.controls = true; a.src = URL.createObjectURL(r.blob); recUrls.push(a.src);
    const t = document.createElement('div'); t.textContent = r.name + ' · ' + r.secs + ' sec' + (r.saved ? ' · bewaard' : '');
    const b = document.createElement('button'); b.textContent = r.saved ? 'Nog een keer delen' : 'Bewaar of deel'; b.onclick = () => share(r);
    li.append(t, a, b); ul.appendChild(li);
  });
}
async function share(r) {
  const file = new File([r.blob], r.name, { type: r.blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: r.name }); r.saved = true; renderRecs(); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = r.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000); r.saved = true; renderRecs();
}

// ---------- ingang kiezen ----------
async function openPicker() {
  const list = $('pickList'); list.innerHTML = '';
  let devs = [];
  try { devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch (e) {}
  const cur = stream ? stream.getAudioTracks()[0].getSettings().deviceId : null;
  devs.forEach((d, i) => {
    const b = document.createElement('button');
    b.textContent = (d.label || 'Ingang ' + (i + 1)) + (USB_HINT.test(d.label) ? '  · USB' : '');
    b.setAttribute('aria-pressed', d.deviceId === cur);
    b.onclick = () => { $('pickDlg').close(); openInput(d.deviceId).catch(fail); };
    list.appendChild(b);
  });
  const demo = document.createElement('button'); demo.textContent = 'Demo (zonder apparaat)';
  demo.setAttribute('aria-pressed', !!demoNodes);
  demo.onclick = () => { $('pickDlg').close(); openDemo(); };
  list.appendChild(demo);
  $('pickDlg').showModal();
}

// ---------- instellingen ----------
const SW = (c) => '<i class="sw" style="background:' + c + '"></i>';
const SETTINGS_UI = [
  { h: 'Uiterlijk' },
  { k: 'accent', t: 'Kleur', s: 'Accentkleur van de hele app.', o: [['amber', SW('#FFB547') + 'Amber'], ['mint', SW('#5EE0C8') + 'Mint'], ['violet', SW('#B79CFF') + 'Violet']] },
  { k: 'theme', t: 'Weergave', s: 'Automatisch volgt je iPhone. Zwart is echt zwart: rustig in het donker en zuinig op een OLED-scherm.', o: [['auto', 'Automatisch'], ['dark', 'Donker'], ['light', 'Licht'], ['black', 'Zwart (OLED)']] },
  { k: 'text', t: 'Tekstgrootte', s: 'Groter is makkelijker af te lezen op afstand.', o: [['normaal', 'Normaal'], ['groot', 'Groot']] },
  { h: 'Indeling' },
  { k: 'layout', t: 'Indeling', s: 'Groot + 2 klein: alles op één scherm. Alles onder elkaar: scrollen, alle beelden tegelijk.', o: [['stage', 'Groot + 2 klein'], ['list', 'Alles onder elkaar']] },
  { k: 'strip', t: 'Meetwaarden-strook', s: 'Uit geeft meer ruimte aan de beelden.', o: [[true, 'Aan'], [false, 'Uit']] },
  { k: 'explain', t: 'Uitleg tonen', s: 'Zet uit als je weet wat alles betekent.', o: [[true, 'Aan'], [false, 'Uit']] },
  { reset: 'slots', t: 'Beelden op hun plek', s: 'Tik een klein beeld om het groot te maken. Met het rastericoon kies je welk beeld waar staat.', b: 'Standaard indeling terugzetten' },
  { h: 'Beelden' },
  { k: 'speed', t: 'Snelheid beeld', s: 'Hoe snel spectrum en spectrogram reageren. De meetwaarden blijven altijd even nauwkeurig.', o: [['snel', 'Snel'], ['normaal', 'Normaal'], ['rustig', 'Rustig']] },
  { k: 'zoom', t: 'Zoom golf', s: 'Hoeveel golven je naast elkaar ziet.', o: [[1, '1'], [3, '3'], [8, '8']] },
  { k: 'hist', t: 'Historie', s: 'Hoeveel seconden er boven de golf meelopen.', o: [[0, 'Uit'], [1, '1 s'], [3, '3 s'], [6, '6 s']] },
  { k: 'scale', t: 'Hoogte golf', s: 'Automatisch vult het venster. Echt niveau toont hoe hard het werkelijk is.', o: [['auto', 'Automatisch'], ['echt', 'Echt niveau']] },
  { k: 'lineW', t: 'Lijndikte', s: 'Voor de golf, de kicks en de toonhoogte.', o: [['dun', 'Dun'], ['normaal', 'Normaal'], ['dik', 'Dik']] },
  { k: 'specStyle', t: 'Spectrum', s: 'Staafjes of een vloeiende lijn.', o: [['bars', 'Staafjes'], ['line', 'Lijn']] },
  { k: 'peakLine', t: 'Piek-lijn in spectrum', s: 'Streepjes die even blijven hangen op de hoogste stand.', o: [[true, 'Aan'], [false, 'Uit']] },
  { k: 'range', t: 'Bereik spectrum', s: 'Bas zoomt in op 30 Hz tot 2 kHz: handig voor kicks en bas.', o: [['vol', '30 Hz–16 kHz'], ['bas', 'Bas']] },
  { k: 'trackSec', t: 'Toonhoogte over tijd', s: 'Hoeveel seconden je terugkijkt. Langer laat lange patronen zien.', o: [[4, '4 s'], [8, '8 s']] },
  { h: 'Meten' },
  { k: 'a4', t: 'Stemtoon A4', s: 'Verandert de nootnaam en de cents. De meting zelf blijft hetzelfde.', o: [[440, '440 Hz'], [442, '442 Hz'], [432, '432 Hz']] },
  { k: 'names', t: 'Nootnamen', s: 'Kruisen of mollen.', o: [['sharp', 'C♯ D♯ F♯'], ['flat', 'D♭ E♭ G♭']] },
  { h: 'Overig' },
  { k: 'wake', t: 'Scherm aan houden', s: 'Je iPhone gaat niet op slot zolang de app luistert.', o: [[true, 'Aan'], [false, 'Uit']] },
  { reset: 'all', t: 'Alles terugzetten', s: 'Alle instellingen en de indeling terug naar standaard. Bewaarde A/B-klanken blijven.', b: 'Alles terugzetten' },
];

function renderSettings() {
  const body = $('setBody'); body.innerHTML = '';
  for (const it of SETTINGS_UI) {
    if (it.h) { const h = document.createElement('h3'); h.textContent = it.h; const box = document.createElement('div'); box.className = 'set h'; box.appendChild(h); body.appendChild(box); continue; }
    const box = document.createElement('div'); box.className = 'set';
    box.innerHTML = '<b>' + it.t + '</b><small>' + it.s + '</small>';
    const seg = document.createElement('div'); seg.className = 'seg';
    if (it.reset) {
      const b = document.createElement('button'); b.textContent = it.b;
      b.onclick = () => {
        if (it.reset === 'slots') S.slots = JSON.parse(JSON.stringify(DEF.slots));
        else S = JSON.parse(JSON.stringify(DEF));
        save(); applySettings(); renderSettings();
      };
      seg.appendChild(b);
    } else for (const [v, lab] of it.o) {
      const b = document.createElement('button'); b.innerHTML = lab; b.setAttribute('aria-pressed', S[it.k] === v);
      b.onclick = () => { S[it.k] = v; save(); applySettings(); renderSettings(); };
      seg.appendChild(b);
    }
    box.appendChild(seg); body.appendChild(box);
  }
}

function applySettings() {
  applyTheme();
  document.body.classList.toggle('noexplain', !S.explain);
  document.body.classList.toggle('bigtext', S.text === 'groot');
  document.body.classList.toggle('listmode', S.layout === 'list');
  VIEW_MS = S.trackSec * 1000; TRACK_MS = VIEW_MS * 2;
  if (!$('stage').hidden) layout();
  keepAwake();
  if (an) an.smoothingTimeConstant = SPEEDS[S.speed].smooth;
  waveHist.length = 0; specPeak = null; sgramReset = true;
  requestAnimationFrame(drawShapeIcons);
}

// ---------- focusmodus ----------
function toggleFocus(card) {
  const on = !card.classList.contains('focus');
  document.querySelectorAll('.card.focus').forEach((c) => c.classList.remove('focus'));
  card.classList.toggle('focus', on);
  document.body.classList.toggle('focused', on);
  const b = card.querySelector('[data-focus]');
  b.setAttribute('aria-label', on ? 'Terug' : b.dataset.label);
  b.innerHTML = on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>' : b.dataset.icon;
  sgramReset = true; waveHist.length = 0;
  requestAnimationFrame(drawShapeIcons);
}

function vis(k) { return S.layout === 'list' ? VIEW_PANELS[view].includes(k) : S.slots[view].includes(k); }
function showView(v) {
  if (v === 'beat' && view !== 'beat') kickOnsets.length = 0; // tempo opnieuw meten
  view = v;
  document.querySelectorAll('.card.focus').forEach((c) => toggleFocus(c));
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === v));
  layout();
}
// groot beeld bovenaan, twee kleine eronder (liggend: ernaast)
function layout() {
  const list = S.layout === 'list', sl = list ? VIEW_PANELS[view] : S.slots[view];
  document.querySelectorAll('.panel').forEach((p) => {
    let i = sl.indexOf(p.dataset.p);
    if (list && i > 0) i = 0; // alles groot, onder elkaar
    p.style.order = list ? sl.indexOf(p.dataset.p) : '';
    p.hidden = i < 0;
    p.classList.toggle('big', i === 0); p.classList.toggle('small', i > 0);
    p.style.gridArea = ['m', 'a', 'b'][i] || '';
    p.setAttribute('aria-label', i > 0 ? PANELS[p.dataset.p] + ': tik om groot te maken' : PANELS[p.dataset.p]);
  });
  $('ab').hidden = view !== 'ab';
  $('sTiles').hidden = view !== 'synth' || !S.strip; $('bTiles').hidden = view !== 'beat' || !S.strip;
  $('stageHint').hidden = view === 'ab';
  sgramReset = true; specPeak = null;
  requestAnimationFrame(drawShapeIcons);
}
// scherm aan houden zolang de app luistert (Safari vanaf iOS 16.4)
let wakeLock = null;
async function keepAwake() {
  const want = S.wake && document.body.classList.contains('live') && document.visibilityState === 'visible';
  try {
    if (want && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => (wakeLock = null)); }
    else if (!want && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { wakeLock = null; }
}
document.addEventListener('visibilitychange', keepAwake);
function swapToMain(k) {
  const sl = S.slots[view], i = sl.indexOf(k);
  if (i <= 0) return;
  [sl[0], sl[i]] = [sl[i], sl[0]]; save(); layout();
}
function openSlotPicker(k) {
  const list = $('slotList'); list.innerHTML = '';
  for (const n of VIEW_PANELS[view]) {
    const b = document.createElement('button'), sl = S.slots[view];
    const where = sl.indexOf(n);
    b.textContent = PANELS[n] + (where === 0 ? '  · groot' : where > 0 ? '  · klein' : '');
    b.setAttribute('aria-pressed', n === k);
    b.onclick = () => {
      const i = sl.indexOf(k), j = sl.indexOf(n);
      if (j >= 0) [sl[i], sl[j]] = [sl[j], sl[i]]; else sl[i] = n;
      save(); layout(); $('slotDlg').close();
    };
    list.appendChild(b);
  }
  $('slotDlg').showModal();
}
const PICK_BTN = '<button class="mini" data-pick aria-label="Ander beeld kiezen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"></path></svg></button>';
const FOCUS_BTN = '<button class="mini" data-focus aria-label="Volledig scherm"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"></path></svg></button>';
function initPanels() {
  document.querySelectorAll('.panel').forEach((p) => {
    const lab = p.querySelector('.lab');
    let r = lab.querySelector('.r');
    if (!r) { r = document.createElement('span'); r.className = 'r'; if (lab.children[1]) r.appendChild(lab.children[1]); lab.appendChild(r); }
    if (!r.querySelector('[data-focus]')) r.insertAdjacentHTML('beforeend', FOCUS_BTN);
    r.querySelector('[data-focus]').insertAdjacentHTML('beforebegin', PICK_BTN);
    r.querySelector('[data-pick]').onclick = () => openSlotPicker(p.dataset.p);
    p.addEventListener('click', (e) => { if (!e.target.closest('button') && p.classList.contains('small')) swapToMain(p.dataset.p); });
  });
}
function fail(e) {
  const why = {
    NotAllowedError: 'Geen toestemming voor geluid. Sta de microfoon toe in Safari (aA-knop in de adresbalk, Website-instellingen) en probeer opnieuw.',
    NotFoundError: 'Geen ingang gevonden. Sluit je S-1 of T-8 aan (S-1 op batterij) en probeer opnieuw.',
    OverconstrainedError: 'Deze ingang is er niet meer. Kies een andere via de knop rechtsboven.',
    NotReadableError: 'De ingang is bezet door een andere app. Sluit die app en probeer opnieuw.',
  };
  alert(why[e.name] || 'Geen toegang tot geluid (' + e.name + '). Probeer opnieuw.');
}

// ---------- knoppen ----------
$('start').onclick = () => openInput().catch(fail);
$('demo').onclick = () => openDemo();
$('dev').onclick = openPicker;
$('pickClose').onclick = () => $('pickDlg').close();
$('settings').onclick = () => { renderSettings(); $('setDlg').showModal(); };
$('setClose').onclick = () => $('setDlg').close();
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => showView(b.dataset.v)));
$('freeze').onclick = () => { frozen = !frozen; $('freeze').setAttribute('aria-pressed', frozen); $('freeze').textContent = frozen ? 'Verder' : 'Stilzetten'; };
$('rec').onclick = toggleRec;
$('showRecs').onclick = () => { $('recs').hidden = !$('recs').hidden; renderRecs(); };
$('abSave').onclick = abSave;
addEventListener('beforeunload', (e) => { if (recs.some((r) => !r.saved)) { e.preventDefault(); e.returnValue = ''; } }); // opnames staan alleen in het geheugen
initPanels();
addEventListener('resize', () => requestAnimationFrame(drawShapeIcons)); // draaien of volledig scherm
$('slotClose').onclick = () => $('slotDlg').close();
$('recsClose').onclick = () => ($('recs').hidden = true);
document.querySelectorAll('[data-focus]').forEach((b) => {
  b.dataset.label = b.getAttribute('aria-label'); b.dataset.icon = b.innerHTML;
  b.onclick = () => toggleFocus(b.closest('.card'));
});
applySettings();
renderAB();
