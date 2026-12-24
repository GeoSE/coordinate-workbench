/* Import and export of point tables and vector files. Source values are never overwritten. */
{
  const { L } = CW, GD = Geodesy;
  const NAMES = {
    x: /^(x|e|east|easting|itm_?e|itm_?x|x_?itm|e_?itm|point_x|coord_?x|נ\.?צ\.?\s*x|מזרח|קו\s*אורך|אורך|lon|lng|long|longitude|x_?coord)$/i,
    y: /^(y|n|north|northing|itm_?n|itm_?y|y_?itm|n_?itm|point_y|coord_?y|נ\.?צ\.?\s*y|צפון|קו\s*רוחב|רוחב|lat|latitude|y_?coord)$/i,
    xy: /^(coord(inate)?s?|location|latlon|lat_?lon|נ\.?צ\.?|נצ|קואורדינטות|קואורדינטה|מיקום|wkt|link|url|קישור)$/i,
    crs: /^(crs|epsg|srid|wkid|datum|coord_?sys(tem)?|מערכת(\s*(ייחוס|קואורדינטות))?|רשת)$/i,
    name: /^(name|title|label|site|site_?name|שם|שם\s*ה?(נקודה|אתר|מקום|תחנה)|אתר|תיאור)$/i,
    id: /^(id|fid|objectid|oid|point_?id|code|no|num|מזהה|מספר|מס'?|קוד)$/i
  };
  function csv(text) {
    text = text.replace(/^\ufeff/, '');
    const head = text.split(/\r?\n/, 1)[0], cnt = c => head.split(c).length;
    const sep = [',', ';', '\t', '|'].sort((a, b) => cnt(b) - cnt(a))[0];
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"' && f === '') q = true;
      else if (c === sep) { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  // UTF-8 first; a file that is not valid UTF-8 is read as Windows-1255 and reported
  function decode(buf) {
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), enc: 'UTF-8' }; }
    catch (e) { return { text: new TextDecoder('windows-1255').decode(buf), enc: 'Windows-1255' }; }
  }
  function table(rows) {
    const w = Math.max(...rows.map(r => r.length));
    const numeric = rows[0].every(v => v !== '' && v != null && isFinite(+v));
    let head = numeric ? Array.from({ length: w }, (_, i) => 'col' + (i + 1)) : Array.from({ length: w }, (_, i) => String(rows[0][i] ?? '').trim() || 'col' + (i + 1));
    const seen = {}; head = head.map(h => { seen[h] = (seen[h] || 0) + 1; return seen[h] > 1 ? h + '_' + seen[h] : h; });
    const body = numeric ? rows : rows.slice(1);
    return { cols: head, rows: body.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))), noHeader: numeric };
  }
  function guess(t) {
    const g = { x: '', y: '', xy: '', crs: '', name: '', id: '', sys: '', ambiguous: false };
    for (const k in NAMES) g[k] = t.cols.find(c => NAMES[k].test(c.trim())) || '';
    const S = t.rows.slice(0, 200), num = c => S.map(r => parseFloat(String(r[c]).replace(/,/g, ''))).filter(isFinite), med = a => a.sort((p, q) => p - q)[a.length >> 1];
    if (!g.x || !g.y) { // fall back to value ranges
      const inR = (c, a, b) => { const v = num(c); return v.length > S.length * .6 && v.every(z => z >= a && z <= b); };
      const e = t.cols.find(c => inR(c, 100000, 300000)), n = t.cols.find(c => inR(c, 350000, 850000));
      if (e && n) { g.x = e; g.y = n; }
      else { const la = t.cols.find(c => inR(c, 29, 34) && S.some(r => /\./.test(r[c]))), lo = t.cols.find(c => c !== la && inR(c, 34, 36.5) && S.some(r => /\./.test(r[c]))); if (la && lo) { g.x = lo; g.y = la; } }
    }
    if (g.x && g.y) {
      g.xy = ''; const mx = med(num(g.x)), my = med(num(g.y)), dmsLike = S.some(r => /[°'′]/.test(String(r[g.x])));
      if (dmsLike || (Math.abs(mx) <= 180 && Math.abs(my) <= 180)) g.sys = 'EPSG:4326';
      else if (/6991/.test(g.x + g.y)) g.sys = 'EPSG:6991'; else if (/2039/.test(g.x + g.y)) g.sys = 'EPSG:2039';
      else if (mx > 100000 && mx < 300000 && my > 350000 && my < 850000) g.ambiguous = true;
      else if (mx > 350000 && mx < 850000 && my > 100000 && my < 300000) { g.ambiguous = true; g.swapped = true; }
    } else if (g.xy) g.sys = 'auto';
    if (g.crs) g.sys = 'column';
    return g;
  }
  function crsOf(v) {
    const s = String(v ?? '').trim(); if (!s) return null;
    const m = /(\d{4,5})/.exec(s); if (m && !/^wgs\s*-?84$/i.test(s)) return 'EPSG:' + m[1];
    if (/wgs|dd|dms|ddm|lat|geo/i.test(s)) return 'EPSG:4326';
    if (/ig05/i.test(s)) return 'EPSG:6991';
    if (/^itm$|רשת ישראל/i.test(s)) return 'ambiguous';
    return 'bad';
  }
  // One row -> point record. Failed rows keep all source fields and carry the reason.
  function toPoint(r, i, m, frame) {
    const p = { id: CW.uid(), pid: m.id ? String(r[m.id]) : String(i + 1), name: m.name ? String(r[m.name]) : '', lon: null, lat: null, src: { crs: '', raw: '' }, st: 'err', msg: '', props: { ...r }, calc: {}, sty: {} };
    const bad = k => { p.msg = k; return p; };
    let sys = m.sys; if (sys === 'column') { sys = crsOf(r[m.crs]); if (sys === null) return bad('nocrs'); if (sys === 'ambiguous') return bad('itmamb'); if (sys === 'bad') return bad('crs'); }
    if (sys !== 'auto' && !GD.supported(sys)) return bad('crs');
    let raw, a;
    if (m.xy) {
      raw = String(r[m.xy] ?? ''); p.src.raw = raw; if (!raw.trim()) return bad('empty');
      const wkt = /POINT\s*Z?\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)/i.exec(raw);
      if (wkt && sys !== 'auto') a = { crs: sys, x: +wkt[1], y: +wkt[2] };
      else if (sys === 'auto') { const q = CoordParse.parse(raw); if (q.error) return bad(q.error); if (q.needChoice) return bad(q.warnings.includes('grid') ? 'itmamb' : 'swapfield'); a = q.candidates[0]; if (q.role === 'center') p.msg = 'center'; }
      else { const q = GD.isGrid(sys) || sys === 'EPSG:4326' ? CoordParse.parseAs(raw, GD.isGrid(sys) ? sys : 'DD') : null; if (q) { if (q.error) return bad(q.error); a = q.c; } else { const n = CoordParse.numbers(raw); if (n.length !== 2) return bad('format'); a = { crs: sys, x: n[0], y: n[1] }; } }
    } else {
      const X = String(r[m.x] ?? '').trim(), Y = String(r[m.y] ?? '').trim(); p.src.raw = X + ' | ' + Y; if (!X || !Y) return bad('empty');
      const nu = s => /^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? +s.replace(/,/g, '') : /^[-+]?\d+,\d+$/.test(s) ? +s.replace(',', '.') : +s;
      if (sys === 'EPSG:4326' && (/[°'′″"NSEWצדמ]/i.test(X + Y) || !isFinite(nu(X)))) {
        const mk = (s, h) => /[NSEW]/i.test(s) ? s : s + ' ' + h, q = CoordParse.parse(mk(Y, 'N') + ', ' + mk(X, 'E')); if (q.error) return bad(q.error); a = q.candidates[0];
      } else { const x = nu(X), y = nu(Y); if (!isFinite(x) || !isFinite(y)) return bad('format'); a = { crs: sys, x, y }; }
    }
    p.src.crs = a.crs; p.src.x = a.x; p.src.y = a.y;
    if (a.crs === 'EPSG:4326' && (Math.abs(a.y) > 90 || Math.abs(a.x) > 180)) return bad('range');
    if (GD.isGrid(a.crs) && a.x > 350000 && a.x < 850000 && a.y > 100000 && a.y < 300000) return bad('swapfield');
    let g; try { g = GD.toWgs(a.x, a.y, a.crs, frame); } catch (e) { return bad('crs'); }
    if (!isFinite(g[0]) || !isFinite(g[1]) || Math.abs(g[1]) > 90) return bad('range');
    p.lon = g[0]; p.lat = g[1]; p.st = 'ok'; check(p); return p;
  }
  function check(p) {
    if (p.lon == null) return;
    const w = p.msg === 'center' ? 'center' : '';
    p.st = 'ok'; p.msg = '';
    if (GD.isGrid(p.src.crs) && !GD.inArea(p.lon, p.lat)) { p.st = 'warn'; p.msg = 'outside'; }
    else if (Math.abs(p.lon) < 1e-9 && Math.abs(p.lat) < 1e-9) { p.st = 'warn'; p.msg = 'zero'; }
    else if (w) { p.st = 'warn'; p.msg = w; }
  }
  // Robust outliers: distance from the median position compared with the median distance
  function outliers(ps) {
    const v = ps.filter(p => p.lon != null); if (v.length < 5) return 0;
    const md = a => [...a].sort((x, y) => x - y)[a.length >> 1], c = [md(v.map(p => p.lon)), md(v.map(p => p.lat))];
    const d = v.map(p => GD.inverse(c, [p.lon, p.lat]).s), m = md(d); let n = 0;
    v.forEach((p, i) => { if (d[i] > Math.max(20 * m, 5000) && p.st === 'ok') { p.st = 'warn'; p.msg = 'outlier'; n++; } }); return n;
  }

  // ---- vector files ----
  function prjCrs(s) {
    if (!s) return null; const a = s.replace(/[_\s]+/g, ' ');
    const auth = /AUTHORITY\["EPSG","(\d+)"\]\]\s*$/.exec(s) || /ID\["EPSG",(\d+)\]\]\s*$/.exec(s); if (auth) return 'EPSG:' + auth[1];
    if (/IG05/i.test(a)) return 'EPSG:6991'; if (/Israel(i)? TM|Israel(i)? 1993|New Israel/i.test(a)) return 'EPSG:2039';
    const u = /UTM zone (\d+)\s*([NS])/i.exec(a); if (u && /WGS ?(19)?84/i.test(a)) return 'EPSG:' + ((/s/i.test(u[2]) ? 32700 : 32600) + +u[1]);
    if (/Web Mercator|Pseudo-Mercator/i.test(a)) return 'EPSG:3857';
    if (/^\s*GEOGCS/i.test(s) && /WGS ?(19)?84/i.test(a)) return 'EPSG:4326'; return 'unknown';
  }
  // -> {features: OL features in EPSG:4326 or native, crs}
  async function readVector(name, buf) {
    const ext = name.toLowerCase().split('.').pop(), F = ol.format, txt = () => decode(buf).text;
    if (ext === 'kmz') { const z = await CW.unzip(buf), k = Object.keys(z).find(n => /\.kml$/i.test(n)); if (!k) throw new Error('KMZ'); return readVector('doc.kml', z[k]); }
    if (ext === 'kml') return { crs: 'EPSG:4326', features: new F.KML({ extractStyles: false }).readFeatures(txt()) };
    if (ext === 'gpx') { const f = new F.GPX().readFeatures(txt()); f.forEach(x => x.unset('extensionsNode_')); return { crs: 'EPSG:4326', features: f }; }
    if (ext === 'zip') {
      const z = await CW.unzip(buf), k = Object.keys(z).filter(n => /\.shp$/i.test(n) && !/__MACOSX/.test(n));
      if (!k.length) { const g = Object.keys(z).find(n => /\.(geojson|json|kml|gpx|csv)$/i.test(n)); if (g && !/csv$/i.test(g)) return readVector(g, z[g]); throw new Error(L('אין קובץ shp בתוך ה-ZIP', 'No .shp inside the ZIP')); }
      await CW.lib('shp'); const base = k[0].slice(0, -4), get = e => z[Object.keys(z).find(n => n.toLowerCase() === (base + e).toLowerCase())];
      const T = b => b && new TextDecoder().decode(b); let cpg = T(get('.cpg')); if (cpg) { cpg = cpg.trim(); if (/^\d{4}$/.test(cpg)) cpg = 'windows-' + cpg; }
      // geometry is parsed without the library's own reprojection, which ignores the ITM datum shift
      const geom = shp.parseShp(new DataView(z[k[0]]), false), att = get('.dbf') ? shp.parseDbf(new DataView(get('.dbf')), cpg ? new DataView(new TextEncoder().encode(cpg).buffer) : new DataView(new TextEncoder().encode('windows-1255').buffer)) : [];
      const fs = geom.map((g, i) => ({ type: 'Feature', geometry: g && g.type ? g : null, properties: att[i] || {} }));
      return { crs: prjCrs(T(get('.prj'))) || 'unknown', features: new F.GeoJSON().readFeatures({ type: 'FeatureCollection', features: fs }), more: k.length - 1 };
    }
    const j = JSON.parse(txt()); let crs = 'EPSG:4326';
    const c = j.crs && j.crs.properties && j.crs.properties.name; if (c && !/CRS84/i.test(c)) { const m = /(\d{4,6})\s*$/.exec(c); crs = m ? 'EPSG:' + m[1] : 'unknown'; }
    if (j.type === 'Topology') return { crs, features: new F.TopoJSON().readFeatures(j) };
    return { crs, features: new F.GeoJSON().readFeatures(j) };
  }
  async function readTable(name, buf) {
    if (/\.xls[xmb]?$/i.test(name)) { await CW.lib('XLSX'); const wb = XLSX.read(buf, { type: 'array' }); return { sheets: wb.SheetNames.map(n => ({ n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '', blankrows: false }) })).filter(s => s.rows.length), enc: 'Excel' }; }
    const d = decode(buf); return { sheets: [{ n: name, rows: csv(d.text) }], enc: d.enc };
  }

  // ---- export ----
  const X = CW.esc, r = (v, d) => v == null ? '' : +v.toFixed(d);
  function flat(ps, frame) { // every source field first, then new columns with a prefix that cannot collide
    const src = [...new Set(ps.flatMap(p => Object.keys(p.props)))], calc = [...new Set(ps.flatMap(p => Object.keys(p.calc)))];
    const safe = n => { let k = n; while (src.includes(k)) k = 'cw_' + k; return k; };
    const cols = [...src.map(k => [k, p => p.props[k] ?? '']), [safe('point_id'), p => p.pid], [safe('point_name'), p => p.name], [safe('source_crs'), p => p.src.crs], [safe('status'), p => p.st], [safe('message'), p => CW.msgText(p.msg)],
      [safe('lat_wgs84'), p => r(p.lat, 9)], [safe('lon_wgs84'), p => r(p.lon, 9)],
      ...['EPSG:2039', 'EPSG:6991'].flatMap(c => [0, 1].map(i => [safe((i ? 'n_' : 'e_') + c.slice(5)), p => p.lon == null || !GD.gridUsable(p.lon, p.lat) ? '' : r(GD.fromWgs(p.lon, p.lat, c, frame)[i], 4)])),
      [safe('dms'), p => p.lon == null ? '' : GD.format(p.lon, p.lat, 'DMS', { sec: 3 })], [safe('ddm'), p => p.lon == null ? '' : GD.format(p.lon, p.lat, 'DDM', { min: 5 })],
      ...calc.map(k => [safe(k), p => p.calc[k] ?? ''])];
    return { head: cols.map(c => c[0]), rows: ps.map(p => cols.map(c => c[1](p))) };
  }
  const q = v => { v = String(v ?? ''); return /[",\r\n]/.test(v) || /^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const out = {
    csv: (ps, o) => { const t = flat(ps, o.frame); return '\ufeff' + [t.head, ...t.rows].map(w => w.map(q).join(',')).join('\r\n'); },
    xlsx: async (ps, o) => { await CW.lib('XLSX'); const t = flat(ps, o.frame), wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet([t.head, ...t.rows]); ws['!cols'] = t.head.map(h => ({ wch: Math.min(28, Math.max(10, h.length + 2)) })); XLSX.utils.book_append_sheet(wb, ws, 'points');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Column', 'Method', 'Stated accuracy (m)'], ['e_2039 / n_2039', 'EPSG:9676 (Israel 1993 to WGS 84 (2))', 0.5], ['e_6991 / n_6991', o.frame === 'igd' ? 'EPSG:6993 (IGD05/12 to IG05/12)' : 'EPSG:9189 (WGS 84 to IG05/12)', o.frame === 'igd' ? 'defining' : 0.1], ['lat_wgs84 / lon_wgs84', 'Decimal degrees', '']]), 'method');
      return new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })]); },
    geojson: (ps, o) => { const c = o.crs || 'EPSG:4326', d = c === 'EPSG:4326' ? 9 : 4, t = flat(ps, o.frame);
      return JSON.stringify({ type: 'FeatureCollection', ...(c === 'EPSG:4326' ? {} : { crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::' + c.slice(5) } } }), features: ps.map((p, i) => ({ type: 'Feature', geometry: p.lon == null ? null : { type: 'Point', coordinates: GD.fromWgs(p.lon, p.lat, c, o.frame).map(v => r(v, d)) }, properties: Object.fromEntries(t.head.map((h, j) => [h, t.rows[i][j]])) })) }); },
    kml: (ps, o) => { const t = flat(ps, o.frame); return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${X(o.title || 'Coordinate Workbench')}</name>\n` + ps.map((p, i) => p.lon == null ? '' : `<Placemark><name>${X(p.name || p.pid)}</name><ExtendedData>${t.head.map((h, j) => `<Data name="${X(h)}"><value>${X(t.rows[i][j])}</value></Data>`).join('')}</ExtendedData><Point><coordinates>${r(p.lon, 9)},${r(p.lat, 9)}</coordinates></Point></Placemark>\n`).join('') + '</Document></kml>'; },
    gpx: (ps, o) => '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Coordinate Workbench" xmlns="http://www.topografix.com/GPX/1/1">\n' + ps.map(p => p.lon == null ? '' : `<wpt lat="${r(p.lat, 9)}" lon="${r(p.lon, 9)}"><name>${X(p.name || p.pid)}</name><desc>${X(Object.entries(p.props).map(([k, v]) => k + ': ' + v).join('; '))}</desc></wpt>\n`).join('') + '</gpx>'
  };
  CW.MSG = { outside: () => L('מחוץ לתחום התקפות של הרשת', 'Outside the grid area of use'), zero: () => L('0,0: כנראה ערך חסר', '0,0: probably a missing value'), outlier: () => L('רחוקה חריגה משאר הנקודות', 'Unusually far from the other points'), center: () => L('מרכז תצוגה, לא יעד', 'Map centre, not a target'), nocrs: () => L('חסרה מערכת ייחוס בשורה', 'Row has no reference system') };
  CW.msgText = k => !k ? '' : (CW.MSG[k] || CW.ERR[k] || (() => k))();
  CW.io = { csv, decode, table, guess, toPoint, check, outliers, readVector, readTable, prjCrs, flat, out, crsOf };
}
