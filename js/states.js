// Staten van de VS: welke staat ligt op een plek of in een vlak?
let STATES = null;
export const boxOf = r => r.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]);
export async function states() {
  if (STATES) return STATES;
  const topo = await (await fetch('data/states-10m.json')).json();
  const { scale, translate } = topo.transform;
  const arcs = topo.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * scale[0] + translate[0], y * scale[1] + translate[1]]; }); });
  const ring = ids => { const out = []; for (const i of ids) { const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i]; out.push(...(out.length ? a.slice(1) : a)); } return out; };
  STATES = topo.objects.states.geometries.map(g => ({ name: g.properties.name, polys: (g.type === 'Polygon' ? [g.arcs] : g.arcs).map(p => p.map(ring)) }));
  for (const s of STATES) for (const p of s.polys) p.box = boxOf(p[0]);
  return STATES;
}
function inRing(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
export const inPoly = (x, y, p) => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h));
export const stateOf = (lon, lat) => STATES ? (STATES.find(s => s.polys.some(p => lon >= p.box[0] && lon <= p.box[2] && lat >= p.box[1] && lat <= p.box[3] && inPoly(lon, lat, p))) || {}).name || '' : '';
export const polysOf = g => g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : g.type === 'GeometryCollection' ? g.geometries.flatMap(polysOf) : [];
// Welke staten liggen (grotendeels) in deze vlakken? Raster van punten, geteld per staat.
export function statesIn(features) {
  const cnt = {};
  for (const f of features) for (const p of polysOf(f.geometry)) {
    let [x0, y0, x1, y1] = [180, 90, -180, -90];
    for (const [x, y] of p[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const st = Math.max((x1 - x0) / 25, (y1 - y0) / 25, 0.15);
    for (let x = x0; x <= x1; x += st) for (let y = y0; y <= y1; y += st) if (inPoly(x, y, p)) { const s = stateOf(x, y); if (s) cnt[s] = (cnt[s] || 0) + 1; }
  }
  return Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(e => e[0]);
}
export const listNL = a => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' en ' + a[a.length - 1];
