// Vloeiend bewegende radar. Elk beeld wordt een veld met regensterkte (0-255, logschaal). Tussen twee echte beelden
// meten we hoe de buien verschuiven en laten we ze op de videokaart die weg afleggen, in plaats van beeld voor beeld te springen.
// Op de tijdstippen zelf zie je altijd precies het echte beeld.
import { rainRGBA } from './wmap.js';

const LO = 0.05, SPAN = Math.log(80 / LO);
export const mm2lev = mm => mm > LO ? Math.min(255, Math.round(255 * Math.log(mm / LO) / SPAN)) : 0;
export const lev2mm = l => l < 12 ? 0 : LO * Math.exp(l / 255 * SPAN);

// ---------- verschuiving tussen twee beelden ----------
// Blokken vergelijken op een verkleind beeld, daarna gladstrijken. Geeft per rasterpunt pixels per minuut.
const GX = 24;
function shrink(f, s) {
  if (f.small) return f.small;
  const w = Math.floor(f.W / s), h = Math.floor(f.H / s), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0; for (let j = 0; j < s; j++) { let p = (y * s + j) * f.W + x * s; for (let i = 0; i < s; i++) a += f.L[p++]; } o[y * w + x] = a / (s * s); }
  return f.small = { o, w, h };
}
export function motion(A, B, minutes, vmax, fine = 300) {
  const s = Math.max(2, Math.round(A.W / fine)), a = shrink(A, s), b = shrink(B, s), { w, h } = a;
  const GY = Math.max(4, Math.round(GX * h / w)), R = Math.max(2, Math.ceil(vmax * minutes / s) + (fine > 300 ? 1 : 0)), half = Math.round(w / GX * 1.1);
  const vx = new Float32Array(GX * GY), vy = new Float32Array(GX * GY), wt = new Float32Array(GX * GY);
  const n = 2 * R + 1, cost = new Float32Array(n * n);
  let sx = 0, sy = 0, sw = 0;
  for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
    const cx = Math.round((gx + .5) / GX * w), cy = Math.round((gy + .5) / GY * h);
    const x0 = Math.max(R, cx - half), x1 = Math.min(w - R - 1, cx + half), y0 = Math.max(R, cy - half), y1 = Math.min(h - R - 1, cy + half);
    if (x1 - x0 < 6 || y1 - y0 < 6) continue;
    let e = 0; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) e += a.o[y * w + x];
    const cnt = (x1 - x0) * (y1 - y0) / 4; if (e / cnt < 3) continue; // hier regent het niet
    let best = 1e12, bi = 0, bj = 0, sum = 0;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      let c = 0; const off = j * w + i;
      for (let y = y0; y < y1; y += 2) for (let x = x0, p = y * w + x0; x < x1; x += 2, p += 2) c += Math.abs(a.o[p] - b.o[p + off]);
      c = c / cnt + .02 * Math.hypot(i, j); cost[(j + R) * n + i + R] = c; sum += c;
      if (c < best) { best = c; bi = i; bj = j; }
    }
    if (Math.abs(bi) === R || Math.abs(bj) === R) continue; // buiten bereik: niet te vertrouwen
    const C = (i, j) => cost[(j + R) * n + i + R], sub = (l, m, r) => { const d = l - 2 * m + r; return d > 1e-6 ? Math.max(-.5, Math.min(.5, .5 * (l - r) / d)) : 0; };
    const dx = bi + sub(C(bi - 1, bj), best, C(bi + 1, bj)), dy = bj + sub(C(bi, bj - 1), best, C(bi, bj + 1));
    const q = Math.max(0, sum / (n * n) - best) / (best + .5), k = gy * GX + gx; // duidelijk beste plek = veel vertrouwen
    vx[k] = dx * s / minutes; vy[k] = dy * s / minutes; wt[k] = q; sx += vx[k] * q; sy += vy[k] * q; sw += q;
  }
  const mx = sw ? sx / sw : 0, my = sw ? sy / sw : 0, ox = new Float32Array(GX * GY), oy = new Float32Array(GX * GY);
  // Uitschieters weg en gladstrijken; waar niets te meten is geldt de gemiddelde trek
  const lim = Math.max(.35, .75 * Math.hypot(mx, my));
  for (let k = 0; k < wt.length; k++) if (wt[k] && Math.hypot(vx[k] - mx, vy[k] - my) > lim) wt[k] *= .1;
  for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) {
    let a1 = mx * .15, a2 = my * .15, a3 = .15;
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= GX || Y >= GY) continue; const k = Y * GX + X, g = wt[k] * Math.exp(-(i * i + j * j) / 5); a1 += vx[k] * g; a2 += vy[k] * g; a3 += g; }
    ox[y * GX + x] = a1 / a3; oy[y * GX + x] = a2 / a3;
  }
  return { GX, GY, vx: ox, vy: oy, mx, my, sure: sw > 0 };
}

// ---------- reeks beelden ----------
const merc = (lon, lat) => [(lon + 180) / 360, .5 - Math.log(Math.tan((90 + lat) * Math.PI / 360)) / (2 * Math.PI)];
export class Reel {
  // frames: [{ts, kind, load()}], bbox [w, s, e, n], elk beeld in Mercator
  // opt: kmh = snelste bui die we zoeken, fine = breedte van het beeld waarop we de verschuiving meten
  constructor(frames, bbox, now, onLoad, { kmh = 160, fine = 300 } = {}) {
    this.kmh = kmh; this.fine = fine;
    this.F = frames; this.now = now; this.onLoad = onLoad; this.dead = false; this.vel = new Map();
    const [x0, y1] = merc(bbox[0], bbox[1]), [x1, y0] = merc(bbox[2], bbox[3]); this.box = [x0, y0, x1, y1];
    this.t0 = frames[0].ts; this.t1 = frames[frames.length - 1].ts;
    this.kmW = 40075 * (x1 - x0) * Math.cos((bbox[1] + bbox[3]) / 2 * Math.PI / 180);
  }
  // Laadvolgorde: eerst nu, dan een grof raster over de hele tijdlijn, dan de gaten vullen. Zo kan de animatie snel starten.
  order() {
    const F = this.F, n = F.length, i0 = Math.max(0, F.findLastIndex(f => f.kind === 'meting')), got = new Set(), out = [];
    const add = i => { if (i >= 0 && i < n && !got.has(i)) { got.add(i); out.push(i); } };
    add(i0); add(i0 - 1); add(0); add(n - 1);
    while (got.size < n) {
      const s = [...got].sort((a, b) => a - b); let best = -1, at = 0;
      for (let k = 1; k < s.length; k++) { const g = s[k] - s[k - 1] > 1 ? F[s[k]].ts - F[s[k - 1]].ts : -1; if (g > best) { best = g; at = k; } }
      add((s[at] + s[at - 1]) >> 1);
    }
    return out;
  }
  // parallel: false = alles tegelijk aanvragen (KNMI-wachtrij regelt het tempo), true = één voor één, getal = zoveel tegelijk
  async load(parallel = false) {
    const ord = this.order(), one = async i => {
      const f = this.F[i]; if (this.dead) return;
      try { Object.assign(f, await f.load(() => !this.dead)); } catch { f.fail = true; }
      if (this.dead) return;
      for (const k of [i, i + 1]) this.pair(k);
      this.onLoad?.(f);
    };
    await one(ord[0]);
    if (this.F[ord[0]].fail) throw new Error('beeld van nu niet geladen');
    if (parallel) { const q = ord.slice(1); await Promise.all(Array.from({ length: +parallel }, async () => { while (q.length) await one(q.shift()); })); } else await Promise.all(ord.slice(1).map(one));
  }
  pair(k) { // verschuiving tussen beeld k-1 en k, in een rustig moment
    const a = this.F[k - 1], b = this.F[k]; if (!a?.L || !b?.L || this.vel.has(k)) return;
    this.vel.set(k, null);
    const job = () => { if (this.dead) return; const px = this.kmW / a.W; this.vel.set(k, motion(a, b, (b.ts - a.ts) / 6e4, this.kmh / 60 / px, this.fine)); this.onVel?.(); };
    (window.requestIdleCallback || (f => setTimeout(f, 30)))(job, { timeout: 1500 });
  }
  get done() { return this.F.filter(f => f.L || f.fail).length / this.F.length; }
  // Speelbaar als nergens meer dan een half uur tussen twee geladen beelden zit
  get ready() {
    let last = null, open = false;
    for (const f of this.F) { if (f.L) { if (open && (last == null || f.ts - last > 31 * 6e4)) return false; last = f.ts; open = false; } else if (!f.fail) open = true; }
    return last != null && !open;
  }
  around(ts) {
    let a = null, b = null;
    for (const f of this.F) if (f.L) { if (f.ts <= ts) a = f; else { b = f; break; } }
    a ||= b; b ||= a; return a && { a, b, f: a === b ? 0 : (ts - a.ts) / (b.ts - a.ts) };
  }
  velocity(ts) { // de dichtstbijzijnde gemeten verschuiving
    let best = null, d = 1e15;
    for (const [k, v] of this.vel) if (v?.sure) { const m = Math.abs((this.F[k].ts + this.F[k - 1].ts) / 2 - ts); if (m < d) { d = m; best = v; } }
    return best;
  }
  // Regen op een plek op een willekeurig tijdstip, met dezelfde verschuiving als op de kaart
  mm(ts, lon, lat) {
    const w = this.around(ts); if (!w) return null;
    const v = w.a === w.b ? null : this.velocity(ts), [x, y] = merc(lon, lat); let dx = 0, dy = 0;
    if (v) { const k = Math.min(v.GY - 1, Math.max(0, Math.floor((y - this.box[1]) / (this.box[3] - this.box[1]) * v.GY))) * v.GX + Math.min(v.GX - 1, Math.max(0, Math.floor((x - this.box[0]) / (this.box[2] - this.box[0]) * v.GX))), m = (w.b.ts - w.a.ts) / 6e4; dx = v.vx[k] * m; dy = v.vy[k] * m; }
    const a = this.mmAt(w.a, lon, lat, -dx * w.f, -dy * w.f), b = this.mmAt(w.b, lon, lat, dx * (1 - w.f), dy * (1 - w.f));
    return a == null || b == null ? a ?? b : a + (b - a) * w.f;
  }
  mmAt(...a) { const l = this.levAt(...a); return l == null ? null : lev2mm(l); }
  levAt(f, lon, lat, dx = 0, dy = 0) {
    if (!f?.L) return null;
    const [x, y] = merc(lon, lat), u = (x - this.box[0]) / (this.box[2] - this.box[0]) * f.W + dx, v = (y - this.box[1]) / (this.box[3] - this.box[1]) * f.H + dy;
    if (u < 1 || v < 1 || u > f.W - 2 || v > f.H - 2) return null;
    let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += f.L[(Math.floor(v) + j) * f.W + Math.floor(u) + i];
    return s / 9;
  }
}

// ---------- kaartlaag (WebGL) ----------
const VS = 'attribute vec2 p;uniform mat4 m;uniform vec4 box;varying highp vec2 uv;void main(){uv=p;gl_Position=m*vec4(mix(box.xy,box.zw,p),0.,1.);}';
const FS = `precision highp float;varying highp vec2 uv;uniform sampler2D A,B,V,C;uniform vec2 sz;uniform float f,mins,vmax,op;
vec4 w4(float t){float s=1.-t;return vec4(s*s*s,3.*t*t*t-6.*t*t+4.,3.*s*s*s-6.*s*s+4.,t*t*t)/6.;}
float cub(sampler2D T,vec2 q){vec2 x=q*sz-.5,i=floor(x),r=x-i;vec4 a=w4(r.x),b=w4(r.y);vec2 gx=vec2(a.x+a.y,a.z+a.w),gy=vec2(b.x+b.y,b.z+b.w);
 vec2 hx=vec2(a.y/gx.x-1.,a.w/gx.y+1.)+i.x+.5,hy=vec2(b.y/gy.x-1.,b.w/gy.y+1.)+i.y+.5;
 return gy.x*(gx.x*texture2D(T,vec2(hx.x,hy.x)/sz).r+gx.y*texture2D(T,vec2(hx.y,hy.x)/sz).r)+gy.y*(gx.x*texture2D(T,vec2(hx.x,hy.y)/sz).r+gx.y*texture2D(T,vec2(hx.y,hy.y)/sz).r);}
void main(){vec2 v=(texture2D(V,uv).rg*255.-128.)/127.*vmax*mins/sz;
 float l=mix(cub(A,uv-v*f),cub(B,uv+v*(1.-f)),f);
 vec2 e=min(uv,1.-uv);float edge=smoothstep(0.,.03,min(e.x,e.y));
 vec4 c=texture2D(C,vec2(l*255./256.+.5/256.,.5));gl_FragColor=c*op*edge;}`;

export class RadarLayer {
  // color(0-255) → [r, g, b, a]: eigen kleurschaal, anders de regenschaal
  constructor(id = 'wxradar', color) { this.color = color; this.id = id; this.type = 'custom'; this.renderingMode = '2d'; this.ts = 0; this.op = 1; this.reel = null; }
  onAdd(map, gl) {
    this.map = map; this.gl = gl;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error('radar: ' + gl.getShaderInfoLog(o)); return o; };
    const P = this.P = gl.createProgram(); gl.attachShader(P, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(P, sh(gl.FRAGMENT_SHADER, FS)); gl.bindAttribLocation(P, 0, 'p'); gl.linkProgram(P);
    this.U = Object.fromEntries(['m', 'box', 'A', 'B', 'V', 'C', 'sz', 'f', 'mins', 'vmax', 'op'].map(n => [n, gl.getUniformLocation(P, n)]));
    this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.tex = new Map(); this.vtex = new Map();
    const ramp = new Uint8Array(1024);
    for (let i = 0; i < 256; i++) { // kleurverloop, met een zachte rand waar de regen begint
      if (this.color) { const c = this.color(i), al = c[3] / 255; ramp.set([c[0] * al, c[1] * al, c[2] * al, c[3]], i * 4); continue; }
      const c = rainRGBA(Math.max(.1, LO * Math.exp(i / 255 * SPAN))), x = Math.max(0, Math.min(1, (i - 10) / 26)), al = c[3] / 255 * x * x * (3 - 2 * x);
      ramp.set([c[0] * al, c[1] * al, c[2] * al, 255 * al], i * 4);
    }
    this.ctex = this.make(gl.RGBA, 256, 1, ramp);
  }
  make(fmt, w, h, data) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, fmt, gl.UNSIGNED_BYTE, data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  keep(map, key, make, max) { // kleine voorraad op de videokaart, oudste eruit
    let t = map.get(key); if (t) { map.delete(key); map.set(key, t); return t; }
    t = make(); map.set(key, t); if (map.size > max) { const k = map.keys().next().value; this.gl.deleteTexture(map.get(k)); map.delete(k); } return t;
  }
  set(reel) { this.reel = reel; this.map?.triggerRepaint(); }
  at(ts, op = 1) { this.ts = ts; this.op = op; this.map?.triggerRepaint(); }
  render(gl, arg) {
    const R = this.reel, w = R?.around(this.ts); if (!w || this.op <= 0) return;
    const { a, b, f } = w, vmax = 4, v = a === b ? null : R.velocity(this.ts);
    gl.activeTexture(gl.TEXTURE3);
    const T = x => this.keep(this.tex, x, () => this.make(gl.LUMINANCE, x.W, x.H, x.L), 6), ta = T(a), tb = T(b);
    const tv = this.keep(this.vtex, v || 0, () => { if (!v) return this.make(gl.RGBA, 1, 1, new Uint8Array([128, 128, 0, 255]));
      const d = new Uint8Array(v.GX * v.GY * 4), q = x => Math.max(1, Math.min(255, Math.round(128 + x / vmax * 127))); for (let i = 0; i < v.GX * v.GY; i++) { d[i * 4] = q(v.vx[i]); d[i * 4 + 1] = q(v.vy[i]); d[i * 4 + 3] = 255; }
      return this.make(gl.RGBA, v.GX, v.GY, d); }, 30);
    gl.useProgram(this.P); const U = this.U;
    [[ta, U.A], [tb, U.B], [tv, U.V], [this.ctex, U.C]].forEach(([t, u], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u, i); });
    gl.uniformMatrix4fv(U.m, false, arg.defaultProjectionData?.mainMatrix || arg); gl.uniform4fv(U.box, R.box); gl.uniform2f(U.sz, a.W, a.H);
    gl.uniform1f(U.f, f); gl.uniform1f(U.mins, (b.ts - a.ts) / 6e4); gl.uniform1f(U.vmax, vmax); gl.uniform1f(U.op, this.op);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  onRemove(map, gl) { for (const m of [this.tex, this.vtex]) { for (const t of m.values()) gl.deleteTexture(t); m.clear(); } gl.deleteTexture(this.ctex); gl.deleteBuffer(this.buf); gl.deleteProgram(this.P); this.map = null; }
}
