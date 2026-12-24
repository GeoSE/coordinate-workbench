/* Shared helpers: language, escaping, files, zip, storage, network state, data loading. */
const CW = window.CW = {
  lang: 'he', L: (he, en) => (CW.lang === 'he' ? he : en),
  esc: v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  $: s => document.querySelector(s), $$: s => [...document.querySelectorAll(s)],
  uid: () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
  sleep: ms => new Promise(r => setTimeout(r, ms)),
  hosted: !document.documentElement.dataset.standalone, localCopy: document.documentElement.dataset.standalone === 'file',
  site: 'https://geose.github.io/coordinate-workbench/', build: '2026-12-24.11', // shown in the opening message and the Save tab; raise it with every release
  net: null, bus: new EventTarget(),
  emit: (n, d) => CW.bus.dispatchEvent(new CustomEvent(n, { detail: d })),
  on: (n, f) => CW.bus.addEventListener(n, e => f(e.detail))
};
{
  const { L, $, esc } = CW;

  CW.ERR = {
    empty: () => L('השדה ריק.', 'The field is empty.'),
    format: () => L('לא זוהו קואורדינטות. בדוק את הדוגמה האפורה.', 'No coordinates recognised. Check the grey example.'),
    few: () => L('נדרשים שני ערכים.', 'Two values are required.'),
    many: () => L('זוהו יותר מדי מספרים.', 'Too many numbers found.'),
    minsec: () => L('דקות ושניות חייבות להיות בין 0 ל-60.', 'Minutes and seconds must be between 0 and 60.'),
    range: () => L('ערך מחוץ לטווח: רוחב ‎±90, אורך ‎±180.', 'Out of range: latitude ±90, longitude ±180.'),
    sameaxis: () => L('שני הערכים מסומנים באותו ציר.', 'Both values are marked with the same axis.'),
    signhemi: () => L('סימן מינוס יחד עם S או W הוא דו-משמעי.', 'A minus sign together with S or W is ambiguous.'),
    ics: () => L('נראה כרשת ישראל הישנה (ICS, ‏EPSG:28193), שאינה נתמכת. לא בוצעה המרה.', 'This looks like the old Israeli grid (ICS, EPSG:28193), which is not supported. Nothing was converted.'),
    unknown: () => L('מערכת הייחוס לא זוהתה. הזן את הערך בשורה המתאימה.', 'Reference system not recognised. Use the matching row.'),
    crs: () => L('מערכת הייחוס שצוינה אינה נתמכת.', 'The stated reference system is not supported.'),
    needgrid: () => L('בשורה זו נדרשים Easting, Northing במטרים.', 'This row needs Easting, Northing in metres.'),
    needgeo: () => L('בשורה זו נדרשים Latitude, Longitude במעלות.', 'This row needs Latitude, Longitude in degrees.'),
    swapfield: () => L('נראה שהסדר הפוך (X/Y). לא שיניתי דבר.', 'The order looks reversed (X/Y). Nothing was changed.'),
    uselink: () => L('קישורים מדביקים בשדה הזיהוי האוטומטי למעלה.', 'Paste links in the auto-detect field above.'),
    url: () => L('הקישור אינו תקין.', 'The link is not valid.'),
    short: () => L('קישור מקוצר: הדפדפן חוסם את פענוחו. פתח אותו, והדבק את הכתובת המלאה או את הקואורדינטות.', 'Short link: browsers block resolving it. Open it, then paste the full address or the coordinates.'),
    nolink: () => L('אין בקישור קואורדינטות. הדבק את הקואורדינטות עצמן.', 'The link carries no coordinates. Paste the coordinates themselves.'),
    itmamb: () => L('כתוב ITM בלי קוד: ציין 2039 או 6991.', 'ITM without a code: state 2039 or 6991.')
  };

  let toastT;
  CW.toast = (msg, bad) => { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, bad ? 6500 : 3200); };
  CW.busy = (msg, frac) => { const b = $('#busy'); if (!msg) { b.hidden = true; return; } b.hidden = false; $('#busyMsg').textContent = msg; $('#busyBar').style.width = (frac == null ? 100 : Math.round(frac * 100)) + '%'; b.classList.toggle('indet', frac == null); };

  CW.copy = async txt => {
    try { await navigator.clipboard.writeText(txt); CW.toast(L('הועתק', 'Copied')); }
    catch (e) {
      const a = document.createElement('textarea'); a.value = txt; document.body.append(a); a.select();
      const ok = document.execCommand && document.execCommand('copy'); a.remove();
      CW.toast(ok ? L('הועתק', 'Copied') : L('הדפדפן חסם העתקה. סמן והעתק ידנית.', 'The browser blocked copying. Select and copy manually.'), !ok);
    }
  };

  // In-page dialog. fields:[{id,label,type,value,options}] -> values or null
  CW.ask = (title, body, buttons) => new Promise(res => {
    const d = $('#dlg'); d.innerHTML = `<h2>${esc(title)}</h2><div class="dbody">${body}</div><div class="row end">${buttons.map((b, i) => `<button type="button" data-i="${i}" class="${b.main ? 'main' : ''}">${esc(b.t)}</button>`).join('')}</div>`;
    const done = v => { d.close(); d.onclick = d.oncancel = null; res(v); };
    d.onclick = e => { const b = e.target.closest('button[data-i]'); if (b) { const o = buttons[+b.dataset.i]; const vals = {}; d.querySelectorAll('[name]').forEach(x => { vals[x.name] = x.type === 'checkbox' ? x.checked : x.type === 'radio' ? (x.checked ? x.value : vals[x.name]) : x.value; }); done(o.v === undefined ? vals : o.v); } };
    d.oncancel = e => { e.preventDefault(); done(null); };
    d.showModal();
  });

  // ---- zip (store only) and unzip ----
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0; };
  CW.zip = async files => {
    const enc = new TextEncoder(), parts = [], cd = []; let off = 0;
    for (const f of files) {
      const n = enc.encode(f.name), d = typeof f.data === 'string' ? enc.encode(f.data) : new Uint8Array(f.data instanceof Blob ? await f.data.arrayBuffer() : f.data), c = crc(d);
      const h = new DataView(new ArrayBuffer(30)); [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [12, 0x21, 2], [14, c, 4], [18, d.length, 4], [22, d.length, 4], [26, n.length, 2]].forEach(([o, v, s]) => s === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
      const e = new DataView(new ArrayBuffer(46)); [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [14, 0x21, 2], [16, c, 4], [20, d.length, 4], [24, d.length, 4], [28, n.length, 2], [42, off, 4]].forEach(([o, v, s]) => s === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
      parts.push(h.buffer, n, d); cd.push(e.buffer, n); off += 30 + n.length + d.length;
    }
    const cl = cd.reduce((s, x) => s + x.byteLength, 0), z = new DataView(new ArrayBuffer(22));
    z.setUint32(0, 0x06054b50, true); z.setUint16(8, files.length, true); z.setUint16(10, files.length, true); z.setUint32(12, cl, true); z.setUint32(16, off, true);
    return new Blob([...parts, ...cd, z.buffer], { type: 'application/zip' });
  };
  CW.unzip = async buf => {
    const v = new DataView(buf), out = {}; let i = buf.byteLength - 22;
    while (i >= 0 && v.getUint32(i, true) !== 0x06054b50) i--;
    if (i < 0) throw new Error('ZIP');
    let p = v.getUint32(i + 16, true); const n = v.getUint16(i + 10, true);
    for (let k = 0; k < n; k++) {
      const m = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), kl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true), flag = v.getUint16(p + 8, true);
      const nb = new Uint8Array(buf, p + 46, nl), name = new TextDecoder(flag & 0x800 ? 'utf-8' : 'windows-1255').decode(nb);
      const s = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), raw = buf.slice(s, s + cs);
      if (!name.endsWith('/')) out[name] = m === 0 ? raw : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      p += 46 + nl + xl + kl;
    }
    return out;
  };

  // ---- saving files: platform capability when hosted, plain download when standalone ----
  const OK_EXT = /\.(png|jpe?g|webp|txt|json|md|csv|html|svg|pdf|xlsx|zip|tiff?)$/i;
  CW.save = async (filename, data) => {
    filename = filename.replace(/[\\/:*?"<>|#&]/g, '_');
    if (CW.hosted) {
      const d = window.claude && await window.claude.use('downloads');
      if (!d) { CW.toast(L('הורדת קבצים אינה זמינה בתצוגה הזו.', 'Downloads are not available in this view.'), true); return false; }
      if (!OK_EXT.test(filename)) { data = await CW.zip([{ name: filename, data }]); filename += '.zip'; }
      try { await d.save({ filename, data }); CW.toast(L('הקובץ נשמר', 'File saved') + ': ' + filename); return true; }
      catch (e) { CW.toast((e.code === 'declined' ? L('השמירה בוטלה', 'Save cancelled') : L('השמירה נכשלה', 'Save failed') + ': ' + (e.code || e.message)), true); return false; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = filename; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000); CW.toast(L('הקובץ נשלח להורדה', 'Download started') + ': ' + filename); return true;
  };

  // ---- IndexedDB key/value ----
  let dbp; const db = () => dbp || (dbp = new Promise((r, j) => { try { const q = indexedDB.open('coordinate-workbench', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); } catch (e) { j(e); } }));
  const tx = async (mode, f) => { const d = await db(); return new Promise((r, j) => { const t = d.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = () => r(q && q.result); t.onerror = () => j(t.error); }); };
  CW.kv = { get: k => Promise.race([tx('readonly', s => s.get(k)).catch(() => undefined), CW.sleep(4000)]), set: (k, v) => tx('readwrite', s => s.put(v, k)), del: k => tx('readwrite', s => s.delete(k)), keys: () => tx('readonly', s => s.getAllKeys()).catch(() => []) };

  // ---- bundled data and libraries ----
  const mem = {};
  CW.data = n => mem[n] || (mem[n] = (async () => {
    const el = document.getElementById('data-' + n);
    if (el) { const j = JSON.parse(el.textContent); el.remove(); return j; }
    const r = await fetch('data/' + n + '.json'); if (!r.ok) throw new Error(n + ' ' + r.status); return r.json();
  })().catch(e => { delete mem[n]; throw e; }));
  const LIB = { XLSX: 'vendor/xlsx.full.min.js', shp: 'vendor/shp.min.js', GeoTIFF: 'vendor/geotiff.js', jspdf: 'vendor/jspdf.umd.min.js' };
  const libs = {};
  CW.lib = g => window[g] ? Promise.resolve(window[g]) : libs[g] || (libs[g] = new Promise((r, j) => {
    const el = document.getElementById('lib-' + g), s = document.createElement('script');
    if (el) { s.textContent = el.textContent; document.head.append(s); window[g] ? r(window[g]) : j(new Error(g)); return; }
    s.src = LIB[g]; s.onload = () => r(window[g]); s.onerror = () => { delete libs[g]; j(new Error(L('טעינת ספרייה נכשלה: ', 'Library failed to load: ') + g)); }; document.head.append(s);
  }));

  // ---- network ----
  const cache = new Map();
  CW.probe = async () => {
    try { const r = await fetch('https://earth-search.aws.element84.com/v1', { signal: AbortSignal.timeout(9000) }); CW.net = r.ok; } catch (e) { CW.net = false; }
    CW.emit('net'); return CW.net;
  };
  CW.json = async (url, opt = {}, ttl = 9e5) => {
    const k = url + (opt.body || ''), c = cache.get(k); if (c && Date.now() - c.t < ttl) return c.v;
    const r = await fetch(url, { signal: AbortSignal.timeout(opt.timeout || 30000), ...opt }); if (!r.ok) throw new Error('HTTP ' + r.status);
    const v = await r.json(); cache.set(k, { t: Date.now(), v }); return v;
  };
  CW.pool = async (items, n, f, prog) => { let i = 0, done = 0; const out = []; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await f(items[k], k); } catch (e) { out[k] = { error: e }; } prog && prog(++done / items.length); } })); return out; };
}
