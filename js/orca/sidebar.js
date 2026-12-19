// The left panel of the Prepare and Preview tabs, laid out like OrcaSlicer:
// Printer, Filament, Objects, Process (Global/Objects, Advanced, Quality / Strength / Speed / Support / Multimaterial / Others).
import { OrcaConfig, TABS, OPTS, renderPage, presetSelect, openDialog } from './orca-ui.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const icon = (name, cls = 'oi') => { const i = el('img', cls); i.src = `img/orca/${name}.svg`; i.alt = ''; i.draggable = false; return i; };
const ibtn = (name, title) => { const b = el('button', 'oib'); b.type = 'button'; b.title = title; b.append(icon(name)); return b; };

export function buildSidebar(root, { bedSize, objectsBox, onBed }) {
  const conf = new OrcaConfig(bedSize());
  root.textContent = '';
  root.classList.add('oside');

  // ---------------- Printer
  const pHead = el('div', 'os-head');
  const pEdit = ibtn('edit', 'Printer settings');
  pHead.append(icon('printer'), el('span', 'os-title', 'Printer'), el('span', 'sp'), pEdit);
  const pBody = el('div', 'os-body');
  const pSel = presetSelect(conf, 'printer');
  const pRow = el('div', 'os-row'); pRow.append(pSel, ibtn('edit', 'Printer settings'));
  pRow.lastChild.addEventListener('click', () => openDialog(conf, 'printer'));
  const bedRow = el('div', 'os-row os-kv');
  const bed = el('select', 'obed');
  for (const [v, l] of OPTS.curr_bed_type?.enum || [['Textured PEI Plate', 'Textured PEI Plate']]) { const op = el('option', '', l); op.value = v; bed.append(op); }
  bed.value = conf.bed;
  bed.addEventListener('change', () => { conf.bed = bed.value; conf.changed({ bed: true }); });
  const nozzle = el('span', 'os-nozzle');
  bedRow.append(el('span', 'os-k', 'Plate type'), bed, nozzle);
  const warn = el('div', 'os-warn'); warn.hidden = true;
  pBody.append(pRow, bedRow, warn);
  pEdit.addEventListener('click', () => openDialog(conf, 'printer'));

  // ---------------- Filament
  const fHead = el('div', 'os-head');
  const fEdit = ibtn('settings', 'Filament settings');
  fHead.append(icon('filament'), el('span', 'os-title', 'Filament'), el('span', 'sp'), fEdit);
  const fBody = el('div', 'os-body');
  const fRow = el('div', 'os-row os-fil');
  const swatch = el('label', 'os-swatch'); swatch.title = 'Filament color (click to pick)';
  const swNum = el('span', '', '1');
  const colorIn = el('input'); colorIn.type = 'color'; colorIn.value = conf.color;
  swatch.append(swNum, colorIn);
  const fSel = presetSelect(conf, 'filament');
  const fEdit2 = ibtn('edit', 'Filament settings');
  fRow.append(swatch, fSel, fEdit2);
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
  fEdit.addEventListener('click', () => openDialog(conf, 'filament'));
  fEdit2.addEventListener('click', () => openDialog(conf, 'filament'));

  // ---------------- Objects (the page gives its list box)
  const oHead = el('div', 'os-head');
  oHead.append(icon('toolbar_open'), el('span', 'os-title', 'Objects'));
  const oBody = el('div', 'os-body os-objs');
  if (objectsBox) oBody.append(objectsBox);

  // ---------------- Process
  const prHead = el('div', 'os-head');
  const scope = el('div', 'oseg');
  const gBtn = el('button', 'on', 'Global'); gBtn.type = 'button';
  const oBtn = el('button', '', 'Objects'); oBtn.type = 'button';
  oBtn.title = 'Per-object settings: not in the browser version yet. All objects use the Global settings.';
  scope.append(gBtn, oBtn);
  const adv = el('label', 'oswitch'); const advIn = el('input'); advIn.type = 'checkbox'; advIn.checked = conf.advanced; adv.append(advIn, el('span', '', 'Advanced'));
  prHead.append(icon('custom-gcode_quality'), el('span', 'os-title', 'Process'), scope, el('span', 'sp'), adv);
  const prBody = el('div', 'os-body os-proc');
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
  prBody.append(prRow, saveRow, tabs, search, content, legend);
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
  searchBtn.addEventListener('click', () => { search.hidden = !search.hidden; if (!search.hidden) search.focus(); else { search.value = ''; drawProc(); } });
  search.addEventListener('input', drawProc);
  advIn.addEventListener('change', () => { conf.advanced = advIn.checked; conf.changed({ advanced: true }); });
  oBtn.addEventListener('click', () => { oBtn.classList.add('shake'); setTimeout(() => oBtn.classList.remove('shake'), 500); });
  prSave.addEventListener('click', () => { saveRow.hidden = !saveRow.hidden; saveIn.value = conf.sel.process.replace(/ @Voron/, '') + ' - my'; saveIn.focus(); });
  saveOk.addEventListener('click', () => { if (conf.saveAs('process', saveIn.value)) saveRow.hidden = true; else saveIn.classList.add('bad'); });
  prEdit.addEventListener('click', () => openDialog(conf, 'process'));

  const sec = (h, b) => { const s = el('section', 'os-sec'); s.append(h, b); return s; };
  root.append(sec(pHead, pBody), sec(fHead, fBody), sec(oHead, oBody), sec(prHead, prBody));

  const refresh = (what = {}) => {
    pSel.refresh(); fSel.refresh(); prSel.refresh();
    advIn.checked = conf.advanced;
    nozzle.textContent = 'Nozzle ' + conf.get('printer', 'nozzle_diameter') + ' mm';
    const sz = conf.bedSize();
    const bs = bedSize();
    warn.hidden = !bs || (Math.round(bs[0]) === Math.round(sz[0]) && Math.round(bs[1]) === Math.round(sz[1]));
    if (!warn.hidden) warn.textContent = `The simulated printer (printer.cfg) is ${bs[0]} × ${bs[1]} mm. This printer preset is ${sz[0]} × ${sz[1]} mm. The plate uses the preset size.`;
    if (what.preset && what.kind === 'printer') onBed?.(sz);
    // a field the user is typing in keeps its focus: only redraw on preset / mode changes
    if (what.key && content.contains(document.activeElement)) {
      for (const r of content.querySelectorAll('.ol')) {
        const keys = [...r.querySelectorAll('[data-key]')].map(x => x.dataset.key);
        const mod = keys.some(k => conf.modified('process', k));
        r.classList.toggle('mod', mod);
        const u = r.querySelector('.ol-undo'); u.disabled = !mod; u.firstChild.hidden = !mod;
      }
      return;
    }
    if (!what.color) drawProc();
  };
  conf.onChange(refresh);
  drawTabs();
  paintSwatch();
  drawRecent();
  refresh();
  return { conf, refresh, bedSizePreset: () => conf.bedSize() };
}

function lum(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}
