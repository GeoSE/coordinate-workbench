/* Offline location identification from bundled open boundary layers. No coordinates leave the browser. */
(function (root) {
  const GD = root.Geodesy;
  function decode(t) {
    const tr = t.transform, arcs = t.arcs.map(a => { let x = 0, y = 0; const o = new Float64Array(a.length * 2); a.forEach((d, i) => { x += d[0]; y += d[1]; o[2 * i] = x * tr.scale[0] + tr.translate[0]; o[2 * i + 1] = y * tr.scale[1] + tr.translate[1]; }); return o; });
    const ring = r => { const o = []; r.forEach((k, j) => { const a = arcs[k < 0 ? ~k : k], n = a.length / 2; for (let i = j ? 1 : 0; i < n; i++) { const m = k < 0 ? n - 1 - i : i; o.push(a[2 * m], a[2 * m + 1]); } }); return Float64Array.from(o); };
    const obj = Object.values(t.objects)[0];
    return obj.geometries.filter(g => g.arcs).map(g => {
      const polys = (g.type === 'MultiPolygon' ? g.arcs : [g.arcs]).map(p => { const rings = p.map(ring); const b = [1e9, 1e9, -1e9, -1e9]; const r = rings[0]; for (let i = 0; i < r.length; i += 2) { if (r[i] < b[0]) b[0] = r[i]; if (r[i] > b[2]) b[2] = r[i]; if (r[i + 1] < b[1]) b[1] = r[i + 1]; if (r[i + 1] > b[3]) b[3] = r[i + 1]; } return { rings, b }; });
      return { p: g.properties, polys, size: polys.reduce((s, q) => s + (q.b[2] - q.b[0]) * (q.b[3] - q.b[1]), 0) };
    });
  }
  function inRing(r, x, y) { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; }
  function hit(f, x, y) { return f.polys.some(p => x >= p.b[0] && x <= p.b[2] && y >= p.b[1] && y <= p.b[3] && inRing(p.rings[0], x, y) && !p.rings.slice(1).some(r => inRing(r, x, y))); }
  const find = (fs, x, y) => fs.filter(f => hit(f, x, y));
  // Approximate distance (m) to the polygon edge in a local plane; good to about 1% within 100 km
  function edge(f, x, y, best = Infinity) {
    const kx = 111320 * Math.cos(y * Math.PI / 180), ky = 110950;
    for (const p of f.polys) {
      const dx0 = Math.max(p.b[0] - x, 0, x - p.b[2]) * kx, dy0 = Math.max(p.b[1] - y, 0, y - p.b[3]) * ky; if (Math.hypot(dx0, dy0) > best) continue;
      for (const r of p.rings) for (let i = 2; i < r.length; i += 2) {
        const ax = (r[i - 2] - x) * kx, ay = (r[i - 1] - y) * ky, bx = (r[i] - x) * kx, by = (r[i + 1] - y) * ky, vx = bx - ax, vy = by - ay, q = vx * vx + vy * vy;
        const t = q ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / q)) : 0, d = Math.hypot(ax + t * vx, ay + t * vy); if (d < best) best = d;
      }
    }
    return best;
  }
  let D = null, loading = null;
  function build(raw) {
    D = {}; ['countries', 'admin1', 'marine', 'lakes', 'reserves'].forEach(k => { D[k] = decode(raw[k]); });
    D.places = []; D.grid = new Map();
    raw.places.il.forEach(a => D.places.push({ n: a[0], h: a[1], lon: a[2], lat: a[3], pop: a[4], cc: 'IL', m: a[6] }));
    raw.places.world.forEach(a => D.places.push({ n: a[0], h: '', lon: a[1], lat: a[2], pop: a[3], cc: a[4] }));
    D.places.forEach(p => { const k = Math.floor(p.lon) + ',' + Math.floor(p.lat); (D.grid.get(k) || D.grid.set(k, []).get(k)).push(p); });
    return D;
  }
  const load = getter => D ? Promise.resolve(D) : loading || (loading = Promise.all(['countries', 'admin1', 'marine', 'lakes', 'reserves', 'places'].map(async k => [k, await getter(k)])).then(a => build(Object.fromEntries(a))).catch(e => { loading = null; throw e; }));
  function nearestPlace(x, y) {
    let best = null, bd = Infinity; const kx = Math.cos(y * Math.PI / 180);
    for (let r = 1; r <= 12; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (r > 1 && Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const cx = ((Math.floor(x) + i + 180) % 360 + 360) % 360 - 180;
        for (const p of D.grid.get(cx + ',' + (Math.floor(y) + j)) || []) { let dx = Math.abs(p.lon - x); if (dx > 180) dx = 360 - dx; const d = Math.hypot(dx * kx, p.lat - y); if (d < bd) { bd = d; best = p; } }
      }
      if (best && bd < r * Math.max(kx, .05)) break;
    }
    return best && { ...best, dist: GD.inverse([x, y], [best.lon, best.lat]).s };
  }
  // full=false skips the slower border-distance and nearest-country work (used for bulk runs)
  function lookup(x, y, full = true) {
    if (!D) return null;
    const c = find(D.countries, x, y), a = find(D.admin1, x, y), l = find(D.lakes, x, y).sort((p, q) => p.size - q.size), s = find(D.marine, x, y).sort((p, q) => p.size - q.size), res = find(D.reserves, x, y);
    const o = { country: c[0] ? c[0].p : null, multi: c.length > 1, admin1: null, lake: l[0] ? l[0].p : null, sea: null, ocean: null, place: nearestPlace(x, y), reserves: res.map(r => r.p), borderDist: null, near: null, uncertain: [] };
    if (o.country) { const m = a.find(z => z.p.a === c[0].p.a); o.admin1 = m ? m.p : null; o.continent = c[0].p.c; }
    else { o.sea = s[0] ? s[0].p : null; const oc = s.find(z => /ocean/i.test(z.p.k)); o.ocean = oc && oc !== s[0] ? oc.p : null; }
    if (full) {
      if (c[0]) o.borderDist = edge(c[0], x, y);
      else { let b = Infinity, f = null; for (const q of D.countries) { const d = edge(q, x, y, b); if (d < b) { b = d; f = q; } } if (f) o.near = { ...f.p, dist: b }; o.borderDist = b; }
      if (o.borderDist < 2000) o.uncertain.push('border');
    }
    if (o.multi) o.uncertain.push('multi');
    if (o.country && o.country.t) o.uncertain.push('status');
    if (!o.country && !o.sea) o.uncertain.push('none');
    return o;
  }
  root.Geocode = { load, lookup, build, decode, find, ready: () => !!D, data: () => D };
})(typeof window !== 'undefined' ? window : globalThis);
