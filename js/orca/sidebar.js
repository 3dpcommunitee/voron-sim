// The left panel of the Prepare and Preview tabs, laid out like OrcaSlicer v2.5.4
// (Plater.cpp Sidebar, ParamsPanel.cpp, GUI_ObjectList.cpp, Tab.cpp TabPrintPlate):
//   Printer   [connection] [settings]   -> printer picture + printer preset, "Variant" (nozzle)
//   Filament  [add] [remove] [settings] -> one row per filament: number + color, preset, edit
//   Process   [Global | Objects] [advanced toggle] [compare] [table]
//             search "Search plate, object and part." + object list (Plate 1 > objects, Outside)
//             process preset + tabs (Quality, Strength, Speed, Support, Multimaterial, Others) or Plate Settings
import { OrcaConfig, TABS, OPTS, PRESETS, renderPage, presetSelect, openDialog } from './orca-ui.js';
import { orcaDialog } from './topbar.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const icon = (name, cls = 'oi') => { const i = el('img', cls); i.src = `img/orca/${name}.svg`; i.alt = ''; i.draggable = false; return i; };
const ibtn = (name, title) => { const b = el('button', 'oib'); b.type = 'button'; b.title = title; b.append(icon(name)); return b; };

// "Voron 2.4 350 0.4 nozzle" -> ["Voron 2.4 350", "0.4"]
const splitPrinter = (n) => { const m = /^(.*) (\d+(?:\.\d+)?) nozzle$/.exec(n); return m ? [m[1], m[2]] : [n, null]; };
const MODELS = [...new Set(Object.keys(PRESETS.printer).map(n => splitPrinter(n)[0]))];

export function buildSidebar(root, { bedSize, objectsBox, onBed, onPrinterInfo }) {
  const conf = new OrcaConfig(bedSize());
  root.textContent = '';
  root.classList.add('oside');
  const sec = (h, b) => { const s = el('section', 'os-sec'); s.append(h, b); return s; };
  const head = (iconName, title, ...right) => {
    const h = el('div', 'os-head');
    const t = el('span', 'os-title', title);
    h.append(icon(iconName), t, el('span', 'sp'), ...right);
    return h;
  };

  // ---------------------------------------------------------------- Printer
  const pConn = ibtn('monitor_signal_strong', 'Connection');
  const pSet = ibtn('settings', 'Printer settings');
  const pHead = head('printer', 'Printer', pConn, pSet);
  const pBody = el('div', 'os-body os-printer');
  const pBox = el('div', 'os-pbox');
  const pImg = el('img', 'os-pimg'); pImg.alt = '';
  const pModel = el('select', 'opreset os-pmodel');
  const pEdit = ibtn('edit', 'Click to edit preset');
  const pMain = el('div', 'os-pmain'); pMain.append(pModel);
  pBox.append(pImg, pMain, pEdit);
  const vBox = el('div', 'os-vbox');
  const vSel = el('select', 'os-variant'); vSel.title = 'Variant: picking one switches the printer preset (nozzle size)';
  vBox.append(el('span', 'os-vlab', 'Variant'), vSel);
  const pRow = el('div', 'os-prow'); pRow.append(pBox, vBox);
  const warn = el('div', 'os-warn'); warn.hidden = true;
  pBody.append(pRow, warn);
  pSet.addEventListener('click', () => openDialog(conf, 'printer'));
  pEdit.addEventListener('click', () => openDialog(conf, 'printer'));
  pConn.addEventListener('click', () => onPrinterInfo?.());
  const fillPrinter = () => {
    const [model, nz] = splitPrinter(conf.sel.printer);
    const user = Object.keys(conf.user.printer);
    pModel.textContent = '';
    if (user.length) { const g = el('optgroup'); g.label = 'User presets'; for (const n of user) { const o = el('option', '', n); o.value = 'u:' + n; g.append(o); } pModel.append(g); }
    const g = el('optgroup'); g.label = 'System presets';
    for (const m of MODELS) { const o = el('option', '', m); o.value = 'm:' + m; g.append(o); }
    pModel.append(g);
    const isUser = conf.isUser('printer', conf.sel.printer);
    pModel.value = isUser ? 'u:' + conf.sel.printer : 'm:' + model;
    const op = pModel.selectedOptions[0];
    if (op && conf.dirty('printer')) op.textContent += ' *';
    pModel.title = conf.sel.printer;
    vSel.textContent = '';
    const nozzles = Object.keys(PRESETS.printer).map(splitPrinter).filter(([m]) => m === model).map(([, n]) => n);
    for (const n of nozzles) { const o = el('option', '', n); o.value = n; vSel.append(o); }
    vSel.value = nz || '';
    vSel.disabled = isUser || !nz;
    const img = isUser ? splitPrinter(conf.user.printer[conf.sel.printer].inherits || '')[0] : model;
    pImg.src = `img/orca/printers/${img.replace(/ /g, '_')}.png`;
    pImg.onerror = () => { pImg.onerror = null; pImg.src = 'img/orca/printer.svg'; };
  };
  pModel.addEventListener('change', () => {
    const v = pModel.value;
    if (v.startsWith('u:')) { conf.select('printer', v.slice(2)); return; }
    const m = v.slice(2);
    const nz = splitPrinter(conf.sel.printer)[1] || '0.4';
    conf.select('printer', conf.exists('printer', `${m} ${nz} nozzle`) ? `${m} ${nz} nozzle` : `${m} 0.4 nozzle`);
  });
  vSel.addEventListener('change', () => conf.select('printer', `${splitPrinter(conf.sel.printer)[0]} ${vSel.value} nozzle`));

  // ---------------------------------------------------------------- Filament
  const fAdd = ibtn('add_filament', 'Add one filament');
  const fDel = ibtn('delete_filament', 'Remove last filament');
  fAdd.disabled = fDel.disabled = true;
  fAdd.title = fDel.title = 'More than one filament (multi-material) is not in the browser version yet. The Voron 2.4 stock has one extruder.';
  const fSet = ibtn('settings', 'Filament settings');
  const fHead = head('filament', 'Filament', fAdd, fDel, fSet);
  const fBody = el('div', 'os-body');
  const fRow = el('div', 'os-row os-fil');
  const swatch = el('label', 'os-swatch'); swatch.title = 'Filament color (click to pick)';
  const swNum = el('span', '', '1');
  const colorIn = el('input'); colorIn.type = 'color'; colorIn.value = conf.color;
  swatch.append(swNum, colorIn);
  const fSel = presetSelect(conf, 'filament');
  const fEdit = ibtn('edit', 'Click to edit preset');
  fRow.append(swatch, fSel, fEdit);
  const recent = el('div', 'os-recent');
  fBody.append(fRow, recent);
  const paintSwatch = () => { swatch.style.background = conf.color; swNum.style.color = lum(conf.color) > 0.55 ? '#000' : '#fff'; };
  const drawRecent = () => {
    recent.textContent = '';
    for (const c of conf.recent) {
      const b = el('button', 'os-rc'); b.type = 'button'; b.title = c; b.style.background = c;
      b.addEventListener('click', () => { conf.color = c; colorIn.value = c; paintSwatch(); conf.changed({ color: true }); });
      recent.append(b);
    }
  };
  colorIn.addEventListener('input', () => { conf.color = colorIn.value; paintSwatch(); });
  colorIn.addEventListener('change', () => { conf.addRecentColor(colorIn.value); drawRecent(); conf.changed({ color: true }); });
  fSet.addEventListener('click', () => openDialog(conf, 'filament'));
  fEdit.addEventListener('click', () => openDialog(conf, 'filament'));

  // ---------------------------------------------------------------- Process (ParamsPanel top bar)
  const scope = el('div', 'oseg');
  const gBtn = el('button', 'on', 'Global'); gBtn.type = 'button';
  const oBtn = el('button', '', 'Objects'); oBtn.type = 'button';
  oBtn.title = 'Per-object settings: not in the browser version yet. All objects use the Global settings.';
  scope.append(gBtn, oBtn);
  const advIcon = icon('advanced'); advIcon.title = 'Cycle settings visibility';
  const adv = el('label', 'oswitch'); adv.title = 'Advanced: show all settings';
  const advIn = el('input'); advIn.type = 'checkbox'; advIn.checked = conf.advanced; adv.append(advIn);
  const cmpBtn = ibtn('compare', 'Compare presets');
  const tblBtn = ibtn('table', "View all object's settings");
  const prHead = head('process', 'Process', advIcon, adv, cmpBtn, tblBtn);
  prHead.insertBefore(scope, prHead.querySelector('.sp'));
  const prBody = el('div', 'os-body os-proc');
  const objBox = el('div', 'os-objs');
  if (objectsBox) objBox.append(objectsBox);
  // global process settings
  const procBox = el('div', 'os-procbox');
  const prRow = el('div', 'os-row');
  const prSel = presetSelect(conf, 'process');
  const prSave = ibtn('save', 'Save the process preset as a new user preset');
  const prEdit = ibtn('edit', 'Open the process settings in a window (export / import .json)');
  prRow.append(prSel, prSave, prEdit);
  const saveRow = el('div', 'os-row os-saveas'); saveRow.hidden = true;
  const saveIn = el('input'); saveIn.type = 'text';
  const saveOk = el('button', 'obtn primary', 'Save'); saveOk.type = 'button';
  saveRow.append(saveIn, saveOk);
  const tabs = el('div', 'otabs');
  const searchBtn = ibtn('search', 'Search settings');
  const search = el('input', 'osearch'); search.type = 'search'; search.placeholder = 'Search settings'; search.hidden = true;
  const content = el('div', 'oproc');
  const legend = el('div', 'os-legend');
  legend.innerHTML = '<i class="ol-dot"></i> used by the browser slicer &nbsp; <i class="ol-dot off"></i> shown like Orca, not used yet';
  procBox.append(prRow, saveRow, tabs, search, content, legend);
  // Plate Settings (TabPrintPlate: curr_bed_type, skirt_start_angle, print_sequence, spiral_mode, filament sequences)
  const plateBox = el('div', 'os-platebox'); plateBox.hidden = true;
  prBody.append(objBox, procBox, plateBox);

  let tab = 0;
  const pages = TABS.process;
  const drawTabs = () => {
    tabs.textContent = '';
    pages.forEach((p, i) => {
      const b = el('button', 'otab' + (i === tab ? ' on' : '')); b.type = 'button'; b.title = p.title;
      b.append(icon(p.icon), el('span', '', p.title));
      b.addEventListener('click', () => { tab = i; search.value = ''; drawTabs(); drawProc(); });
      tabs.append(b);
    });
    tabs.append(searchBtn);
  };
  const drawProc = () => {
    content.textContent = '';
    const f = search.value.trim().toLowerCase();
    let n = 0;
    if (f) for (const p of pages) n += renderPage(conf, 'process', p, content, f);
    else n = renderPage(conf, 'process', pages[tab], content);
    if (!n) content.append(el('p', 'muted', f ? 'No setting matches.' : 'Turn on "Advanced" to see the settings of this page.'));
  };
  const drawPlate = () => {
    plateBox.textContent = '';
    const t = el('div', 'os-ptitle', 'Plate Settings');
    plateBox.append(t);
    const grid = el('div', 'os-pgrid');
    const row = (label, ctl, tip) => { const l = el('span', 'os-pk', label); if (tip) l.title = tip; grid.append(l, ctl); };
    const bed = el('select');
    for (const [v, l] of OPTS.curr_bed_type?.enum || []) { const op = el('option', '', l); op.value = v; bed.append(op); }
    bed.value = conf.bed;
    bed.addEventListener('change', () => { conf.bed = bed.value; conf.changed({ bed: true }); });
    row('Bed type', bed, OPTS.curr_bed_type?.tip);
    plateBox.append(grid);
    const more = el('div', 'os-pmore');
    renderPage(conf, 'process', { groups: [{ title: '', lines: [{ keys: ['skirt_start_angle'] }, { keys: ['print_sequence'] }, { keys: ['spiral_mode'] }] }] }, more);
    more.querySelector('.og-head')?.remove();
    plateBox.append(more);
    const grid2 = el('div', 'os-pgrid');
    for (const label of ['First layer filament sequence', 'Other layers filament sequence']) {
      const s = el('select'); s.append(el('option', '', 'Auto')); const c = el('option', '', 'Customize'); c.disabled = true; s.append(c);
      s.title = 'One filament: the order is always filament 1.';
      grid2.append(el('span', 'os-pk', label), s);
    }
    plateBox.append(grid2);
  };
  let plateMode = false;
  const showPlate = (on) => {
    plateMode = !!on;
    plateBox.hidden = !plateMode;
    procBox.hidden = plateMode;
    if (plateMode) drawPlate();
  };
  searchBtn.addEventListener('click', () => { search.hidden = !search.hidden; if (!search.hidden) search.focus(); else { search.value = ''; drawProc(); } });
  search.addEventListener('input', drawProc);
  advIn.addEventListener('change', () => { conf.advanced = advIn.checked; conf.changed({ advanced: true }); });
  advIcon.addEventListener('click', () => { advIn.checked = !advIn.checked; advIn.dispatchEvent(new Event('change')); });
  oBtn.addEventListener('click', () => { oBtn.classList.add('shake'); setTimeout(() => oBtn.classList.remove('shake'), 500); });
  prSave.addEventListener('click', () => { saveRow.hidden = !saveRow.hidden; saveIn.value = conf.sel.process.replace(/ @Voron/, '') + ' - my'; saveIn.focus(); });
  saveOk.addEventListener('click', () => { if (conf.saveAs('process', saveIn.value)) saveRow.hidden = true; else saveIn.classList.add('bad'); });
  prEdit.addEventListener('click', () => openDialog(conf, 'process'));
  cmpBtn.addEventListener('click', () => comparePresets(conf));
  tblBtn.disabled = true;
  tblBtn.title = "View all object's settings: per-object settings are not in the browser version yet.";

  root.append(sec(pHead, pBody), sec(fHead, fBody), sec(prHead, prBody));

  const refresh = (what = {}) => {
    fillPrinter(); fSel.refresh(); prSel.refresh();
    advIn.checked = conf.advanced;
    const sz = conf.bedSize();
    const bs = bedSize();
    warn.hidden = !bs || (Math.round(bs[0]) === Math.round(sz[0]) && Math.round(bs[1]) === Math.round(sz[1]));
    if (!warn.hidden) warn.textContent = `The simulated printer (printer.cfg) is ${bs[0]} × ${bs[1]} mm. This printer preset is ${sz[0]} × ${sz[1]} mm. The plate uses the preset size.`;
    if (what.preset && what.kind === 'printer') onBed?.(sz);
    // a field the user is typing in keeps its focus: only redraw on preset / mode changes
    if (what.key && (content.contains(document.activeElement) || plateBox.contains(document.activeElement))) {
      for (const r of root.querySelectorAll('.oproc .ol, .os-pmore .ol')) {
        const keys = [...r.querySelectorAll('[data-key]')].map(x => x.dataset.key);
        const mod = keys.some(k => conf.modified('process', k));
        r.classList.toggle('mod', mod);
        const u = r.querySelector('.ol-undo'); u.disabled = !mod; u.firstChild.hidden = !mod;
      }
      return;
    }
    if (!what.color) { drawProc(); if (plateMode) drawPlate(); }
  };
  conf.onChange(refresh);
  drawTabs();
  paintSwatch();
  drawRecent();
  refresh();
  return { conf, refresh, bedSizePreset: () => conf.bedSize(), showPlate, isPlateShown: () => plateMode };
}

// "Compare presets": every value that the selected presets change (user preset values and unsaved changes).
function comparePresets(conf) {
  const d = orcaDialog('Compare presets', { width: 640 });
  let n = 0;
  for (const kind of ['printer', 'filament', 'process']) {
    const name = conf.sel[kind];
    const isUser = conf.isUser(kind, name);
    const base = isUser ? conf.user[kind][name].inherits : name;
    const sys = PRESETS[kind][base] || {};
    const cur = conf.preset(kind, name);
    const keys = new Set([...Object.keys(isUser ? conf.user[kind][name].values : {}), ...Object.keys(conf.edits[kind][name] || {})]);
    const h = el('div', 'ocmp-h', `${kind[0].toUpperCase() + kind.slice(1)}: ${name}` + (isUser ? `  (based on ${base})` : ''));
    d.box.append(h);
    if (!keys.size) { d.box.append(el('p', 'muted', 'Same as the system preset.')); continue; }
    const t = el('table', 'ocmp');
    const hr = el('tr'); hr.append(el('th', '', 'Setting'), el('th', '', 'System preset'), el('th', '', 'Now')); t.append(hr);
    for (const k of keys) {
      const now = conf.get(kind, k);
      const was = k in sys ? sys[k] : (OPTS[k]?.def ?? '');
      const tr = el('tr');
      tr.append(el('td', '', OPTS[k]?.label || k), el('td', '', String(was)), el('td', 'now', String(now ?? cur[k])));
      t.append(tr);
      n++;
    }
    d.box.append(t);
  }
  d.button('Close', (close) => close(), true);
  void n;
}

function lum(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}
