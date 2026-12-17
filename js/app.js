// Main page logic: dashboard, console, files, config editor, and the 3D playback.
import { DEFAULT_CONFIG } from './default-config.js';
import { checkConfig, printerSettings } from './config.js';
import { VirtualPrinter, GcodeError } from './printer.js';
import { makeTestCube, LESSONS } from './sample-gcode.js';
import { Viewer } from './viewer.js';
import { COMMANDS, resolveAlias, macroLabel } from './commands.js';

const $ = (id) => document.getElementById(id);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const STORE_KEY = 'voronsim.printer.cfg';
const SPEED_KEY = 'voronsim.speed';
const MAX_FILE = 200 * 1024 * 1024;

let viewer = null;
let printer = null;
let configErrors = [];
let files = [];
let printJob = null; // {name, start, end, layers:[z...], lines}
let runToken = 0;

// ================================================================ pages
function showPage(name) {
  if (!$('page-' + name)) name = 'dashboard';
  for (const p of $$('.page')) p.classList.toggle('active', p.id === 'page-' + name);
  for (const a of $$('.nav')) a.classList.toggle('active', a.dataset.page === name);
  $('sidebar').classList.remove('open');
  if (name === 'dashboard' && viewer) viewer.resize();
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
}
window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));
$('menu-btn').addEventListener('click', () => $('sidebar').classList.toggle('open'));
document.addEventListener('click', (e) => {
  if (!e.target.closest('#sidebar') && !e.target.closest('#menu-btn')) $('sidebar').classList.remove('open');
});

// ================================================================ config editor
const text = $('cfg-text');
const gutter = $('cfg-gutter');
let lastCheck = null;

function loadStoredConfig() { try { return localStorage.getItem(STORE_KEY) || DEFAULT_CONFIG; } catch { return DEFAULT_CONFIG; } }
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
  return lastCheck;
}

let checkTimer = 0;
text.addEventListener('input', () => { clearTimeout(checkTimer); checkTimer = setTimeout(runCheck, 250); renderGutter(lastCheck ? lastCheck.problems : []); });
text.addEventListener('scroll', () => { gutter.scrollTop = text.scrollTop; });
text.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') { e.preventDefault(); text.setRangeText('    ', text.selectionStart, text.selectionEnd, 'end'); text.dispatchEvent(new Event('input')); }
});
$('cfg-restart').addEventListener('click', () => { startPrinter(runCheck()); showPage('dashboard'); });
$('cfg-reset').addEventListener('click', () => {
  if (text.value !== DEFAULT_CONFIG && !window.confirm('Replace your changes with the stock config?')) return;
  text.value = DEFAULT_CONFIG; runCheck();
});
$('cfg-open').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (f.size > 2 * 1024 * 1024) { logLine('!! That file is too big for a printer.cfg (over 2 MB).', 'error'); return; }
  text.value = await f.text(); runCheck();
});
$('cfg-download').addEventListener('click', () => download('printer.cfg', text.value));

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
  printer = new VirtualPrinter(s, { log: logLine });
  if (viewer) viewer.configure(s);
  buildMacros();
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
function logLine(msg, cls) {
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
for (const [id, heater] of [['t-ext-t', 'M104'], ['t-bed-t', 'M140']]) {
  $(id).addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    exec(`${heater} S${parseFloat($(id).value) || 0}`);
    $(id).blur();
  });
  $(id).addEventListener('focus', () => { $(id).dataset.editing = '1'; });
  $(id).addEventListener('blur', () => { delete $(id).dataset.editing; });
}
$('presets').addEventListener('change', (e) => {
  if (!e.target.value) return;
  const [h, b] = e.target.value.split(',').map(Number);
  exec(h || b ? `M104 S${h}\nM140 S${b}` : 'TURN_OFF_HEATERS');
  e.target.value = '';
});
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
  viewer.setPath(printer.segments, printer.segInfo, { width: printer.s.nozzle * 1.125 });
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
  $('t-ext').textContent = st.e.toFixed(1) + '°C';
  $('t-bed').textContent = st.b.toFixed(1) + '°C';
  $('t-ext-p').textContent = st.et > 0 ? (st.e < st.et - 1 ? '100%' : 'holding') : 'off';
  $('t-bed-p').textContent = st.bt > 0 ? (st.b < st.bt - 1 ? Math.round(printer.s.bedMaxPower * 100) + '%' : 'holding') : 'off';
  if (!$('t-ext-t').dataset.editing) $('t-ext-t').value = String(st.et);
  if (!$('t-bed-t').dataset.editing) $('t-bed-t').value = String(st.bt);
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
  const span = 600, t0 = t - span, maxT = 300, padL = 34, padB = 16;
  const X = (tt) => padL + (w - padL - 6) * (tt - t0) / span;
  const Y = (v) => (h - padB) - (h - padB - 6) * Math.max(0, v) / maxT;
  c.font = '10px sans-serif'; c.fillStyle = '#777'; c.strokeStyle = '#2c2c2c'; c.lineWidth = 1;
  for (let v = 0; v <= maxT; v += 50) { c.beginPath(); c.moveTo(padL, Y(v)); c.lineTo(w - 6, Y(v)); c.stroke(); c.fillText(String(v), 6, Y(v) + 3); }
  c.fillText('-10 min', padL, h - 3); c.fillText('now', w - 26, h - 3);
  if (!printer) return;
  const hist = printer.history;
  const pts = [];
  for (const s of hist) if (s.t >= t0 - 2 && s.t <= t) pts.push(s);
  const now = stateAt(t);
  pts.push({ t, ...now });
  const line = (key, color, dash) => {
    c.beginPath(); c.strokeStyle = color; c.lineWidth = dash ? 1 : 2; c.setLineDash(dash ? [4, 4] : []);
    pts.forEach((s, i) => { const x = X(Math.max(t0, s.t)), y = Y(s[key]); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    c.stroke(); c.setLineDash([]);
  };
  line('et', 'rgba(255,82,82,.6)', true); line('bt', 'rgba(64,196,255,.6)', true);
  line('e', '#ff5252'); line('b', '#40c4ff');
}

// ================================================================ files
function addFile(name, content) {
  files = files.filter((f) => f.name !== name);
  files.unshift({ name, text: content, size: content.length, lines: content.split('\n').length });
  renderFiles();
}
function renderFiles() {
  const tb = $('file-rows');
  tb.textContent = '';
  if (!files.length) {
    const tr = document.createElement('tr'); const td = document.createElement('td');
    td.colSpan = 4; td.className = 'muted'; td.textContent = 'No files. Upload a .gcode file or make a test cube.';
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
    mk('Delete', '', () => { files = files.filter((x) => x !== f); renderFiles(); });
    tr.append(td);
    tb.append(tr);
  }
}
$('gc-open').addEventListener('change', async (e) => {
  for (const f of e.target.files) {
    if (f.size > MAX_FILE) { showGcError(`${f.name} is too big (${(f.size / 1e6).toFixed(0)} MB). Limit is 200 MB.`); continue; }
    addFile(f.name, await f.text());
  }
  e.target.value = '';
});
$('gc-sample').addEventListener('click', () => {
  const s = printer ? printer.s : { nozzle: 0.4, filament: 1.75, max: [350, 350, 310] };
  addFile('test-cube-20mm.gcode', makeTestCube({ nozzle: s.nozzle, filament: s.filament, cx: s.max[0] / 2, cy: s.max[1] / 2 }));
});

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

async function printFile(file) {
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
  printJob = { name: file.name, start: 0, end: p.time, layers: [...layers].sort((a, b) => a - b) };
  logLine(`// Printing ${file.name}. Use "Playback speed" on the Dashboard to go faster.`, 'info');
  syncView();
  showPage('dashboard');
  if (viewer) { viewer.pause(); viewer.play(true); }
  refreshAll();
}

// ================================================================ start
try {
  viewer = new Viewer($('viewer'));
  if (new URLSearchParams(location.search).has('debug')) window.__sim = { viewer, get printer() { return printer; } };
  viewer.onTick = () => refreshAll();
} catch (e) {
  console.error(e);
  $('viewer').textContent = '3D view is not available in this browser (WebGL is off). The rest of the simulator works.';
}
setSpeedUI();
text.value = loadStoredConfig();
startPrinter(runCheck());
showPage(location.hash.slice(1) || 'dashboard');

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
