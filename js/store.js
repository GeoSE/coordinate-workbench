/* Application state, undo/redo, persistence. */
{
  const GD = Geodesy;
  const S = CW.S = {
    points: [], sel: new Set(), pin: null, active: null, layers: [], history: [], measures: [],
    set: { theme: '', autoNdvi: false, dec: { deg: 6, sec: 2, min: 4, m: 2 }, frame: 'wgs84', base: 'offline', graticule: 'none', cursor: 'wgs', cluster: 'auto', labels: { name: true, id: false, coord: '' }, sty: { color: '#d6127e', size: 7, sym: 'circle' }, ovl: { reserves: false }, bright: 1 }
  };
  const undo = [], redo = [];
  const snap = () => JSON.stringify({ points: S.points, pin: S.pin });
  CW.mark = () => { undo.push(snap()); if (undo.length > (S.points.length > 3000 ? 6 : 40)) undo.shift(); redo.length = 0; };
  const swap = (a, b) => { if (!a.length) return false; b.push(snap()); const o = JSON.parse(a.pop()); S.points = o.points; S.pin = o.pin; const ids = new Set(S.points.map(p => p.id)); S.sel = new Set([...S.sel].filter(i => ids.has(i))); if (!ids.has(S.active)) S.active = null; CW.changed(); return true; };
  CW.undo = () => swap(undo, redo); CW.redo = () => swap(redo, undo); CW.canUndo = () => [undo.length, redo.length];

  let sT; CW.changed = what => { CW.emit('change', what || 'all'); clearTimeout(sT); sT = setTimeout(autosave, 900); };
  CW.project = () => ({ app: 'coordinate-workbench', v: 1, saved: new Date().toISOString(), lang: CW.lang, set: S.set, points: S.points, pin: S.pin, history: S.history.slice(0, 60), view: CW.map && CW.map.viewState(), layers: S.layers.map(l => CW.layers.serialize(l)).filter(Boolean) });
  let warned; async function autosave() { try { await CW.kv.set('auto', CW.project()); } catch (e) { if (!warned) { warned = true; CW.toast(CW.L('שמירה מקומית אינה זמינה. שמור קובץ פרויקט.', 'Local saving is unavailable. Save a project file.'), true); } } }
  CW.restore = async (o, quiet) => {
    if (!o || o.app !== 'coordinate-workbench' || !Array.isArray(o.points)) throw new Error(CW.L('זה אינו קובץ פרויקט של Coordinate Workbench', 'This is not a Coordinate Workbench project file'));
    const d = S.set; S.set = { ...d, ...o.set, dec: { ...d.dec, ...(o.set || {}).dec }, labels: { ...d.labels, ...(o.set || {}).labels }, sty: { ...d.sty, ...(o.set || {}).sty }, ovl: { ...d.ovl, ...(o.set || {}).ovl } };
    S.points = o.points.map(p => ({ id: CW.uid(), pid: '', name: '', lon: null, lat: null, src: { crs: '', raw: '' }, st: 'err', msg: '', props: {}, calc: {}, sty: {}, ...p })); S.pin = o.pin || null; S.history = o.history || []; S.sel = new Set(); S.active = null;
    if (o.lang === 'he' || o.lang === 'en') CW.lang = o.lang;
    CW.layers.clear(); const lost = []; for (const l of o.layers || []) { try { if (!await CW.layers.deserialize(l)) lost.push(l.name); } catch (e) { lost.push(l.name); } }
    CW.emit('restored', o); CW.changed(); if (lost.length && !quiet) CW.toast(CW.L('שכבות לטעינה מחדש: ', 'Layers to reload: ') + lost.join(', '), true);
  };

  CW.pt = id => S.points.find(p => p.id === id);
  CW.newPoint = (lon, lat, o = {}) => { const p = { id: CW.uid(), pid: String(S.points.reduce((m, q) => Math.max(m, /^\d+$/.test(q.pid) ? +q.pid : 0), 0) + 1), name: '', lon, lat, src: { crs: 'EPSG:4326', x: lon, y: lat, raw: '' }, st: 'ok', msg: '', props: {}, calc: {}, sty: {}, ...o }; if (!p.name) p.name = CW.L('נקודה ', 'Point ') + p.pid; CW.io.check(p); return p; };
  // Current position: the active point if there is one, otherwise the working pin
  CW.cur = () => { const p = S.active && CW.pt(S.active); return p && p.lon != null ? p : S.pin; };
  CW.setCur = (lon, lat, src, o = {}) => {
    CW.mark(); const p = S.active && CW.pt(S.active);
    if (p) { p.lon = lon; p.lat = lat; p.src = { ...src, raw: src.raw || '' }; CW.io.check(p); } else S.pin = { lon, lat, src, role: o.role || null };
    if (!o.quiet) { S.history.unshift({ t: Date.now(), lon, lat, raw: src.raw || '', crs: src.crs }); S.history.length = Math.min(S.history.length, 100); }
    CW.changed(); if (o.zoom) CW.map.goTo(lon, lat);
  };
  CW.scope = () => { const v = S.points.filter(p => p.lon != null), s = v.filter(p => S.sel.has(p.id)); return s.length ? s : v; };
}
