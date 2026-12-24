/* GeoTIFF / COG access: windowed reads, sampling and preview. Values stay physical; colours are display only. */
{
  const { L } = CW, GD = Geodesy;
  const R = 6371007.181; // MODIS sinusoidal sphere
  async function open(src) {
    await CW.lib('GeoTIFF');
    const tiff = typeof src === 'string' ? await GeoTIFF.fromUrl(src, { allowFullFile: false }) : await GeoTIFF.fromBlob(src), im = await tiff.getImage();
    const k = im.getGeoKeys() || {}; let bbox; try { bbox = im.getBoundingBox(); } catch (e) { throw new Error(L('לקובץ אין עיגון גאוגרפי', 'The file is not georeferenced')); }
    const c = k.ProjectedCSTypeGeoKey && k.ProjectedCSTypeGeoKey !== 32767 ? k.ProjectedCSTypeGeoKey : !k.ProjectedCSTypeGeoKey && k.GeographicTypeGeoKey ? k.GeographicTypeGeoKey : null;
    const cite = [k.GTCitationGeoKey, k.PCSCitationGeoKey].filter(Boolean).join(' ');
    return { tiff, im, bbox, w: im.getWidth(), h: im.getHeight(), bands: im.getSamplesPerPixel(), nodata: im.getGDALNoData(), crs: c ? 'EPSG:' + c : cite ? CW.io.prjCrs(cite) : 'unknown', cite, bits: im.getBitsPerSample(), fmt: im.getSampleFormat ? im.getSampleFormat() : 1, meta: im.getFileDirectory() };
  }
  const xyOf = (r, lon, lat) => r.sinus ? [R * lon * Math.PI / 180 * Math.cos(lat * Math.PI / 180), R * lat * Math.PI / 180] : GD.fromWgs(lon, lat, r.crs);
  function px(r, lon, lat) { const [x, y] = xyOf(r, lon, lat), b = r.bbox; return { x, y, c: Math.floor((x - b[0]) / (b[2] - b[0]) * r.w), r: Math.floor((b[3] - y) / (b[3] - b[1]) * r.h) }; }
  const isND = (r, v) => v == null || Number.isNaN(v) || (r.nodata != null && Math.abs(v - r.nodata) <= Math.abs(r.nodata) * 1e-6);
  // Value of the pixel that contains the point; null = NoData, undefined = outside
  async function sample(r, lon, lat) {
    const p = px(r, lon, lat); if (!(p.c >= 0 && p.r >= 0 && p.c < r.w && p.r < r.h)) return undefined;
    const d = await r.im.readRasters({ window: [p.c, p.r, p.c + 1, p.r + 1] }); return [...d].map(b => isND(r, b[0]) ? null : b[0]);
  }
  async function win(r, lon, lat, n) {
    const p = px(r, lon, lat), w = [p.c - n, p.r - n, p.c + n + 1, p.r + n + 1]; if (w[0] < 0 || w[1] < 0 || w[2] > r.w || w[3] > r.h) return null;
    return { d: (await r.im.readRasters({ window: w }))[0], n: 2 * n + 1 };
  }
  // Pixels whose centre is inside the geodesic radius
  async function stats(r, lon, lat, rad, band = 0) {
    const geo = r.crs === 'EPSG:4326', p = px(r, lon, lat), sx = (r.bbox[2] - r.bbox[0]) / r.w, sy = (r.bbox[3] - r.bbox[1]) / r.h;
    const kx = geo ? GD.inverse([lon, lat], [lon + .001, lat]).s / .001 : r.crs === 'EPSG:3857' ? Math.cos(lat * Math.PI / 180) : 1, ky = geo ? GD.inverse([lon, lat], [lon, lat + .001]).s / .001 : kx;
    const dc = Math.ceil(rad / (sx * kx)) + 1, dr = Math.ceil(rad / (sy * ky)) + 1, w = [Math.max(0, p.c - dc), Math.max(0, p.r - dr), Math.min(r.w, p.c + dc + 1), Math.min(r.h, p.r + dr + 1)];
    if (w[2] <= w[0] || w[3] <= w[1]) return undefined; if ((w[2] - w[0]) * (w[3] - w[1]) > 16e6) throw new Error(L('הרדיוס גדול מדי לרזולוציית הרסטר', 'Radius too large for this raster resolution'));
    const d = (await r.im.readRasters({ window: w, samples: [band] }))[0], W = w[2] - w[0], v = [];
    for (let i = 0; i < d.length; i++) { const x = r.bbox[0] + (w[0] + i % W + .5) * sx, y = r.bbox[3] - (w[1] + Math.floor(i / W) + .5) * sy; if (Math.hypot((x - p.x) * kx, (y - p.y) * ky) <= rad && !isND(r, d[i])) v.push(d[i]); }
    if (!v.length) return null; v.sort((a, b) => a - b); const m = v.length >> 1;
    return { n: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, median: v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2, min: v[0], max: v[v.length - 1] };
  }
  const RAMP = { gray: [[0, 20, 20, 20], [1, 250, 250, 250]], ndvi: [[-.2, 120, 90, 60], [0, 206, 180, 140], [.15, 240, 230, 180], [.3, 190, 215, 120], [.5, 95, 170, 60], [.7, 30, 120, 40], [.9, 5, 70, 25]], ndwi: [[-.6, 150, 110, 70], [-.2, 225, 210, 180], [0, 245, 245, 245], [.2, 140, 195, 230], [.5, 40, 120, 200], [.9, 10, 40, 120]], viridis: [[0, 68, 1, 84], [.25, 59, 82, 139], [.5, 33, 145, 140], [.75, 94, 201, 98], [1, 253, 231, 37]] };
  const color = (ramp, v) => { const s = RAMP[ramp]; if (v <= s[0][0]) return s[0].slice(1); for (let i = 1; i < s.length; i++) if (v <= s[i][0]) { const a = s[i - 1], b = s[i], t = (v - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(k => a[k] + t * (b[k] - a[k])); } return s[s.length - 1].slice(1); };
  function paint(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), im = x.createImageData(w, h); for (let i = 0; i < w * h; i++) { const q = f(i); if (q) { im.data[4 * i] = q[0]; im.data[4 * i + 1] = q[1]; im.data[4 * i + 2] = q[2]; im.data[4 * i + 3] = 255; } } x.putImageData(im, 0, 0); return c; }
  async function preview(r, max = 1400) {
    const s = Math.min(1, max / Math.max(r.w, r.h)), w = Math.max(1, Math.round(r.w * s)), h = Math.max(1, Math.round(r.h * s));
    const n = r.bands >= 3 ? 3 : 1, d = await r.tiff.readRasters({ width: w, height: h, samples: n === 3 ? [0, 1, 2] : [0], fillValue: r.nodata ?? undefined });
    const rng = [...Array(n).keys()].map(b => { const v = []; const st = Math.max(1, Math.floor(d[b].length / 50000)); for (let i = 0; i < d[b].length; i += st) if (!isND(r, d[b][i])) v.push(d[b][i]); v.sort((a, z) => a - z); const bt = Array.isArray(r.bits) || ArrayBuffer.isView(r.bits) ? r.bits[0] : r.bits; return n === 3 && bt === 8 ? [0, 255] : [v[Math.floor(v.length * .02)] ?? 0, v[Math.floor(v.length * .98)] ?? 1]; });
    const canvas = paint(w, h, i => { if (isND(r, d[0][i]) || (n === 3 && r.bands === 3 && r.nodata == null && !d[0][i] && !d[1][i] && !d[2][i])) return null; const t = b => (d[b][i] - rng[b][0]) / ((rng[b][1] - rng[b][0]) || 1); return n === 3 ? [t(0) * 255, t(1) * 255, t(2) * 255] : color('viridis', Math.max(0, Math.min(1, t(0)))); });
    return { canvas, rng, n };
  }
  // Bilinear values along a list of positions, from a single window read
  async function along(r, cs) {
    const sx = (r.bbox[2] - r.bbox[0]) / r.w, sy = (r.bbox[3] - r.bbox[1]) / r.h, P = cs.map(c => { const [x, y] = xyOf(r, c[0], c[1]); return [(x - r.bbox[0]) / sx - .5, (r.bbox[3] - y) / sy - .5]; }), cl = (v, m) => Math.max(0, Math.min(m, v));
    const X = P.map(p => p[0]), Y = P.map(p => p[1]), w = [cl(Math.floor(Math.min(...X)) - 1, r.w), cl(Math.floor(Math.min(...Y)) - 1, r.h), cl(Math.ceil(Math.max(...X)) + 2, r.w), cl(Math.ceil(Math.max(...Y)) + 2, r.h)], ww = w[2] - w[0], hh = w[3] - w[1]; if (ww <= 0 || hh <= 0) return cs.map(() => null);
    const k = Math.max(1, Math.max(ww, hh) / 1600), W = Math.max(1, Math.round(ww / k)), H = Math.max(1, Math.round(hh / k)); let d; // very long lines are read at a coarser step
    if (k === 1) d = (await r.im.readRasters({ window: w, samples: [0] }))[0]; else d = (await r.im.readRasters({ window: w, samples: [0], width: W, height: H, resampleMethod: 'nearest' }))[0];
    return P.map(p => { if (p[0] < -1.5 || p[1] < -1.5 || p[0] > r.w + .5 || p[1] > r.h + .5) return null; /* one pixel of tolerance at tile seams */ const x = cl((p[0] - w[0] + .5) / ww * W - .5, W - 1), y = cl((p[1] - w[1] + .5) / hh * H - .5, H - 1), i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j; let s = 0, q = 0; for (const [a, b, u] of [[i, j, (1 - fx) * (1 - fy)], [i + 1, j, fx * (1 - fy)], [i, j + 1, (1 - fx) * fy], [i + 1, j + 1, fx * fy]]) if (u > 0 && a < W && b < H) { const v = d[b * W + a]; if (!isND(r, v)) { s += u * v; q += u; } } return q > .49 ? s / q : null; });
  }
  CW.raster = { along, open, sample, stats, win, preview, paint, color, RAMP, px, isND };

  // ---- Planetary Computer: free anonymous read tokens for public collections ----
  const PC = 'https://planetarycomputer.microsoft.com/api/', tok = {};
  async function token(path) { const t = tok[path]; if (t && t.exp > Date.now() + 6e4) return t.v; const j = await CW.json(PC + 'sas/v1/token/' + path, {}, 1); tok[path] = { v: j.token, exp: Date.parse(j['msft:expiry']) }; return j.token; }
  const items = async (col, lon, lat, extra = '') => (await CW.json(`${PC}stac/v1/search?collections=${col}&bbox=${lon - 1e-4},${lat - 1e-4},${lon + 1e-4},${lat + 1e-4}&limit=${/limit/.test(extra) ? '' : '10'}${extra}`.replace('limit=&limit', 'limit'))).features;
  const demC = new Map();
  async function dem(lon, lat) {
    const k = Math.floor(lon) + ',' + Math.floor(lat); if (demC.has(k)) return demC.get(k);
    const it = (await items('cop-dem-glo-30', lon, lat)).find(f => f.bbox[0] <= lon && f.bbox[2] >= lon && f.bbox[1] <= lat && f.bbox[3] >= lat); if (!it) { demC.set(k, null); return null; }
    const r = await open(it.assets.data.href + '?' + await token('cop-dem-glo-30')); r.date = it.properties.datetime; demC.set(k, r); return r;
  }
  // Horn slope/aspect on a 3x3 window; pixel size in metres from the geodesic
  async function terrain(r, lon, lat) {
    const q = await win(r, lon, lat, 1), one = await sample(r, lon, lat); if (!one || one[0] == null) return null; if (!q || [...q.d].some(v => isND(r, v))) return { z: one[0] };
    const sx = (r.bbox[2] - r.bbox[0]) / r.w, sy = (r.bbox[3] - r.bbox[1]) / r.h, geo = r.crs === 'EPSG:4326', dx = geo ? GD.inverse([lon, lat], [lon + sx, lat]).s : sx, dy = geo ? GD.inverse([lon, lat], [lon, lat + sy]).s : sy, z = q.d;
    const gx = (z[2] + 2 * z[5] + z[8] - z[0] - 2 * z[3] - z[6]) / (8 * dx), gy = (z[0] + 2 * z[1] + z[2] - z[6] - 2 * z[7] - z[8]) / (8 * dy), s = Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI;
    return { z: z[4], slope: s, aspect: s < .5 ? null : (Math.atan2(-gx, -gy) * 180 / Math.PI + 360) % 360 };
  }
  async function worldcover(lon, lat) {
    const it = (await items('esa-worldcover', lon, lat)).sort((a, b) => b.id.localeCompare(a.id)).find(f => /2021/.test(f.id)) ; if (!it) return null;
    const r = await open(it.assets.map.href + '?' + await token('esa-worldcover')), v = await sample(r, lon, lat); return v ? { v: v[0], year: 2021 } : null;
  }
  // MODIS MCD64A1 monthly burned area, 500 m
  async function burned(lon, lat, years, prog) {
    const x = R * lon * Math.PI / 180 * Math.cos(lat * Math.PI / 180), y = R * lat * Math.PI / 180, S = 1111950.5196666666, hv = 'h' + String(Math.floor((x + 20015109.354) / S)).padStart(2, '0') + 'v' + String(Math.floor((10007554.677 - y) / S)).padStart(2, '0');
    const to = new Date(), from = new Date(Date.UTC(to.getUTCFullYear() - years, to.getUTCMonth(), 1)); let its = [];
    for (let yr = from.getUTCFullYear(); yr <= to.getUTCFullYear(); yr++) its.push(...await items('modis-64A1-061', lon, lat, `&limit=60&datetime=${yr}-01-01T00:00:00Z/${yr}-12-31T23:59:59Z`));
    const seen = new Set(); its = its.filter(i => i.id.includes(hv) && new Date(i.properties.start_datetime) >= from).sort((a, b) => b.id.split('.')[4].localeCompare(a.id.split('.')[4])).filter(i => { const m = i.properties.start_datetime.slice(0, 7); return !seen.has(m) && seen.add(m); });
    const t = await token('modiseuwest/modis-061-cogs');
    const res = await CW.pool(its, 6, async i => { const r = await open(i.assets.Burn_Date.href + '?' + t); r.sinus = true; const v = await sample(r, lon, lat); return { m: i.properties.start_datetime.slice(0, 7), v: v ? v[0] : null }; }, prog);
    const ok = res.filter(z => !z.error), burns = ok.filter(z => z.v > 0).map(z => { const d = new Date(Date.UTC(+z.m.slice(0, 4), 0, z.v)); return d.toISOString().slice(0, 10); }).sort().reverse();
    const ms = ok.map(z => z.m).sort(); return { burns, checked: ok.length, failed: res.length - ok.length, from: ms[0], to: ms[ms.length - 1], water: ok.length > 0 && ok.every(z => z.v === -2), nodata: ok.filter(z => z.v === -1 || z.v == null).length };
  }
  CW.env = { dem, terrain, worldcover, burned };
}
