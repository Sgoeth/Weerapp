// Meldingen bij code oranje of rood. Werkt op de iPhone alleen als de app op het beginscherm staat (iOS 16.4 of nieuwer).
import { VAPID_PUBLIC } from './config.js';

const $ = id => document.getElementById(id);
const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;

export async function renderPush() {
  const el = $('push'); if (!el) return;
  const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let html = '<h3>Melding bij code oranje of rood</h3>';
  if (!VAPID_PUBLIC) html += '<p class="tag">Komt beschikbaar zodra de app online staat.</p>';
  else if (!standalone()) html += '<p class="tag">Zet de app eerst op je beginscherm: in Safari op Delen tikken, dan "Zet op beginscherm". Open hem daarna vanaf het beginscherm.</p>';
  else if (!can) html += '<p class="tag">Deze telefoon ondersteunt geen meldingen voor webapps. Daarvoor is iOS 16.4 of nieuwer nodig.</p>';
  else {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub && localStorage.getItem('weer:pushok')) html += '<p class="tag">Meldingen staan aan voor Noord-Holland en Alkmaar, bij een nieuwe of hogere code oranje of rood.</p>';
    else if (sub) html += step2(sub);
    else html += '<p class="tag">Je krijgt een melding bij een nieuwe of hogere code oranje of rood voor Noord-Holland of Alkmaar.</p><button class="btn" id="pushOn">Meldingen aanzetten</button>';
  }
  el.innerHTML = html;
  $('pushOn')?.addEventListener('click', async () => {
    if (await Notification.requestPermission() !== 'granted') { el.querySelector('.tag').textContent = 'Meldingen zijn niet toegestaan. Je kunt dit later aanzetten bij Instellingen, Meldingen.'; return; }
    const reg = await navigator.serviceWorker.ready;
    await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID_PUBLIC) });
    renderPush();
  });
  $('pushCopy')?.addEventListener('click', async () => { await navigator.clipboard.writeText($('pushCode').value); $('pushCopy').textContent = 'Gekopieerd'; });
  $('pushDone')?.addEventListener('click', () => { localStorage.setItem('weer:pushok', '1'); renderPush(); });
}
// Het adres van deze telefoon moet eenmalig in GitHub (Secret PUSH_SUBSCRIPTION). Het is geen wachtwoord van jou, maar deel het niet.
const step2 = sub => '<p class="tag">Laatste stap, eenmalig: kopieer deze code en plak hem in GitHub bij Settings, Secrets, <b>PUSH_SUBSCRIPTION</b>.</p>'
  + '<textarea id="pushCode" readonly rows="3" style="width:100%;font-size:11px">' + JSON.stringify(sub).replace(/</g, '&lt;') + '</textarea>'
  + '<div class="row"><button class="btn" id="pushCopy">Kopieer code</button><button class="ghost" id="pushDone">Klaar, geplakt</button></div>';
