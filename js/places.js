// Plekken: Alkmaar, waar ik nu ben (GPS) en bewaarde plekken (zoeken via Open-Meteo Geocoding).
import { esc } from './nl.js';

const $ = id => document.getElementById(id);
export const ALK = { key: 'alk', name: 'Alkmaar', lat: 52.632, lon: 4.748 };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const saved = () => read('weer:places', []);
const setSaved = l => localStorage.setItem('weer:places', JSON.stringify(l));
let gps = read('weer:gps', null);

export function current() {
  const k = localStorage.getItem('weer:place') || 'alk';
  if (k === 'gps' && gps) return gps;
  return saved().find(p => p.key === k) || ALK;
}
const r2 = x => Math.round(x * 100) / 100; // ongeveer 1 km: genoeg voor het weer, minder precies opgeslagen

export function renderPlaces(onChange) {
  const cur = current(), el = $('places');
  const list = [ALK, { key: 'gps', name: 'Waar ik nu ben' }, ...saved()];
  el.innerHTML = list.map(p => `<button data-k="${esc(p.key)}" aria-pressed="${p.key === cur.key}">${p.key === 'gps' ? '◎ ' : ''}${esc(p.name)}</button>${p.key === cur.key && !['alk', 'gps'].includes(p.key) ? `<button class="delbtn" data-k="${esc(p.key)}" data-del="1" aria-label="${esc(p.name)} verwijderen">×</button>` : ''}`).join('')
    + '<button data-k="+" aria-label="Plek toevoegen">+ Plek</button>';
  el.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const k = b.dataset.k;
    if (b.dataset.del) { setSaved(saved().filter(p => p.key !== k)); localStorage.setItem('weer:place', 'alk'); renderPlaces(onChange); onChange(); return; }
    if (k === '+') return search(onChange);
    if (k === 'gps') {
      b.textContent = 'Zoeken…';
      try {
        const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { timeout: 15000, maximumAge: 10 * 60e3 }));
        gps = { key: 'gps', name: 'Waar ik nu ben', lat: r2(pos.coords.latitude), lon: r2(pos.coords.longitude) };
        localStorage.setItem('weer:gps', JSON.stringify(gps));
      } catch { b.textContent = 'Locatie niet toegestaan'; setTimeout(() => renderPlaces(onChange), 2500); return; }
    }
    localStorage.setItem('weer:place', k); renderPlaces(onChange); onChange();
  };
}

async function search(onChange) {
  if ($('plForm')) return $('plQ').focus();
  const el = $('places');
  el.insertAdjacentHTML('afterend', '<form id="plForm" class="plform"><input id="plQ" placeholder="Plaatsnaam, bijvoorbeeld Bergen" autocomplete="off"><button class="btn">Zoek</button></form><div class="row" id="plRes"></div>');
  $('plQ').focus();
  $('plForm').onsubmit = async ev => {
    ev.preventDefault();
    const q = $('plQ').value.trim(); if (!q) return;
    $('plRes').innerHTML = '<span class="tag">Zoeken…</span>';
    try {
      const j = await (await fetch('https://geocoding-api.open-meteo.com/v1/search?' + new URLSearchParams({ name: q, count: 6, language: 'nl', format: 'json' }))).json();
      const R = j.results || [];
      $('plRes').innerHTML = R.length ? R.map((r, i) => `<button data-i="${i}">${esc(r.name)}<span class="tag"> ${esc(r.admin1 || r.country || '')}</span></button>`).join('') : '<span class="tag">Niets gevonden.</span>';
      $('plRes').onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        const r = R[+b.dataset.i], p = { key: 'p' + r.id, name: r.name, lat: r2(r.latitude), lon: r2(r.longitude), tz: r.timezone };
        setSaved([...saved().filter(x => x.key !== p.key), p]); localStorage.setItem('weer:place', p.key);
        $('plForm').remove(); $('plRes').remove(); renderPlaces(onChange); onChange();
      };
    } catch { $('plRes').innerHTML = '<span class="tag">Zoeken lukt nu niet (geen verbinding).</span>'; }
  };
}
