// Tijdbalk van de kaarten: afspeelknop, grote tijd, en een balk om te slepen met gemeten en verwachte tijd.
import { I } from './icons.js';
const $ = id => document.getElementById(id);
export class Scrub {
  // p: voorvoegsel van de id's. onSeek(ts) bij slepen, onPlay() bij de knop.
  constructor(el, p, { onSeek, onPlay }) {
    this.p = p; this.onSeek = onSeek; this.t0 = 0; this.t1 = 1; this.step = 3e5;
    el.innerHTML = `<div class="sb"><button id="${p}Play" class="play" aria-label="Afspelen"><svg class="ring" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22"/></svg><span id="${p}Pi">${I('play', 'fill')}</span></button>
      <div class="sbt"><b id="${p}Tl"></b><span id="${p}Sub"></span></div><div class="sbp" id="${p}Read" aria-live="off"></div></div>
     <div class="trk" id="${p}Trk"><div class="bars" id="${p}Bars"></div><div class="rail"><i class="fut"></i><i class="fil"></i></div><i class="nowt"></i><i class="knob"></i>
      <input type="range" id="${p}T" class="sr" min="0" step="1" aria-label="Tijdstip op de kaart"></div><div class="tks" id="${p}Tks" aria-hidden="true"></div>`;
    this.el = el; this.trk = $(p + 'Trk');
    $(p + 'Play').onclick = onPlay;
    const seek = e => { const r = this.trk.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left - 8) / (r.width - 16))); this.onSeek(this.t0 + f * (this.t1 - this.t0)); };
    let drag = false;
    this.trk.addEventListener('pointerdown', e => { if (this.off) return; drag = true; this.trk.setPointerCapture(e.pointerId); this.trk.classList.add('drag'); seek(e); });
    this.trk.addEventListener('pointermove', e => drag && seek(e));
    for (const n of ['pointerup', 'pointercancel']) this.trk.addEventListener(n, () => { drag = false; this.trk.classList.remove('drag'); });
    $(p + 'T').oninput = e => this.onSeek(this.t0 + e.target.value * this.step);
  }
  f(ts) { return this.t1 > this.t0 ? Math.max(0, Math.min(1, (ts - this.t0) / (this.t1 - this.t0))) : 0; }
  pos(ts) { return 'calc(8px + (100% - 16px) * ' + this.f(ts).toFixed(4) + ')'; }
  // now: scheiding tussen gemeten en verwacht (null = geen). ticks: [[ts, tekst]]
  range({ t0, t1, step = 3e5, now = null, ticks = [] }) {
    Object.assign(this, { t0, t1, step, off: !(t1 > t0) });
    this.el.classList.toggle('one', this.off); this.trk.style.setProperty('--now', now == null ? '101%' : this.pos(now)); this.trk.classList.toggle('hasnow', now != null);
    const T = $(this.p + 'T'); T.max = this.off ? 0 : Math.round((t1 - t0) / step); T.disabled = this.off; $(this.p + 'Play').disabled = this.off;
    $(this.p + 'Tks').innerHTML = ticks.map(([ts, t, cls]) => { const f = this.f(ts); return `<span class="${cls || ''}" style="left:${this.pos(ts)};transform:translateX(${f < .06 ? '-8px' : f > .94 ? 'calc(-100% + 8px)' : '-50%'})">${t}</span>`; }).join('');
  }
  // items: [{ts, h 0-1, c kleur}], breedte in ms
  bars(items, width) {
    const w = this.t1 - this.t0;
    $(this.p + 'Bars').innerHTML = items.map(b => `<i style="left:${this.pos(b.ts)};width:calc((100% - 16px) * ${(width / w * .72).toFixed(4)});height:${Math.round(b.h * 100)}%;background:${b.c}"></i>`).join('');
  }
  at(ts, time, sub, spoken) {
    this.trk.style.setProperty('--at', this.pos(ts));
    if (this._k === time + sub) return; this._k = time + sub;
    $(this.p + 'Tl').textContent = time; $(this.p + 'Sub').innerHTML = sub || '';
    const T = $(this.p + 'T'); T.value = Math.round((ts - this.t0) / this.step); T.setAttribute('aria-valuetext', spoken || time);
  }
  read(html) { if (this._r !== html) { this._r = html; $(this.p + 'Read').innerHTML = html; } }
  playing(on) { const b = $(this.p + 'Play'); $(this.p + 'Pi').innerHTML = I(on ? 'pause' : 'play', 'fill'); b.setAttribute('aria-label', on ? 'Pauze' : 'Afspelen'); b.classList.toggle('on', on); }
  buffer(f) { const b = $(this.p + 'Play'); b.style.setProperty('--buf', f); b.classList.toggle('buf', f < 1); }
}
