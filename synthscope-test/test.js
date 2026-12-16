// USB-test: krijgt de iPhone het geluid van de S-1 / T-8 binnen?
const $ = (id) => document.getElementById(id);
let stream = null, ctx = null, analyser = null, source = null, raf = 0, lastBlob = null;

const USB_HINT = /s-?1|t-?8|roland|usb|aira/i;
const BUILTIN_HINT = /iphone|ipad|built-?in|ingebouwd|microfoon|microphone|default/i;

$('env').textContent =
  'audioSession: ' + ('audioSession' in navigator ? 'ja' : 'nee') +
  ' · MediaRecorder: ' + ('MediaRecorder' in window ? 'ja' : 'nee');

function constraints(deviceId) {
  const a = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
  if (deviceId) a.deviceId = { exact: deviceId };
  return { audio: a, video: false };
}

async function open(deviceId) {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  // Bekende omweg: zonder dit kiest Safari op iOS soms toch de ingebouwde microfoon.
  if ('audioSession' in navigator) {
    try { navigator.audioSession.type = 'play-and-record'; } catch (e) { /* niet erg */ }
  }
  stream = await navigator.mediaDevices.getUserMedia(constraints(deviceId));
  const track = stream.getAudioTracks()[0];
  const s = track.getSettings ? track.getSettings() : {};

  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') await ctx.resume();
  if (source) source.disconnect();
  source = ctx.createMediaStreamSource(stream);
  analyser = ctx.createAnalyser();
  analyser.fftSize = 4096;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);

  $('label').textContent = track.label || '(geen naam)';
  $('rate').textContent = (s.sampleRate || ctx.sampleRate) + ' Hz';
  $('ch').textContent = s.channelCount || '?';

  const v = $('verdict');
  if (USB_HINT.test(track.label)) {
    v.textContent = 'Het apparaat is gevonden via USB';
    v.className = 'verdict ok';
  } else if (BUILTIN_HINT.test(track.label)) {
    v.textContent = 'Dit is de microfoon van je telefoon, niet de USB-ingang';
    v.className = 'verdict warn';
  } else {
    v.textContent = 'Ingang onbekend: speel iets en kijk of de golf beweegt';
    v.className = 'verdict';
  }

  await fillDevices(s.deviceId);
  ['live', 'scope', 'rec'].forEach((id) => ($(id).hidden = false));
  cancelAnimationFrame(raf);
  draw();
}

async function fillDevices(current) {
  const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
  const sel = $('pick');
  sel.innerHTML = '';
  list.forEach((d, i) => {
    const o = document.createElement('option');
    o.value = d.deviceId;
    o.textContent = d.label || 'Ingang ' + (i + 1);
    if (d.deviceId === current) o.selected = true;
    sel.appendChild(o);
  });
}

function draw() {
  const c = $('wave'), dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth * dpr, h = c.clientHeight * dpr;
  if (c.width !== w) { c.width = w; c.height = h; }
  const g = c.getContext('2d');
  const buf = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(buf);

  // Zoek een stijgende nuldoorgang, dan staat de golf stil in beeld.
  let start = 0;
  for (let i = 1; i < buf.length / 2; i++) {
    if (buf[i - 1] < 0 && buf[i] >= 0) { start = i; break; }
  }
  const n = Math.min(1024, buf.length - start);

  g.clearRect(0, 0, w, h);
  g.strokeStyle = 'rgba(232,251,249,.14)';
  g.lineWidth = dpr;
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  g.strokeStyle = '#86D3CD';
  g.lineWidth = 2.5 * dpr;
  g.lineJoin = 'round';
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * w, y = h / 2 - buf[start + i] * h * 0.45;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();

  let peak = 0;
  for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
  const db = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
  $('lvl').style.width = Math.max(0, Math.min(100, ((db + 60) / 60) * 100)) + '%';
  $('db').textContent = isFinite(db) ? db.toFixed(1) + ' dB' : 'stil';
  $('db').className = db > -1 ? 'bad' : '';

  raf = requestAnimationFrame(draw);
}

function pickMime() {
  const opts = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
  return opts.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}

async function record() {
  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 256000 } : undefined);
  const parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.onstop = () => {
    lastBlob = new Blob(parts, { type: rec.mimeType || mime || 'audio/mp4' });
    const a = $('play');
    a.src = URL.createObjectURL(lastBlob);
    a.hidden = false;
    $('dl').disabled = false;
    $('recBtn').disabled = false;
    $('recBtn').textContent = 'Nog eens';
  };
  rec.start();
  $('recBtn').disabled = true;
  let left = 5;
  $('recBtn').textContent = 'Opnemen… ' + left;
  const t = setInterval(() => {
    left--;
    if (left > 0) $('recBtn').textContent = 'Opnemen… ' + left;
    else { clearInterval(t); rec.stop(); }
  }, 1000);
}

async function save() {
  if (!lastBlob) return;
  const ext = lastBlob.type.includes('webm') ? 'webm' : 'm4a';
  const name = 'synthscope-test-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.' + ext;
  const file = new File([lastBlob], name, { type: lastBlob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
}

$('start').addEventListener('click', async () => {
  $('start').disabled = true;
  $('start').textContent = 'Bezig…';
  try {
    await open();
    $('start').textContent = 'Opnieuw verbinden';
  } catch (e) {
    $('start').textContent = 'Probeer opnieuw';
    alert('Geen toegang tot geluid: ' + e.name + '. Check of de pagina via https draait en microfoontoegang is toegestaan.');
  }
  $('start').disabled = false;
});
$('pick').addEventListener('change', (e) => open(e.target.value).catch((err) => alert(err.name)));
$('recBtn').addEventListener('click', record);
$('dl').addEventListener('click', save);
navigator.mediaDevices && navigator.mediaDevices.addEventListener &&
  navigator.mediaDevices.addEventListener('devicechange', () => stream && fillDevices());
