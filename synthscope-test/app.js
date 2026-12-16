// SynthScope: zie wat je S-1 en T-8 doen. Live golf, spectrum, meetwaarden, beat-view en opnemen.
const $ = (id) => document.getElementById(id);

// ---------- kleuren en weergave (automatisch / donker / licht) ----------
const C = {};
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['acc', 'acc2', 'purple', 'ink', 'mute', 'accrgb', 'linergb']) C[k] = cs.getPropertyValue('--' + k).trim();
}
readColors();
const THEMES = ['auto', 'dark', 'light'], THEME_LABEL = { auto: 'automatisch', dark: 'donker', light: 'licht' };
function applyTheme(t) {
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  try { localStorage.setItem('ss-theme', t); } catch (e) {}
  readColors();
  const b = $('theme'); if (b) b.setAttribute('aria-label', 'Weergave: ' + THEME_LABEL[t] + '. Tik om te wisselen.');
  const f = $('themeFill'); if (f) f.setAttribute('d', t === 'dark' ? 'M12 4a8 8 0 0 1 0 16a8 8 0 0 1 0-16z' : t === 'light' ? '' : 'M12 4a8 8 0 0 1 0 16z');
  if (typeof drawShapeIcons === 'function' && document.getElementById('shapeChips')) requestAnimationFrame(drawShapeIcons);
}
function currentTheme() { try { return localStorage.getItem('ss-theme') || 'auto'; } catch (e) { return 'auto'; } }
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { readColors(); requestAnimationFrame(() => typeof drawShapeIcons === 'function' && drawShapeIcons()); });
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const USB_HINT = /s-?1|t-?8|roland|usb|aira/i;

let ctx, stream, src, an, anLong, demoNodes = null, raf = 0;
let view = 'synth', frozen = false;
let td, tdLong, spec, specLin, specOld = null, specOldAt = 0;
let lastChangeAt = 0;
const recs = [];

// ---------- verbinden ----------
async function setupCtx() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') await ctx.resume();
  an = ctx.createAnalyser(); an.fftSize = 8192; an.smoothingTimeConstant = 0.6;
  anLong = ctx.createAnalyser(); anLong.fftSize = 32768; anLong.smoothingTimeConstant = 0;
  td = new Float32Array(an.fftSize); tdLong = new Float32Array(anLong.fftSize);
  spec = new Float32Array(an.frequencyBinCount); specLin = new Float32Array(an.frequencyBinCount);
}

async function openInput(deviceId) {
  stopAll();
  if ('audioSession' in navigator) { try { navigator.audioSession.type = 'play-and-record'; } catch (e) {} }
  const a = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
  if (deviceId) a.deviceId = { exact: deviceId };
  stream = await navigator.mediaDevices.getUserMedia({ audio: a });
  await setupCtx();
  src = ctx.createMediaStreamSource(stream);
  src.connect(an); src.connect(anLong);
  const label = stream.getAudioTracks()[0].label || 'Ingang';
  setDevice(label, USB_HINT.test(label) ? 'usb' : 'mic');
  go();
}

async function openDemo() {
  stopAll();
  await setupCtx();
  const out = ctx.createGain(); out.gain.value = 0.5;
  out.connect(an); out.connect(anLong); out.connect(ctx.destination);
  demoNodes = { out, timer: 0, step: 0, start: ctx.currentTime };
  const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const spb = 60 / 124 / 4; // zestiende noten op 124 BPM
  const seq = [33, 33, 45, 33, 36, 33, 40, 33]; // A1-baslijn
  let next = ctx.currentTime + 0.05;
  const tick = () => {
    while (next < ctx.currentTime + 0.2) {
      const s = demoNodes.step++, t = next;
      if (view === 'beat' && s % 4 === 0) { // kick
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.09);
        g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
        o.connect(g).connect(out); o.start(t); o.stop(t + 0.45);
      }
      if (view === 'beat' && s % 8 === 4) { // clap
        const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        n.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 1.2;
        g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        n.connect(f).connect(g).connect(out); n.start(t);
      }
      if (view === 'beat' && s % 4 === 2 || s % 16 === 15) { // hats
        const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        n.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = 8000;
        g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        n.connect(f).connect(g).connect(out); n.start(t);
      }
      if (s % (view === 'beat' ? 2 : 4) === 0) { // bas-synth met filter dat langzaam open en dicht gaat
        const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        const shp = view === 'beat' ? 'sawtooth' : ['sawtooth', 'square', 'triangle', 'sine', 'pulse'][Math.floor(s / 32) % 5];
        if (shp === 'pulse') o.setPeriodicWave(pulseWave()); else o.type = shp; o.frequency.value = 440 * Math.pow(2, (seq[(s / 2) % 8] - 69) / 12);
        const sweep = 0.5 + 0.5 * Math.sin((t - demoNodes.start) * 0.35);
        f.type = 'lowpass';
        // op het Synth-scherm staat het filter verder open, zodat je de vormen goed hoort en ziet
        if (view === 'beat') { f.Q.value = 9; f.frequency.value = 200 + sweep * 2600; } else { f.Q.value = 1; f.frequency.value = 2500 + sweep * 6000; }
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.005);
        const len = view === 'beat' ? spb * 1.8 : spb * 3.6;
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

let _pulse = null;
function pulseWave() {
  // puls van 25%: de browser heeft die niet ingebouwd, dus zelf opbouwen uit boventonen
  if (_pulse) return _pulse;
  const N = 64, re = new Float32Array(N), im = new Float32Array(N);
  for (let n = 1; n < N; n++) { re[n] = (2 / (n * Math.PI)) * Math.sin(Math.PI * n * 0.25); }
  return (_pulse = ctx.createPeriodicWave(re, im));
}

function stopAll() {
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  if (src) { src.disconnect(); src = null; }
  if (demoNodes) { clearInterval(demoNodes.timer); demoNodes.out.disconnect(); demoNodes = null; }
}

function setDevice(name, kind) {
  $('devName').textContent = name;
  $('dot').className = kind;
}

function go() {
  $('connect').hidden = true;
  $('tabs').hidden = false; $('dock').hidden = false;
  showView(view);
  requestAnimationFrame(drawShapeIcons);
  shapeSmooth = null;
  waveHist.length = 0; kickHist.length = 0; specOld = null; hits.length = 0; kickOnsets.length = 0;
  cancelAnimationFrame(raf); loop();
}

// ---------- analyse ----------
function pitch(buf, sr, lo = 30, hi = 1000, off = 0, n = 2048) {
  // McLeod-methode (NSDF): betrouwbaarder dan gewone autocorrelatie, minder octaaffouten.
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
  // pieken na de eerste nuldoorgang verzamelen
  let l = 1; while (l < maxL && ns[l] > 0) l++;
  const peaks = []; let best = 0;
  for (; l < maxL; l++) {
    if (l >= minL && ns[l] > 0 && ns[l] > ns[l - 1] && ns[l] >= ns[l + 1]) { peaks.push(l); best = Math.max(best, ns[l]); }
  }
  if (best < 0.6) return 0;
  const L = peaks.find((x) => ns[x] >= best * 0.9);
  if (!L) return 0;
  const a = ns[L - 1], b = ns[L], d = ns[L + 1];
  const shift = (a - d) / (2 * (a - 2 * b + d)) || 0;
  return sr / (L + shift);
}

function noteOf(f) {
  const m = 69 + 12 * Math.log2(f / 440), r = Math.round(m);
  return { name: NOTES[(r + 1200) % 12] + (Math.floor(r / 12) - 1), cents: Math.round((m - r) * 100) };
}

function fmtHz(f) { return f >= 1000 ? (f / 1000).toFixed(1).replace('.', ',') + ' kHz' : Math.round(f) + ' Hz'; }

function bandEnergy(lo, hi) {
  const bw = ctx.sampleRate / an.fftSize;
  let s = 0; const a = Math.max(1, Math.floor(lo / bw)), b = Math.min(specLin.length - 1, Math.ceil(hi / bw));
  for (let i = a; i <= b; i++) s += specLin[i];
  return s / (b - a + 1);
}

// envelope: luidheid per beeld, voor decay
const env = { level: 0, peak: 0, peakAt: 0, decayMs: 0, armed: false };

// beat: inslagen per band
const hits = [], kickOnsets = [];
const bands = { low: { avg: 0, last: 0 }, mid: { avg: 0, last: 0 }, high: { avg: 0, last: 0 } };
let peakHold = -Infinity, peakHoldAt = 0, kickShot = null, kickHz = 0, kickDecay = 0;

function analyse(now) {
  an.getFloatTimeDomainData(td);
  an.getFloatFrequencyData(spec);
  for (let i = 0; i < spec.length; i++) specLin[i] = Math.pow(10, spec[i] / 20);

  let pk = 0, rms = 0;
  for (let i = 0; i < td.length; i++) { const v = Math.abs(td[i]); if (v > pk) pk = v; rms += td[i] * td[i]; }
  rms = Math.sqrt(rms / td.length);
  const pdb = pk > 0 ? 20 * Math.log10(pk) : -Infinity;
  if (pdb > peakHold || now - peakHoldAt > 1500) { peakHold = pdb; peakHoldAt = now; }

  // decay: van piek tot 20 dB eronder
  const ldb = rms > 0 ? 20 * Math.log10(rms) : -120;
  if (ldb > env.level + 6 && ldb > -45) { env.peak = ldb; env.peakAt = now; env.armed = true; }
  if (env.armed && ldb > env.peak) env.peak = ldb;
  if (env.armed && ldb < env.peak - 20) { env.decayMs = now - env.peakAt; env.armed = false; }
  if (env.armed && now - env.peakAt > 3000) { env.decayMs = 3000; env.armed = false; }
  env.level = ldb;

  // beat-inslagen
  const e = { low: bandEnergy(30, 150), mid: bandEnergy(300, 3000), high: bandEnergy(6000, 16000) };
  for (const k of ['low', 'mid', 'high']) {
    const b = bands[k];
    const db = 20 * Math.log10(e[k] + 1e-12), avgDb = 20 * Math.log10(b.avg + 1e-12);
    if (db > avgDb + 6 && db > -95 && now - b.last > 110) {
      b.last = now; hits.push({ k, t: now, v: e[k] });
      if (k === 'low') onKick(now);
    }
    b.avg = b.avg * 0.92 + e[k] * 0.08;
    b.now = e[k];
  }
  while (hits.length && now - hits[0].t > 4000) hits.shift();
}

function onKick(now) {
  kickOnsets.push(now); while (kickOnsets.length > 12) kickOnsets.shift();
  // na 450 ms de lange buffer pakken: dan zit de hele kick erin
  setTimeout(() => {
    anLong.getFloatTimeDomainData(tdLong);
    const sr = ctx.sampleRate, len = Math.floor(sr * 0.45);
    let start = tdLong.length - Math.floor(sr * 0.55), mx = 0;
    for (let i = start; i < start + Math.floor(sr * 0.2); i++) mx = Math.max(mx, Math.abs(tdLong[i]));
    for (let i = start; i < tdLong.length; i++) if (Math.abs(tdLong[i]) > mx * 0.3) { start = Math.max(0, i - 40); break; }
    kickShot = tdLong.slice(start, start + len);
    kickHist.unshift(snapshot(kickShot, 0, kickShot.length)); if (kickHist.length > 16) kickHist.pop();
    // toonhoogte van de staart (na 40 ms), alleen 30 tot 200 Hz
    kickHz = pitch(kickShot, sr, 30, 200, Math.floor(sr * 0.09), Math.floor(sr * 0.1));
    // decay: tot omhulling 20 dB onder de piek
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

// ---------- tekenen ----------
function prep(c) {
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth * dpr, h = c.clientHeight * dpr;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d'); g.clearRect(0, 0, w, h); return { g, w, h, dpr };
}

function trigger(buf) {
  for (let i = 1; i < buf.length / 2; i++) if (buf[i - 1] < 0 && buf[i] >= 0) return i;
  return 0;
}

// Golf-historie als gestapelde lijnen: onderaan nu (fel), daarboven steeds ouder (vager).
const waveHist = []; let waveHistAt = 0, waveNorm = 0.02;
const STACK = 32, PTS = 256;

function snapshot(buf, start, n, norm) {
  let pk = 0.02; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(buf[start + i] || 0));
  if (norm) pk = norm;
  const out = new Float32Array(PTS);
  for (let i = 0; i < PTS; i++) out[i] = (buf[start + Math.floor((i / (PTS - 1)) * (n - 1))] || 0) / pk;
  return out;
}

function drawStack(c, hist, now) {
  const { g, w, h, dpr } = prep(c);
  const base = h * 0.8, amp = h * 0.17, rise = (h * 0.62) / STACK;
  g.lineJoin = 'round';
  for (let k = hist.length - 1; k >= 0; k--) {
    const line = hist[k], y0 = base - k * rise, newest = k === 0;
    const fade = 1 - k / STACK;
    g.strokeStyle = newest ? C.acc : 'rgba(' + C.linergb + ',' + (0.08 + 0.42 * fade * fade).toFixed(3) + ')';
    g.lineWidth = (newest ? 2.5 : 1) * dpr;
    g.beginPath();
    for (let i = 0; i < PTS; i++) {
      const x = (i / (PTS - 1)) * w, y = y0 - line[i] * amp;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  }
}

function drawWave(buf, f0, now) {
  // drie periodes als er een toon is, anders een vast stuk
  const n = f0 ? Math.min(buf.length / 2, Math.round((ctx.sampleRate / f0) * 3)) : 1024;
  // stille momenten tussen noten niet opblazen tot ruis: alleen echte klank gaat de historie in
  let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(buf[i]));
  // één schaal voor alle lijnen: een uitstervende noot wordt kleiner, niet ruiziger
  waveNorm = Math.max(pk, waveNorm * 0.96, 0.02);
  if (pk < 0.03 || !f0) { if (waveHist.length) drawStack($('cWave'), waveHist, now); else prep($('cWave')); return; }
  const snap = snapshot(buf, trigger(buf), n, Math.max(pk, waveNorm * 0.35));
  if (!waveHist.length || now - waveHistAt > 90) { waveHist.unshift(snap); waveHistAt = now; if (waveHist.length > STACK) waveHist.pop(); }
  else waveHist[0] = snap;
  drawStack($('cWave'), waveHist, now);
}

const xOfF = (f, w) => (Math.log10(f / 30) / Math.log10(20000 / 30)) * w;

function drawSpec(cid, arr, old, hi) {
  const { g, w, h, dpr } = prep($(cid));
  const bw = ctx.sampleRate / an.fftSize, cols = Math.floor(w / (7 * dpr));
  const val = (a, f0, f1) => {
    let m = -140; for (let i = Math.floor(f0 / bw); i <= Math.ceil(f1 / bw) && i < a.length; i++) m = Math.max(m, a[i]);
    return Math.max(0, Math.min(1, (m + 100) / 80));
  };
  if (old) {
    g.fillStyle = 'rgba(' + C.linergb + ',.12)'; g.strokeStyle = 'rgba(' + C.linergb + ',.45)'; g.lineWidth = 1.5 * dpr;
    g.beginPath(); g.moveTo(0, h);
    for (let c = 0; c <= cols; c++) { const f = 30 * Math.pow(20000 / 30, c / cols); g.lineTo((c / cols) * w, h - val(old, f * 0.95, f * 1.05) * h); }
    g.lineTo(w, h); g.fill(); g.stroke();
    g.fillStyle = 'rgba(' + C.accrgb + ',.28)'; g.strokeStyle = C.acc; g.lineWidth = 2.5 * dpr;
    g.beginPath(); g.moveTo(0, h);
    for (let c = 0; c <= cols; c++) { const f = 30 * Math.pow(20000 / 30, c / cols); g.lineTo((c / cols) * w, h - val(arr, f * 0.95, f * 1.05) * h); }
    g.lineTo(w, h); g.fill(); g.stroke();
    return;
  }
  for (let c = 0; c < cols; c++) {
    const f0 = 30 * Math.pow(20000 / 30, c / cols), f1 = 30 * Math.pow(20000 / 30, (c + 1) / cols);
    const v = Math.max(0.03, val(arr, f0, f1)), bh = v * h;
    g.fillStyle = hi && f1 > hi * 0.85 && f0 < hi * 1.15 ? C.acc2 : C.acc;
    g.beginPath(); g.roundRect ? g.roundRect(c * 7 * dpr, h - bh, 5 * dpr, bh, 2 * dpr) : g.rect(c * 7 * dpr, h - bh, 5 * dpr, bh); g.fill();
  }
}

function drawLanes(now) {
  const { g, w, h, dpr } = prep($('cLanes'));
  const rows = [['low', 'Kick', C.acc], ['mid', 'Clap', C.acc2], ['high', 'Hats', C.purple]];
  const lw = 54 * dpr, rh = h / 3;
  g.font = 600 * 1 + ' ' + 13 * dpr + 'px Figtree, sans-serif'; g.textBaseline = 'middle';
  rows.forEach(([k, name, col], r) => {
    const y = r * rh + rh / 2;
    g.fillStyle = C.ink; g.fillText(name, 0, y);
    g.strokeStyle = 'rgba(' + C.linergb + ',.14)'; g.lineWidth = dpr; g.beginPath(); g.moveTo(lw, y); g.lineTo(w, y); g.stroke();
    g.fillStyle = col;
    hits.filter((x) => x.k === k).forEach((x) => {
      const xp = lw + (1 - (now - x.t) / 4000) * (w - lw);
      const bh = Math.min(rh * 0.8, rh * 0.35 + Math.min(1, x.v * 40) * rh * 0.45);
      g.beginPath(); g.roundRect ? g.roundRect(xp - 5 * dpr, y - bh / 2, 10 * dpr, bh, 4 * dpr) : g.rect(xp - 5 * dpr, y - bh / 2, 10 * dpr, bh); g.fill();
    });
  });
}

const kickHist = [];
function drawKick() {
  const c = $('cKick');
  if (!kickHist.length) {
    const { g, h, dpr } = prep(c);
    g.fillStyle = C.mute; g.font = 13 * dpr + 'px Figtree, sans-serif'; g.fillText('Wacht op een kick…', 8 * dpr, h / 2); return;
  }
  drawStack(c, kickHist);
}

function centroid() {
  const bw = ctx.sampleRate / an.fftSize; let s = 0, m = 0;
  for (let i = 2; i < specLin.length; i++) { const p = specLin[i] * specLin[i]; s += p * i * bw; m += p; }
  return m > 1e-9 ? s / m : 0;
}

function resonance() {
  // smalle piek die ver boven zijn buren uitsteekt, boven de grondtoon
  const bw = ctx.sampleRate / an.fftSize; let best = 0, at = 0;
  for (let i = Math.floor(150 / bw); i < Math.floor(8000 / bw); i++) {
    const k = Math.max(3, Math.round(i * 0.15));
    const around = (spec[i - k] + spec[i + k]) / 2, d = spec[i] - around;
    if (d > best && spec[i] > -60) { best = d; at = i * bw; }
  }
  return best > 12 ? at : 0;
}

let smooth = { f0: 0, cent: 0 }, lastF0 = 0, lastPitchAt = 0;
function updateSynth(now) {
  // toonhoogte 10x per seconde: zwaar rekenwerk, zo blijft het soepel op de telefoon
  if (now - lastPitchAt > 100) { lastF0 = pitch(td, ctx.sampleRate); lastPitchAt = now; }
  const f0 = lastF0;
  if (f0) smooth.f0 = smooth.f0 && Math.abs(f0 / smooth.f0 - 1) < 0.03 ? smooth.f0 * 0.7 + f0 * 0.3 : f0;
  const c = centroid(); smooth.cent = smooth.cent ? smooth.cent * 0.85 + c * 0.15 : c;
  const res = resonance();

  drawWave(td, f0 ? smooth.f0 : 0, now);
  updateShape(f0 ? smooth.f0 : 0, now);
  drawSpec('cSpec', spec, null, res);

  if (f0) {
    const n = noteOf(smooth.f0), sign = n.cents > 0 ? '+' : '';
    $('tNote').innerHTML = n.name + '<em class="' + (Math.abs(n.cents) < 10 ? 'ok' : 'warn') + '">' + sign + n.cents + ' ct</em>';
    $('tNoteSub').textContent = fmtHz(smooth.f0) + (Math.abs(n.cents) < 10 ? ', zuiver' : ', iets ernaast');
    $('noteSmall').textContent = n.name + ' · ' + fmtHz(smooth.f0);
  }
  if (smooth.cent && env.level > -70) {
    $('tBright').textContent = fmtHz(smooth.cent);
    $('tBrightSub').textContent = smooth.cent < 400 ? 'dof en rond' : smooth.cent < 1500 ? 'warm' : smooth.cent < 4000 ? 'helder' : 'scherp';
  }
  $('centSmall').textContent = res ? 'resonantie ≈ ' + fmtHz(res) : '';
  if (env.decayMs) $('tDecay').textContent = env.decayMs >= 3000 ? 'lang' : Math.round(env.decayMs) + ' ms';
  setPeak($('tPeak'), $('tPeakSub'));

  // voor/na: elke 2 sec een momentopname
  if (!specOld || now - specOldAt > 2000) {
    if (specOld) explainChange(specOld.cent, smooth.cent, now);
    specOld = { s: spec.slice(), cent: smooth.cent }; specOldAt = now;
  }
  drawSpec('cDiff', spec, specOld.s);
}

function explainChange(before, after, now) {
  if (!before || !after || env.level < -70) return;
  const r = after / before;
  let t = '';
  if (r > 1.35) t = 'Er komt meer hoog bij: het klinkt <b>helderder</b>. Dat doet de cutoff (filter) open draaien, of een fellere golfvorm.';
  else if (r < 0.74) t = 'Er gaat hoog af: het klinkt <b>doffer en ronder</b>. Typisch voor de cutoff dichtdraaien.';
  if (t) { $('diffText').innerHTML = t; lastChangeAt = now; }
  else if (now - lastChangeAt > 6000) $('diffText').textContent = 'Stabiel. Draai aan een knop en kijk hier.';
}

function setPeak(el, sub) {
  if (!isFinite(peakHold)) { el.textContent = 'stil'; el.className = ''; return; }
  el.textContent = peakHold.toFixed(1).replace('.', ',') + ' dB';
  el.className = peakHold > -1 ? 'bad' : peakHold > -6 ? 'warn' : '';
  if (sub) sub.textContent = peakHold > -1 ? 'te hard: zachter zetten' : 'goed niveau';
}

function updateBeat(now) {
  drawLanes(now); drawKick();
  const b = bpm(); $('bBpm').textContent = b || '–';
  $('bKick').textContent = kickHz > 25 && kickHz < 200 ? Math.round(kickHz) + ' Hz' : '–';
  $('bDecay').textContent = kickShot ? 'decay ' + kickDecay + ' ms' : '–';
  setPeak($('bPeak'));
  const m = (v) => Math.max(0, Math.min(100, ((20 * Math.log10(v || 1e-9) + 90) / 70) * 100)) + '%';
  $('mLow').style.width = m(bands.low.now); $('mMid').style.width = m(bands.mid.now); $('mHigh').style.width = m(bands.high.now);
}

function loop() {
  const now = performance.now();
  if (!frozen) {
    analyse(now);
    view === 'synth' ? updateSynth(now) : updateBeat(now);
  }
  raf = requestAnimationFrame(loop);
}


// ---------- golfvorm herkennen ----------
// Elke basisvorm heeft een eigen patroon van boventonen (harmonischen):
// sinus: geen · driehoek: alleen oneven, zakt snel (1/n²) · blok: alleen oneven (1/n)
// zaag: alle (1/n) · puls (25%): alle, maar elke 4e valt weg.
const SHAPES = {
  sine: { name: 'Sinus', h: (n) => (n === 1 ? 1 : 0), say: 'Zuiver, geen boventonen. Zacht en rond, zoals een sub-bas.', f: (t) => Math.sin(2 * Math.PI * t) },
  triangle: { name: 'Driehoek', h: (n) => (n % 2 ? 1 / (n * n) : 0), say: 'Weinig boventonen, alleen oneven. Zacht, een beetje fluitachtig.', f: (t) => 1 - 4 * Math.abs(((t + 0.25) % 1) - 0.5) },
  square: { name: 'Blok', h: (n) => (n % 2 ? 1 / n : 0), say: 'Alleen oneven boventonen. Hol en houterig, klassiek voor bas en lead.', f: (t) => (t % 1 < 0.5 ? 1 : -1) },
  pulse: { name: 'Puls', h: (n) => Math.abs(Math.sin(Math.PI * n * 0.25)) / n, say: 'Smal blok (pulsbreedte). Dunner en nasaler dan een blok. Draai aan PW om te schuiven.', f: (t) => (t % 1 < 0.25 ? 1 : -1) },
  saw: { name: 'Zaag', h: (n) => 1 / n, say: 'Alle boventonen. Fel en vol: de basis van veel techno-bassen en pads.', f: (t) => 1 - 2 * (t % 1) },
};
const HN = 10;
let shapeSmooth = null, shapeAt = 0, shapeBest = null;

function harmonics(f0) {
  const bw = ctx.sampleRate / an.fftSize, out = [];
  for (let n = 1; n <= HN; n++) {
    const c = Math.round((n * f0) / bw);
    let m = -160; for (let i = c - 2; i <= c + 2; i++) if (spec[i] > m) m = spec[i];
    out.push(m);
  }
  const ref = out[0];
  return out.map((d) => Math.max(-50, d - ref)); // dB t.o.v. de grondtoon, ondergrens -50
}

function matchShape(rel) {
  // Een lowpass-filter haalt de hoge boventonen weg. Daarom tellen de lage het zwaarst,
  // en wegen we alleen boventonen die nog boven de ruis uitkomen.
  const toDb = (v) => (v > 0 ? Math.max(-50, 20 * Math.log10(v)) : -50);
  let res = [];
  for (const k in SHAPES) {
    let err = 0, wsum = 0;
    for (let n = 2; n <= 7; n++) {
      const w = 1 / (n - 1), t = toDb(SHAPES[k].h(n)), m = rel[n - 1];
      // onder -40 dB is 'weg': dan maakt het niet uit hoe ver weg
      const d = Math.abs(Math.max(m, -40) - Math.max(t, -40));
      err += w * d; wsum += w;
    }
    res.push({ k, err: err / wsum });
  }
  res.sort((a, b) => a.err - b.err);
  const best = res[0], second = res[1];
  const conf = Math.max(0, Math.min(1, 1 - best.err / 14)) * Math.min(1, 0.5 + (second.err - best.err) / 10);
  return { k: best.k, conf };
}

function filteredHint(rel, k) {
  // vallen de hogere boventonen sneller weg dan de vorm zou doen? dan staat het filter dicht
  let drop = 0, cnt = 0;
  for (let n = 5; n <= 9; n++) {
    const t = SHAPES[k].h(n); if (!t) continue;
    const td = Math.max(-50, 20 * Math.log10(t)); drop += td - rel[n - 1]; cnt++;
  }
  return cnt && drop / cnt > 12;
}

function updateShape(f0, now) {
  if (!f0 || env.level < -55) return;
  if (now - shapeAt < 120) return;
  shapeAt = now;
  const rel = harmonics(f0);
  shapeSmooth = shapeSmooth ? shapeSmooth.map((v, i) => v * 0.6 + rel[i] * 0.4) : rel;
  const m = matchShape(shapeSmooth);
  shapeBest = m.k;
  document.querySelectorAll('#shapeChips div').forEach((d) => d.classList.toggle('on', d.dataset.s === m.k));
  const pct = Math.round(m.conf * 100);
  $('shapeConf').textContent = pct < 35 ? 'twijfel: gemengd of sterk gefilterd' : SHAPES[m.k].name + ' · ' + pct + '% zeker';
  $('shapeText').textContent = SHAPES[m.k].say + (filteredHint(shapeSmooth, m.k) && m.k !== 'sine' ? ' Het filter staat flink dicht, dus de hoge boventonen zijn weg.' : '');
  drawHarm(shapeSmooth, m.k);
}

function drawHarm(rel, k) {
  const { g, w, h, dpr } = prep($('cHarm'));
  const cw = w / HN, y = (db) => h - ((Math.max(-50, db) + 50) / 50) * (h - 6 * dpr);
  for (let n = 1; n <= HN; n++) {
    const x = (n - 1) * cw;
    g.fillStyle = n % 2 ? C.acc : C.acc2;
    g.beginPath(); const top = y(rel[n - 1]);
    g.roundRect ? g.roundRect(x + cw * 0.2, top, cw * 0.6, h - top, 3 * dpr) : g.rect(x + cw * 0.2, top, cw * 0.6, h - top); g.fill();
    const t = SHAPES[k].h(n), tdb = t > 0 ? 20 * Math.log10(t) : -50;
    g.fillStyle = C.ink; g.beginPath(); g.arc(x + cw / 2, y(tdb), 3.5 * dpr, 0, Math.PI * 2); g.fill();
  }
}

function drawShapeIcons() {
  document.querySelectorAll('#shapeChips div').forEach((d) => {
    const c = d.querySelector('canvas'), { g, w, h, dpr } = prep(c), f = SHAPES[d.dataset.s].f;
    g.strokeStyle = C.ink; g.lineWidth = 1.8 * dpr; g.lineJoin = 'round'; g.beginPath();
    for (let i = 0; i <= 80; i++) { const t = (i / 80) * 2, x = (i / 80) * w, yy = h / 2 - f(t) * h * 0.38; i ? g.lineTo(x, yy) : g.moveTo(x, yy); }
    g.stroke();
  });
}

// ---------- opnemen ----------
let rec = null, recParts = [], recStart = 0;
function toggleRec() {
  if (rec) { rec.stop(); return; }
  const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  let s = stream;
  if (!s) { const d = ctx.createMediaStreamDestination(); an.connect(d); s = d.stream; } // demo opnemen
  rec = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 256000 } : undefined);
  recParts = []; recStart = Date.now();
  rec.ondataavailable = (e) => e.data.size && recParts.push(e.data);
  rec.onstop = () => {
    const blob = new Blob(recParts, { type: rec.mimeType || mime });
    const secs = Math.round((Date.now() - recStart) / 1000);
    const ext = blob.type.includes('webm') ? 'webm' : 'm4a';
    const name = 'synthscope-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.' + ext;
    recs.unshift({ blob, name, secs });
    rec = null; $('rec').classList.remove('on'); $('rec').setAttribute('aria-label', 'Opnemen');
    renderRecs(); $('recs').hidden = false;
  };
  rec.start(); $('rec').classList.add('on'); $('rec').setAttribute('aria-label', 'Stop opname');
}

function renderRecs() {
  const ul = $('recList'); ul.innerHTML = '';
  if (!recs.length) { ul.innerHTML = '<li>Nog geen opnames. Tik op de rode knop.</li>'; return; }
  recs.forEach((r) => {
    const li = document.createElement('li');
    const a = document.createElement('audio'); a.controls = true; a.src = URL.createObjectURL(r.blob);
    const t = document.createElement('div'); t.textContent = r.name + ' · ' + r.secs + ' sec';
    const b = document.createElement('button'); b.textContent = 'Bewaar of deel';
    b.onclick = () => share(r);
    li.append(t, a, b); ul.appendChild(li);
  });
}

async function share(r) {
  const file = new File([r.blob], r.name, { type: r.blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: r.name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = r.name; a.click();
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

function showView(v) {
  view = v;
  $('vSynth').hidden = v !== 'synth'; $('vBeat').hidden = v !== 'beat';
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === v));
  if (v === 'synth') requestAnimationFrame(drawShapeIcons);
}

function fail(e) {
  alert('Geen toegang tot geluid (' + e.name + '). Sta de microfoon toe in Safari en probeer opnieuw.');
}

// ---------- knoppen ----------
$('theme').onclick = () => applyTheme(THEMES[(THEMES.indexOf(currentTheme()) + 1) % 3]);
applyTheme(currentTheme());
$('start').onclick = () => openInput().catch(fail);
$('demo').onclick = () => openDemo();
$('dev').onclick = openPicker;
$('pickClose').onclick = () => $('pickDlg').close();
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => showView(b.dataset.v)));
$('freeze').onclick = () => { frozen = !frozen; $('freeze').setAttribute('aria-pressed', frozen); $('freeze').textContent = frozen ? 'Verder' : 'Stilzetten'; };
$('rec').onclick = toggleRec;
$('showRecs').onclick = () => { $('recs').hidden = !$('recs').hidden; renderRecs(); if (!$('recs').hidden) $('recs').scrollIntoView({ behavior: 'smooth' }); };
