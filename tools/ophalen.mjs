// Hulpstap: haalt bronnen op die de app niet rechtstreeks mag lezen (geen CORS) en zet ze als klein JSON-bestand in data/.
// Draait elk half uur via GitHub Actions (.github/workflows/ophalen.yml). Geen sleutels nodig.
import { writeFile, readFile, mkdir } from 'node:fs/promises';

const ALK = [4.748, 52.632];
const now = Date.now();
// Drie pogingen, bronnen geven soms even een serverfout
async function haal(url, opt) {
  for (let k = 0; ; k++) {
    try { const r = await fetch(url, opt); if (r.ok) return r; if (k >= 2 || r.status < 500) throw new Error(new URL(url).host + ' ' + r.status); }
    catch (e) { if (k >= 2) throw e; }
    await new Promise(r => setTimeout(r, 5000 * (k + 1)));
  }
}

function inPoly([x, y], pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// MeteoAlarm-polygonen zijn "lat,lon lat,lon ..."
const poly = s => s.trim().split(/\s+/).map(p => p.split(',').map(Number)).map(([la, lo]) => [lo, la]);
const TYPE = { 1: 'wind', 2: 'sneeuw en ijzel', 3: 'onweer', 4: 'mist', 5: 'hitte', 6: 'kou', 7: 'kustgebeurtenis', 8: 'bosbranden', 9: 'lawines', 10: 'regen', 12: 'hoogwater', 13: 'regen en hoogwater' };
const LEVEL = { 2: 'geel', 3: 'oranje', 4: 'rood' };

async function waarschuwingen() {
  const r = await haal('https://feeds.meteoalarm.org/api/v1/warnings/feeds-netherlands');
  const { warnings } = await r.json();
  const out = new Map();
  for (const { alert } of warnings) {
    if (alert.msgType === 'Cancel') continue;
    for (const i of alert.info) {
      if (!/^nl/i.test(i.language) || Date.parse(i.expires) < now) continue;
      const p = Object.fromEntries((i.parameter || []).map(x => [x.valueName, x.value]));
      const level = parseInt(p.awareness_level), type = parseInt(p.awareness_type);
      if (!(level >= 2)) continue;
      const hit = i.area.some(a => (a.polygon || []).some(s => inPoly(ALK, poly(s))) || /Noord-Holland|IJmuiden/i.test(a.areaDesc) && !(a.polygon || []).length);
      if (!hit) continue;
      const w = { level: LEVEL[level] || 'geel', event: TYPE[type] || i.event, area: i.area.map(a => a.areaDesc).join(', '), headline: i.headline, text: i.description, onset: i.onset, expires: i.expires, sender: i.senderName || alert.source || '' };
      out.set(w.level + w.event + w.onset, w);
    }
  }
  return [...out.values()].sort((a, b) => Date.parse(a.onset) - Date.parse(b.onset));
}

async function getij() {
  const iso = t => new Date(t).toISOString().replace('Z', '+00:00');
  const body = { Locatie: { Code: 'ijmuiden.buitenhaven' },
    AquoPlusWaarnemingMetadata: { AquoMetadata: { Compartiment: { Code: 'OW' }, Grootheid: { Code: 'WATHTE' }, Groepering: { Code: 'GETETBRKD2' }, ProcesType: 'astronomisch' } },
    Periode: { Begindatumtijd: iso(now - 6 * 3600e3), Einddatumtijd: iso(now + 3 * 86400e3) } };
  const r = await haal('https://ddapi20-waterwebservices.rijkswaterstaat.nl/ONLINEWAARNEMINGENSERVICES/OphalenWaarnemingen',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json();
  const m = (d.WaarnemingenLijst?.[0]?.MetingenLijst || []).map(x => ({ ts: Date.parse(x.Tijdstip), cm: x.Meetwaarde.Waarde_Numeriek })).filter(x => Number.isFinite(x.cm)).sort((a, b) => a.ts - b.ts);
  // Hoog of laag: hoger dan de buren is hoogwater
  return m.map((x, k) => ({ ...x, hw: x.cm > ((m[k - 1] || m[k + 1]).cm + (m[k + 1] || m[k - 1]).cm) / 2 }));
}

// ---------- meldingen: alleen bij een nieuwe of hogere code oranje/rood ----------
const RANK = { geel: 1, oranje: 2, rood: 3 };
const fmt = t => new Date(t).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
export function nieuweMeldingen(items, gemeld) {
  const out = [];
  for (const w of items) {
    const r = RANK[w.level]; if (r < 2) continue;
    const a = Date.parse(w.onset), b = Date.parse(w.expires);
    // Al gemeld: zelfde soort weer, overlappende tijd, even hoog of hoger
    if (gemeld.some(g => g.event === w.event && Date.parse(g.onset) < b && Date.parse(g.expires) > a && g.rank >= r)) continue;
    gemeld.push({ event: w.event, onset: w.onset, expires: w.expires, rank: r });
    out.push({ title: 'Code ' + w.level + ': ' + w.event, body: 'Noord-Holland, ' + fmt(a) + ' tot ' + fmt(b) + '. ' + (w.text || '').slice(0, 160), tag: w.event });
  }
  return out;
}

async function verstuur(berichten) {
  const sub = process.env.PUSH_SUBSCRIPTION, priv = process.env.VAPID_PRIVATE;
  // De openbare sleutel staat in js/config.js (mag openbaar zijn)
  const pub = (await readFile(new URL('../js/config.js', import.meta.url), 'utf8')).match(/VAPID_PUBLIC = '([^']+)'/)?.[1];
  if (!berichten.length) return;
  if (!sub || !priv || !pub) { console.log('Meldingen nog niet ingesteld; zou sturen:', berichten); return; }
  const webpush = (await import('web-push')).default;
  webpush.setVapidDetails('https://github.com', pub, priv);
  for (const b of berichten) await webpush.sendNotification(JSON.parse(sub), JSON.stringify(b), { TTL: 6 * 3600, urgency: 'high' });
}

if (process.env.TESTMELDING === 'true') {
  await verstuur([{ title: 'Testmelding weerapp', body: 'Meldingen werken. Je krijgt er een bij een nieuwe of hogere code oranje of rood voor Noord-Holland of Alkmaar.', tag: 'test' }]);
  process.exit(0);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
let oud = {}; try { oud = JSON.parse(await readFile(new URL('../data/hulp.json', import.meta.url), 'utf8')); } catch { /* eerste keer */ }
const res = {};
for (const [k, f] of [['waarschuwingen', waarschuwingen], ['getij', getij]]) {
  try { res[k] = { at: now, data: await f() }; } catch (e) { res[k] = { ...(oud[k]?.data ? { at: oud[k].at, data: oud[k].data } : { at: now }), error: String(e.message || e) }; console.error(k, e); }
}
await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(new URL('../data/hulp.json', import.meta.url), JSON.stringify(res));
console.log(JSON.stringify(res).slice(0, 800));
if (res.waarschuwingen.data) {
  const f = new URL('../data/gemeld.json', import.meta.url);
  let gemeld = []; try { gemeld = JSON.parse(await readFile(f, 'utf8')); } catch { /* eerste keer */ }
  gemeld = gemeld.filter(g => Date.parse(g.expires) > now - 2 * 86400e3);
  const nieuw = nieuweMeldingen(res.waarschuwingen.data, gemeld);
  try { await verstuur(nieuw); await writeFile(f, JSON.stringify(gemeld)); }
  catch (e) { console.error('melding mislukt', e); process.exitCode = 1; } // niet als gemeld opslaan, dan volgende keer opnieuw
}
}
