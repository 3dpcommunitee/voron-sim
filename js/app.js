// Main page logic: dashboard, console, files, config editor, and the 3D playback.
import { DEFAULT_CONFIG, addMissingSections } from './default-config.js';
import { BOARDS, swapBoard, detectBoard } from './boards.js';
import { checkConfig, printerSettings } from './config.js';
import { PRINTERS, v24SizeOf, setV24Size } from './sizes.js';
import { VirtualPrinter, GcodeError } from './printer.js';
import { setAddons } from './addon-geom.js';
import { addKnomi, removeKnomi, hasKnomi, KNOMI_BEGIN } from './addon-config.js';
import { makeTestCube, LESSONS } from './sample-gcode.js';
import { Viewer, CAM_PLACES, CAM_DEFAULT, CAM_LIMITS, saveCamOpts } from './viewer.js';
import { COMMANDS, resolveAlias, macroLabel } from './commands.js';
import { initPrepare } from './prepare.js';
import { initPreview } from './preview.js';
import { lineFeatures, segmentFeatures } from './features.js';
import { checkWithRealKlipper } from './real-ui.js';
import { MoonrakerSim } from './moonraker/server.js';

const $ = (id) => document.getElementById(id);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const STORE_KEY = 'voronsim.printer.cfg';
let prep = null;
let preview = null;
let lastSettings = null;
let bedSize = [350, 350, 310];
const SPEED_KEY = 'voronsim.speed';
const MAX_FILE = 200 * 1024 * 1024;

let viewer = null;
let printer = null;
let configErrors = [];
let files = [];
let printJob = null; // {name, start, end, layers:[z...], lines}
let runToken = 0;
let lastExecError = '';

// ================================================================ pages
// Orca-style top tabs. Home, Prepare, Preview and Project are full-width slicer pages.
// Device is the printer: the Mainsail-style app with its own sidebar.
const ORCA_PAGES = ['home', 'prepare', 'preview', 'project'];
function showPage(name) {
  if (name === 'device') name = 'mainsail';
  if (!$('page-' + name)) name = 'home';
  const orca = ORCA_PAGES.includes(name);
  document.body.classList.toggle('mode-orca', orca);
  document.body.classList.toggle('mode-device', !orca);
  document.body.classList.toggle('mode-prepare', name === 'prepare');
  document.body.classList.toggle('mode-preview', name === 'preview');
  for (const a of $$('#ob-tabs a')) a.classList.toggle('on', a.dataset.tab === (orca ? name : 'device'));
  for (const p of $$('.page')) p.classList.toggle('active', p.id === 'page-' + name);
  for (const a of $$('.nav')) a.classList.toggle('active', a.dataset.page === name);
  $('sidebar').classList.remove('open');
  place3d(name);
  if (name === 'dashboard' && viewer) viewer.resize();
  if (name === 'prepare' && prep) prep.show();
  if (name === 'preview' && preview) preview.show();
  if (name === 'mainsail') { const f = $('mainsail-frame'); if (!f.src) f.src = 'mainsail/index.html'; }
  if (name === 'cosmetics') { const f = $('cosmetics-frame'); if (!f.src) f.src = 'cosmetics.html?t=' + Date.now(); } // ?t: never an old cached page in the frame
  if (name === 'home') renderHome();
  if (name === 'project') renderProject();
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
}
// The one 3D view (orbit + zoom) moves between the Sim dashboard and the top of the Device (Mainsail) page.
function place3d(name) {
  const card = $('viewer-card');
  if (!card) return;
  const onMs = name === 'mainsail';
  const slot = onMs ? $('ms-3d-slot') : $('dash-3d-slot');
  if (slot.nextElementSibling !== card && slot.firstElementChild !== card) {
    if (onMs) slot.appendChild(card); else slot.after(card);
  }
  const hide = onMs && localStorage.getItem('voronsim.ms3d') === 'off';
  card.style.display = hide ? 'none' : '';
  $('ms-3d-toggle').textContent = hide ? 'Show 3D view' : 'Hide 3D view';
  if (viewer && !hide) requestAnimationFrame(() => viewer.resize());
}
$('ms-3d-toggle').addEventListener('click', () => {
  localStorage.setItem('voronsim.ms3d', localStorage.getItem('voronsim.ms3d') === 'off' ? 'on' : 'off');
  place3d('mainsail');
});
window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));
$('menu-btn').addEventListener('click', () => $('sidebar').classList.toggle('open'));
document.addEventListener('click', (e) => {
  if (!e.target.closest('#sidebar') && !e.target.closest('#menu-btn')) $('sidebar').classList.remove('open');
});

// ================================================================ config editor
const text = $('cfg-text');
const gutter = $('cfg-gutter');
let lastCheck = null;

function loadStoredConfig() {
  let v = null;
  try { v = localStorage.getItem(STORE_KEY); } catch { /* private mode */ }
  if (!v) return DEFAULT_CONFIG;
  const r = addMissingSections(v);
  if (r.added.length) setTimeout(() => logLine(`printer.cfg: added ${r.added.length} missing sections that Mainsail needs: ${r.added.join(' ')}`), 0);
  return r.text;
}
function storeConfig(v) { try { localStorage.setItem(STORE_KEY, v); } catch { /* private mode */ } }

function renderGutter(problems) {
  const n = text.value.split('\n').length;
  const sev = new Map();
  const rank = { error: 3, warning: 2, info: 1 };
  for (const p of problems) if (p.line && (!sev.has(p.line) || rank[p.severity] > rank[sev.get(p.line)])) sev.set(p.line, p.severity);
  gutter.textContent = '';
  const frag = document.createDocumentFragment();
  for (let i = 1; i <= n; i++) {
    const s = sev.get(i);
    if (s) { const sp = document.createElement('span'); sp.className = s[0]; sp.textContent = String(i); frag.append(sp, '\n'); }
    else frag.append(i + '\n');
  }
  gutter.append(frag);
  gutter.scrollTop = text.scrollTop;
}

function renderProblems(problems) {
  const ul = $('cfg-problems');
  ul.textContent = '';
  const c = { error: 0, warning: 0, info: 0 };
  for (const p of problems) c[p.severity]++;
  $('cfg-counts').textContent = `${c.error} errors · ${c.warning} warnings · ${c.info} notes`;
  if (!problems.length) {
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = 'No problems found. Click "Save & restart" to load this config.';
    ul.append(li);
    return;
  }
  for (const p of problems) {
    const li = document.createElement('li');
    li.className = p.severity;
    const sev = document.createElement('span');
    sev.className = 'sev';
    sev.textContent = p.severity.toUpperCase();
    li.append(sev, `Line ${p.line || '?'}: ${p.message}`);
    li.addEventListener('click', () => gotoLine(p.line || 1));
    ul.append(li);
  }
}

function gotoLine(line) {
  showPage('machine');
  const lines = text.value.split('\n');
  let pos = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) pos += lines[i].length + 1;
  text.focus();
  text.setSelectionRange(pos, pos + (lines[line - 1] || '').length);
  const lh = parseFloat(getComputedStyle(text).lineHeight) || 19;
  text.scrollTop = Math.max(0, (line - 4) * lh);
}

function runCheck() {
  lastCheck = checkConfig(text.value);
  renderGutter(lastCheck.problems);
  renderProblems(lastCheck.problems);
  storeConfig(text.value);
  renderBoard();
  renderSize();
  return lastCheck;
}

// printer settings from the current printer.cfg, or null when it has errors
function runCheckQuiet() {
  const c = checkConfig(text.value);
  if (c.problems.some((p) => p.severity === 'error')) return null;
  return printerSettings(c.sections);
}

let checkTimer = 0;
text.addEventListener('input', () => { clearTimeout(checkTimer); checkTimer = setTimeout(runCheck, 250); renderGutter(lastCheck ? lastCheck.problems : []); });
text.addEventListener('scroll', () => { gutter.scrollTop = text.scrollTop; });
text.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') { e.preventDefault(); text.setRangeText('    ', text.selectionStart, text.selectionEnd, 'end'); text.dispatchEvent(new Event('input')); }
});
$('cfg-restart').addEventListener('click', () => { startPrinter(runCheck()); showPage('dashboard'); });
$('cfg-reset').addEventListener('click', () => {
  // stock config at the size of the printer now (250, 300 or 350)
  const s = printerSettings((lastCheck || checkConfig(text.value)).sections);
  const n = v24SizeOf(s.max[0], s.max[1]) || 350;
  const stock = setV24Size(DEFAULT_CONFIG, n).text;
  if (text.value !== stock && !window.confirm(`Replace your changes with the stock Voron 2.4 ${n} config?`)) return;
  text.value = stock; runCheck();
});
$('cfg-open').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (f.size > 2 * 1024 * 1024) { logLine('!! That file is too big for a printer.cfg (over 2 MB).', 'error'); return; }
  text.value = addMissingSections(await f.text()).text; runCheck();
});
$('cfg-download').addEventListener('click', () => download('printer.cfg', text.value));
$('board-dl').addEventListener('click', () => download('printer.cfg', text.value));

// ================================================================ printer size (Machine page)
for (const n of PRINTERS.v24.sizes) { const o = document.createElement('option'); o.value = n; o.textContent = `Voron 2.4 ${n} (${n} x ${n} x ${PRINTERS.v24.z[n]} mm)`; $('size-pick').append(o); }
function renderSize() {
  const s = printerSettings((lastCheck || checkConfig(text.value)).sections);
  const now = v24SizeOf(s.max[0], s.max[1]);
  $('size-now').textContent = now ? `Now: ${now} (${s.max[0]} x ${s.max[1]} x ${s.max[2]} mm)` : `Now: ${s.max[0]} x ${s.max[1]} mm (not a stock size)`;
  if (now && !$('size-pick').dataset.touched) $('size-pick').value = now;
}
$('size-pick').addEventListener('change', () => { $('size-pick').dataset.touched = '1'; });
$('size-set').addEventListener('click', () => {
  const n = Number($('size-pick').value);
  const r = setV24Size(text.value, n);
  text.value = r.text;
  const ul = $('size-changes'); ul.textContent = '';
  for (const c of r.changes) { const li = document.createElement('li'); li.textContent = c; ul.append(li); }
  $('size-changes-sum').textContent = `${r.changes.length} changes for the Voron 2.4 ${n}`;
  $('size-changes-box').hidden = false;
  delete $('size-pick').dataset.touched;
  startPrinter(runCheck());
  logLine(`Printer size: Voron 2.4 ${n} (${r.changes.length} changes in printer.cfg). Klipper restarted.`);
  renderSize();
});

// ================================================================ board swap (Machine page)
function renderBoard() {
  const now = detectBoard(text.value);
  $('board-now').textContent = now ? 'Now: ' + now.name : 'Now: board not known';
  const pick = $('board-pick');
  const b = BOARDS.find((x) => x.id === pick.value) || BOARDS[0];
  $('board-info').textContent = `${b.chip} · ${b.driverText}. ${b.note}`;
  $('board-swap').disabled = !!now && now.id === b.id;
}
for (const b of BOARDS) { const o = document.createElement('option'); o.value = b.id; o.textContent = b.name; $('board-pick').append(o); }
$('board-pick').addEventListener('change', renderBoard);
$('board-swap').addEventListener('click', () => {
  const b = BOARDS.find((x) => x.id === $('board-pick').value);
  const r = swapBoard(text.value, b.id);
  text.value = r.text;
  const ul = $('board-changes'); ul.textContent = '';
  for (const c of r.changes) { const li = document.createElement('li'); li.textContent = c; ul.append(li); }
  $('board-changes-sum').textContent = `${r.changes.length} changes for the ${b.name}`;
  $('board-changes-box').hidden = false;
  startPrinter(runCheck());
  logLine(`Board swap: ${b.name} (${r.changes.length} changes in printer.cfg). Klipper restarted.`);
  renderBoard();
});

function download(name, content) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  a.download = name;
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ================================================================ printer
function startPrinter(check) {
  configErrors = check.problems.filter((p) => p.severity === 'error');
  runToken++;
  printJob = null;
  if (viewer) viewer.pause();
  if (configErrors.length) {
    printer = null;
    logLine(`!! Config error (${configErrors.length}). The printer does not start until you fix it.`, 'error');
    for (const e of configErrors.slice(0, 5)) logLine(`!! Line ${e.line}: ${e.message}`, 'error');
    refreshAll();
    return;
  }
  const s = printerSettings(check.sections);
  lastSettings = s;
  printer = new VirtualPrinter(s, { log: logLine });
  if (viewer) viewer.configure(s);
  { const n = v24SizeOf(s.max[0], s.max[1]); const pn = document.querySelector('.pname'); if (pn) pn.textContent = 'Voron 2.4 ' + (n || `${s.max[0]} x ${s.max[1]}`); }
  bedSize = [s.max[0], s.max[1], s.max[2]];
  if (prep && prep.plate.size.join() !== bedSize.join()) prep.setBedSize(bedSize);
  if (preview) preview.configure(s);
  buildMacros();
  buildTemps();
  logLine('// Klipper state: Ready (simulator). Start with "Home all".', 'ok');
  syncView();
  refreshAll();
}

function restartFirmware() {
  if (!lastCheck) runCheck();
  startPrinter(runCheck());
}

// ================================================================ console
const MAX_LOG = 600;
const logListeners = [];
function logLine(msg, cls) {
  for (const fn of logListeners) { try { fn(msg, cls); } catch (e) { console.error(e); } }
  for (const el of $$('[data-log]')) {
    const div = document.createElement('div');
    if (cls) div.className = cls;
    div.textContent = msg;
    el.prepend(div);
    while (el.childNodes.length > MAX_LOG) el.lastChild.remove();
  }
}
$('log-clear').addEventListener('click', () => { for (const el of $$('[data-log]')) el.textContent = ''; });

const cmdHistory = [];
let histPos = 0;
// Run G-code from a button or the console, then animate the new moves.
function exec(cmd, { echo = true } = {}) {
  cmd = String(cmd).trim();
  if (!cmd) return false;
  const resolved = resolveAlias(cmd);
  if (echo) logLine('> ' + cmd + (resolved !== cmd ? `   (${resolved.split('\n').join(' ; ')})` : ''), 'cmd');
  if (!printer) {
    logLine(configErrors.length ? `!! Printer is not ready: config error. ${configErrors[0].message} (line ${configErrors[0].line})` : '!! Printer is not ready.', 'error');
    return false;
  }
  const tBefore = viewer ? Math.min(viewer.time, printer.time) : printer.time;
  let okRun = true;
  try {
    for (const l of resolved.split('\n')) printer.runLine(l);
  } catch (e) {
    okRun = false;
    lastExecError = e.message;
    if (e instanceof GcodeError) logLine('!! ' + e.message, 'error');
    else { logLine('!! Internal simulator error: ' + e.message, 'error'); console.error(e); }
  }
  if (okRun && echo) logLine('ok', 'ok');
  printJob = null;
  syncView();
  if (viewer && printer.time > tBefore + 0.01) viewer.playFrom(tBefore);
  refreshAll();
  return okRun;
}

for (const form of $$('[data-cmd-form]')) {
  const input = form.querySelector('input');
  form.addEventListener('submit', (e) => { e.preventDefault(); const v = input.value; input.value = ''; if (v.trim()) { cmdHistory.push(v); histPos = cmdHistory.length; } exec(v); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && histPos > 0) { histPos--; input.value = cmdHistory[histPos]; e.preventDefault(); }
    if (e.key === 'ArrowDown') { histPos = Math.min(cmdHistory.length, histPos + 1); input.value = cmdHistory[histPos] || ''; e.preventDefault(); }
  });
}

// command list (datalist for typing + table on the console page)
for (const c of COMMANDS) {
  const o = document.createElement('option');
  o.value = c.name;
  o.label = `${c.gcode.split('\n').join(' ; ')} — ${c.desc}`;
  $('cmd-list').append(o);
  const tr = document.createElement('tr');
  for (const v of [c.name, c.gcode, c.desc]) { const td = document.createElement('td'); td.textContent = v; tr.append(td); }
  tr.title = 'Click to put in the command line';
  tr.addEventListener('click', () => { const i = document.querySelector('#page-console [data-cmd-form] input'); i.value = c.name; i.focus(); });
  $('cmd-table').querySelector('tbody').append(tr);
}

for (const [i, l] of LESSONS.entries()) {
  const o = document.createElement('option');
  o.value = String(i); o.textContent = l.name;
  $('lesson').append(o);
}
$('lesson-run').addEventListener('click', () => {
  const l = LESSONS[Number($('lesson').value)];
  if (!printer) { exec('STATUS'); return; }
  logLine(`// LESSON: ${l.name}. ${l.learn}`, 'info');
  printer.reset();
  printer.log = logLine;
  printJob = null;
  for (const line of l.text.trim().split('\n')) {
    logLine('> ' + line, 'cmd');
    try { printer.runLine(line); logLine('ok', 'ok'); } catch (e) { logLine('!! ' + e.message, 'error'); break; }
  }
  syncView();
  if (viewer) viewer.playFrom(0);
  refreshAll();
});

// ================================================================ dashboard controls
let step = 10;
for (const s of [0.1, 1, 10, 25, 50, 100]) {
  const b = document.createElement('button');
  b.textContent = String(s);
  b.setAttribute('role', 'radio');
  b.classList.toggle('on', s === step);
  b.addEventListener('click', () => { step = s; for (const o of $('steps').children) o.classList.toggle('on', o === b); });
  $('steps').append(b);
}
for (const b of $$('[data-jog]')) {
  b.addEventListener('click', () => {
    const axis = b.dataset.jog[0], sign = b.dataset.jog[1] === '-' ? -1 : 1;
    const f = axis === 'Z' ? 600 : 6000;
    exec(`G91\nG1 ${axis}${sign * step} F${f}\nG90`);
  });
}
$('jog-center').addEventListener('click', () => { if (printer) exec(`G90\nG1 X${printer.s.max[0] / 2} Y${printer.s.max[1] / 2} F6000`); });
$('home-all').addEventListener('click', () => exec('G28'));
$('home-x').addEventListener('click', () => exec('G28 X'));
$('home-y').addEventListener('click', () => exec('G28 Y'));
$('home-z').addEventListener('click', () => exec('G28 Z'));
$('qgl').addEventListener('click', () => exec('QUAD_GANTRY_LEVEL'));
$('th-motors').addEventListener('click', () => exec('M84'));
for (const [id, axis] of [['pos-x', 'X'], ['pos-y', 'Y'], ['pos-z', 'Z']]) {
  $(id).addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const v = parseFloat($(id).value);
    if (Number.isNaN(v)) return;
    exec(`G90\nG1 ${axis}${v} F${axis === 'Z' ? 600 : 6000}`);
    $(id).blur();
  });
  $(id).addEventListener('focus', () => { $(id).dataset.editing = '1'; });
  $(id).addEventListener('blur', () => { delete $(id).dataset.editing; });
}
$('ex-extrude').addEventListener('click', () => extrude(1));
$('ex-retract').addEventListener('click', () => extrude(-1));
function extrude(sign) {
  const len = parseFloat($('ex-len').value) || 0, sp = parseFloat($('ex-speed').value) || 5;
  exec(`M83\nG1 E${sign * len} F${sp * 60}`);
}
$('presets').addEventListener('change', (e) => {
  if (!e.target.value) return;
  const [h, b] = e.target.value.split(',').map(Number);
  exec(`M104 S${h}\nM140 S${b}`);
  e.target.value = '';
});
$('cooldown').addEventListener('click', () => exec('TURN_OFF_HEATERS'));
$('g32').addEventListener('click', () => exec('G32'));
function slider(id, fmt, cmd) {
  const el = $(id);
  el.addEventListener('input', () => { $(id + '-v').textContent = fmt(el.value); });
  el.addEventListener('change', () => exec(cmd(Number(el.value)), { echo: true }));
}
slider('sl-fan', (v) => v + '%', (v) => (v > 0 ? `M106 S${Math.round(v * 2.55)}` : 'M107'));
slider('sl-speed', (v) => v + '%', (v) => `M220 S${v}`);
slider('sl-flow', (v) => v + '%', (v) => `M221 S${v}`);
$('estop').addEventListener('click', () => { if (viewer) viewer.pause(); exec('M112'); });
$('top-restart').addEventListener('click', () => { restartFirmware(); });
$('banner-btn').addEventListener('click', () => { if (configErrors.length) { showPage('machine'); gotoLine(configErrors[0].line || 1); } else restartFirmware(); });

function buildMacros() {
  const box = $('macros');
  box.textContent = '';
  if (!printer) return;
  const head = (t) => { const d = document.createElement('div'); d.className = 'group'; d.textContent = t; box.append(d); };
  const btn = (label, title, cmd, primary) => {
    const b = document.createElement('button');
    b.className = 'btn' + (primary ? ' primary' : '');
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', () => exec(cmd));
    box.append(b);
  };
  head('printer.cfg macros');
  for (const [name, m] of printer.s.macros) {
    if (name.startsWith('_')) continue;
    btn(macroLabel(name), `${name}${m.description ? ' — ' + m.description : ''}`, name, false);
  }
  head('Quick commands');
  btn('Cooldown', 'TURN_OFF_HEATERS', 'TURN_OFF_HEATERS');
  btn('Fan on', 'M106 S255', 'M106 S255');
  btn('Fan off', 'M107', 'M107');
  btn('Where am I', 'GET_POSITION', 'GET_POSITION');
}

// ================================================================ playback
const speedEl = $('pb-speed');
const speedFromSlider = (v) => Math.round(10 ** (v / 100 * 3)); // 1x ... 1000x
function setSpeedUI() {
  const sp = speedFromSlider(Number(speedEl.value));
  $('pb-speed-label').textContent = sp + 'x';
  if (viewer) viewer.speed = sp;
  try { localStorage.setItem(SPEED_KEY, speedEl.value); } catch { /* ignore */ }
}
speedEl.addEventListener('input', setSpeedUI);
try { const v = localStorage.getItem(SPEED_KEY); if (v !== null) speedEl.value = v; } catch { /* ignore */ }
setSpeedUI();

$('pb-play').addEventListener('click', () => {
  if (!viewer) return;
  if (viewer.playing) viewer.pause(); else viewer.play(false);
  refreshAll();
});
$('pb-restart').addEventListener('click', () => { if (viewer) { viewer.pause(); viewer.play(true); refreshAll(); } });
const tl = $('v-slider');
tl.addEventListener('input', () => {
  if (!viewer) return;
  viewer.pause();
  viewer.showTime(viewer.totalTime * Number(tl.value) / 1000);
  refreshAll();
});
$('v-travel').addEventListener('change', (e) => viewer && viewer.setTravelVisible(e.target.checked));
$('v-model').addEventListener('change', (e) => viewer && viewer.setModelVisible(e.target.checked));
$('v-color').addEventListener('change', (e) => { if (viewer) { viewer.colorMode = e.target.value; const t = viewer.time, p = viewer.playing; syncView(); viewer.showTime(t); if (p) viewer.play(false); } });
$('v-reset').addEventListener('click', () => viewer && viewer.resetCamera());
$('v-cam').addEventListener('click', () => viewer && viewer.cameraView());
// Printer colors from the Cosmetics page (same site, kept in localStorage)
function applyCosmetics() {
  let c = null;
  try { c = JSON.parse(localStorage.getItem('voronsim.cosmetics') || 'null'); } catch { c = null; }
  if (c && viewer) viewer.model.setCosmetics(c);
  setAddons(c || {});
  if (cfgLoaded) syncKnomiCfg(c);
  if (printer) { printer.syncAddons(); syncView(); }
}
// KNOMI option on the Cosmetics page: put the KNOMI macros (BIGTREETECH KNOMI.cfg) in printer.cfg,
// or take them out again, then restart the simulated Klipper
let cfgLoaded = false;
function syncKnomiCfg(c) {
  const want = !!(c && c.knomi);
  let r = null, msg = '';
  if (want && !hasKnomi(text.value)) {
    r = addKnomi(text.value);
    if (r.clash) { logLine(`KNOMI: printer.cfg already has its own ${r.clash.join(', ')} macro. Add the KNOMI.cfg macros by hand (rename_existing).`, 'error'); return; }
    msg = 'KNOMI on: the KNOMI macros (BIGTREETECH KNOMI.cfg) were added at the end of printer.cfg. Klipper restarted.';
  } else if (!want && text.value.includes(KNOMI_BEGIN)) {
    r = removeKnomi(text.value);
    msg = 'KNOMI off: the KNOMI macros were taken out of printer.cfg. Klipper restarted.';
  }
  if (!r || !r.changed) return;
  text.value = r.text;
  startPrinter(runCheck());
  logLine(msg);
}
window.addEventListener('storage', (e) => { if (e.key === 'voronsim.cosmetics') applyCosmetics(); });
// Chamber camera for the Mainsail webcam (camera.html in an iframe asks for it)
// and for its "Move camera" panel (place of the camera, saved in this browser)
window.__voronCamera = {
  attach: (canvas) => viewer.attachCamera(canvas),
  places: CAM_PLACES, defaults: CAM_DEFAULT, limits: CAM_LIMITS,
  getOpts: () => ({ ...viewer.camOpts }),
  setOpts: (o) => { const n = saveCamOpts(o); viewer.setCamOpts(n); return n; },
};
$('v-focus').addEventListener('click', focusPrint);

function focusPrint() {
  if (!viewer || !printer) return;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  const s = printer.segments;
  for (let k = 0; k < printer.segInfo.length; k++) {
    if (printer.segInfo[k].type !== 'extrude') continue;
    for (let j = 0; j < 6; j++) { const v = s[k * 6 + j]; mn[j % 3] = Math.min(mn[j % 3], v); mx[j % 3] = Math.max(mx[j % 3], v); }
  }
  if (mn[0] < Infinity) viewer.focus(mn, mx); else viewer.resetCamera();
}

// Give the viewer the full path. The viewer keeps its play time.
function syncView() {
  if (!viewer) return;
  const t = viewer.time, playing = viewer.playing;
  if (!printer) { viewer.setPath([], []); return; }
  viewer.pause();
  const features = printJob && printJob.lineFeats ? segmentFeatures(printer.segInfo, printJob.lineFeats) : null;
  viewer.setPath(printer.segments, printer.segInfo, { width: printer.s.nozzle * 1.125, features, adLog: printer.adLog });
  viewer.totalTime = Math.max(viewer.totalTime, printer.time);
  viewer.showTime(Math.min(t, viewer.totalTime));
  if (playing) viewer.play(false);
}

// ================================================================ status display
function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

// time to show: the playback time, or "now" when nothing plays
function viewTime() {
  if (!printer) return 0;
  if (viewer && viewer.n && viewer.time < viewer.totalTime - 1e-6) return viewer.time;
  return printer.time;
}

function stateAt(t) {
  const h = printer.history;
  const live = { e: printer.heaters.extruder.cur, et: printer.heaters.extruder.target, b: printer.heaters.heater_bed.cur, bt: printer.heaters.heater_bed.target, fan: printer.fan };
  if (!h.length || t >= printer.time - 1e-6) return live;
  let lo = 0, hi = h.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (h[mid].t <= t) lo = mid; else hi = mid - 1; }
  return h[lo];
}

function refreshAll() {
  const chip = $('st-state');
  const banner = $('banner');
  if (!printer) {
    chip.textContent = configErrors.length ? 'Error' : 'Off'; chip.className = 'chip bad';
    banner.hidden = !configErrors.length;
    $('banner-title').textContent = 'Klipper reports: ERROR';
    $('banner-msg').textContent = configErrors.length ? `Config error on line ${configErrors[0].line}: ${configErrors[0].message}` : '';
    $('banner-btn').textContent = 'Open printer.cfg';
    return;
  }
  const t = viewTime();
  const playing = viewer && viewer.playing;
  if (printer.shutdown) { chip.textContent = 'Shutdown'; chip.className = 'chip bad'; }
  else if (playing) { chip.textContent = printJob ? 'Printing' : 'Busy'; chip.className = 'chip busy'; }
  else if (printJob && t < printJob.end - 1e-6) { chip.textContent = 'Paused'; chip.className = 'chip'; }
  else { chip.textContent = 'Ready'; chip.className = 'chip ok'; }
  banner.hidden = !printer.shutdown;
  if (printer.shutdown) {
    $('banner-title').textContent = 'Klipper reports: SHUTDOWN';
    $('banner-msg').textContent = printer.shutdown;
    $('banner-btn').textContent = 'Firmware restart';
  }
  // position
  const pos = viewer && viewer.toolPos && t < printer.time ? viewer.toolPos.map((v, i) => v - printer.base[i]) : printer.gcodePos();
  for (const [id, i] of [['pos-x', 0], ['pos-y', 1], ['pos-z', 2]]) if (!$(id).dataset.editing) $(id).value = pos[i].toFixed(i === 2 ? 2 : 1);
  for (const [id, i] of [['home-x', 0], ['home-y', 1], ['home-z', 2]]) $(id).classList.toggle('homed', printer.homed[i]);
  $('home-all').classList.toggle('homed', printer.homed.every(Boolean));
  $('qgl').classList.toggle('homed', printer.qglApplied);
  // temps
  const st = stateAt(t);
  refreshTemps(st, t);
  $('sl-fan-v').textContent = Math.round(st.fan * 100) + '%';
  if (document.activeElement !== $('sl-fan')) $('sl-fan').value = String(Math.round(st.fan * 100));
  drawChart(t);
  // playback / status card
  $('pb-play').querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
  $('pb-play').querySelector('span').textContent = playing ? 'Pause' : 'Play';
  if (viewer) {
    const total = viewer.totalTime || 0;
    tl.value = String(total ? Math.round(1000 * viewer.time / total) : 1000);
    $('v-label').textContent = `${fmtTime(viewer.time)} / ${fmtTime(total)}`;
  }
  if (printJob) {
    const tp = Math.min(t, printJob.end);
    const f = Math.max(0, Math.min(1, (tp - printJob.start) / Math.max(1e-6, printJob.end - printJob.start)));
    $('st-file').textContent = printJob.name;
    $('st-bar').style.width = (f * 100).toFixed(1) + '%';
    $('st-pct').textContent = (f * 100).toFixed(0) + '%';
    const z = viewer && viewer.toolPos ? viewer.toolPos[2] : 0;
    let layer = 0;
    for (const lz of printJob.layers) { if (lz <= z + 1e-3) layer++; else break; }
    $('st-layer').textContent = `${layer} / ${printJob.layers.length}`;
    $('st-time').textContent = fmtTime(tp - printJob.start);
    $('st-total').textContent = fmtTime(printJob.end - printJob.start);
    let fil = 0;
    if (viewer && viewer.k) { for (let k = Math.min(viewer.k, printer.segInfo.length) - 1; k >= 0; k--) if (printer.segInfo[k].fil !== undefined) { fil = printer.segInfo[k].fil; break; } }
    $('st-fil').textContent = (fil / 1000).toFixed(2) + ' m';
  } else {
    $('st-file').textContent = 'No print';
    $('st-bar').style.width = '0%'; $('st-pct').textContent = '0%';
    $('st-layer').textContent = '-';
    $('st-time').textContent = fmtTime(t);
    $('st-total').textContent = fmtTime(printer.time);
    $('st-fil').textContent = (printer.filamentUsed / 1000).toFixed(2) + ' m';
  }
}

// ================================================================ temperatures (Mainsail style)
const HEATERS = [
  { key: 'extruder', label: 'Extruder', cmd: 'M104', color: '#ff5252', presets: [0, 215, 240, 250, 255] },
  { key: 'heater_bed', label: 'Heater Bed', cmd: 'M140', color: '#40c4ff', presets: [0, 60, 80, 105, 110] },
];
const SENSOR_COLORS = ['#ffd740', '#b388ff', '#69f0ae', '#ff80ab'];
let tempRows = {};
const hidden = new Set();
let series = [];

function sensorValue(sensor, st, t) {
  // simple made-up model: the board warms a little when the bed is hot
  if (sensor.type === 'temperature_mcu') return 36 + (st.b - 25) * 0.07 + Math.sin(t / 60) * 0.3;
  if (sensor.type === 'temperature_host') return 47 + Math.sin(t / 45) * 0.8;
  return 25 + (st.b - 25) * 0.25; // chamber-like sensor
}

function buildTemps() {
  const tb = $('temp-rows');
  tb.textContent = '';
  tempRows = {};
  series = [];
  if (!printer) return;
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  for (const h of HEATERS) {
    if (!printer.heaters[h.key].exists) continue;
    const tr = mk('tr');
    const name = mk('td'); const nm = mk('span', 'tname');
    nm.innerHTML = '<svg><use href="#i-temp"/></svg>';
    nm.firstChild.style.color = h.color;
    nm.append(h.label); name.append(nm);
    const state = mk('td'); const sw = mk('div', 'state'); const stxt = mk('span', '', 'off'); const bar = mk('div', 'pw'); const fill = mk('div'); bar.append(fill); sw.append(stxt, bar); state.append(sw);
    const cur = mk('td', '', '25.0°C');
    const tgt = mk('td'); const box = mk('span', 'target');
    const inp = document.createElement('input'); inp.inputMode = 'decimal'; inp.setAttribute('aria-label', h.label + ' target');
    const sel = document.createElement('select'); sel.setAttribute('aria-label', h.label + ' presets');
    sel.append(new Option('▾', ''));
    for (const v of h.presets) sel.append(new Option(v ? `${v}°C` : 'Off', String(v)));
    sel.addEventListener('change', () => { if (sel.value !== '') exec(`${h.cmd} S${sel.value}`); sel.value = ''; });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { exec(`${h.cmd} S${parseFloat(inp.value) || 0}`); inp.blur(); } });
    inp.addEventListener('focus', () => { inp.dataset.editing = '1'; });
    inp.addEventListener('blur', () => { delete inp.dataset.editing; });
    box.append(inp, sel); tgt.append(box, ' °C');
    tr.append(name, state, cur, tgt);
    tb.append(tr);
    tempRows[h.key] = { stxt, fill, cur, inp };
    series.push({ id: h.key, label: h.label, color: h.color, get: (st) => (h.key === 'extruder' ? st.e : st.b) });
    series.push({ id: h.key + '_t', label: h.label + ' target', color: h.color, dash: true, get: (st) => (h.key === 'extruder' ? st.et : st.bt) });
  }
  printer.s.sensors.forEach((sn, i) => {
    const tr = mk('tr', 'sensor');
    const color = SENSOR_COLORS[i % SENSOR_COLORS.length];
    const name = mk('td'); const nm = mk('span', 'tname');
    nm.innerHTML = '<svg><use href="#i-temp"/></svg>';
    nm.firstChild.style.color = color;
    nm.append(sn.name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
    name.append(nm);
    const cur = mk('td', '', '-');
    tr.append(name, mk('td', '', 'sensor'), cur, mk('td', '', ''));
    tb.append(tr);
    tempRows['sensor_' + sn.name] = { cur };
    series.push({ id: 'sensor_' + sn.name, label: sn.name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), color, get: (st, t) => sensorValue(sn, st, t) });
  });
  const leg = $('chart-legend');
  leg.textContent = '';
  for (const se of series) {
    const l = document.createElement('label');
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !hidden.has(se.id);
    cb.addEventListener('change', () => { if (cb.checked) hidden.delete(se.id); else hidden.add(se.id); drawChart(viewTime()); });
    const i = document.createElement('i'); i.style.background = se.color; if (se.dash) i.style.opacity = '0.5';
    l.append(cb, i, se.label);
    leg.append(l);
  }
}

function refreshTemps(st, t) {
  const ext = tempRows.extruder, bed = tempRows.heater_bed;
  const pw = (cur, tgt, max) => (tgt <= 0 ? 0 : cur < tgt - 1 ? max : Math.min(max, 0.15 + (tgt - 25) / 600));
  const show = (row, cur, tgt, max) => {
    if (!row) return;
    row.cur.textContent = cur.toFixed(1) + '°C';
    const p = pw(cur, tgt, max);
    row.stxt.textContent = tgt > 0 ? Math.round(p * 100) + '%' : 'off';
    row.fill.style.width = (p * 100).toFixed(0) + '%';
    if (!row.inp.dataset.editing) row.inp.value = String(tgt);
  };
  show(ext, st.e, st.et, 1);
  show(bed, st.b, st.bt, printer.s.bedMaxPower);
  for (const sn of printer.s.sensors) {
    const row = tempRows['sensor_' + sn.name];
    if (row) row.cur.textContent = sensorValue(sn, st, t).toFixed(1) + '°C';
  }
}

// temperature chart: last 10 minutes of printer time up to t
const chart = $('tchart');
function drawChart(t) {
  const w = chart.clientWidth, h = chart.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio, 2);
  if (chart.width !== Math.round(w * dpr)) { chart.width = Math.round(w * dpr); chart.height = Math.round(h * dpr); }
  const c = chart.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  const span = 600, t0 = t - span, maxT = 300, padL = 34, padB = 18;
  const X = (tt) => padL + (w - padL - 6) * (tt - t0) / span;
  const Y = (v) => (h - padB) - (h - padB - 6) * Math.max(0, Math.min(maxT, v)) / maxT;
  c.font = '10px sans-serif'; c.fillStyle = '#777'; c.strokeStyle = '#2c2c2c'; c.lineWidth = 1;
  for (let v = 0; v <= maxT; v += 50) { c.beginPath(); c.moveTo(padL, Y(v)); c.lineTo(w - 6, Y(v)); c.stroke(); c.fillText(String(v), 6, Y(v) + 3); }
  for (let m = 10; m >= 0; m -= 2) { const x = X(t - m * 60); c.fillText(m ? `-${m} min` : 'now', Math.min(w - 26, x - 12), h - 4); }
  if (!printer) return;
  const pts = [];
  for (const s of printer.history) if (s.t >= t0 - 2 && s.t <= t) pts.push(s);
  pts.push({ t, ...stateAt(t) });
  for (const se of series) {
    if (hidden.has(se.id)) continue;
    c.beginPath(); c.strokeStyle = se.color; c.globalAlpha = se.dash ? 0.6 : 1; c.lineWidth = se.dash ? 1 : 2; c.setLineDash(se.dash ? [4, 4] : []);
    pts.forEach((s, i) => { const x = X(Math.max(t0, s.t)), y = Y(se.get(s, s.t)); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    c.stroke();
  }
  c.setLineDash([]); c.globalAlpha = 1;
}

// ================================================================ files
// Files are kept in this browser with IndexedDB, so they stay after a reload.
const DB_NAME = 'voronsim', DB_STORE = 'files';
function db() {
  return new Promise((res, rej) => {
    if (!('indexedDB' in window)) { rej(new Error('no IndexedDB')); return; }
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(DB_STORE, { keyPath: 'name' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function dbDo(mode, fn) {
  try {
    const d = await db();
    return await new Promise((res, rej) => {
      const tx = d.transaction(DB_STORE, mode);
      const req = fn(tx.objectStore(DB_STORE));
      tx.oncomplete = () => res(req && req.result);
      tx.onerror = () => rej(tx.error);
    });
  } catch (e) { console.warn('File storage not available:', e.message); return null; }
}
async function loadStoredFiles() {
  const all = await dbDo('readonly', (st) => st.getAll());
  if (all && all.length) { files = all.sort((a, b) => b.added - a.added); renderFiles(); }
}

async function gcodeText(blob, name) {
  if (/\.gz$/i.test(name) && 'DecompressionStream' in window) {
    const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  }
  return await blob.text();
}

function addFile(name, content) {
  name = name.replace(/\.gz$/i, '');
  const f = { name, text: content, size: content.length, lines: content.split('\n').length, added: Date.now() };
  files = files.filter((x) => x.name !== name);
  files.unshift(f);
  renderFiles();
  dbDo('readwrite', (st) => st.put(f));
  return f;
}
function removeFile(f) {
  files = files.filter((x) => x !== f);
  renderFiles();
  dbDo('readwrite', (st) => st['delete'](f.name));
}
function renderFiles() {
  renderHomeFiles();
  const tb = $('file-rows');
  tb.textContent = '';
  if (!files.length) {
    const tr = document.createElement('tr'); const td = document.createElement('td');
    td.colSpan = 4; td.className = 'muted'; td.textContent = 'No files yet. Upload a .gcode file, drag one onto the page, or add a sample print below.';
    tr.append(td); tb.append(tr); return;
  }
  for (const f of files) {
    const tr = document.createElement('tr');
    const cells = [f.name, f.size > 1e6 ? (f.size / 1e6).toFixed(1) + ' MB' : (f.size / 1e3).toFixed(0) + ' kB', f.lines.toLocaleString()];
    for (const v of cells) { const td = document.createElement('td'); td.textContent = v; tr.append(td); }
    const td = document.createElement('td');
    const mk = (label, cls, fn) => { const b = document.createElement('button'); b.className = 'btn small ' + cls; b.textContent = label; b.addEventListener('click', fn); td.append(b, ' '); };
    mk('Print', 'primary', () => printFile(f));
    mk('View', '', () => { const pre = $('gc-preview'); pre.hidden = false; pre.textContent = f.text.split('\n').slice(0, 400).join('\n'); });
    mk('Download', '', () => download(f.name, f.text));
    mk('Remove', '', () => removeFile(f));
    tr.append(td);
    tb.append(tr);
  }
}

async function uploadFiles(list, printAfter) {
  let last = null;
  for (const f of list) {
    if (!/\.(gcode|gco|g|txt)(\.gz)?$/i.test(f.name)) { logLine(`!! ${f.name} is not a G-code file (.gcode).`, 'error'); continue; }
    if (f.size > MAX_FILE) { showGcError(`${f.name} is too big (${(f.size / 1e6).toFixed(0)} MB). Limit is 200 MB.`); continue; }
    last = addFile(f.name, await gcodeText(f, f.name));
    logLine(`// Uploaded ${last.name} (${last.lines.toLocaleString()} lines)`, 'info');
  }
  if (printAfter && last) printFile(last);
}
$('gc-open').addEventListener('change', async (e) => { await uploadFiles([...e.target.files], false); e.target.value = ''; });
$('up-print').addEventListener('change', async (e) => { await uploadFiles([...e.target.files], true); e.target.value = ''; });
$('gc-sample').addEventListener('click', () => {
  const s = printer ? printer.s : { nozzle: 0.4, filament: 1.75, max: [350, 350, 310] };
  addFile('test-cube-20mm.gcode', makeTestCube({ nozzle: s.nozzle, filament: s.filament, cx: s.max[0] / 2, cy: s.max[1] / 2 }));
});

// drag and drop a file anywhere on the page
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer.types || [])].includes('Files')) { dragDepth++; $('dropzone').hidden = false; e.preventDefault(); } });
window.addEventListener('dragover', (e) => { if (!$('dropzone').hidden) e.preventDefault(); });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('dropzone').hidden = true; });
window.addEventListener('drop', async (e) => {
  if ($('dropzone').hidden) return;
  e.preventDefault(); dragDepth = 0; $('dropzone').hidden = true;
  const list = [...e.dataTransfer.files];
  if (list.length === 1 && /\.cfg$/i.test(list[0].name)) { text.value = await list[0].text(); runCheck(); showPage('machine'); return; }
  const models = list.filter(f => /\.(stl|obj)(\.gz)?$/i.test(f.name));
  if (models.length) { showPage('prepare'); await prep.addFiles(models); if (models.length === list.length) return; }
  await uploadFiles(list, false);
  showPage('files');
});

// sample prints (sliced for the stock Voron 2.4 350)
let samples = [];
async function loadSamples() {
  try {
    const r = await fetch('prints/index.json', { cache: 'no-cache' });
    samples = await r.json();
  } catch (e) {
    $('samples').textContent = 'Could not load the sample list. (Open the page from a web server, not as a file.)';
    return;
  }
  renderSamples('all');
}
function renderSamples(cat) {
  const box = $('samples');
  box.textContent = '';
  for (const s of samples) {
    if (cat !== 'all' && s.category !== cat) continue;
    const card = document.createElement('div'); card.className = 'sample';
    const h = document.createElement('h4'); const badge = document.createElement('span');
    badge.className = 'badge ' + s.category; badge.textContent = s.category;
    h.append(s.name, badge);
    const p = document.createElement('p'); p.textContent = s.description;
    const meta = document.createElement('div'); meta.className = 'meta';
    meta.textContent = `By ${s.author} · ${s.license} · ${(s.size / 1e6).toFixed(1)} MB`;
    const acts = document.createElement('div'); acts.className = 'acts';
    const pr = document.createElement('button'); pr.className = 'btn small primary'; pr.textContent = 'Print';
    const add = document.createElement('button'); add.className = 'btn small'; add.textContent = 'Add to my files';
    const get = async (btn) => {
      const old = btn.textContent; btn.textContent = 'Loading…'; btn.disabled = true;
      try {
        const r = await fetch('prints/' + s.file);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return addFile(s.file, await gcodeText(await r.blob(), s.file));
      } catch (e) { showGcError(`Could not load ${s.name}: ${e.message}`); return null; }
      finally { btn.textContent = old; btn.disabled = false; }
    };
    pr.addEventListener('click', async () => { const f = await get(pr); if (f) printFile(f); });
    add.addEventListener('click', () => get(add));
    acts.append(pr, add);
    // the model (STL): open it in Prepare to slice it again, or download it for OrcaSlicer
    if (s.stl) {
      const op = document.createElement('button'); op.className = 'btn small'; op.textContent = 'Open STL in Prepare';
      op.addEventListener('click', () => { showPage('prepare'); const sel = $('prep-sample'); sel.value = s.stl; sel.dispatchEvent(new Event('change')); });
      const dl = document.createElement('button'); dl.className = 'btn small'; dl.textContent = 'Download STL';
      dl.addEventListener('click', async () => {
        const old = dl.textContent; dl.textContent = 'Loading…'; dl.disabled = true;
        try {
          const r = await fetch('prints/' + s.stl);
          if (!r.ok) throw new Error('HTTP ' + r.status);
          let body = r.body;
          if (s.stl.endsWith('.gz') && typeof DecompressionStream !== 'undefined') body = body.pipeThrough(new DecompressionStream('gzip'));
          const blob = new Blob([await new Response(body).arrayBuffer()], { type: 'model/stl' });
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
          a.download = s.stl.split('/').pop().replace(/\.gz$/, '');
          document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        } catch (e) { showGcError(`Could not download ${s.name}: ${e.message}`); }
        finally { dl.textContent = old; dl.disabled = false; }
      });
      acts.append(op, dl);
    }
    if (s.source) {
      const src = document.createElement('a'); src.className = 'btn small'; src.href = s.source; src.target = '_blank'; src.rel = 'noopener';
      src.textContent = 'Source'; src.title = 'Where the model comes from: ' + s.source;
      acts.append(src);
    }
    card.append(h, p, meta, acts);
    box.append(card);
  }
}
for (const b of $$('#sample-filter .chipbtn')) {
  b.addEventListener('click', () => { for (const o of $$('#sample-filter .chipbtn')) o.classList.toggle('on', o === b); renderSamples(b.dataset.cat); });
}

function showStats(obj) {
  const dl = $('gc-stats'); dl.textContent = '';
  for (const [k, v] of Object.entries(obj)) {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    dl.append(dt, dd);
  }
}
function showGcError(msg, lines, lineNo) {
  const box = $('gc-error'); box.hidden = false; box.textContent = msg;
  if (lines && lineNo) {
    const pre = $('gc-preview'); pre.hidden = false; pre.textContent = '';
    for (let i = Math.max(0, lineNo - 15); i < Math.min(lines.length, lineNo + 10); i++) {
      const span = document.createElement('span');
      span.textContent = `${String(i + 1).padStart(7)}  ${lines[i]}\n`;
      if (i + 1 === lineNo) span.className = 'hl';
      pre.append(span);
    }
  }
}

async function printFile(file, { stay = false } = {}) {
  startPrinter(runCheck());
  if (!printer) { showGcError('The printer.cfg has errors, so the printer cannot print. Fix them first.'); return; }
  const token = ++runToken;
  const lines = file.text.split('\n');
  const p = printer;
  p.log = (m, c) => { if (c === 'error') logLine(m, c); };
  $('gc-error').hidden = true; $('gc-preview').hidden = true;
  const t0 = performance.now();
  let i = 0, error = null;
  try {
    for (; i < lines.length; i++) {
      p.runLine(lines[i], i + 1);
      if (i % 5000 === 0) {
        $('gc-bar').style.width = `${(100 * i / lines.length).toFixed(1)}%`;
        await new Promise((res) => setTimeout(res, 0));
        if (token !== runToken) { error = new Error('Stopped.'); break; }
      }
    }
  } catch (e) { error = e; }
  p.log = logLine;
  if (token !== runToken) return;
  $('gc-bar').style.width = `${(100 * i / lines.length).toFixed(1)}%`;
  const layers = new Set();
  for (let k = 0; k < p.segInfo.length; k++) if (p.segInfo[k].type === 'extrude') layers.add(Math.round(p.segments[k * 6 + 5] * 1000) / 1000);
  const filArea = Math.PI * (p.s.filament / 2) ** 2;
  showStats({
    Result: error ? `ERROR at line ${i + 1}` : 'Finished with no errors',
    'Lines run': `${i.toLocaleString()} of ${lines.length.toLocaleString()}`,
    'Print time (estimate)': fmtTime(p.printTime),
    'Total time with heating': fmtTime(p.time),
    'Filament used': `${(p.filamentUsed / 1000).toFixed(2)} m (about ${(p.filamentUsed * filArea / 1000 * 1.04).toFixed(1)} g ABS)`,
    Layers: layers.size.toLocaleString(),
    Moves: p.segInfo.length.toLocaleString(),
    'Simulated in': `${((performance.now() - t0) / 1000).toFixed(1)} s`,
  });
  if (error instanceof GcodeError) {
    showGcError(`Line ${i + 1}: ${lines[i].trim()}\n!! ${error.message}`, lines, i + 1);
    logLine(`!! ${file.name} stopped at line ${i + 1}: ${error.message}`, 'error');
  } else if (error) {
    showGcError('Internal simulator error: ' + error.message); console.error(error);
  }
  printJob = { id: token, name: file.name, size: file.size, start: 0, end: p.time, error: error ? error.message : null, layers: [...layers].sort((a, b) => a - b), lineFeats: lineFeatures(lines) };
  logLine(`// Printing ${file.name}. Use "Playback speed" on the Dashboard to go faster.`, 'info');
  syncView();
  if (!stay) showPage('dashboard');
  if (viewer) { viewer.pause(); viewer.play(true); }
  refreshAll();
}

// ================================================================ print control (pause, resume, cancel)
function jobState() {
  if (!printJob || !printer) return null;
  const t = viewTime();
  const playing = viewer && viewer.playing;
  let state;
  if (printJob.cancelled) state = 'cancelled';
  else if (t >= printJob.end - 1e-6) state = printJob.error ? 'error' : 'complete';
  else state = playing ? 'printing' : 'paused';
  const tp = Math.min(t, printJob.end);
  const elapsed = Math.max(0, tp - printJob.start);
  const progress = Math.max(0, Math.min(1, elapsed / Math.max(1e-6, printJob.end - printJob.start)));
  const z = viewer && viewer.toolPos ? viewer.toolPos[2] : 0;
  let layer = 0;
  for (const lz of printJob.layers) { if (lz <= z + 1e-3) layer++; else break; }
  let fil = 0;
  if (viewer && viewer.k) { for (let k = Math.min(viewer.k, printer.segInfo.length) - 1; k >= 0; k--) if (printer.segInfo[k].fil !== undefined) { fil = printer.segInfo[k].fil; break; } }
  return { id: printJob.id, name: printJob.name, size: printJob.size || 0, state, elapsed, progress: state === 'complete' ? 1 : progress, layer, totalLayers: printJob.layers.length, filament: fil, message: state === 'error' ? printJob.error : '' };
}
function pausePrint() { if (viewer && printJob) { viewer.pause(); logLine('// Print paused', 'info'); refreshAll(); } }
function resumePrint() { if (viewer && printJob && !printJob.cancelled) { viewer.play(false); logLine('// Print resumed', 'info'); refreshAll(); } }
// Stop the print at the time on screen. The rest of the file is dropped.
function cancelPrint() {
  if (!printer || !printJob) return;
  const t = viewTime();
  if (viewer) viewer.pause();
  const st = stateAt(t);
  const k = viewer ? viewer.indexAt(t) : printer.segInfo.length;
  const pos = viewer && viewer.toolPos ? viewer.toolPos : printer.pos;
  printer.segments.length = k * 6;
  printer.segInfo.length = k;
  printer.history = printer.history.filter((h) => h.t <= t);
  if (printer.adLog) { printer.adLog = printer.adLog.filter((a) => a.t <= t); printer.ad = printer.adLog[printer.adLog.length - 1].ad; }
  printer.time = t;
  printer.pos = [pos[0], pos[1], pos[2], printer.pos[3]];
  printer.heaters.extruder.cur = st.e; printer.heaters.extruder.target = 0;
  printer.heaters.heater_bed.cur = st.b; printer.heaters.heater_bed.target = 0;
  printer.fan = 0;
  printJob.end = t;
  printJob.cancelled = true;
  if (viewer) viewer.totalTime = t;
  logLine('// Print cancelled. Heaters and fan are off.', 'info');
  syncView();
  refreshAll();
}

// ================================================================ Moonraker for the real Mainsail
const moonraker = new MoonrakerSim({
  printer: () => printer,
  settings: () => (printer ? printer.s : null),
  sections: () => (lastCheck ? lastCheck.sections : null),
  configErrors: () => configErrors,
  configText: () => text.value,
  saveConfig: (v) => { text.value = v; runCheck(); },
  view: () => {
    const t = viewTime();
    const pos = viewer && viewer.toolPos && t < printer.time - 1e-6 ? viewer.toolPos : printer.pos;
    return { t, pos: [pos[0], pos[1], pos[2], printer.pos[3]], state: stateAt(t), playing: !!(viewer && viewer.playing), speed: printer.feed };
  },
  job: jobState,
  sensorValue,
  files: () => files,
  addFile: (name, content) => addFile(name, content),
  removeFile: (name) => { const f = files.find((x) => x.name === name); if (!f) return false; removeFile(f); return true; },
  printFile: (f) => printFile(f, { stay: true }),
  pause: pausePrint, resume: resumePrint, cancel: cancelPrint,
  restart: () => restartFirmware(),
  estop: () => { if (viewer) viewer.pause(); exec('M112', { echo: false }); },
  exec: (script) => {
    const lines = script.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 1 && /^(FIRMWARE_RESTART|RESTART)$/i.test(lines[0])) { restartFirmware(); return { ok: true }; }
    if (lines.length === 1 && /^(PAUSE)$/i.test(lines[0]) && jobState() && ['printing', 'paused'].includes(jobState().state)) { pausePrint(); return { ok: true }; }
    if (lines.length === 1 && /^(RESUME)$/i.test(lines[0]) && jobState() && ['printing', 'paused'].includes(jobState().state)) { resumePrint(); return { ok: true }; }
    if (lines.length === 1 && /^(CANCEL_PRINT)$/i.test(lines[0]) && jobState() && ['printing', 'paused'].includes(jobState().state)) { cancelPrint(); return { ok: true }; }
    lastExecError = '';
    const ok = exec(script, { echo: false });
    return ok ? { ok: true } : { ok: false, error: lastExecError || 'Printer is not ready' };
  },
  gcodeHelp: () => {
    const out = {};
    if (!printer) return out;
    for (const c of Object.keys(printer.commands)) out[c] = 'Simulated Klipper command';
    for (const [n, m] of printer.s.macros) out[n] = m.description || 'G-Code macro';
    return out;
  },
  onLog: (fn) => logListeners.push(fn),
});
$('ms-reload').addEventListener('click', () => { const f = $('mainsail-frame'); if (f.src) f.contentWindow.location.reload(); else showPage('mainsail'); });
window.__moonraker = {
  connect: (send) => moonraker.connect(send),
  disconnect: (id) => moonraker.disconnect(id),
  message: (id, text) => moonraker.message(id, text),
  http: (method, url, body) => moonraker.http(method, url, body),
};

// ================================================================ real Klipper (Pyodide)
$('cfg-real').addEventListener('click', () => checkWithRealKlipper($('cfg-real-out'), $('cfg-real'), text.value, 'G28\nM114\n', 'printer.cfg (start, then G28 and M114)'));

// ================================================================ start
try {
  viewer = new Viewer($('viewer'));
  applyCosmetics();
  if (new URLSearchParams(location.search).has('debug')) window.__sim = { viewer, exec, get printer() { return printer; }, get prep() { return prep; } };
  // the panels (numbers, temps, chips) update 8 times a second during a move, not every frame
  let lastRefresh = 0;
  viewer.onTick = (t, done) => { const n = performance.now(); if (done || n - lastRefresh > 125) { lastRefresh = n; refreshAll(); } };
} catch (e) {
  console.error(e);
  window.__simError?.('3D view could not start: ' + e.message);
  $('viewer').textContent = '3D view is not available in this browser (WebGL is off). The rest of the simulator works.';
}
setSpeedUI();
text.value = loadStoredConfig();
$('board-pick').value = detectBoard(text.value)?.id || 'octopus';
startPrinter(runCheck());
cfgLoaded = true;
try { syncKnomiCfg(JSON.parse(localStorage.getItem('voronsim.cosmetics') || 'null')); } catch { /* ignore */ }
try {
  preview = initPreview({
    makePrinter: () => { const c = runCheckQuiet(); return c ? new VirtualPrinter(c, { log: () => {} }) : null; },
    onPrint: (job) => printFile(job.file || addFile(job.name, job.gcode)),
    fmtTime,
    getConfig: () => text.value,
  });
  if (lastSettings) preview.configure(lastSettings);
} catch (e) { console.error('Preview page failed', e); window.__simError?.('Preview page failed: ' + e.message); }
try {
  prep = initPrepare({
    size: bedSize, log: logLine,
    onSliced: (name, gcode) => { const f = addFile(name, gcode); showPage('preview'); preview?.load(name, gcode, f); },
    openFiles: () => showPage('files'),
  });
} catch (e) { console.error('Prepare page failed', e); window.__simError?.('Prepare page failed: ' + e.message); }
renderFiles();
loadStoredFiles();
loadSamples();
initOrcaShell();
showPage(location.hash.slice(1) || 'home');
window.__simStarted = true;

// The printer clock runs while nothing plays, so heaters warm up and cool down.
let lastTick = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = (now - lastTick) / 1000;
  lastTick = now;
  if (!printer || printer.shutdown) { refreshAll(); return; }
  if (viewer && viewer.playing) return;
  const atEnd = !viewer || !viewer.n || viewer.time >= viewer.totalTime - 1e-6;
  if (!atEnd) { refreshAll(); return; }
  printer.advanceTime(dt * (viewer ? viewer.speed : 1));
  if (viewer) { viewer.totalTime = printer.time; viewer.time = printer.time; }
  refreshAll();
}, 500);

// ================================================================ Orca-style Home and Project pages
function renderHomeFiles() {
  const ul = $('home-files');
  if (!ul) return;
  ul.textContent = '';
  if (!files.length) { const li = document.createElement('li'); li.className = 'muted'; li.textContent = 'No G-code yet. Slice a model in Prepare.'; ul.append(li); return; }
  for (const f of files.slice(0, 6)) {
    const li = document.createElement('li');
    const sp = document.createElement('span'); sp.textContent = f.name; sp.title = f.name;
    const pv = document.createElement('button'); pv.className = 'btn small'; pv.textContent = 'Preview';
    pv.addEventListener('click', () => { showPage('preview'); preview?.load(f.name, f.text, f); });
    const pr = document.createElement('button'); pr.className = 'btn small primary'; pr.textContent = 'Print';
    pr.addEventListener('click', () => printFile(f));
    li.append(sp, pv, pr); ul.append(li);
  }
}
var homeSamplesDone = false;
function renderHome() {
  renderHomeFiles();
  if (homeSamplesDone) return;
  homeSamplesDone = true;
  fetch('prints/index.json').then(r => r.json()).then((items) => {
    const box = $('home-samples');
    for (const it of items) {
      if (!it.stl) continue;
      const b = document.createElement('button'); b.className = 'btn small'; b.textContent = it.name;
      b.title = `${it.description || ''} (${it.license})`;
      b.addEventListener('click', () => {
        showPage('prepare');
        const sel = $('prep-sample');
        sel.value = it.stl; sel.dispatchEvent(new Event('change'));
      });
      box.append(b);
    }
  }).catch(() => { $('home-samples').textContent = 'Could not load the sample list.'; });
}
var PROJ_KEY = 'voronsim.project';
function renderProject() {
  const dl = $('proj-stats'); dl.textContent = '';
  const objs = prep?.plate?.objects || [];
  const rows = { 'Objects on plate': String(objs.length), 'Sliced G-code files': String(files.length) };
  if (objs.length) rows['Models'] = objs.map(o => o.name).join(', ');
  if (files[0]) rows['Last G-code'] = files[0].name;
  for (const [k, v] of Object.entries(rows)) {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    dl.append(dt, dd);
  }
  $('proj-stl').disabled = !objs.length;
  $('proj-gcode').disabled = !files.length;
}
function initOrcaShell() {
  let proj = {};
  try { proj = JSON.parse(localStorage.getItem(PROJ_KEY) || '{}'); } catch { /* ignore */ }
  $('proj-name').value = proj.name || '';
  $('proj-notes').value = proj.notes || '';
  const save = () => { try { localStorage.setItem(PROJ_KEY, JSON.stringify({ name: $('proj-name').value, notes: $('proj-notes').value })); } catch { /* private mode */ } };
  $('proj-name').addEventListener('input', save);
  $('proj-notes').addEventListener('input', save);
  $('proj-stl').addEventListener('click', () => prep?.plate.downloadSTL());
  $('proj-gcode').addEventListener('click', () => {
    const f = files[0]; if (!f) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([f.text], { type: 'text/plain' }));
    a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('home-open').addEventListener('change', (e) => {
    const list = [...e.target.files]; e.target.value = '';
    if (!list.length) return;
    showPage('prepare'); prep?.addFiles(list);
  });
  // the top bar buttons press the page buttons, and copy their disabled state
  const mirror = (src, dst) => {
    const s = $(src), d = $(dst);
    if (!s || !d) return;
    d.addEventListener('click', () => s.click());
    const sync = () => { d.disabled = s.disabled; d.title = s.title || d.title; };
    new MutationObserver(sync).observe(s, { attributes: true, attributeFilter: ['disabled', 'title'] });
    sync();
  };
  mirror('prep-slice', 'ob-slice');
  mirror('pv-print', 'ob-print');
}
