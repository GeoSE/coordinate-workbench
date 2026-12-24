/* Sentinel-2 L2A: Earth Search STAC + COG windows, reflectance, indices, SCL cloud check. */
{
  const { L } = CW, GD = Geodesy, API = 'https://earth-search.aws.element84.com/v1/search';
  const SCL = { 0: 'NoData', 1: 'Saturated', 2: 'Dark', 3: 'Cloud shadow', 4: 'Vegetation', 5: 'Bare soil', 6: 'Water', 7: 'Unclassified', 8: 'Cloud (medium)', 9: 'Cloud (high)', 10: 'Thin cirrus', 11: 'Snow/ice' };
  const VIEW = { rgb: ['red', 'green', 'blue'], cir: ['nir', 'red', 'green'], ndvi: ['nir', 'red'], ndwi: ['green', 'nir'] };
  // geom: {point:[lon,lat]} or {bbox:[w,s,e,n]}
  async function search({ point, bbox, from, to, cloud, limit = 50 }) {
    const b = { collections: ['sentinel-2-l2a'], limit, datetime: `${from}T00:00:00Z/${to}T23:59:59Z`, sortby: [{ field: 'properties.datetime', direction: 'desc' }] };
    if (cloud != null && cloud < 100) b.query = { 'eo:cloud_cover': { lte: cloud } };
    if (point) b.intersects = { type: 'Point', coordinates: point }; else b.bbox = bbox;
    const j = await CW.json(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }, 3e5);
    return { total: j.numberMatched ?? (j.context && j.context.matched) ?? j.features.length, items: j.features };
  }
  // When earthsearch:boa_offset_applied is true the COG digital numbers already include the -0.1 offset,
  // although raster:bands still lists it. Applying it again would bias every index.
  function scaleOf(it, k) { const b = (it.assets[k]['raster:bands'] || [{}])[0]; return { s: b.scale ?? 1e-4, o: it.properties['earthsearch:boa_offset_applied'] === true ? 0 : b.offset ?? 0 }; }
  const epsg = it => it.properties['proj:epsg'] || +String(it.properties['proj:code'] || '').replace(/\D/g, '');
  const tif = {}; const file = u => tif[u] || (tif[u] = CW.raster.open(u).catch(e => { delete tif[u]; throw e; }));
  function utmBox(it, box) { const c = 'EPSG:' + epsg(it), P = []; for (let i = 0; i <= 8; i++) for (const [x, y] of [[box[0] + (box[2] - box[0]) * i / 8, box[1]], [box[0] + (box[2] - box[0]) * i / 8, box[3]], [box[0], box[1] + (box[3] - box[1]) * i / 8], [box[2], box[1] + (box[3] - box[1]) * i / 8]]) P.push(GD.fromWgs(x, y, c)); const X = P.map(p => p[0]), Y = P.map(p => p[1]); return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]; }
  async function readBand(it, k, bb, w, h) { const r = await file(it.assets[k].href); return (await r.tiff.readRasters({ bbox: bb, width: w, height: h, samples: [0], fillValue: 0, resampleMethod: 'nearest' }))[0]; }
  async function render(it, view, box, prog) {
    const t = await file(it.assets[VIEW[view][0]].href), u = utmBox(it, box); // clip to tile, snap to the 10 m grid
    const b = [Math.max(u[0], t.bbox[0]), Math.max(u[1], t.bbox[1]), Math.min(u[2], t.bbox[2]), Math.min(u[3], t.bbox[3])].map((v, i) => i < 2 ? Math.floor(v / 60) * 60 : Math.ceil(v / 60) * 60);
    if (b[2] <= b[0] || b[3] <= b[1]) throw new Error(L('הסצנה אינה מכסה את האזור', 'The scene does not cover this area'));
    const res = Math.max(10, Math.max(b[2] - b[0], b[3] - b[1]) / 1100), w = Math.round((b[2] - b[0]) / res), h = Math.round((b[3] - b[1]) / res);
    let n = 0; const ks = [...VIEW[view], 'scl'], raw = await Promise.all(ks.map(async k => { const d = await readBand(it, k, b, w, h); prog && prog(++n / ks.length); return d; }));
    const scl = raw.pop(), rf = raw.map((d, i) => { const { s, o } = scaleOf(it, VIEW[view][i]), f = new Float32Array(d.length); for (let q = 0; q < d.length; q++) f[q] = d[q] ? d[q] * s + o : NaN; return f; });
    let val = null, canvas;
    if (view === 'ndvi' || view === 'ndwi') { val = new Float32Array(w * h); for (let i = 0; i < val.length; i++) { const s = rf[0][i] + rf[1][i]; val[i] = s > 0 ? (rf[0][i] - rf[1][i]) / s : NaN; } canvas = CW.raster.paint(w, h, i => Number.isNaN(val[i]) ? null : CW.raster.color(view, val[i])); }
    else { const g = view === 'cir' ? [0, .45] : [0, .3], f = v => 255 * Math.pow(Math.max(0, Math.min(1, (v - g[0]) / (g[1] - g[0]))), 1 / 1.4); canvas = CW.raster.paint(w, h, i => Number.isNaN(rf[0][i]) ? null : [f(rf[0][i]), f(rf[1][i]), f(rf[2][i])]); }
    const c = { cloud: 0, shadow: 0, snow: 0, n: 0 }; for (const v of scl) if (v) { c.n++; if (v >= 8 && v <= 10) c.cloud++; else if (v === 3) c.shadow++; else if (v === 11) c.snow++; }
    const pc = k => c.n ? 100 * c[k] / c.n : null;
    return { it, view, canvas, box: b, crs: 'EPSG:' + epsg(it), w, h, res, rf, val, scl, area: { cloud: pc('cloud'), shadow: pc('shadow'), snow: pc('snow'), valid: 100 * c.n / scl.length } };
  }
  function valueAt(r, lon, lat) { const p = GD.fromWgs(lon, lat, r.crs), x = Math.floor((p[0] - r.box[0]) / (r.box[2] - r.box[0]) * r.w), y = Math.floor((r.box[3] - p[1]) / (r.box[3] - r.box[1]) * r.h); if (x < 0 || y < 0 || x >= r.w || y >= r.h) return null; const i = y * r.w + x; return { rf: r.rf.map(f => f[i]), val: r.val ? r.val[i] : null, scl: r.scl[i] }; }
  async function px(it, k, lon, lat) { const r = await file(it.assets[k].href), v = await CW.raster.sample(r, lon, lat); return v ? v[0] : null; }
  const bad = v => v == null || [0, 1, 3, 8, 9, 10, 11].includes(v);
  async function atPoint(it, lon, lat) {
    const scl = await px(it, 'scl', lon, lat), o = { scl, cls: SCL[scl] || 'NoData', clear: !bad(scl), date: it.properties.datetime, id: it.id };
    if (!o.clear) return o; const [n, r, g] = await Promise.all(['nir', 'red', 'green'].map(async k => { const d = await px(it, k, lon, lat), s = scaleOf(it, k); return d ? d * s.s + s.o : null; }));
    if (n != null && r != null) o.ndvi = (n - r) / (n + r); if (n != null && g != null) o.ndwi = (g - n) / (g + n); return o;
  }
  // Walk back from the newest scene until the SCL pixel at the point is usable
  async function latestClear(list, lon, lat, max = 15, prog) { for (let i = 0; i < Math.min(max, list.length); i++) { prog && prog(i / max); const a = await atPoint(list[i], lon, lat); if (a.clear) return { ...a, it: list[i], tried: i + 1 }; } return null; }
  CW.sat = { search, render, valueAt, atPoint, latestClear, SCL, VIEW, epsg, scaleOf };
}
