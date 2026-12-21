// Opstart, tabbladen, kleurstand en verversen.
import { load } from './data.js';
import { cached } from './net.js';
import { current, renderPlaces } from './places.js';
import { renderNL, rerenderNL } from './nl.js';
let nlmap = null;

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
  localStorage.setItem('weer:theme', nxt); applyTheme(nxt); rerenderNL(); us?.rerender?.(); nlmap?.themeChanged?.();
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
let nc = null; // KNMI-radarverwachting voor Alkmaar (2 uur), voor het droogvenster
async function nowcastNL() {
  const loc = current();
  if (nc?.data && nc.key === loc.key && Date.now() - nc.at < 5 * 60e3) return nc;
  if (nc?.key !== loc.key) nc = null;
  // KNMI-radarverwachting dekt alleen Nederland en omgeving
  if (loc.lat < 49.4 || loc.lat > 55.7 || loc.lon < 0.6 || loc.lon > 10.4) return nc;
  try { const r = await (await import('./knmi.js')).nowcast(loc.lat, loc.lon); nc = { key: loc.key, data: r?.data || null, at: Date.now() }; }
  catch (e) { nc = { key: loc.key, data: nc?.data || null, at: nc?.at || Date.now(), error: navigator.onLine ? 'geen verbinding met de server' : 'geen internet' }; }
  return nc;
}
// De kaart (bibliotheek, tegels en modelraster, samen zo'n 2,5 MB) pas laden als je er bijna bent
let mapWanted = false;
function startMap() {
  if (mapWanted) return; mapWanted = true;
  const go = () => import('./nlmap.js').then(async m => { nlmap = m; await m.init(); pushNC(); }).catch(e => console.error(e));
  if (!('IntersectionObserver' in window)) return go();
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '0px' });
  io.observe($('nlmapCard'));
}
// Waarschuwingen en getijden komen van de hulpstap (data/hulp.json op de eigen site)
let hulp = null, as = null, asMod = null;
async function loadHulp(force) {
  const r = await cached('hulp', 'data/hulp.json', 10 * 60e3, force);
  hulp = r.data ? r.data : null;
  if (!hulp && r.error) hulp = { waarschuwingen: { error: 'hulpstap nog niet actief' }, getij: { error: 'hulpstap nog niet actief' } };
}
function extra() {
  const S = {};
  if (nc) S.knmi = { name: 'Radarverwachting', s: nc, what: 'KNMI-radar, 2 uur vooruit' };
  const w = hulp?.waarschuwingen, g = hulp?.getij;
  if (w) S.warn = { name: 'Waarschuwingen', s: w, what: 'KNMI en Rijkswaterstaat via MeteoAlarm' };
  if (as?.aq) S.aq = { name: 'Luchtkwaliteit en pollen', s: as.aq, what: 'Open-Meteo, CAMS Europa' };
  if (as?.sea) S.sea = { name: 'Zee bij Egmond', s: as.sea, what: 'Open-Meteo Marine' };
  if (g) S.tide = { name: 'Getij IJmuiden', s: g, what: 'Rijkswaterstaat' };
  return { nowcast: nc && !nc.error ? nc.data : null, warnings: w ? { items: w.data, error: w.error, at: w.at } : null, sources: S, loc: current() };
}
async function side(force) {
  const loc = current();
  await Promise.all([loadHulp(force), (async () => { asMod = asMod || await import('./airsea.js'); const r = await asMod.loadAirSea(force, loc); if (current().key === loc.key) as = r; })()]);
  if (current().key === loc.key) asMod.renderAirSea(as, hulp?.getij, loc); // intussen een andere plek gekozen: niet tekenen
}
const pushNC = () => nlmap?.setNowcast?.(nc && !nc.error ? nc.data : null, current());
// Alle tijden zijn Nederlandse tijd. Zeg dat erbij als het op de gekozen plek een ander uur is.
function tzNote(loc) {
  let el = $('tzNote'), t = '';
  try { const tz = loc.key === 'gps' ? Intl.DateTimeFormat().resolvedOptions().timeZone : loc.tz, h = z => new Date().toLocaleString('nl-NL', { timeZone: z, hour: '2-digit', minute: '2-digit' }); if (tz && h(tz) !== h('Europe/Amsterdam')) t = 'Tijden zijn Nederlandse tijd. Daar is het nu ' + h(tz) + '.'; } catch { /* onbekende tijdzone */ }
  el.textContent = t; el.hidden = !t;
}
async function refresh(force) {
  const ncP = nowcastNL(); // eerst in de KNMI-wachtrij, vóór de kaartbeelden
  const sideP = side(force).catch(e => console.error(e));
  const loc = current();
  $('placeName').textContent = loc.name; tzNote(loc);
  const st = await load(force, loc);
  if (current().key !== loc.key) return; // intussen een andere plek gekozen
  state = st;
  if (state.model) state.model.place = loc.name;
  if (!state.model) {
    await sideP; renderNL(state, extra()); ncP.then(pushNC); startMap();
    $('head').textContent = 'Geen gegevens';
    $('talk').textContent = 'Er zijn nog geen gegevens bewaard en de bron is niet bereikbaar. Probeer het later opnieuw.';
    $('facts').innerHTML = '<p>Er zijn nog geen gegevens bewaard en de bron is niet bereikbaar. Probeer het later opnieuw.</p>';
    return;
  }
  renderNL(state, extra());
  requestAnimationFrame(startMap); // na het vullen: dan staat de kaart op zijn echte plek
  await Promise.all([ncP, sideP]); renderNL(state, extra()); pushNC();
}

renderPlaces(() => { $('head').textContent = 'Even geduld'; $('talk').textContent = ''; $('facts').innerHTML = ''; refresh(); });
refresh();
import('./push.js').then(m => m.renderPush()).catch(e => console.error(e));
showTab(localStorage.getItem('weer:tab') || 'nl');
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); us?.refresh?.(); } });
setInterval(() => { if (!document.hidden) refresh(); }, 10 * 60e3);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { rerenderNL(); us?.rerender?.(); nlmap?.themeChanged?.(); });
addEventListener('online', () => refresh(true));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* zonder offline-modus werkt de app gewoon */ });
