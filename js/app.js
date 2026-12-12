// Opstart, tabbladen, kleurstand en verversen.
import { load } from './data.js';
import { renderNL, rerenderNL } from './nl.js';

const $ = id => document.getElementById(id);

// ---------- kleurstand: Automatisch → Licht → Donker ----------
const THEMES = [['', 'Auto'], ['light', 'Licht'], ['dark', 'Donker']];
function applyTheme(v) {
  v ? document.documentElement.dataset.theme = v : delete document.documentElement.dataset.theme;
  $('theme').textContent = THEMES.find(t => t[0] === v)[1];
  $('theme').setAttribute('aria-label', 'Kleurstand: ' + THEMES.find(t => t[0] === v)[1].toLowerCase() + '. Tik om te wisselen.');
}
applyTheme(localStorage.getItem('weer:theme') || '');
$('theme').onclick = () => {
  const cur = document.documentElement.dataset.theme || '', nxt = THEMES[(THEMES.findIndex(t => t[0] === cur) + 1) % 3][0];
  localStorage.setItem('weer:theme', nxt); applyTheme(nxt); rerenderNL(); us?.rerender?.();
};

// ---------- tabbladen ----------
let us = null;
async function showTab(id) {
  for (const t of ['nl', 'us']) { $('t-' + t).setAttribute('aria-selected', t === id); $('p-' + t).hidden = t !== id; }
  localStorage.setItem('weer:tab', id);
  if (id === 'us') { us = us || await import('./us.js'); us.show(); }
}
$('t-nl').onclick = () => showTab('nl');
$('t-us').onclick = () => showTab('us');

// ---------- gegevens ----------
let state = null;
async function refresh(force) {
  state = await load(force);
  if (!state.model) {
    renderNL(state);
    $('head').textContent = 'Geen gegevens';
    $('talk').textContent = 'Er zijn nog geen gegevens bewaard en de bron is niet bereikbaar. Probeer het later opnieuw.';
    return;
  }
  renderNL(state);
}

refresh();
showTab(localStorage.getItem('weer:tab') || 'nl');
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); us?.refresh?.(); } });
setInterval(() => { if (!document.hidden) refresh(); }, 10 * 60e3);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { rerenderNL(); us?.rerender?.(); });
addEventListener('online', () => refresh(true));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* zonder offline-modus werkt de app gewoon */ });
