/* Map engine: OpenLayers. Israeli grids are registered with the app's own geodetic engine. */
{
  const { L } = CW, S = CW.S, GD = Geodesy, M = 'EPSG:3857', G = 'EPSG:4326';
  ol.proj.proj4.register(proj4);
  const reg = new Set([M, G]);
  CW.regCrs = c => {
    if (reg.has(c)) return true; if (!GD.supported(c)) return false;
    if (GD.isGrid(c)) {
      const p = new ol.proj.Projection({ code: c, units: 'm', extent: [80000, 350000, 330000, 830000], worldExtent: [33.7, 29.2, 36.4, 33.6] }); ol.proj.addProjection(p);
      ol.proj.addCoordinateTransforms(G, c, q => GD.fromWgs(q[0], q[1], c), q => GD.toWgs(q[0], q[1], c));
      ol.proj.addCoordinateTransforms(M, c, q => { const g = ol.proj.toLonLat(q); return GD.fromWgs(g[0], g[1], c); }, q => ol.proj.fromLonLat(GD.toWgs(q[0], q[1], c)));
    } else { proj4.defs(c, GD.defFor(c)); ol.proj.proj4.register(proj4); }
    reg.add(c); return true;
  };
  ['EPSG:2039', 'EPSG:6991', 'EPSG:32636', 'EPSG:32637'].forEach(CW.regCrs);
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  // light-dark() tokens are resolved through a probe element
  const col = v => { const e = CW.$('#probe'); e.style.colorScheme = scheme; e.style.color = `var(${v})`; return getComputedStyle(e).color; };
  let C = {}, scheme = ''; const alpha = (c, a) => { const q = ol.color.asArray(c).slice(); q[3] = a; return q; };
  const colors = (force = '') => { const k = S.set.base; scheme = force || (['osm', 'hot', 'topo'].includes(k) ? 'light' : ['sat', 'eox'].includes(k) ? 'dark' : ''); // overlays follow the background, not the page
    ['--land', '--sea', '--ink', '--muted', '--line', '--road', '--contour', '--panel', '--leaf', '--contour', '--grat'].forEach(k => { C[k] = col(k); }); };

  // ---- base maps ----
  const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  const xyz = (url, a, z) => new ol.layer.Tile({ source: new ol.source.XYZ({ url, attributions: a, maxZoom: z, crossOrigin: 'anonymous' }) });
  const isFile = location.protocol === 'file:' || location.origin === 'null';
  const BASES = CW.BASES = {
    osm: { he: 'OpenStreetMap', en: 'OpenStreetMap', net: 1, make: () => isFile ? xyz('https://tile.openstreetmap.de/{z}/{x}/{y}.png', OSM + ', openstreetmap.de', 18) : xyz('https://tile.openstreetmap.org/{z}/{x}/{y}.png', OSM, 19), note: () => isFile ? L('מוצג שרת OSM הגרמני, כי השרת הראשי דוחה דפים שנפתחו כקובץ.', 'Shown from the German OSM server, because the main one refuses pages opened from a file.') : '' },
    hot: { he: 'OSM Humanitarian', en: 'OSM Humanitarian', net: 1, make: () => xyz('https://{a-c}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', OSM + ', HOT, OSM France', 19) },
    sat: { he: 'תצלום לוויין (Esri)', en: 'Satellite (Esri)', net: 1, make: () => xyz('https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 'Esri, Vantor, Earthstar Geographics, and the GIS User Community', 19), note: () => L('תאריכי הצילום משתנים ואינם עדכניים בהכרח. השימוש כפוף לתנאי Esri.', 'Acquisition dates vary and are not necessarily recent. Subject to Esri terms.') },
    eox: { he: 'Sentinel-2 ללא עננים 2025', en: 'Sentinel-2 cloudless 2025', net: 1, make: () => xyz('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/g/{z}/{y}/{x}.jpg', '<a href="https://cloudless.eox.at">EOxCloudless</a> by EOX IT Services GmbH (modified Copernicus Sentinel data 2025), CC BY-NC-SA 4.0', 14), note: () => L('פסיפס שנתי, לא צילום בודד. שימוש לא מסחרי בלבד (CC BY-NC-SA 4.0).', 'A yearly mosaic, not a single scene. Non-commercial use only (CC BY-NC-SA 4.0).') },
    topo: { he: 'טופוגרפית (OpenTopoMap)', en: 'Topographic (OpenTopoMap)', net: 1, make: () => xyz('https://{a-c}.tile.opentopomap.org/{z}/{x}/{y}.png', OSM + ', SRTM | © OpenTopoMap (CC-BY-SA)', 17) },
    offline: { he: 'מפה מובנית (ללא רשת)', en: 'Built-in map (offline)', make: null },
    none: { he: 'ללא רקע', en: 'No background', make: null }
  };
  const topo = async (n, o = {}) => new ol.format.TopoJSON().readFeatures(structuredClone(await CW.data(n)), { /* the reader modifies its input */ featureProjection: M, dataProjection: G, ...o });
  const st = (f, s, w, d) => new ol.style.Style({ fill: f ? new ol.style.Fill({ color: f }) : undefined, stroke: s ? new ol.style.Stroke({ color: s, width: w || 1, lineDash: d }) : undefined });
  const vec = (style, z, o = {}) => new ol.layer.Vector({ source: new ol.source.Vector({ attributions: o.attr ? 'Natural Earth, CBS, <a href="https://www.geonames.org">GeoNames</a> (CC BY 4.0)' : undefined }), style, zIndex: z, ...o });
  const lab = (t, o = {}) => new ol.style.Text({ text: t, font: o.font || '500 13px "IBM Plex Sans Hebrew", Arial, sans-serif', fill: new ol.style.Fill({ color: o.color || C['--ink'] }), stroke: new ol.style.Stroke({ color: o.halo || C['--panel'], width: 3 }), offsetX: o.dx || 0, offsetY: o.dy || 0, textAlign: o.al || 'center', overflow: true, rotation: o.rot || 0 });
  const off = {
    land: vec(() => st(C['--land'], C['--line'], 1), 0, { attr: 1 }), adm: vec(() => st(null, C['--line'], .7, [3, 4]), 1, { maxResolution: 2500 }), lake: vec(() => st(C['--sea'], null), 2),
    riv: vec(() => st(null, C['--sea'], 1.6), 2, { maxResolution: 5000 }), road: vec(f => st(null, C['--road'], /Major/.test(f.get('k')) ? 2 : 1), 3, { maxResolution: 700 }),
    city: vec((f, r) => { const p = f.get('pop'), min = r > 9000 ? 5e6 : r > 3000 ? 2e6 : r > 1200 ? 6e5 : r > 500 ? 1.5e5 : r > 250 ? 4e4 : r > 120 ? 9e3 : r > 50 ? 1500 : 0; if (p < min) return null; return new ol.style.Style({ image: new ol.style.Circle({ radius: 2.5, fill: new ol.style.Fill({ color: C['--ink'] }) }), text: lab((CW.lang === 'he' && f.get('h')) || f.get('n') || f.get('h'), { dy: -11, font: `${p > 1e5 ? 600 : 400} 12.5px "IBM Plex Sans Hebrew", Arial, sans-serif` }) }); }, 4, { declutter: true })
  };
  const offG = new ol.layer.Group({ layers: Object.values(off), zIndex: 0 }); let offLoaded = false;
  async function loadOffline() {
    if (offLoaded) return; offLoaded = true;
    try {
      off.land.getSource().addFeatures(await topo('countries')); off.lake.getSource().addFeatures(await topo('lakes'));
      const pl = await CW.data('places'), F = a => new ol.Feature({ geometry: new ol.geom.Point(ol.proj.fromLonLat([a[0], a[1]])), n: a[2], h: a[3], pop: a[4] });
      off.city.getSource().addFeatures([...pl.il.map(a => F([a[2], a[3], a[0], a[1], a[4]])), ...pl.world.filter(a => a[3] > 40000 || (a[1] > 33 && a[1] < 38 && a[2] > 28 && a[2] < 35)).map(a => F([a[1], a[2], a[0], '', a[3]]))]);
      off.road.getSource().addFeatures((await topo('roads')).filter(f => !/Ferry/.test(f.get('k')))); off.riv.getSource().addFeatures(await topo('rivers')); off.adm.getSource().addFeatures(await topo('admin1'));
    } catch (e) { offLoaded = false; CW.toast(L('טעינת המפה המובנית נכשלה: ', 'Built-in map failed to load: ') + e.message, true); }
  }
  let base = null, tileErr = 0;
  function setBase(k) {
    if (!BASES[k]) k = 'offline'; S.set.base = k; colors(); [resL, gridL, pLayer, cLayer, draw].forEach(l => l.changed()); if (base) map.removeLayer(base); base = null; tileErr = 0;
    if (k === 'offline') { base = offG; loadOffline(); } else if (BASES[k].make) { base = BASES[k].make(); base.getSource().on('tileloaderror', () => { if (++tileErr === 8) { CW.toast(L('אריחי מפת הרקע אינם נטענים.', 'Background tiles are not loading.') + (CW.net ? '' : ' ' + L('עובר למפה המובנית.', 'Switching to the built-in map.')), true); if (!CW.net) { setBase('offline'); CW.emit('change', 'base'); } } }); }
    if (base) { base.setZIndex(0); map.getLayers().insertAt(0, base); }
    CW.$('#map').style.background = k === 'offline' ? C['--sea'] : C['--panel'];
  }

  // ---- point symbols ----
  const symC = new Map();
  function image(sym, size, color, sel) {
    const k = [sym, size, color, sel].join(); if (symC.has(k)) return symC.get(k);
    const fill = new ol.style.Fill({ color }), stroke = new ol.style.Stroke({ color: sel ? '#111' : '#fff', width: sel ? 3 : 1.6 }), r = +size, declutterMode = 'none'; let im;
    if (sym === 'square') im = new ol.style.RegularShape({ points: 4, radius: r * 1.3, angle: Math.PI / 4, fill, stroke, declutterMode }); else if (sym === 'diamond') im = new ol.style.RegularShape({ points: 4, radius: r * 1.3, fill, stroke, declutterMode });
    else if (sym === 'triangle') im = new ol.style.RegularShape({ points: 3, radius: r * 1.35, fill, stroke, declutterMode }); else if (sym === 'star') im = new ol.style.RegularShape({ points: 5, radius: r * 1.5, radius2: r * .65, fill, stroke, declutterMode });
    else if (sym === 'cross') im = new ol.style.RegularShape({ points: 4, radius: r * 1.4, radius2: 0, stroke: new ol.style.Stroke({ color, width: sel ? 5 : 3 }), declutterMode }); else im = new ol.style.Circle({ radius: r, fill, stroke, declutterMode });
    symC.set(k, im); return im;
  }
  CW.sty = p => ({ ...S.set.sty, ...p.sty });
  const coordLabel = (p, c, d = S.set.dec) => c === 'dd' ? GD.format(p.lon, p.lat, 'DD', d) : c === 'dms' ? GD.format(p.lon, p.lat, 'DMS', d) : GD.format(p.lon, p.lat, c === '6991' ? 'EPSG:6991' : 'EPSG:2039', d, S.set.frame);
  CW.labelOf = (p, l = S.set.labels) => [[l.id && p.pid, l.name && p.name].filter(Boolean).join(' · '), l.coord && coordLabel(p, l.coord)].filter(Boolean).join('\n');
  const LRM = '\u200e';
  function ptStyle(f) {
    const p = f.get('p'), s = CW.sty(p), sel = S.sel.has(p.id) || S.active === p.id, t = CW.labelOf(p, CW.map.labelOverride || S.set.labels);
    return new ol.style.Style({ image: image(s.sym, s.size, s.color, sel), text: t ? lab(t.split('\n').map(x => /[\u0590-\u05ff]/.test(x) ? x : LRM + x).join('\n'), { dy: -(+s.size + 9 + (t.includes('\n') ? 7 : 0)) }) : undefined, zIndex: sel ? 10 : 1 });
  }
  const pSrc = new ol.source.Vector(), clSrc = new ol.source.Cluster({ distance: 38, source: pSrc });
  const pLayer = new ol.layer.Vector({ source: pSrc, declutter: 'points', style: ptStyle, zIndex: 900 });
  const cLayer = new ol.layer.Vector({ source: clSrc, declutter: 'points', zIndex: 900, visible: false, style: f => { const fs = f.get('features'); if (fs.length === 1) return ptStyle(fs[0]); return new ol.style.Style({ image: new ol.style.Circle({ declutterMode: 'none', radius: Math.min(26, 11 + Math.log2(fs.length) * 2), fill: new ol.style.Fill({ color: S.set.sty.color }), stroke: new ol.style.Stroke({ color: '#fff', width: 2.5 }) }), text: new ol.style.Text({ text: String(fs.length), font: '600 13px "IBM Plex Sans Hebrew", Arial', fill: new ol.style.Fill({ color: '#fff' }) }) }); } });
  const pinF = new ol.Feature(), pinL = new ol.layer.Vector({ source: new ol.source.Vector({ features: [pinF] }), zIndex: 950, style: () => [new ol.style.Style({ image: new ol.style.Circle({ radius: 13, stroke: new ol.style.Stroke({ color: '#fff', width: 5 }) }) }), new ol.style.Style({ image: new ol.style.Circle({ radius: 13, stroke: new ol.style.Stroke({ color: '#d6127e', width: 2.5 }), fill: new ol.style.Fill({ color: 'rgba(255,255,255,.01)' }) }) }), new ol.style.Style({ image: new ol.style.RegularShape({ points: 4, radius: 19, radius2: 0, stroke: new ol.style.Stroke({ color: '#d6127e', width: 2 }) }) })] });
  const draw = vec(f => [st('rgba(214,18,126,.10)', '#fff', 5), st('rgba(214,18,126,.05)', '#d6127e', 2.2, f.get('dash')), new ol.style.Style({ text: f.get('label') ? lab(f.get('label'), { dy: -12 }) : undefined, geometry: q => { const g = q.getGeometry(); return g.getType() === 'Polygon' ? g.getInteriorPoint() : g.getType() === 'LineString' ? new ol.geom.Point(g.getLastCoordinate()) : g; } })], 800);
  const uncL = vec(() => st('rgba(168,85,27,.14)', '#a8551b', 1.6, [6, 4]), 790);
  // Over imagery the reserves are outlines only, so the picture stays visible
  const overImage = () => ['sat', 'eox'].includes(S.set.base) || S.layers.some(l => l.visible && l.type !== 'vector');
  const resL = vec((f, r) => {
    const img = overImage(), t = CW.lang === 'he' ? f.get('h') : f.get('n') || f.get('h'), line = img ? '#7dffa8' : C['--leaf'];
    const text = r < 60 ? lab(t, img ? { color: '#fff', halo: '#0b2a17' } : { color: C['--leaf'], halo: C['--panel'] }) : undefined;
    return [img ? st('rgba(0,0,0,.004)', 'rgba(0,30,12,.75)', 3.6) : st(alpha(C['--leaf'], f.get('t') === 'park' ? .14 : .22), null), new ol.style.Style({ stroke: new ol.style.Stroke({ color: line, width: img ? 1.6 : 1.1 }), text })];
  }, 650, { declutter: true, visible: false });
  const routeL = vec(f => f.get('hov') ? new ol.style.Style({ image: new ol.style.Circle({ radius: 7, fill: new ol.style.Fill({ color: '#ffd23f' }), stroke: new ol.style.Stroke({ color: '#13242e', width: 2.5 }) }) }) : f.get('n') ? new ol.style.Style({ image: new ol.style.Circle({ radius: 11, fill: new ol.style.Fill({ color: '#13242e' }), stroke: new ol.style.Stroke({ color: '#fff', width: 2 }) }), text: new ol.style.Text({ text: String(f.get('n')), font: '600 12px Arial', fill: new ol.style.Fill({ color: '#fff' }) }) }) : [st(null, '#fff', 5.5), st(null, '#d6127e', 2.6)], 960);
  const route = pts => { const c = routeL.getSource(); c.clear(); if (pts.length > 1) c.addFeature(line(pts.map(p => [p.lon, p.lat]))); pts.forEach((p, i) => c.addFeature(new ol.Feature({ geometry: new ol.geom.Point(ol.proj.fromLonLat([p.lon, p.lat])), n: i + 1 }))); };
  let hovF = null; const routeHover = c => { const s = routeL.getSource(); if (hovF && s.hasFeature(hovF)) s.removeFeature(hovF); hovF = c ? new ol.Feature({ geometry: new ol.geom.Point(ol.proj.fromLonLat(c)), hov: 1 }) : null; if (hovF) s.addFeature(hovF); };
  const gridL = vec(f => { const c = C[f.get('sys') === 'itm' ? '--contour' : '--grat']; return [st(null, alpha(c, overImage() ? .6 : .42), .7), ...(f.get('label') ? [new ol.style.Style({ geometry: new ol.geom.Point(f.get('at')), text: lab(LRM + f.get('label'), { color: c, font: '500 11px "IBM Plex Sans Hebrew", Arial', al: f.get('al'), dx: f.get('dx') || 0, dy: f.get('dy') || 0 }) })] : [])]; }, 700, { updateWhileAnimating: false });

  const map = new ol.Map({
    target: 'map', controls: [new ol.control.Zoom({ zoomInTipLabel: 'Zoom in', zoomOutTipLabel: 'Zoom out' }), new ol.control.ScaleLine({ minWidth: 80 }), new ol.control.Attribution({ collapsible: false })],
    layers: [resL, gridL, uncL, draw, pLayer, cLayer, pinL, routeL], view: new ol.View({ center: ol.proj.fromLonLat([35.1, 31.6]), zoom: 8, minZoom: 1, maxZoom: 21, enableRotation: false })
  });

  // ---- graticules ----
  function graticule(sys, ext, res, target, inset = 30, atTop = false) {
    target.clear(); if (sys === 'none') return;
    const b = ol.proj.transformExtent(ext, M, G); b[1] = Math.max(b[1], -84); b[3] = Math.min(b[3], 84);
    const add = (cs, label, vertical) => {
      const m = cs.map(c => ol.proj.fromLonLat(c)), f = new ol.Feature(new ol.geom.LineString(m)), ed = vertical ? (atTop ? ext[3] : ext[1]) : ext[0]; let at = null;
      for (let i = 1; i < m.length; i++) { const a = m[i - 1], z = m[i], k = vertical ? 1 : 0; if ((a[k] - ed) * (z[k] - ed) <= 0 && a[k] !== z[k]) { const t = (ed - a[k]) / (z[k] - a[k]); at = [a[0] + t * (z[0] - a[0]), a[1] + t * (z[1] - a[1])]; break; } }
      if (!at) return target.addFeature(f.getGeometry() && (f.set('sys', sys), f));
      f.setProperties({ sys, label, at, al: vertical ? 'center' : 'left', dx: vertical ? 0 : 6, dy: vertical ? (atTop ? inset : -inset) : -8 }); target.addFeature(f);
    };
    if (sys === 'itm') {
      const A = GD.AREA, w = Math.max(b[0], A.w - .1), s = Math.max(b[1], A.s - .1), e = Math.min(b[2], A.e + .1), n = Math.min(b[3], A.n + .1); if (w >= e || s >= n) return;
      const P = [[w, s], [e, s], [w, n], [e, n]].map(c => GD.fromWgs(c[0], c[1], 'EPSG:2039')), mx = (P[1][0] - P[0][0]) * .03, my = (P[2][1] - P[0][1]) * .03, x0 = Math.min(...P.map(p => p[0])) - mx, x1 = Math.max(...P.map(p => p[0])) + mx, y0 = Math.min(...P.map(p => p[1])) - my, y1 = Math.max(...P.map(p => p[1])) + my;
      const span = Math.max(x1 - x0, y1 - y0), step = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].find(q => span / q <= 9) || 1e5, N = 24;
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) add(Array.from({ length: N + 1 }, (_, i) => GD.toWgs(x, y0 + (y1 - y0) * i / N, 'EPSG:2039')), x.toLocaleString('en-US'), true);
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) add(Array.from({ length: N + 1 }, (_, i) => GD.toWgs(x0 + (x1 - x0) * i / N, y, 'EPSG:2039')), y.toLocaleString('en-US'), false);
    } else {
      const span = Math.max(b[2] - b[0], b[3] - b[1]), step = [1 / 3600, 2 / 3600, 5 / 3600, 10 / 3600, 30 / 3600, 1 / 60, 2 / 60, 5 / 60, 10 / 60, .5, 1, 2, 5, 10, 20, 30].find(q => span / q <= 9) || 45, fm = (v, a, z) => { const h = v < -1e-9 ? z : a; v = Math.abs(v); let t = Math.round(v * 3600); const d = Math.floor(t / 3600), mi = Math.floor(t % 3600 / 60), sc = t % 60; return `${d}°${step < 1 ? mi + '′' : ''}${step < 1 / 60 ? sc + '″' : ''}${h}`; };
      for (let x = Math.ceil(b[0] / step) * step; x <= b[2] + 1e-9; x += step) add([[x, b[1]], [x, (b[1] + b[3]) / 2], [x, b[3]]], fm(x, 'E', 'W'), true);
      for (let y = Math.ceil(b[1] / step) * step; y <= b[3] + 1e-9; y += step) add([[b[0], y], [(b[0] + b[2]) / 2, y], [b[2], y]], fm(y, 'N', 'S'), false);
    }
  }
  const pad = () => { const b = CW.map.padB || 0; return innerWidth <= 760 ? [104, 24, 40 + b, 24] : [60, 30, 44 + b, 30]; };
  // Grid labels sit just above the attribution line
  const redrawGrid = () => { const sz = map.getSize(); if (!sz) return; const a = map.getCoordinateFromPixel([0, sz[1] - 26]), z = map.getCoordinateFromPixel([sz[0], 0]); if (a && z) graticule(S.set.graticule, [a[0], a[1], z[0], z[1]], map.getView().getResolution(), gridL.getSource(), 12); };
  map.on('moveend', () => { redrawGrid(); CW.emit('move'); });

  // ---- sync ----
  const useCluster = () => S.set.cluster === 'on' || (S.set.cluster === 'auto' && S.points.length > 250);
  function sync() {
    const c = useCluster(); pSrc.clear(true); pSrc.addFeatures(S.points.filter(p => p.lon != null).map(p => { const f = new ol.Feature({ geometry: new ol.geom.Point(ol.proj.fromLonLat([p.lon, p.lat])), p }); f.setId(p.id); return f; }));
    pLayer.setVisible(!c); cLayer.setVisible(c);
    pinF.setGeometry(!S.active && S.pin ? new ol.geom.Point(ol.proj.fromLonLat([S.pin.lon, S.pin.lat])) : undefined);
    uncL.getSource().clear(); S.points.concat(S.pin || []).forEach(p => { if (p.unc > 0 && p.lon != null) uncL.getSource().addFeature(poly(GD.circle([p.lon, p.lat], p.unc))); });
    resL.setVisible(!!S.set.ovl.reserves); if (S.set.ovl.reserves && !resL.getSource().getFeatures().length && !resL.busy) { resL.busy = 1; topo('reserves').then(f => { resL.getSource().addFeatures(f); }).catch(e => { S.set.ovl.reserves = false; CW.toast(e.message, true); }).finally(() => { resL.busy = 0; }); }
    resL.changed(); gridL.changed(); redrawGrid();
  }
  const poly = (ring, o = {}) => new ol.Feature({ geometry: new ol.geom.Polygon([ring]).transform(G, M), ...o });
  const line = (cs, o = {}) => new ol.Feature({ geometry: new ol.geom.LineString(cs).transform(G, M), ...o });

  // ---- interaction ----
  let mode = 'pin';
  const routeHit = (px, tol) => { const f = map.forEachFeatureAtPixel(px, z => (z.get('n') ? z : undefined), { hitTolerance: tol, layerFilter: l => l === routeL }); return f ? f.get('n') - 1 : -1; };
  const hitPoint = px => map.forEachFeatureAtPixel(px, (f, l) => l === pLayer ? f.get('p') : l === cLayer ? (f.get('features').length === 1 ? f.get('features')[0].get('p') : f.get('features')) : undefined, { hitTolerance: 6, layerFilter: l => l === pLayer || l === cLayer });
  const setMode = m => { mode = m; map.removeInteraction(dr); dr = null; CW.emit('mode', m); };
  let dr = null;
  map.on('singleclick', e => {
    if (dr) return; const h = hitPoint(e.pixel), g = ol.proj.toLonLat(e.coordinate);
    if (Array.isArray(h)) { map.getView().fit(ol.extent.boundingExtent(h.map(f => f.getGeometry().getCoordinates())), { padding: pad(), duration: 300, maxZoom: map.getView().getZoom() + 4 }); return; }
    if (mode === 'route') { if (routeHit(e.pixel, 8) >= 0) return; CW.emit('routept', h ? { id: h.id, name: h.name || h.pid, lon: h.lon, lat: h.lat } : { lon: g[0], lat: g[1] }); return; }
    if (mode === 'pin' && !(e.originalEvent.shiftKey && h)) CW.emit('mapclick');
    if (h) { if (e.originalEvent.shiftKey || mode === 'select') { S.sel.has(h.id) ? S.sel.delete(h.id) : S.sel.add(h.id); } else { S.sel = new Set([h.id]); S.active = h.id; } CW.changed('sel'); return; }
    if (mode === 'select') { CW.map.identify(e); return; }
    if (mode === 'add') { CW.mark(); const p = CW.newPoint(g[0], g[1]); S.points.push(p); S.active = p.id; S.sel = new Set([p.id]); CW.changed(); return; }
    S.active = null; CW.setCur(g[0], g[1], { crs: G, x: g[0], y: g[1], raw: '' }, { quiet: true });
  });
  const dragBox = new ol.interaction.DragBox({ condition: ol.events.condition.platformModifierKeyOnly }); map.addInteraction(dragBox);
  dragBox.on('boxend', () => { const x = dragBox.getGeometry().getExtent(); pSrc.forEachFeatureInExtent(x, f => { S.sel.add(f.get('p').id); }); CW.changed('sel'); });
  class PtDrag extends ol.interaction.Pointer {
    constructor() {
      super({ handleDownEvent: e => { this.v = dr ? -1 : routeHit(e.pixel, e.originalEvent.pointerType === 'touch' ? 14 : 5); if (this.v >= 0) { this.moved = false; return true; } if (dr || mode === 'select' || mode === 'route') return false; const f = map.forEachFeatureAtPixel(e.pixel, q => q, { hitTolerance: e.originalEvent.pointerType === 'touch' ? 14 : 5, layerFilter: l => l === pLayer || l === pinL }); if (!f || !f.getGeometry()) return false; this.f = f; this.moved = false; this.o = e.coordinate; return true; },
        handleDragEvent: e => { if (this.v >= 0) { this.moved = true; const g = ol.proj.toLonLat(e.coordinate); CW.emit('routedrag', { i: this.v, lon: g[0], lat: g[1] }); return; } this.f.getGeometry().translate(e.coordinate[0] - this.o[0], e.coordinate[1] - this.o[1]); this.o = e.coordinate; this.moved = true; CW.emit('drag', ol.proj.toLonLat(this.f.getGeometry().getCoordinates())); },
        handleUpEvent: e => { if (this.v >= 0) { if (this.moved) { const g = ol.proj.toLonLat(e.coordinate); CW.emit('routedrag', { i: this.v, lon: g[0], lat: g[1], end: true }); } this.v = -1; return false; } const f = this.f; this.f = null; if (!this.moved) return false; const g = ol.proj.toLonLat(f.getGeometry().getCoordinates()), p = f.get('p'); CW.emit('mapclick'); if (p) { S.active = p.id; S.sel = new Set([p.id]); } CW.setCur(g[0], g[1], { crs: G, x: g[0], y: g[1], raw: 'map' }, { quiet: true }); return false; },
        handleMoveEvent: e => { const h = !dr && map.hasFeatureAtPixel(e.pixel, { hitTolerance: 5, layerFilter: l => l === pLayer || l === pinL || l === cLayer }) || (!dr && routeHit(e.pixel, 5) >= 0); map.getTargetElement().style.cursor = h ? 'move' : dr || mode === 'add' || mode === 'pin' || mode === 'route' ? 'crosshair' : ''; } });
    }
  }
  map.addInteraction(new PtDrag());
  map.on('pointermove', e => { if (!e.dragging) CW.emit('cursor', ol.proj.toLonLat(e.coordinate)); });
  map.getViewport().addEventListener('pointerleave', () => CW.emit('cursor', null));

  const iso = t => '\u2066' + t + '\u2069', fmtLen = m => iso(m < 1000 ? m.toFixed(1) + ' m' : (m / 1000).toFixed(m < 1e5 ? 3 : 1) + ' km'), fmtArea = a => a < 1e4 ? a.toFixed(0) + ' m²' : a < 1e6 ? (a / 1e3).toFixed(2) + ' ' + L('דונם', 'dunam') : (a / 1e6).toFixed(3) + ' km²';
  function measure(type, done) {
    setMode(mode); dr = new ol.interaction.Draw({ source: draw.getSource(), type }); map.addInteraction(dr); CW.emit('mode', 'measure');
    const val = g => { const c = g.clone().transform(M, G).getCoordinates(); return type === 'Polygon' ? { ...GD.area(c[0].slice(0, -1)), coords: c[0] } : { len: GD.pathLen(c), coords: c }; };
    dr.on('drawstart', e => e.feature.getGeometry().on('change', x => { const v = val(x.target); CW.emit('measure', type === 'Polygon' ? fmtArea(v.area) + ' · ' + fmtLen(v.perimeter) : fmtLen(v.len)); }));
    dr.on('drawend', e => { const v = val(e.feature.getGeometry()); e.feature.set('label', type === 'Polygon' ? fmtArea(v.area) : fmtLen(v.len)); setTimeout(() => { map.removeInteraction(dr); dr = null; CW.emit('mode', mode); done(v); }, 60); });
  }
  // ---- swipe ----
  let swipe = null; const clip = (l, on) => { if (l.sw) { l.un('prerender', l.sw[0]); l.un('postrender', l.sw[1]); l.sw = null; } if (on) { l.sw = [e => { const c = e.context, s = map.getSize(), x = s[0] * CW.map.swipeAt, a = ol.render.getRenderPixel(e, [x, 0]), b = ol.render.getRenderPixel(e, [s[0], 0]), d = ol.render.getRenderPixel(e, [s[0], s[1]]), f = ol.render.getRenderPixel(e, [x, s[1]]); c.save(); c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.lineTo(...d); c.lineTo(...f); c.closePath(); c.clip(); }, e => e.context.restore()]; l.on('prerender', l.sw[0]); l.on('postrender', l.sw[1]); } };

  CW.map = {
    ol: map, route, routeHover, padB: 0, setBase, sync, graticule, pad, poly, line, draw: draw.getSource(), drawL: draw, setMode, mode: () => mode, measure, fmtLen, fmtArea, M, G, swipeAt: .5, layersOf: { pLayer, cLayer, gridL, resL, uncL, pinL }, labelOverride: null, redrawGrid, useCluster,
    colors: force => { colors(force); map.getLayers().forEach(l => l.changed && l.changed()); Object.values(off).forEach(l => l.changed()); CW.$('#map').style.background = S.set.base === 'offline' ? C['--sea'] : C['--panel']; },
    goTo: (lon, lat, z) => { const v = map.getView(), c = ol.proj.fromLonLat([lon, lat]); v.fit(new ol.geom.Point(c), { padding: pad(), maxZoom: z || Math.max(v.getZoom(), 13), minResolution: undefined, duration: 350 }); },
    fitPts: ps => { const v = ps.filter(p => p.lon != null); if (!v.length) return CW.toast(L('אין נקודות להצגה', 'No points to show'), true); map.getView().fit(ol.extent.boundingExtent(v.map(p => ol.proj.fromLonLat([p.lon, p.lat]))), { padding: pad().map(x => x + 14), maxZoom: 16, duration: 350 }); },
    fitExt: e => map.getView().fit(e, { padding: pad(), duration: 350, maxZoom: 17 }),
    bbox: () => { const e = ol.proj.transformExtent(map.getView().calculateExtent(map.getSize()), M, G); return [Math.max(-180, e[0]), Math.max(-85, e[1]), Math.min(180, e[2]), Math.min(85, e[3])]; },
    freeBox: () => { const s = map.getSize(), a = ol.proj.toLonLat(map.getCoordinateFromPixel([0, s[1]])), b = ol.proj.toLonLat(map.getCoordinateFromPixel([s[0], 0])); return [a[0], a[1], b[0], b[1]]; },
    viewState: () => ({ c: ol.proj.toLonLat(map.getView().getCenter()), z: map.getView().getZoom() }), setView: v => { if (v && v.c) { map.getView().setCenter(ol.proj.fromLonLat(v.c)); map.getView().setZoom(v.z); } },
    setSwipe: l => { if (swipe) clip(swipe, false); swipe = l; if (l) clip(l, true); map.render(); },
    identify: e => { const r = []; map.forEachFeatureAtPixel(e.pixel, (f, l) => { const y = S.layers.find(q => q.ol === l) || (l === resL && { name: L('שמורות וגנים', 'Reserves and parks') }); if (y) r.push({ layer: y.name, p: Object.fromEntries(Object.entries(f.getProperties()).filter(([k, v]) => k !== 'geometry' && typeof v !== 'object')) }); }, { hitTolerance: 3 }); if (r.length) CW.emit('identify', r); }
  };
  colors();
}
