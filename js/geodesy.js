/* Geodetic engine. Pure functions, no DOM and no network.
 * Canonical internal position: WGS84 geographic, decimal degrees, full double precision.
 * Israeli grids: explicit 7-parameter Helmert (Coordinate Frame, EPSG method 9607)
 * followed by Transverse Mercator from proj4js (extended/Poder-Engsager series). */
(function (root) {
  const proj4 = root.proj4;
  const RAD = Math.PI / 180, AS = RAD / 3600;
  const WGS = { a: 6378137, f: 1 / 298.257223563 };
  const GRS = { a: 6378137, f: 1 / 298.257222101 };
  // Israeli TM projection (EPSG conversion 18204, shared by EPSG:2039 and EPSG:6991)
  const TM = '+proj=etmerc +lat_0=31.7343936111111 +lon_0=35.2045169444444 +k=1.0000067 +x_0=219529.584 +y_0=626907.39 +ellps=GRS80 +units=m +no_defs';
  const GEO = '+proj=longlat +ellps=GRS80 +no_defs';
  const tm = proj4(GEO, TM);

  // Official EPSG parameters, exactly as published (tx,ty,tz metres; rx,ry,rz arc-seconds; ds ppm)
  const OPS = {
    9676: { code: 'EPSG:9676', name: 'Israel 1993 to WGS 84 (2)', acc: 0.5, dir: 'toWgs', p: [23.772, 17.49, 17.859, 0.3132, 1.85274, -1.67299, -5.4262] },
    9189: { code: 'EPSG:9189', name: 'WGS 84 to IG05/12 Intermediate CRS', acc: 0.1, dir: 'fromWgs', p: [-23.772, -17.49, -17.859, -0.3132, -1.85274, 1.67299, 5.4262] },
    6993: { code: 'EPSG:6993', name: 'IGD05/12 to IG05/12 Intermediate CRS', acc: 0, dir: 'fromWgs', p: [-24.0024, -17.1032, -17.8444, -0.33009, -1.85269, 1.66969, 5.4248] }
  };
  // Published area of use for both grids and all three operations (EPSG extent 2603)
  const AREA = { w: 34.17, s: 29.45, e: 35.69, n: 33.28 };

  function toXYZ(lon, lat, h, el) {
    const e2 = el.f * (2 - el.f), sf = Math.sin(lat * RAD), cf = Math.cos(lat * RAD);
    const N = el.a / Math.sqrt(1 - e2 * sf * sf);
    return [(N + h) * cf * Math.cos(lon * RAD), (N + h) * cf * Math.sin(lon * RAD), (N * (1 - e2) + h) * sf];
  }
  function toGeo(X, Y, Z, el) {
    const e2 = el.f * (2 - el.f), p = Math.hypot(X, Y), lon = Math.atan2(Y, X);
    let lat = Math.atan2(Z, p * (1 - e2)), h = 0;
    for (let i = 0; i < 12; i++) {
      const s = Math.sin(lat), N = el.a / Math.sqrt(1 - e2 * s * s);
      const next = Math.atan2(Z + e2 * N * s, p);
      const d = Math.abs(next - lat); lat = next;
      if (d < 1e-15) break;
    }
    const s = Math.sin(lat), N = el.a / Math.sqrt(1 - e2 * s * s);
    h = Math.abs(Math.cos(lat)) > 1e-10 ? p / Math.cos(lat) - N : Math.abs(Z) - N * (1 - e2);
    return [lon / RAD, lat / RAD, h];
  }
  // Coordinate Frame rotation (EPSG 9607), small-angle matrix
  function helmert(v, p) {
    const [tx, ty, tz] = p, rx = p[3] * AS, ry = p[4] * AS, rz = p[5] * AS, m = 1 + p[6] * 1e-6;
    return [
      tx + m * (v[0] + rz * v[1] - ry * v[2]),
      ty + m * (-rz * v[0] + v[1] + rx * v[2]),
      tz + m * (ry * v[0] - rx * v[1] + v[2])
    ];
  }
  // Exact algebraic inverse of the matrix above (Cramer), so round trips close to numerical noise
  function helmertInv(w, p) {
    const m = 1 + p[6] * 1e-6, a = p[5] * AS, b = p[4] * AS, c = p[3] * AS;
    const x = (w[0] - p[0]) / m, y = (w[1] - p[1]) / m, z = (w[2] - p[2]) / m, D = 1 + a * a + b * b + c * c;
    return [
      (x * (1 + c * c) + y * (b * c - a) + z * (a * c + b)) / D,
      (x * (a + b * c) + y * (1 + b * b) + z * (a * b - c)) / D,
      (x * (a * c - b) + y * (c + a * b) + z * (1 + a * a)) / D
    ];
  }
  function shift(lon, lat, op, toGrid) {
    const src = toGrid ? WGS : GRS, dst = toGrid ? GRS : WGS;
    const fwd = (op.dir === 'fromWgs') === toGrid;
    const v = toXYZ(lon, lat, 0, src);
    const w = fwd ? helmert(v, op.p) : helmertInv(v, op.p);
    return toGeo(w[0], w[1], w[2], dst);
  }
  function gridOp(crs, frame) { return crs === 'EPSG:2039' ? OPS[9676] : (frame === 'igd' ? OPS[6993] : OPS[9189]); }

  function isGrid(crs) { return crs === 'EPSG:2039' || crs === 'EPSG:6991'; }

  // Extra CRSs, used for import and layers. All WGS84-based projections: no datum change involved.
  const EXTRA = { 'EPSG:3857': 'Web Mercator', 'EPSG:32636': 'UTM 36N', 'EPSG:32637': 'UTM 37N' };
  function defFor(code) {
    const n = +String(code).replace(/^EPSG:/i, '');
    if (n > 32600 && n <= 32660) return `+proj=utm +zone=${n - 32600} +datum=WGS84 +units=m +no_defs`;
    if (n > 32700 && n <= 32760) return `+proj=utm +zone=${n - 32700} +south +datum=WGS84 +units=m +no_defs`;
    if (n === 3857 || n === 900913 || n === 102100) return 'EPSG:3857';
    if (n === 4326) return 'EPSG:4326';
    return null;
  }
  function supported(code) { return isGrid(code) || !!defFor(code); }

  // x = easting/longitude, y = northing/latitude in every call
  function fromWgs(lon, lat, crs, frame) {
    if (crs === 'EPSG:4326') return [lon, lat];
    if (isGrid(crs)) { const g = shift(lon, lat, gridOp(crs, frame), true); return tm.forward([g[0], g[1]]); }
    const d = defFor(crs); if (!d) throw new Error('Unsupported CRS ' + crs);
    return proj4('EPSG:4326', d, [lon, lat]);
  }
  function toWgs(x, y, crs, frame) {
    if (crs === 'EPSG:4326') return [x, y];
    if (isGrid(crs)) { const g = tm.inverse([x, y]); const r = shift(g[0], g[1], gridOp(crs, frame), false); return [r[0], r[1]]; }
    const d = defFor(crs); if (!d) throw new Error('Unsupported CRS ' + crs);
    return proj4(d, 'EPSG:4326', [x, y]);
  }
  function inArea(lon, lat) { return lon >= AREA.w && lon <= AREA.e && lat >= AREA.s && lat <= AREA.n; }
  // Grid values are only produced where the series is numerically meaningful
  function gridUsable(lon, lat) { return Math.abs(lon - 35.2045) < 30 && Math.abs(lat) < 85; }

  // Formatting. Rounding happens here only.
  function dms(v, d, pos, neg, minutesOnly) {
    const f = 10 ** d, unit = (minutesOnly ? 60 : 3600) * f;
    const hemi = v < 0 && Math.round(-v * unit) > 0 ? neg : pos; v = Math.abs(v);
    if (minutesOnly) {
      let t = Math.round(v * 60 * f); const deg = Math.floor(t / (60 * f)); t -= deg * 60 * f;
      return `${deg}° ${(t / f).toFixed(d)}′ ${hemi}`;
    }
    let t = Math.round(v * 3600 * f); const deg = Math.floor(t / (3600 * f)); t -= deg * 3600 * f;
    const mi = Math.floor(t / (60 * f)); t -= mi * 60 * f;
    return `${deg}° ${mi}′ ${(t / f).toFixed(d)}″ ${hemi}`;
  }
  function format(lon, lat, kind, dec, frame) {
    if (kind === 'DD') return `${lat.toFixed(dec.deg)}, ${lon.toFixed(dec.deg)}`;
    if (kind === 'DMS') return `${dms(lat, dec.sec, 'N', 'S')}, ${dms(lon, dec.sec, 'E', 'W')}`;
    if (kind === 'DDM') return `${dms(lat, dec.min, 'N', 'S', true)}, ${dms(lon, dec.min, 'E', 'W', true)}`;
    if (isGrid(kind) && !gridUsable(lon, lat)) return '';
    const p = fromWgs(lon, lat, kind, frame);
    if (kind === 'EPSG:4326') return `${lat.toFixed(dec.deg)}, ${lon.toFixed(dec.deg)}`;
    return `${p[0].toFixed(dec.m)}, ${p[1].toFixed(dec.m)}`;
  }

  // Geodesics: GeographicLib (Karney) on WGS84
  const G = () => (root.geodesic || root.GeographicLib).Geodesic.WGS84;
  const norm = a => (a % 360 + 360) % 360;
  const inverse = (a, b) => { const r = G().Inverse(a[1], a[0], b[1], b[0]); return { s: r.s12, az: norm(r.azi1), back: norm(r.azi2 + 180) }; };
  const direct = (a, az, s) => { const r = G().Direct(a[1], a[0], az, s); return [r.lon2, r.lat2]; };
  const circle = (c, r, n = 96) => { const o = []; for (let i = 0; i < n; i++) o.push(direct(c, 360 - i * 360 / n, r)); o.push(o[0]); return o; };
  const pathLen = c => { let s = 0; for (let i = 1; i < c.length; i++) s += inverse(c[i - 1], c[i]).s; return s; };
  const area = ring => { const p = G().Polygon(false); ring.forEach(c => p.AddPoint(c[1], c[0])); const r = p.Compute(false, true); return { area: Math.abs(r.area), perimeter: r.perimeter }; };

  root.Geodesy = { OPS, AREA, EXTRA, WGS, isGrid, supported, defFor, fromWgs, toWgs, gridOp, inArea, gridUsable, format, inverse, direct, circle, pathLen, area };
})(typeof window !== 'undefined' ? window : globalThis);
