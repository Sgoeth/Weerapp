// Ophalen met time-out, Nederlandse foutmeldingen en bewaren voor offline gebruik.
export async function getJson(url, timeout = 20000) {
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    const j = await r.json().catch(() => null);
    if (!r.ok || j?.error === true) throw new Error(r.status === 429 ? 'daglimiet bereikt' : (j?.reason || 'fout ' + r.status));
    if (j?.error?.message) throw new Error(j.error.message); // ArcGIS geeft 200 met een fout erin
    if (j == null) throw new Error('onleesbaar antwoord');
    return j;
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'geen antwoord binnen ' + timeout / 1000 + ' seconden'
      : navigator.onLine === false ? 'geen internet'
      : e instanceof TypeError ? 'geen verbinding met de server' : e.message);
  } finally { clearTimeout(to); }
}

export const store = {
  get: k => { try { return JSON.parse(localStorage.getItem('weer:' + k)); } catch { return null; } },
  set: (k, v) => {
    try { localStorage.setItem('weer:' + k, JSON.stringify(v)); }
    catch { // opslag vol: oudste Amerikaanse buffers weggooien en één keer opnieuw proberen
      for (const key of Object.keys(localStorage)) if (key.startsWith('weer:us:')) localStorage.removeItem(key);
      try { localStorage.setItem('weer:' + k, JSON.stringify(v)); } catch { /* dan zonder bewaren */ }
    }
  }
};

// Geeft {data, at, error?, cached?}. Bij een fout de laatst bewaarde versie, met de fout erbij.
export async function cached(key, url, maxAge, force = false) {
  const old = store.get(key);
  if (old && !force && Date.now() - old.at < maxAge) return { ...old, cached: true };
  try { const data = await getJson(url); const v = { data, at: Date.now() }; store.set(key, v); return v; }
  catch (e) { return old ? { ...old, cached: true, error: e.message } : { error: e.message }; }
}
