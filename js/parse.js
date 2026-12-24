/* Smart input: free-text coordinates and map links. Pure functions, no network.
 * parse(text) -> {candidates:[{crs,x,y,lon,lat,fmt,swapped}], warnings:[key], kind, needChoice, error} */
(function (root) {
  const GD = root.Geodesy;
  const HEB = [[/צפון|צפ'/g, 'N'], [/דרום|דר'/g, 'S'], [/מזרח|מז'/g, 'E'], [/מערב|מע'/g, 'W']];

  function clean(s) {
    s = String(s).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[\u2212\u2013\u2014]/g, '-').replace(/\u00a0/g, ' ');
    HEB.forEach(([r, v]) => { s = s.replace(r, v); });
    return s.replace(/[º˚]/g, '°').replace(/''/g, '″').replace(/[′’‘´`']/g, "'").replace(/[″“”"]/g, '"').trim();
  }
  // Accept 220,000.00 as thousands and 32,125 as decimal comma only where it is unambiguous
  function numbers(s) {
    const thousands = /(?<![\d.])[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\d])/g;
    const big = s.match(thousands);
    if (big && big.length === 2 && big.every(b => b.replace(/,/g, '').replace(/\..*/, '').length >= 5)) return big.map(b => +b.replace(/,/g, ''));
    const parts = s.split(/[;\s|/]+/).filter(Boolean);
    if (parts.length === 2 && parts.every(p => /^[-+]?\d{1,7},\d+$/.test(p))) return parts.map(p => +p.replace(',', '.'));
    return (s.match(/[-+]?\d+(?:\.\d+)?/g) || []).map(Number);
  }

  // One angular token -> {v, axis, err}
  function angle(tok) {
    const h = (tok.match(/[NSEW]/i) || [''])[0].toUpperCase();
    const n = (tok.match(/\d+(?:\.\d+)?/g) || []).map(Number), neg = /^\s*[NSEW]?\s*-/i.test(tok);
    if (!n.length || n.length > 3) return null;
    if (n.slice(1).some(x => x >= 60)) return { err: 'minsec' };
    if (n.slice(0, -1).some(x => x % 1)) return { err: 'minsec' };
    let v = n[0] + (n[1] || 0) / 60 + (n[2] || 0) / 3600;
    if (neg && /[NSEW]/.test(h) && (h === 'S' || h === 'W')) return { err: 'signhemi' };
    if (neg || h === 'S' || h === 'W') v = -v;
    return { v, axis: /[NS]/.test(h) ? 'lat' : /[EW]/.test(h) ? 'lon' : '', n: n.length };
  }
  function angular(s) {
    const S = s.toUpperCase().replace(/\bLAT(ITUDE)?\b\s*[:=]?|\bLON(G|GITUDE)?\b\s*[:=]?/g, ' ');
    if (!/[°'"]|[NSEW]/.test(S)) return null;
    let t = null;
    const H = S.match(/[NSEW]/g) || [];
    if (H.length === 2) {
      const lead = /^\s*[NSEW]/.test(S);
      const i = lead ? S.indexOf(H[1], S.indexOf(H[0]) + 1) : S.indexOf(H[0]) + 1;
      t = [S.slice(0, i), S.slice(i)];
    } else if (!H.length) {
      const parts = S.split(/[,;]/).filter(x => /\d/.test(x));
      if (parts.length === 2) t = parts;
      else { const i = S.indexOf('°', S.indexOf('°') + 1); if (i > 0) { const j = S.slice(0, i).search(/[-+]?\d+(\.\d+)?\s*$/); t = [S.slice(0, j), S.slice(j)]; } }
    }
    if (!t) return { err: 'format' };
    const a = angle(t[0]), b = angle(t[1]);
    if (!a || !b) return { err: 'format' };
    if (a.err || b.err) return { err: a.err || b.err };
    if (a.axis && a.axis === b.axis) return { err: 'sameaxis' };
    let lat = a, lon = b;
    if (a.axis === 'lon' || b.axis === 'lat') { lat = b; lon = a; }
    return { lat: lat.v, lon: lon.v, fmt: Math.max(a.n, b.n) === 3 ? 'DMS' : Math.max(a.n, b.n) === 2 ? 'DDM' : 'DD' };
  }
  const okLat = v => Math.abs(v) <= 90, okLon = v => Math.abs(v) <= 180;
  const E_OK = v => v > 100000 && v < 300000, N_OK = v => v > 350000 && v < 850000;

  function geo(lon, lat, fmt, swapped) { return { crs: 'EPSG:4326', x: lon, y: lat, lon, lat, fmt, swapped: !!swapped }; }
  function planar(x, y, crs, swapped) { const p = GD.toWgs(x, y, crs); return { crs, x, y, lon: p[0], lat: p[1], fmt: crs, swapped: !!swapped }; }

  function parse(text) {
    const out = { candidates: [], warnings: [], kind: 'text', needChoice: false, error: null };
    const s = clean(text);
    if (!s) { out.error = 'empty'; return out; }
    if (/https?:\/\/|^(www\.)?(waze|google|maps|goo)\.|^geo:|^waze:/i.test(s)) return link(s);
    const tag = /EPSG\s*:?\s*(\d{4,5})/i.exec(s);
    const body = tag ? s.replace(tag[0], ' ') : s;
    const ang = angular(body.replace(/\bITM\b|\bWGS\s*84\b|\bUTM\b/gi, ' '));
    if (ang) {
      if (ang.err) { out.error = ang.err; return out; }
      if (!okLat(ang.lat) || !okLon(ang.lon)) { out.error = 'range'; return out; }
      out.candidates.push(geo(ang.lon, ang.lat, ang.fmt)); return out;
    }
    const n = numbers(body.replace(/\bWGS\s*84\b/gi, ' '));
    if (n.length === 4 || n.length === 6) { // 32 7.5 35 15  |  32 7 30 35 15 0
      const k = n.length / 2, A = n.slice(0, k), B = n.slice(k);
      const bad = [A, B].some(q => q.slice(1).some(v => v < 0 || v >= 60));
      if (bad) { out.error = 'minsec'; return out; }
      const f = q => (q[0] < 0 || Object.is(q[0], -0) ? -1 : 1) * (Math.abs(q[0]) + (q[1] || 0) / 60 + (q[2] || 0) / 3600);
      if (!okLat(f(A)) || !okLon(f(B))) { out.error = 'range'; return out; }
      out.candidates.push(geo(f(B), f(A), k === 3 ? 'DMS' : 'DDM')); return out;
    }
    if (n.length !== 2) { out.error = n.length < 2 ? 'few' : 'many'; return out; }
    const [a, b] = n;
    if (tag) {
      const crs = 'EPSG:' + tag[1];
      if (!GD.supported(crs)) { out.error = 'crs'; return out; }
      out.candidates.push(crs === 'EPSG:4326' ? geo(b, a, 'DD') : planar(a, b, crs));
      if (crs === 'EPSG:4326' && !(okLat(a) && okLon(b))) { out.candidates = []; out.error = 'range'; }
      return out;
    }
    if (Math.abs(a) <= 180 && Math.abs(b) <= 180) {
      if (okLat(a)) out.candidates.push(geo(b, a, 'DD'));
      const swapIL = !GD.inArea(b, a) && GD.inArea(a, b);
      if (!okLat(a) && okLat(b) || swapIL) { out.candidates.push(geo(a, b, 'DD', true)); out.warnings.push('swap'); out.needChoice = true; }
      if (!out.candidates.length) out.error = 'range';
      return out;
    }
    if (E_OK(a) && N_OK(b)) { out.candidates.push(planar(a, b, 'EPSG:2039'), planar(a, b, 'EPSG:6991')); out.needChoice = true; out.warnings.push('grid'); return out; }
    if (N_OK(a) && E_OK(b)) { out.candidates.push(planar(b, a, 'EPSG:2039', true), planar(b, a, 'EPSG:6991', true)); out.needChoice = true; out.warnings.push('swap', 'grid'); return out; }
    if (a > 100000 && a < 900000 && b > 3000000 && b < 3900000) { out.candidates.push(planar(a, b, 'EPSG:32636'), planar(a, b, 'EPSG:32637')); out.needChoice = true; out.warnings.push('utm'); return out; }
    if (E_OK(a) && ((b >= 0 && b < 300000) || (b > 860000 && b < 1100000))) { out.error = 'ics'; return out; }
    out.error = 'unknown'; return out;
  }

  const B32 = '0123456789bcdefghjkmnpqrstuvwxyz';
  function geohash(h) {
    let la = [-90, 90], lo = [-180, 180], even = true;
    for (const ch of h.toLowerCase()) {
      const v = B32.indexOf(ch); if (v < 0) return null;
      for (let i = 4; i >= 0; i--) { const r = even ? lo : la, m = (r[0] + r[1]) / 2; if (v >> i & 1) r[0] = m; else r[1] = m; even = !even; }
    }
    return { lat: (la[0] + la[1]) / 2, lon: (lo[0] + lo[1]) / 2 };
  }
  const P = '(-?\\d{1,3}(?:\\.\\d+)?)', SEP = '\\s*(?:,|%2C)\\s*(?:\\+|%20)?';
  const pair = new RegExp('^\\s*' + P + SEP + P + '\\s*$', 'i');

  // role: target (destination or pinned place) | center (map view only)
  function link(s) {
    const out = { candidates: [], warnings: [], kind: 'link', needChoice: false, error: null, role: null, service: '' };
    const m0 = s.match(/(https?:\/\/|waze:\/\/|geo:)\S+/i); let raw = m0 ? m0[0] : 'https://' + s;
    let u; try { u = new URL(raw.startsWith('geo:') ? 'https://geo.local/?ll=' + raw.slice(4).split(/[?;]/)[0] : raw); } catch (e) { out.error = 'url'; return out; }
    const host = u.hostname.toLowerCase(), q = u.searchParams;
    let href = u.href; try { href = decodeURIComponent(u.href.replace(/\+/g, ' ')); } catch (e) { /* keep raw */ }
    const set = (lat, lon, role) => {
      lat = +lat; lon = +lon;
      if (!okLat(lat) || !okLon(lon)) { out.error = 'range'; return true; }
      out.candidates = [geo(lon, lat, 'DD')]; out.role = role; if (role === 'center') out.warnings.push('center'); return true;
    };
    const tryQ = (keys, role) => keys.some(k => { const v = q.get(k); if (!v) return false; const m = pair.exec(v.replace(/^loc:/i, '')); return m ? set(m[1], m[2], role) : false; });
    // Consent and redirect wrappers carry the real link inside
    const inner = q.get('continue') || q.get('link') || (/^\/url/.test(u.pathname) && (q.get('q') || q.get('url')));
    if (inner && /^https?:/.test(inner)) return link(inner);

    if (/^(maps\.app\.goo\.gl|goo\.gl|g\.co|app\.goo\.gl)$/.test(host)) { out.service = 'Google Maps'; out.error = 'short'; return out; }
    if (/waze/.test(host) || u.protocol === 'waze:') {
      out.service = 'Waze';
      const to = /to=ll\.(-?[\d.]+)\s*,\s*(-?[\d.]+)/.exec(href) || /[?&](?:to)=(-?[\d.]+)\s*,\s*(-?[\d.]+)/.exec(href);
      if (to && set(to[1], to[2], 'target')) return out;
      const gh = /\/ul\/h([0-9b-hjkmnp-z]{6,12})/i.exec(u.pathname) || (q.get('h') && [0, q.get('h')]);
      if (gh) { const g = geohash(gh[1]); if (g) { set(g.lat, g.lon, 'target'); out.warnings.push('geohash'); return out; } }
      if (tryQ(['ll'], q.get('navigate') === 'yes' || /\/ul/.test(u.pathname) || u.protocol === 'waze:' ? 'target' : 'center')) return out;
      if (tryQ(['latlng'], 'target')) return out;
      const ll = /latlng=(-?[\d.]+)\s*,\s*(-?[\d.]+)/.exec(href); if (ll && set(ll[1], ll[2], 'target')) return out;
      if (q.get('lat') && q.get('lon')) { set(q.get('lat'), q.get('lon'), 'center'); return out; }
      out.error = 'nolink'; return out;
    }
    if (/google\./.test(host)) {
      out.service = 'Google Maps';
      if (tryQ(['destination', 'daddr'], 'target')) return out;
      const dir = /\/maps\/dir\/([^?]*)/.exec(href);
      if (dir) {
        const pre = dir[1].split('/data=')[0].split('/@')[0].replace(/\/+$/, '').split('/');
        const last = pre.length > 1 ? pair.exec(pre[pre.length - 1]) : null;
        if (last && set(last[1], last[2], 'target')) return out;
        const d = [...href.matchAll(/!1d(-?\d+\.\d+)!2d(-?\d+\.\d+)/g)].pop(); // directions encode lon, lat
        if (d && set(d[2], d[1], 'target')) return out;
      }
      const d3 = [...href.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)].pop();
      if (d3 && set(d3[1], d3[2], 'target')) return out;
      if (tryQ(['query', 'q', 'll', 'sll'], 'target')) return out;
      const pl = /\/(?:place|search)\/([^/@?]+)/.exec(href);
      if (pl) {
        const m = pair.exec(pl[1]); if (m && set(m[1], m[2], 'target')) return out;
        const t = angular(clean(pl[1])); if (t && !t.err && set(t.lat, t.lon, 'target')) return out;
      }
      if (tryQ(['center', 'viewpoint'], 'center')) return out;
      const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(href);
      if (at && set(at[1], at[2], 'center')) return out;
      out.error = 'nolink'; return out;
    }
    out.service = host;
    if (/govmap/.test(host)) {
      const c = /[?&]c=(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)/.exec(href);
      if (c && E_OK(+c[1]) && N_OK(+c[2])) { out.candidates = [planar(+c[1], +c[2], 'EPSG:2039'), planar(+c[1], +c[2], 'EPSG:6991')]; out.needChoice = true; out.role = 'center'; out.warnings.push('grid', 'center'); return out; }
    }
    if (q.get('mlat') && q.get('mlon') && set(q.get('mlat'), q.get('mlon'), 'target')) return out;
    const hs = /#map=[\d.]+\/(-?[\d.]+)\/(-?[\d.]+)/.exec(href); if (hs && set(hs[1], hs[2], 'center')) return out;
    if (host === 'geo.local') { if (tryQ(['ll'], 'target')) return out; }
    if (q.get('lat') && (q.get('lng') || q.get('lon')) && set(q.get('lat'), q.get('lng') || q.get('lon'), 'center')) return out;
    if (tryQ(['ll', 'q'], 'center')) return out;
    const at = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(href); if (at && set(at[1], at[2], 'center')) return out;
    out.error = 'nolink'; return out;
  }

  // Parse inside a field whose CRS is already chosen: never guess, never swap
  function parseAs(text, field) {
    if (field === 'EPSG:2039' || field === 'EPSG:6991') {
      const s = clean(text).replace(/\bITM\b|EPSG\s*:?\s*\d+/gi, ' ');
      if (/[°NSEW]/i.test(s)) return { error: 'needgrid' };
      const n = numbers(s); if (n.length !== 2) return { error: n.length < 2 ? 'few' : 'many' };
      if (Math.abs(n[0]) <= 180 && Math.abs(n[1]) <= 180) return { error: 'needgrid' };
      if (N_OK(n[0]) && E_OK(n[1])) return { error: 'swapfield', swap: [n[1], n[0]] };
      const p = GD.toWgs(n[0], n[1], field);
      if (!isFinite(p[0]) || !isFinite(p[1]) || !GD.gridUsable(p[0], p[1])) return { error: 'range' };
      return { c: planar(n[0], n[1], field) };
    }
    const r = parse(text);
    if (r.kind === 'link') return { error: 'uselink' };
    if (r.error) return { error: r.error };
    const c = r.candidates[0];
    if (c.crs !== 'EPSG:4326') return { error: 'needgeo' };
    if (c.swapped) return { error: 'swapfield', swap: [c.lat, c.lon] };
    return { c, warn: r.warnings.includes('swap') ? 'swap' : null, alt: r.candidates[1] };
  }
  root.CoordParse = { parse, parseAs, link, geohash, clean, numbers, angular };
})(typeof window !== 'undefined' ? window : globalThis);
