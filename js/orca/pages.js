// Home and Project tabs, made like OrcaSlicer:
//  - Home = resources/web/homepage (left menu "Recent", big "New Project" / "Open Project" items,
//    "Recently opened" cards 184 x 184 px with "Clear all"; on hover the card shows its buttons).
//  - Project = resources/web/model (ProjectPanel): "Model Information", "Accessories" (BOM, Assembly
//    Guide, Other), "Profile Information" and "Edit Project Info". Orca keeps this in the 3mf file;
//    here it stays in the browser (localStorage).
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const RECENT_KEY = 'voronsim.recent';
const PROJ_KEY = 'voronsim.project';
const FILES_KEY = 'voronsim.project.files';
const MAX_FILE = 2 * 1024 * 1024;

function load(key, def) { try { return JSON.parse(localStorage.getItem(key) || '') ?? def; } catch { return def; } }
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } }
const fmtDate = (t) => { const d = new Date(t); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${(n / 1024).toFixed(0)} KB` : `${n} B`);

// A top view picture of a G-code file: extrusion moves only, colored by height (like a slicer thumbnail).
export function gcodeThumb(text, size = 184) {
  const c = document.createElement('canvas');
  c.width = c.height = size * 2;
  const g = c.getContext('2d');
  g.fillStyle = '#2d2d31'; g.fillRect(0, 0, c.width, c.height);
  const segs = [];
  let x = 0, y = 0, z = 0, abs = true, eAbs = false, lastE = 0, type = '';
  let mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity, mz = 0;
  const lines = text.length > 6e6 ? text.slice(0, 6e6).split('\n') : text.split('\n');
  for (const l of lines) {
    if (l[0] === ';') { if (l.startsWith(';TYPE:')) type = l.slice(6).trim().toLowerCase(); continue; }
    const c0 = l.slice(0, 3).toUpperCase();
    if (c0 === 'G90') abs = true; else if (c0 === 'G91') abs = false;
    else if (l.startsWith('M82')) eAbs = true; else if (l.startsWith('M83')) eAbs = false;
    if (c0 !== 'G1 ' && c0 !== 'G0 ') continue;
    const m = (k) => { const r = new RegExp(k + '(-?[\\d.]+)', 'i').exec(l.split(';')[0]); return r ? +r[1] : null; };
    const nx = m('X'), ny = m('Y'), nz = m('Z'), e = m('E');
    const px = x, py = y;
    if (nx !== null) x = abs ? nx : x + nx;
    if (ny !== null) y = abs ? ny : y + ny;
    if (nz !== null) z = abs ? nz : z + nz;
    let de = 0;
    if (e !== null) { de = eAbs ? e - lastE : e; if (eAbs) lastE = e; }
    if (de > 0 && (nx !== null || ny !== null) && type !== 'custom') {
      segs.push(px, py, x, y, z);
      mnx = Math.min(mnx, px, x); mxx = Math.max(mxx, px, x); mny = Math.min(mny, py, y); mxy = Math.max(mxy, py, y); mz = Math.max(mz, z);
    }
  }
  if (!segs.length) return c;
  const w = mxx - mnx || 1, h = mxy - mny || 1, sc = (c.width * 0.86) / Math.max(w, h);
  const ox = (c.width - w * sc) / 2, oy = (c.height - h * sc) / 2;
  g.lineWidth = Math.max(1, 0.5 * sc);
  g.lineCap = 'round';
  // draw from bottom to top, top layers lighter (cheap light and shade)
  const step = segs.length > 2e6 ? Math.ceil(segs.length / 2e6) * 5 : 5;
  for (let i = 0; i < segs.length; i += step) {
    const f = mz ? segs[i + 4] / mz : 1;
    g.strokeStyle = `hsl(25, 90%, ${28 + 40 * f}%)`;
    g.beginPath();
    g.moveTo(ox + (segs[i] - mnx) * sc, c.height - (oy + (segs[i + 1] - mny) * sc));
    g.lineTo(ox + (segs[i + 2] - mnx) * sc, c.height - (oy + (segs[i + 3] - mny) * sc));
    g.stroke();
  }
  return c;
}
const thumbCache = new Map();
function thumbFor(f) {
  const key = f.name + ':' + f.size;
  if (!thumbCache.has(key)) thumbCache.set(key, gcodeThumb(f.text).toDataURL('image/png'));
  return thumbCache.get(key);
}

export function initHomeProject({ getFiles, preview, getPrep, printFile, removeFile, showPage, addFile }) {
  // ---------------------------------------------------------------- Home
  let recent = load(RECENT_KEY, []);
  if (!Array.isArray(recent)) recent = [];
  const remember = (item) => {
    recent = recent.filter((r) => !(r.kind === item.kind && r.name === item.name));
    recent.unshift({ ...item, date: Date.now() });
    recent = recent.slice(0, 24);
    save(RECENT_KEY, recent);
  };
  const board = (name) => {
    for (const b of document.querySelectorAll('#page-home .oh-btn[data-board]')) b.classList.toggle('sel', b.dataset.board === name);
    for (const b of document.querySelectorAll('#page-home .oh-board')) b.hidden = b.dataset.board !== name;
  };
  for (const b of document.querySelectorAll('#page-home .oh-btn[data-board]')) b.addEventListener('click', () => board(b.dataset.board));

  function card({ name, date, img, acts }) {
    const d = el('div', 'oh-file');
    d.title = name;
    const th = el('div', 'oh-thumb');
    const im = el('img'); im.alt = ''; im.src = img || 'img/orca/web/d.png'; th.append(im);
    const a = el('div', 'oh-acts');
    for (const [txt, cls, fn] of acts) { const b = el('button', cls || '', txt); b.type = 'button'; b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); a.append(b); }
    d.append(th, el('div', 'oh-fname', name), el('div', 'oh-fdate', date ? fmtDate(date) : ''), a);
    d.addEventListener('click', () => acts[0][2]());
    return d;
  }
  const openG = (f) => { remember({ kind: 'gcode', name: f.name }); showPage('preview'); preview?.load(f.name, f.text, f); };
  function openSample(stl, name) {
    remember({ kind: 'sample', name, stl });
    showPage('prepare');
    const sel = $('prep-sample');
    if (sel) { sel.value = stl; sel.dispatchEvent(new Event('change')); }
  }
  function renderRecent() {
    const box = $('home-recent');
    box.textContent = '';
    const files = getFiles();
    const byName = new Map(files.map((f) => [f.name, f]));
    const items = [];
    const plate = getPrep()?.plate?.objects || [];
    if (plate.length) items.push(card({ name: 'Current plate: ' + plate.map((o) => o.name).join(', '), date: null, img: null, acts: [['Open', 'pri', () => showPage('prepare')]] }));
    const shown = new Set();
    for (const r of recent) {
      if (r.kind === 'gcode') {
        const f = byName.get(r.name); if (!f) continue;
        shown.add(f.name);
        items.push(card({ name: f.name, date: r.date, img: thumbFor(f), acts: [['Preview', 'pri', () => openG(f)], ['Print', '', () => printFile(f)], ['✕', 'del', () => { recent = recent.filter((x) => x !== r); save(RECENT_KEY, recent); renderRecent(); }]] }));
      } else if (r.kind === 'sample') {
        items.push(card({ name: r.name, date: r.date, img: null, acts: [['Open', 'pri', () => openSample(r.stl, r.name)], ['✕', 'del', () => { recent = recent.filter((x) => x !== r); save(RECENT_KEY, recent); renderRecent(); }]] }));
      }
    }
    // sliced files not opened from Home yet are recent too (newest first)
    for (const f of files.slice(0, 12)) {
      if (shown.has(f.name)) continue;
      items.push(card({ name: f.name, date: f.added, img: thumbFor(f), acts: [['Preview', 'pri', () => openG(f)], ['Print', '', () => printFile(f)]] }));
    }
    if (!items.length) box.append(el('p', 'oh-empty', 'Nothing opened yet. Start with "New Project" or a sample model.'));
    else box.append(...items.slice(0, 24));
  }
  function renderGcode() {
    const box = $('home-files');
    box.textContent = '';
    const files = getFiles();
    if (!files.length) { box.append(el('p', 'oh-empty', 'No G-code yet. Slice a model in Prepare.')); return; }
    for (const f of files) box.append(card({ name: f.name, date: f.added, img: thumbFor(f), acts: [['Preview', 'pri', () => openG(f)], ['Print', '', () => printFile(f)], ['✕', 'del', () => { removeFile(f); renderGcode(); }]] }));
  }
  let samplesDone = false;
  function renderSamples() {
    if (samplesDone) return;
    samplesDone = true;
    fetch('prints/index.json').then((r) => r.json()).then((items) => {
      const box = $('home-samples');
      for (const it of items) {
        if (!it.stl) continue;
        const c = card({ name: it.name, date: null, img: null, acts: [['Open', 'pri', () => openSample(it.stl, it.name)]] });
        c.title = `${it.description || ''} (${it.license})`;
        box.append(c);
      }
    }).catch(() => { $('home-samples').textContent = 'Could not load the sample list.'; });
  }
  $('home-clear').addEventListener('click', () => { recent = []; save(RECENT_KEY, recent); renderRecent(); });
  $('home-open-proj').addEventListener('change', (e) => {
    const list = [...e.target.files]; e.target.value = '';
    if (!list.length) return;
    showPage('prepare'); getPrep()?.addFiles(list);
  });
  $('home-open').addEventListener('change', (e) => {
    const list = [...e.target.files]; e.target.value = '';
    if (list.length) { showPage('prepare'); getPrep()?.addFiles(list); }
  });
  $('home-open-gcode').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const file = addFile(f.name, await f.text());
    openG(file);
  });

  // ---------------------------------------------------------------- Project
  let proj = load(PROJ_KEY, {}) || {};
  let pfiles = load(FILES_KEY, []) || [];
  const pboard = (name) => {
    for (const b of document.querySelectorAll('#page-project .op-btn')) b.classList.toggle('sel', b.dataset.board === name);
    for (const b of document.querySelectorAll('#page-project .op-board')) b.hidden = b.dataset.board !== name;
    renderProject();
  };
  for (const b of document.querySelectorAll('#page-project .op-btn')) b.addEventListener('click', () => pboard(b.dataset.board));
  $('proj-edit-btn').addEventListener('click', () => pboard('edit'));
  const FIELDS = { 'proj-name': 'name', 'proj-author': 'author', 'proj-license': 'license', 'proj-notes': 'notes', 'proj-pname': 'pname', 'proj-pauthor': 'pauthor', 'proj-pdesc': 'pdesc' };
  for (const [id, k] of Object.entries(FIELDS)) {
    $(id).value = proj[k] || '';
    $(id).addEventListener('input', () => { proj[k] = $(id).value; save(PROJ_KEY, proj); });
  }
  const setCover = (url) => { proj.cover = url; if (!save(PROJ_KEY, proj)) { delete proj.cover; save(PROJ_KEY, proj); alertMsg('The picture is too big to keep in the browser.'); } };
  const alertMsg = (t) => {
    const b = [...document.querySelectorAll('#page-project .op-board')].find((x) => !x.hidden) || $('proj-snap').closest('.op-board');
    const p = el('p', 'muted', t); b.append(p); setTimeout(() => p.remove(), 5000);
  };
  $('proj-snap').addEventListener('click', () => {
    const f = getFiles()[0];
    if (!f) { alertMsg('Slice a plate first: the picture comes from the newest G-code.'); return; }
    setCover(gcodeThumb(f.text, 260).toDataURL('image/jpeg', 0.85));
    alertMsg('Cover picture set.');
  });
  $('proj-cover-file').addEventListener('change', (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); const s = Math.min(1, 800 / Math.max(img.width, img.height));
      c.width = img.width * s; c.height = img.height * s;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      setCover(c.toDataURL('image/jpeg', 0.85)); URL.revokeObjectURL(img.src); alertMsg('Cover picture set.');
    };
    img.src = URL.createObjectURL(f);
  });
  for (const inp of document.querySelectorAll('#page-project .op-add input[data-kind]')) {
    inp.addEventListener('change', async (e) => {
      const list = [...e.target.files]; e.target.value = '';
      for (const f of list) {
        if (f.size > MAX_FILE) { alertMsg(`${f.name} is bigger than 2 MB.`); continue; }
        const data = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
        pfiles.push({ kind: inp.dataset.kind, name: f.name, size: f.size, data });
      }
      if (!save(FILES_KEY, pfiles)) { pfiles = load(FILES_KEY, []) || []; alertMsg('The browser storage is full.'); }
      renderProject();
    });
  }
  function renderProject() {
    const has = proj.name || proj.notes || proj.author || proj.cover;
    $('proj-empty').hidden = !!has;
    $('proj-info').hidden = !has;
    $('proj-v-name').textContent = proj.name || '-';
    $('proj-v-author').textContent = proj.author || '-';
    $('proj-v-license').textContent = proj.license || '-';
    $('proj-v-desc').textContent = proj.notes || '';
    const cov = $('proj-cover'); cov.textContent = '';
    if (proj.cover) { const i = el('img'); i.alt = ''; i.src = proj.cover; cov.append(i); } else cov.hidden = true;
    if (proj.cover) cov.hidden = false;
    // accessories
    const kinds = { bom: 'proj-f-bom', guide: 'proj-f-guide', other: 'proj-f-other' };
    for (const [k, id] of Object.entries(kinds)) {
      const box = $(id); box.textContent = '';
      const list = pfiles.filter((f) => f.kind === k);
      $('proj-n-' + k).textContent = list.length;
      for (const f of list) {
        const d = el('div', 'op-file');
        const n = el('a', 'n', f.name); n.href = f.data; n.download = f.name;
        const del = el('button', '', '✕'); del.type = 'button'; del.title = 'Remove';
        del.addEventListener('click', () => { pfiles = pfiles.filter((x) => x !== f); save(FILES_KEY, pfiles); renderProject(); });
        d.append(n, el('span', 's', fmtSize(f.size)), del);
        box.append(d);
      }
    }
    $('proj-n-all').textContent = pfiles.length;
    // profile + plate
    const conf = getPrep()?.conf;
    $('proj-p-name').textContent = proj.pname || conf?.sel?.process || '-';
    $('proj-p-author').textContent = proj.pauthor || proj.author || '-';
    $('proj-p-desc').textContent = proj.pdesc || '';
    const dl = $('proj-stats'); dl.textContent = '';
    const objs = getPrep()?.plate?.objects || [];
    const files = getFiles();
    const rows = { 'Printer': conf?.sel?.printer || 'Voron 2.4', 'Filament': conf?.sel?.filament || '-', 'Process': conf?.sel?.process || '-', 'Objects on plate': String(objs.length), 'Sliced G-code files': String(files.length) };
    if (objs.length) rows['Models'] = objs.map((o) => o.name).join(', ');
    if (files[0]) rows['Last G-code'] = files[0].name;
    for (const [k, v] of Object.entries(rows)) dl.append(el('dt', '', k), el('dd', '', v));
    $('proj-stl').disabled = !objs.length;
    $('proj-gcode').disabled = !files.length;
  }
  $('proj-stl').addEventListener('click', () => getPrep()?.plate.downloadSTL());
  $('proj-gcode').addEventListener('click', () => {
    const f = getFiles()[0]; if (!f) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([f.text], { type: 'text/plain' }));
    a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });

  return {
    renderHome() { renderRecent(); renderGcode(); renderSamples(); },
    renderProject,
    remember,
  };
}
