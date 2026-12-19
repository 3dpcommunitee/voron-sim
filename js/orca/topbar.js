// The OrcaSlicer title bar and tab bar, from OrcaSlicer v2.5.4 (BBLTopbar.cpp, MainFrame.cpp, Shortcuts.cpp).
// Row 1: File menu, drop-down menu (Edit, View, Preferences, Help), Save, Undo, Redo, Calibration, project name.
// Row 2: tabs (Home icon, Prepare, Preview, Device, Project) and the split buttons "Slice plate" and "Print".
// The page gives the actions in `api`. A missing action makes its menu item gray (not in the browser version).
import { showMenu, closeMenus } from './menu.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const C = MAC ? '⌘' : 'Ctrl+';
const CS = MAC ? '⌘⇧' : 'Ctrl+Shift+';

// Shortcuts.cpp (GLOBAL / PLATER keys)
export const SHORTCUTS = [
  ['Global', [
    ['New Project', C + 'N'], ['Open Project', C + 'O'], ['Save Project', C + 'S'], ['Save Project as', CS + 'S'],
    ['Import geometry data from STL/STEP/3MF/OBJ/AMF files', C + 'I'], ['Publish 3MF', CS + 'E'],
    ['Slice plate', C + 'R'], ['Export plate sliced file', C + 'G'], ['Print plate', CS + 'G'],
    ['Camera view - Default', C + '0'], ['Camera view - Top', C + '1'], ['Camera view - Bottom', C + '2'],
    ['Camera view - Front', C + '3'], ['Camera view - Behind', C + '4'], ['Camera Angle - Left side', C + '5'],
    ['Camera Angle - Right side', C + '6'], ['Show object labels in 3D scene.', C + 'E'],
  ]],
  ['Plater', [
    ['Select all objects', C + 'A'], ['Cut', C + 'X'], ['Copy to clipboard', C + 'C'], ['Paste from clipboard', C + 'V'],
    ['Delete Selected', 'Del'], ['Delete All', C + 'D'], ['Clone Selected', C + 'K'], ['Undo', C + 'Z'], ['Redo', C + 'Y'],
    ['Arrange all objects', 'A'], ['Auto orient all/selected objects', 'Q'], ['Gizmo move', 'M'], ['Gizmo rotate', 'R'],
    ['Gizmo scale', 'S'], ['Gizmo place face on bed', 'F'], ['Deselect all', 'Esc'], ['Switch between Prepare/Preview', 'Tab'],
    ['Collapse/Expand the sidebar', 'Shift+Tab'], ['Show keyboard shortcuts list', '?'],
  ]],
];

const NOT_YET = 'Not in the browser version yet';

export function initTopbar(api) {
  const bar = $('orcabar');
  const has = (k) => typeof api[k] === 'function';
  const call = (k, ...a) => () => api[k]?.(...a);
  const can = (k, test) => () => has(k) && (test ? !!api[test]?.() : true);
  const item = (label, key, action, opt = {}) => ({ label, key, icon: opt.icon, tip: has(action) ? (opt.tip || '') : NOT_YET, action: call(action), enabled: can(action, opt.test) });

  // ---------------------------------------------------------------- File menu (MainFrame::init_menubar_as_editor, Windows / Linux)
  const fileMenu = () => [
    item('New Project', C + 'N', 'newProject'),
    item('Open Project...', C + 'O', 'openProject', { icon: 'menu_open' }),
    { label: 'Recent files', sub: recentMenu(), enabled: () => (api.recent?.() || []).length > 0 },
    item('Save Project', C + 'S', 'saveProject', { icon: 'menu_save', test: 'hasObjects' }),
    item('Save Project as...', CS + 'S', 'saveProjectAs', { icon: 'menu_save', test: 'hasObjects' }),
    '-',
    item('Publish 3MF...', CS + 'E', 'publish3mf', { icon: 'menu_publish', test: 'hasObjects', tip: 'Export a 3MF file with the selected settings embedded' }),
    '-',
    { label: 'Import', sub: [
      item('Import 3MF/STL/STEP/SVG/OBJ/AMF...', C + 'I', 'importModel', { icon: 'menu_import', tip: 'Load a model' }),
      item('Import ZIP Archive...', '', 'importZip', { icon: 'menu_import', tip: 'Load models contained within a ZIP archive' }),
      item('Import Configs...', '', 'importConfigs', { icon: 'menu_import', tip: 'Load configs' }),
    ] },
    { label: 'Export', sub: [
      item('Export all objects as one STL...', '', 'exportStl', { icon: 'menu_export_stl', test: 'hasObjects' }),
      item('Export all objects as STLs...', '', 'exportStls', { icon: 'menu_export_stl', test: 'hasObjects' }),
      item('Export all objects as one DRC...', '', 'exportDrc', { icon: 'menu_export_stl', test: 'hasObjects' }),
      item('Export all objects as DRCs...', '', 'exportDrcs', { icon: 'menu_export_stl', test: 'hasObjects' }),
      item('Export Generic 3MF...', '', 'exportGeneric3mf', { icon: 'menu_export_sliced_file', test: 'hasObjects', tip: 'Export 3MF file without using some 3mf-extensions' }),
      item('Export plate sliced file...', C + 'G', 'exportSlicedFile', { icon: 'menu_export_sliced_file', test: 'hasGcode', tip: 'Export current sliced file' }),
      item('Export all plate sliced file...', '', 'exportAllSlicedFile', { icon: 'menu_export_sliced_file', test: 'hasGcode' }),
      item('Export G-code...', '', 'exportGcode', { icon: 'menu_export_gcode', test: 'hasGcode', tip: 'Export current plate as G-code' }),
      item('Export toolpaths as OBJ...', '', 'exportToolpaths', { icon: 'menu_export_toolpaths', test: 'hasGcode' }),
      item('Export Preset Bundle...', '', 'exportPresetBundle', { icon: 'menu_export_config', tip: 'Export current configuration to files' }),
    ] },
    '-',
    item('Quit', C + 'Q', 'quit', { icon: 'menu_exit' }),
  ];
  const recentMenu = () => (api.recent?.() || []).map(r => ({ label: r.name, action: () => api.openRecent?.(r) }));

  // ---------------------------------------------------------------- drop-down menu (Edit, View, Preferences, ..., Help)
  const editMenu = () => [
    item('Undo', C + 'Z', 'undo', { icon: 'menu_undo', test: 'canUndo' }),
    item('Redo', C + 'Y', 'redo', { icon: 'menu_redo', test: 'canRedo' }),
    '-',
    item('Cut', C + 'X', 'cut', { icon: 'menu_cut', test: 'hasSelection', tip: 'Cut selection to clipboard' }),
    item('Copy', C + 'C', 'copy', { icon: 'menu_copy', test: 'hasSelection', tip: 'Copy selection to clipboard' }),
    item('Paste', C + 'V', 'paste', { icon: 'menu_paste', test: 'hasClipboard', tip: 'Paste clipboard' }),
    item('Delete Selected', 'Del', 'deleteSelected', { icon: 'menu_remove', test: 'hasSelection', tip: 'Deletes the current selection' }),
    item('Delete All', C + 'D', 'deleteAll', { icon: 'menu_delete', test: 'hasObjects', tip: 'Deletes all objects' }),
    '-',
    item('Clone Selected', C + 'K', 'cloneSelected', { test: 'hasSelection', tip: 'Clone copies of selections' }),
    '-',
    item('Duplicate Current Plate', '', 'duplicatePlate', { tip: 'Duplicate the current plate' }),
    '-',
    item('Select All', C + 'A', 'selectAll', { test: 'hasObjects', tip: 'Selects all objects' }),
    item('Deselect All', 'Esc', 'deselectAll', { tip: 'Deselects all objects' }),
  ];
  const view = (label, key, name) => ({ label, key, action: () => api.view?.(name), enabled: () => has('view') });
  const check = (label, key, name, tip) => ({ label, key, tip: api.toggle?.(name) === undefined ? NOT_YET : tip, checked: () => !!api.toggle?.(name), enabled: () => api.toggle?.(name) !== undefined, action: () => api.toggle?.(name, true) });
  const viewMenu = () => [
    view('Default View', C + '0', 'iso'), view('Top', C + '1', 'top'), view('Bottom', C + '2', 'bottom'), view('Front', C + '3', 'front'),
    view('Rear', C + '4', 'rear'), view('Left', C + '5', 'left'), view('Right', C + '6', 'right'),
    '-',
    { label: 'Use Perspective View', checked: () => api.toggle?.('ortho') === false, enabled: () => api.toggle?.('ortho') !== undefined, action: () => api.toggle?.('ortho', false, false) },
    { label: 'Use Orthogonal View', checked: () => api.toggle?.('ortho') === true, enabled: () => api.toggle?.('ortho') !== undefined, action: () => api.toggle?.('ortho', false, true) },
    check('Auto Perspective', '', 'autoPersp', 'Automatically switch between orthographic and perspective when changing from top/bottom/side views'),
    '-',
    check('Show G-code Window', 'C', 'gcodeWindow', 'Show G-code window in Preview scene'),
    check('Show 3D Navigator', '', 'navigator', 'Show 3D navigator in Prepare and Preview scene.'),
    check('Show Gridlines', '', 'grid', 'Show Gridlines on plate'),
    { label: 'Reset Window Layout', tip: 'Reset to default window layout', action: () => api.resetLayout?.(), enabled: () => has('resetLayout') },
    '-',
    check('Show 3Dconnexion Settings', '', 'mouse3d', ''),
    '-',
    check('Show Labels', C + 'E', 'labels', 'Show object labels in 3D scene.'),
    check('Show all collision volumes', CS + 'K', 'collision', ''),
    check('Show Overhang', '', 'overhang', 'Show object overhang highlight in 3D scene.'),
    check('Show Selected Outline (beta)', '', 'outline', 'Show outline around selected object in 3D scene.'),
  ];
  const helpMenu = () => [
    item('Keyboard Shortcuts', '?', 'shortcuts', { tip: 'Show the list of keyboard shortcuts' }),
    item('Setup Wizard', '', 'wizard'),
    '-',
    item('Show Configuration Folder', '', 'configFolder'),
    item('Migrate Filament Presets', '', 'migrate'),
    '-',
    item('Troubleshoot Center', '', 'troubleshoot'),
    item('Open Network Test', '', 'networkTest'),
    '-',
    item('Show Tip of the Day', '', 'tip'),
    item('Check for Updates', '', 'updates'),
    item('About Voron Sim (OrcaSlicer look)', '', 'about'),
  ];
  const topMenu = () => [
    { label: 'Edit', sub: editMenu() },
    { label: 'View', sub: viewMenu() },
    item('Preferences', C + 'P', 'preferences'),
    '-',
    item('Open Speed Dial', 'Space', 'speedDial'),
    '-',
    item('Preset Bundle', '', 'presetBundle'),
    item('Sync Presets', '', 'syncPresets', { tip: 'Pull and apply the latest presets from OrcaCloud' }),
    '-',
    item('Plugins', '', 'plugins'),
    '-',
    { label: 'Help', sub: helpMenu() },
  ];
  // Calibration menu (MainFrame.cpp "SoftFever calibrations")
  const calibMenu = () => [
    item('Temperature', '', 'calibTemp', { tip: 'Temperature Calibration' }),
    item('Max flowrate', '', 'calibFlowrate'),
    item('Pressure advance', '', 'calibPA'),
    item('Flow ratio', '', 'calibFlowRatio', { tip: 'Flow Rate Calibration' }),
    item('Retraction', '', 'calibRetraction'),
    item('Cornering', '', 'calibCornering', { tip: 'Cornering calibration' }),
    { label: 'Input Shaping', sub: [
      item('Input Shaping Frequency', '', 'calibISFreq'),
      item('Input Shaping Damping/zeta factor', '', 'calibISDamp'),
    ] },
    item('VFA', '', 'calibVFA'),
    item('Calibration Guide', '', 'calibGuide'),
  ];

  // ---------------------------------------------------------------- build
  bar.textContent = '';
  bar.classList.add('ob2');
  const row1 = el('div', 'ob-row1');
  const tbtn = (id, iconName, label, title) => {
    const b = el('button', 'ob-tb'); b.type = 'button'; b.id = id; if (title) b.title = title;
    const i = el('img'); i.src = `img/orca/${iconName}.svg`; i.alt = ''; b.append(i);
    if (label) b.append(el('span', '', label));
    return b;
  };
  const fileBtn = tbtn('ob-file', 'topbar_file', 'File');
  const ddBtn = tbtn('ob-dd', 'topbar_dropdown', '', 'Menu');
  const saveBtn = tbtn('ob-save', 'topbar_save', '', 'Save Project (' + C + 'S)');
  const undoBtn = tbtn('ob-undo', 'topbar_undo', '', 'Undo (' + C + 'Z)');
  const redoBtn = tbtn('ob-redo', 'topbar_redo', '', 'Redo (' + C + 'Y)');
  const calBtn = tbtn('ob-calib', 'calib_sf', 'Calibration');
  const name = el('div', 'ob-name'); name.id = 'ob-name';
  const brand = el('a', 'ob-brand', 'Voron Sim'); brand.href = '#home'; brand.title = 'Voron 2.4 simulator, OrcaSlicer look';
  row1.append(fileBtn, ddBtn, el('span', 'ob-vsep'), saveBtn, undoBtn, redoBtn, calBtn, name, brand);
  const toggleMenu = (btn, items) => {
    if (btn.classList.contains('open')) { closeMenus(); return; }
    btn.classList.add('open');
    showMenu(items(), btn, { onClose: () => btn.classList.remove('open') });
  };
  fileBtn.addEventListener('click', () => toggleMenu(fileBtn, fileMenu));
  ddBtn.addEventListener('click', () => toggleMenu(ddBtn, topMenu));
  calBtn.addEventListener('click', () => toggleMenu(calBtn, calibMenu));
  saveBtn.addEventListener('click', () => api.saveProject?.());
  undoBtn.addEventListener('click', () => api.undo?.());
  redoBtn.addEventListener('click', () => api.redo?.());

  // row 2: tabs (MainFrame: Home has an icon only) + slice / print
  const row2 = el('div', 'ob-row2');
  const nav = el('nav', 'ob-tabs'); nav.id = 'ob-tabs';
  for (const [tab, href, label, ic] of [['home', '#home', '', 'tab_home_active'], ['prepare', '#prepare', 'Prepare', 'tab_3d_active'],
    ['preview', '#preview', 'Preview', 'tab_preview_active'], ['device', '#mainsail', 'Device', 'tab_monitor_active'], ['project', '#project', 'Project', 'tab_auxiliary_active']]) {
    const a = el('a'); a.href = href; a.dataset.tab = tab; a.title = label || 'Home';
    const i = el('img'); i.src = `img/orca/${ic}.svg`; i.alt = ''; a.append(i);
    if (label) a.append(el('span', '', label));
    nav.append(a);
  }
  const right = el('div', 'ob-right');
  const split = (id, label) => {
    const w = el('div', 'osplit'); w.id = id;
    const dd = el('button', 'osplit-dd'); dd.type = 'button'; dd.title = 'More options';
    const di = el('img'); di.src = 'img/orca/sidebutton_dropdown.svg'; di.alt = ''; dd.append(di);
    const main = el('button', 'osplit-main', label); main.type = 'button';
    w.append(dd, main);
    return { w, dd, main };
  };
  const slice = split('ob-slice', 'Slice plate');
  const print = split('ob-print', 'Print');
  right.append(slice.w, print.w);
  row2.append(nav, right);
  bar.append(row1, row2);

  // Slice: "Slice all" / "Slice plate" (one plate in the browser: both slice the plate)
  let sliceMode = localStorage.getItem('voronsim.sliceMode') || 'plate';
  // Print, third-party printer (MainFrame::available_print_actions): "Print" (send to the printer host) and
  // "Export G-code file". Orca also offers "Export plate sliced file" when the printer has "use_3mf".
  let printMode = localStorage.getItem('voronsim.printMode') || 'send';
  const PRINT_LABEL = { send: 'Print', export: 'Export G-code file', sliced: 'Export plate sliced file' };
  const SLICE_LABEL = { all: 'Slice all', plate: 'Slice plate' };
  const popup = (btn, items, onPick) => {
    if (btn.classList.contains('open')) { closeMenus(); return; }
    btn.classList.add('open');
    const m = showMenu(items.map(([v, l]) => ({ label: l, action: () => onPick(v) })), btn.parentElement, { onClose: () => btn.classList.remove('open'), cls: 'omenu-side' });
    m.style.minWidth = btn.parentElement.offsetWidth + 'px';
  };
  slice.dd.addEventListener('click', () => popup(slice.dd, [['all', 'Slice all'], ['plate', 'Slice plate']], (v) => { sliceMode = v; localStorage.setItem('voronsim.sliceMode', v); refresh(); }));
  print.dd.addEventListener('click', () => {
    const items = [['send', 'Print']];
    if (api.use3mf?.()) items.push(['sliced', 'Export plate sliced file']);
    items.push(['export', 'Export G-code file']);
    popup(print.dd, items, (v) => { printMode = v; localStorage.setItem('voronsim.printMode', v); refresh(); });
  });
  slice.main.addEventListener('click', () => api.slice?.(sliceMode));
  print.main.addEventListener('click', () => {
    if (printMode === 'send') api.print?.();
    else if (printMode === 'sliced') api.exportSlicedFile?.();
    else api.exportGcode?.();
  });

  function refresh() {
    slice.main.textContent = SLICE_LABEL[sliceMode] || 'Slice plate';
    print.main.textContent = PRINT_LABEL[printMode] || 'Print';
    const canSlice = !!api.canSlice?.();
    slice.main.disabled = !canSlice;
    slice.main.title = api.sliceTip?.() || '';
    print.main.disabled = !api.hasGcode?.();
    print.main.title = print.main.disabled ? 'Slice the plate first' : '';
    undoBtn.disabled = !api.canUndo?.();
    undoBtn.firstChild.src = `img/orca/topbar_undo${undoBtn.disabled ? '_inactive' : ''}.svg`;
    redoBtn.disabled = !api.canRedo?.();
    redoBtn.firstChild.src = `img/orca/topbar_redo${redoBtn.disabled ? '_inactive' : ''}.svg`;
    const n = api.projectName?.() || 'Untitled';
    name.textContent = n + (api.dirty?.() ? '*' : '');
    document.title = `${n} - Voron Sim`;
  }

  // ---------------------------------------------------------------- keys (Shortcuts.cpp)
  document.addEventListener('keydown', (e) => {
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (!api.active?.()) return;
    if (mod && !e.altKey) {
      let fn = null;
      if (k === 'n' && !e.shiftKey) fn = 'newProject';
      else if (k === 'o' && !e.shiftKey) fn = 'openProject';
      else if (k === 's') fn = e.shiftKey ? 'saveProjectAs' : 'saveProject';
      else if (k === 'i' && !e.shiftKey) fn = 'importModel';
      else if (k === 'e' && e.shiftKey) fn = 'publish3mf';
      else if (k === 'r' && !e.shiftKey) { e.preventDefault(); if (!slice.main.disabled) api.slice?.(sliceMode); return; }
      else if (k === 'g') { e.preventDefault(); if (e.shiftKey) { if (api.hasGcode?.()) api.print?.(); } else if (api.hasGcode?.()) (api.exportSlicedFile || api.exportGcode)?.(); return; }
      else if (k === 'p' && !e.shiftKey) fn = 'preferences';
      else if (/^[0-6]$/.test(e.key)) { e.preventDefault(); api.view?.(['iso', 'top', 'bottom', 'front', 'rear', 'left', 'right'][+e.key]); return; }
      else if (!typing) {
        if (k === 'z' && !e.shiftKey) fn = 'undo';
        else if (k === 'y' || (k === 'z' && e.shiftKey)) fn = 'redo';
        else if (k === 'x') fn = 'cut';
        else if (k === 'c') fn = 'copy';
        else if (k === 'v') fn = 'paste';
        else if (k === 'd') fn = 'deleteAll';
        else if (k === 'k') fn = 'cloneSelected';
        else if (k === 'a' && !e.shiftKey) fn = 'selectAll';
      }
      if (fn && has(fn)) { e.preventDefault(); api[fn](); }
      return;
    }
    if (typing || e.altKey) return;
    if (e.key === '?') { e.preventDefault(); api.shortcuts?.(); }
  });

  refresh();
  return { refresh };
}

// A simple window like Orca's dialogs. Returns { box, close }.
export function orcaDialog(title, { width = 460, onClose } = {}) {
  const back = el('div', 'odlg-back');
  const dlg = el('div', 'odlg osmall');
  dlg.style.width = `min(${width}px, 96vw)`;
  dlg.style.height = 'auto';
  const head = el('div', 'odlg-head');
  const x = el('button', 'odlg-x', '×'); x.type = 'button'; x.title = 'Close';
  head.append(el('span', 'odlg-title', title), x);
  const box = el('div', 'osmall-body');
  const btns = el('div', 'osmall-btns');
  dlg.append(head, box, btns);
  back.append(dlg);
  document.body.append(back);
  const close = () => { back.remove(); document.removeEventListener('keydown', esc, true); onClose?.(); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', esc, true);
  x.addEventListener('click', close);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  const button = (label, fn, primary) => {
    const b = el('button', 'obtn' + (primary ? ' primary' : ''), label); b.type = 'button';
    b.addEventListener('click', () => fn?.(close));
    btns.append(b);
    return b;
  };
  return { box, close, button, dlg };
}
