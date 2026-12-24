/* GIS layer manager: local files, services, styling, spatial analysis. */
{
  const { L } = CW, S = CW.S, GD = Geodesy, { M, G } = { M: 'EPSG:3857', G: 'EPSG:4326' }, map = () => CW.map.ol;
  const PAL = ['#2c6d8c', '#a8551b', '#2a7a46', '#7a4bb0', '#c2452d', '#4b5a66'];
  const style = l => f => { const s = l.style, st = new ol.style.Stroke({ color: s.color, width: +s.width }), h = s.color + Math.round(s.fill * 255).toString(16).padStart(2, '0'); return new ol.style.Style({ stroke: st, fill: new ol.style.Fill({ color: h }), image: new ol.style.Circle({ radius: 4 + +s.width, fill: new ol.style.Fill({ color: s.color }), stroke: new ol.style.Stroke({ color: '#fff', width: 1 }) }), text: s.label ? new ol.style.Text({ text: String(f.get(s.label) ?? ''), font: '500 12px "IBM Plex Sans Hebrew", Arial', overflow: true, fill: new ol.style.Fill({ color: '#13242e' }), stroke: new ol.style.Stroke({ color: '#fff', width: 3 }), offsetY: -10 }) : undefined }); };
  function add(l) { l.id = l.id || CW.uid(); l.visible = l.visible !== false; l.opacity = l.opacity ?? 1; l.ol.setVisible(l.visible); l.ol.setOpacity(l.opacity); S.layers.unshift(l); map().addLayer(l.ol); order(); CW.changed('layers'); return l; }
  const order = () => S.layers.forEach((l, i) => l.ol.setZIndex(600 - i));
  const remove = id => { const i = S.layers.findIndex(l => l.id === id); if (i < 0) return; map().removeLayer(S.layers[i].ol); S.layers.splice(i, 1); CW.changed('layers'); };
  const crsDialog = (name, info) => CW.ask(L('מערכת הייחוס של ', 'Reference system of ') + name, `<p>${L('הקובץ אינו מציין מערכת ייחוס מוכרת. בחר אותה כדי למקם את השכבה נכון.', 'The file does not state a known reference system. Choose it so the layer is placed correctly.')}</p>${info ? `<p class="mut">${CW.esc(String(info).slice(0, 200))}</p>` : ''}<select name="crs"><option value="">${L('בחר…', 'Choose…')}</option>${['EPSG:2039', 'EPSG:6991', 'EPSG:4326', 'EPSG:32636', 'EPSG:32637', 'EPSG:3857'].map(c => `<option>${c}</option>`).join('')}</select>`, [{ t: L('ביטול', 'Cancel'), v: null }, { t: L('המשך', 'Continue'), main: 1 }]).then(r => (r && r.crs) || null);
  function addVector(name, feats, o = {}) { // feats already in EPSG:3857
    const l = { name, type: 'vector', crs: o.crs || G, info: o.info || '@local', style: { color: PAL[S.layers.length % PAL.length], width: 1.6, fill: .18, label: '' }, ...o.keep };
    l.ol = new ol.layer.Vector({ source: new ol.source.Vector({ features: feats, attributions: o.attr }), style: style(l), declutter: true }); l.fields = [...new Set(feats.slice(0, 200).flatMap(f => Object.keys(f.getProperties()).filter(k => k !== 'geometry' && typeof f.get(k) !== 'object')))]; l.n = feats.length; l.svc = o.svc; return add(l);
  }
  async function fromFile(file) {
    const n = file.name;
    if (/\.tiff?$/i.test(n)) return addRaster(n, file);
    const v = await CW.io.readVector(n, await file.arrayBuffer()); let crs = v.crs;
    if (crs === 'unknown' || !CW.regCrs(crs)) { crs = await crsDialog(n, v.crs !== 'unknown' ? v.crs : ''); if (!crs) return null; CW.regCrs(crs); }
    const fs = v.features.filter(f => f.getGeometry()), lost = v.features.length - fs.length; fs.forEach(f => f.getGeometry().transform(crs, M));
    if (!fs.length) throw new Error(L('אין בקובץ ישויות עם גאומטריה', 'The file has no features with geometry'));
    if (lost || v.more) CW.toast([lost && lost + L(' ישויות ללא גאומטריה לא הוצגו', ' features without geometry not shown'), v.more && L('נטענה רק השכבה הראשונה ב-ZIP', 'Only the first layer in the ZIP was loaded')].filter(Boolean).join('. '), true);
    const l = addVector(n, fs, { crs }); CW.map.fitExt(l.ol.getSource().getExtent()); return l;
  }
  async function addRaster(name, src, keep) {
    const r = await CW.raster.open(src); if (r.crs === 'unknown' || !CW.regCrs(r.crs)) { const c = keep && keep.crs || await crsDialog(name, r.crs !== 'unknown' ? r.crs : r.cite); if (!c) return null; r.crs = c; CW.regCrs(c); }
    CW.busy(L('מכין תצוגה', 'Preparing preview')); let p; try { p = await CW.raster.preview(r); } finally { CW.busy(); }
    const l = { name, type: 'raster', crs: r.crs, r, rng: p.rng, nb: p.n, url: typeof src === 'string' ? src : null, info: `${r.w}×${r.h}, ${r.bands} ${L('ערוצים', 'bands')}` + (r.nodata != null ? `, NoData ${r.nodata}` : ''), ...keep };
    l.ol = new ol.layer.Image({ source: new ol.source.ImageStatic({ url: p.canvas.toDataURL(), projection: r.crs, imageExtent: r.bbox, interpolate: false }) }); add(l); if (!keep) CW.map.fitExt(ol.proj.transformExtent(r.bbox, r.crs, M)); return l;
  }
  // ---- services ----
  const needNet = () => { if (!CW.net) throw new Error(L('אין גישה לרשת חיצונית בתצוגה הזו. הורד את הגרסה המלאה מלשונית השמירה.', 'External services are blocked in this view. Download the full version from the Save tab.')); };
  async function service(kind, url, o = {}) {
    needNet(); url = url.trim(); if (!/^https:\/\//i.test(url)) throw new Error(L('נדרשת כתובת https', 'An https address is required'));
    if (kind === 'cog') return addRaster(decodeURIComponent(url.split('/').pop().split('?')[0]), url);
    if (kind === 'arcgis') {
      url = url.split('?')[0].replace(/\/+$/, ''); const j = await CW.json(url + '?f=json'); if (j.error) throw new Error(j.error.message);
      const sr = j.spatialReference || (j.extent && j.extent.spatialReference) || {}, name = j.name || j.mapName || url.split('/').slice(-2)[0], attr = CW.esc(j.copyrightText || ''), crs = 'EPSG:' + (sr.latestWkid || sr.wkid || '?');
      if (/FeatureServer\/\d+$|MapServer\/\d+$/i.test(url)) {
        const b = CW.map.bbox(), base = `${url}/query?where=1%3D1&outFields=*&outSR=4326&geometry=${b.join(',')}&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&f=geojson`; let fs = [], more = true, off = 0;
        while (more && off < 6000) { const q = await CW.json(base + '&resultOffset=' + off + '&resultRecordCount=1000'); if (q.error) throw new Error(q.error.message); fs.push(...q.features); more = (q.exceededTransferLimit || (q.properties && q.properties.exceededTransferLimit)) && q.features.length; off += q.features.length; }
        if (!fs.length) throw new Error(L('אין ישויות בתחום המפה הנוכחי', 'No features in the current map extent')); if (more) CW.toast(L('נטענו 6,000 הישויות הראשונות בתחום', 'Loaded the first 6,000 features in the extent'), true);
        return addVector(name, new ol.format.GeoJSON().readFeatures({ type: 'FeatureCollection', features: fs }, { featureProjection: M }), { crs, attr, info: L('ArcGIS REST, בתחום המפה בעת הטעינה', 'ArcGIS REST, map extent at load time') + (attr ? '. ' + j.copyrightText : ''), svc: { kind, url }, keep: o.keep });
      }
      if (/FeatureServer$/i.test(url) || !/MapServer$|ImageServer$/i.test(url)) throw new Error(L('ציין שכבה: הוסף ‎/0, ‎/1… לסוף הכתובת. ', 'State a layer: add /0, /1… to the address. ') + (j.layers || []).map(x => x.id + ' ' + x.name).join(', '));
      return add({ name, type: 'service', crs, info: 'ArcGIS REST ' + (j.copyrightText || ''), svc: { kind, url }, ol: new ol.layer.Image({ source: new ol.source.ImageArcGISRest({ url, crossOrigin: 'anonymous', attributions: attr, params: {} }) }), legend: url + '/legend?f=json', ...o.keep });
    }
    const root = url.split('?')[0], keepQ = [...new URL(url).searchParams].filter(([k]) => !/^(service|request|version|layers|typename|typenames|styles|format|bbox|width|height|srs|crs)$/i.test(k)), pre = root + '?' + keepQ.map(([k, v]) => k + '=' + encodeURIComponent(v) + '&').join('');
    let name = o.layer, title = o.title; const svc = kind.toUpperCase();
    if (!name) {
      const x = new DOMParser().parseFromString(await (await fetch(`${pre}SERVICE=${svc}&REQUEST=GetCapabilities`, { signal: AbortSignal.timeout(30000) })).text(), 'text/xml'), T = (e, t) => { const c = [...e.children].find(q => q.localName === t); return c ? c.textContent : ''; };
      const ls = [...x.getElementsByTagNameNS('*', kind === 'wms' ? 'Layer' : 'FeatureType')].map(e => [T(e, 'Name'), T(e, 'Title')]).filter(a => a[0]); if (!ls.length) throw new Error(L('השרת לא החזיר רשימת שכבות', 'The server returned no layer list'));
      const r = await CW.ask(L('בחר שכבה', 'Choose a layer'), `<select name="l" size="10">${ls.slice(0, 800).map((a, i) => `<option value="${i}" ${i ? '' : 'selected'}>${CW.esc(a[1] || a[0])}</option>`).join('')}</select>`, [{ t: L('ביטול', 'Cancel'), v: null }, { t: L('הוסף', 'Add'), main: 1 }]); if (!r) return null; [name, title] = ls[+r.l];
    }
    title = title || name;
    if (kind === 'wms') return add({ name: title, type: 'service', crs: M, info: 'WMS ' + new URL(root).host, svc: { kind, url: pre, layer: name, title }, legend: `${pre}SERVICE=WMS&VERSION=1.1.1&REQUEST=GetLegendGraphic&FORMAT=image/png&LAYER=${encodeURIComponent(name)}`, ol: new ol.layer.Image({ source: new ol.source.ImageWMS({ url: pre, params: { LAYERS: name, VERSION: '1.1.1', TRANSPARENT: true, ...(o.params || {}) }, crossOrigin: 'anonymous', attributions: CW.esc(new URL(root).host), ratio: 1 }) }), ...o.keep });
    const b = CW.map.bbox(), j = await CW.json(`${pre}SERVICE=WFS&VERSION=1.1.0&REQUEST=GetFeature&TYPENAME=${encodeURIComponent(name)}&OUTPUTFORMAT=application/json&SRSNAME=EPSG:4326&MAXFEATURES=6000&BBOX=${b.join(',')},EPSG:4326`);
    if (!j.features || !j.features.length) throw new Error(L('אין ישויות בתחום המפה הנוכחי', 'No features in the current map extent'));
    return addVector(title, new ol.format.GeoJSON().readFeatures(j, { featureProjection: M }), { info: 'WFS ' + new URL(root).host, svc: { kind, url: pre, layer: name, title }, keep: o.keep });
  }
  const nightLights = () => { needNet(); return add({ name: 'VIIRS Black Marble 2016', type: 'service', crs: M, opacity: .8, info: L('NASA GIBS. תצוגה בלבד, ללא ערכי קרינה.', 'NASA GIBS. Display only, no radiance values.'), svc: { kind: 'gibs' }, ol: new ol.layer.Tile({ source: new ol.source.XYZ({ url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png', maxZoom: 8, crossOrigin: 'anonymous', attributions: 'NASA EOSDIS GIBS, VIIRS Black Marble 2016' }) }) }); };

  // ---- persistence ----
  const serialize = l => { const b = { name: l.name, type: l.type, visible: l.visible, opacity: l.opacity, crs: l.crs, info: l.info, style: l.style, svc: l.svc, url: l.url }; if (l.type === 'vector' && !l.svc && l.n <= 20000) b.geojson = new ol.format.GeoJSON().writeFeaturesObject(l.ol.getSource().getFeatures(), { featureProjection: M, dataProjection: G, decimals: 8 }); return l.sat ? null : b; };
  async function deserialize(b) {
    const keep = { visible: b.visible, opacity: b.opacity, ...(b.style ? { style: b.style } : {}) };
    if (b.geojson) { addVector(b.name, new ol.format.GeoJSON().readFeatures(b.geojson, { featureProjection: M }), { crs: b.crs, info: b.info, keep }); return true; }
    if (b.svc && b.svc.kind === 'gibs') { if (!CW.net) return false; Object.assign(nightLights(), keep); return true; }
    if (b.svc) return !!(CW.net && await service(b.svc.kind, b.svc.url, { layer: b.svc.layer, title: b.svc.title, keep }));
    if (b.url) return !!(CW.net && await addRaster(b.name, b.url, { ...keep, crs: b.crs })); return false;
  }
  // ---- analysis: results are written to new columns ----
  const uniq = (ps, n) => { let k = n, i = 2; while (ps.some(p => k in p.props || k in p.calc)) k = n + '_' + i++; return k; };
  async function analyse(l, op, ps, o, prog) {
    const nm = l.name.replace(/\.[a-z]+$/i, '').slice(0, 24), src = l.type === 'vector' && l.ol.getSource(); let done = 0, bad = 0; const cols = {}, col = k => cols[k] || (cols[k] = uniq(S.points, k)); CW.mark();
    for (const p of ps) {
      const c = ol.proj.fromLonLat([p.lon, p.lat]);
      try {
        if (op === 'pixel') { const v = await CW.raster.sample(l.r, p.lon, p.lat), n = l.r.bands; for (let b = 0; b < n; b++) p.calc[col(nm + (n > 1 ? '_b' + (b + 1) : ''))] = v === undefined ? 'outside' : v[b] == null ? 'NoData' : +v[b].toPrecision(8); }
        else if (op === 'stats') { const v = await CW.raster.stats(l.r, p.lon, p.lat, o.radius, o.band || 0); for (const k of ['mean', 'median', 'min', 'max', 'n']) p.calc[col(`${nm}_${k}_${o.radius}m`)] = v === undefined ? 'outside' : v === null ? 'NoData' : +v[k].toPrecision(7); }
        else {
          const hits = src.getFeaturesAtCoordinate(c).filter(f => /Polygon/.test(f.getGeometry().getType()));
          if (op === 'attrs') { for (const f of l.fields) p.calc[col(nm + '_' + f)] = hits.map(h => h.get(f) ?? '').join('; '); p.calc[col(nm + '_hits')] = hits.length; }
          else if (op === 'inside') p.calc[col('in_' + nm)] = hits.length ? 1 : 0;
          else { let d = hits.length ? 0 : Infinity, nf = hits[0]; if (d) { src.getFeatures().forEach(f => { const q = f.getGeometry().getClosestPoint(c), e = Math.hypot(q[0] - c[0], q[1] - c[1]); if (e < d) { d = e; nf = f; } }); if (nf) d = GD.inverse([p.lon, p.lat], ol.proj.toLonLat(nf.getGeometry().getClosestPoint(c))).s; } p.calc[col('dist_m_' + nm)] = isFinite(d) ? +d.toFixed(1) : ''; if (o.label && nf) p.calc[col('nearest_' + nm)] = String(nf.get(o.label) ?? ''); }
        }
      } catch (e) { bad++; p.calc[col(nm + '_error')] = e.message; }
      if (++done % 25 === 0 || op === 'stats' || op === 'pixel') { prog(done / ps.length); if (done % 10 === 0) await CW.sleep(0); }
    }
    CW.changed(); return { cols: Object.values(cols), bad };
  }
  CW.layers = { add, remove, order, fromFile, addVector, addRaster, service, nightLights, serialize, deserialize, analyse, crsDialog, restyle: l => l.ol.changed(), clear: () => { S.layers.forEach(l => map().removeLayer(l.ol)); S.layers = []; }, move: (id, d) => { const i = S.layers.findIndex(l => l.id === id), j = i + d; if (j < 0 || j >= S.layers.length) return; [S.layers[i], S.layers[j]] = [S.layers[j], S.layers[i]]; order(); CW.changed('layers'); } };
}
