// Main page logic: wires the editor, console, G-code runner and 3D view together.
import { DEFAULT_CONFIG } from './default-config.js';
import { checkConfig, printerSettings } from './config.js';
import { VirtualPrinter, GcodeError } from './printer.js';
import { makeTestCube, LESSONS } from './sample-gcode.js';
import { Viewer } from './viewer.js';

const $ = (id) => document.getElementById(id);
const STORE_KEY = 'voronsim.printer.cfg';
const MAX_FILE = 200 * 1024 * 1024;

let viewer = null;
let printer = null;
let configErrors = []; // errors of the config the printer runs now
let gcodeText = '';
let runToken = 0;

// ---------------------------------------------------------------- tabs
for (const t of document.querySelectorAll('.tab')) {
  t.addEventListener('click', () => {
    for (const o of document.querySelectorAll('.tab')) { o.classList.toggle('active', o === t); o.setAttribute('aria-selected', o === t); }
    for (const p of document.querySelectorAll('.tabpane')) p.classList.toggle('active', p.id === 'tab-' + t.dataset.tab);
  });
}
function showTab(name) { document.querySelector(`.tab[data-tab="${name}"]`).click(); }

// ---------------------------------------------------------------- editor
const text = $('cfg-text');
const gutter = $('cfg-gutter');
let lastCheck = null;

function loadStoredConfig() {
  try { return localStorage.getItem(STORE_KEY) || DEFAULT_CONFIG; } catch { return DEFAULT_CONFIG; }
}
function storeConfig(v) { try { localStorage.setItem(STORE_KEY, v); } catch { /* private mode */ } }

function renderGutter(problems) {
  const n = text.value.split('\n').length;
  const sev = new Map();
  const rank = { error: 3, warning: 2, info: 1 };
  for (const p of problems) {
    if (!p.line) continue;
    if (!sev.has(p.line) || rank[p.severity] > rank[sev.get(p.line)]) sev.set(p.line, p.severity);
  }
  gutter.textContent = '';
  const frag = document.createDocumentFragment();
  for (let i = 1; i <= n; i++) {
    const s = sev.get(i);
    if (s) {
      const sp = document.createElement('span');
      sp.className = s[0];
      sp.textContent = String(i);
      frag.append(sp, '\n');
    } else frag.append(i + '\n');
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
  if (e.key === 'Tab') { // insert 4 spaces instead of leaving the editor
    e.preventDefault();
    const s = text.selectionStart;
    text.setRangeText('    ', s, text.selectionEnd, 'end');
    text.dispatchEvent(new Event('input'));
  }
});

$('cfg-restart').addEventListener('click', () => { const r = runCheck(); startPrinter(r); showTab('console'); });
$('cfg-reset').addEventListener('click', () => {
  if (text.value !== DEFAULT_CONFIG && !confirmReplace()) return;
  text.value = DEFAULT_CONFIG; runCheck();
});
$('cfg-open').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 2 * 1024 * 1024) { alertMsg('That file is too big for a printer.cfg (over 2 MB).'); return; }
  text.value = await f.text();
  runCheck();
});
$('cfg-download').addEventListener('click', () => download('printer.cfg', text.value));

function confirmReplace() {
  return window.confirm('Replace your changes with the stock config?');
}
function alertMsg(m) { logLine(m, 'error'); showTab('console'); }

function download(name, content) {
  const blob = new Blob([content], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------------------------------------------------------------- printer
function startPrinter(check) {
  configErrors = check.problems.filter((p) => p.severity === 'error');
  runToken++;
  if (configErrors.length) {
    printer = null;
    logLine(`!! Config error (${configErrors.length}). The printer does not start until you fix it:`, 'error');
    for (const e of configErrors.slice(0, 5)) logLine(`!! Line ${e.line}: ${e.message}`, 'error');
    if (configErrors.length > 5) logLine(`!! ... and ${configErrors.length - 5} more. See the printer.cfg tab.`, 'error');
    updateStatus();
    return;
  }
  const s = printerSettings(check.sections);
  printer = new VirtualPrinter(s, { log: logLine, onChange: () => {} });
  if (viewer) { viewer.setVolume(s.max[0], s.max[1], s.max[2]); viewer.setPath([], []); }
  logLine('// Klipper state: Ready (simulator). Type HELP for commands. Start with G28.', 'ok');
  updateStatus();
  refreshView();
}

function fmtTime(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

function setPill(id, txt, cls) { const el = $(id); el.textContent = txt; el.className = 'pill' + (cls ? ' ' + cls : ''); }

function updateStatus() {
  if (!printer) {
    setPill('st-state', configErrors.length ? 'Config error' : 'Off', 'bad');
    return;
  }
  const st = printer.status();
  setPill('st-state', st.shutdown ? 'Shutdown' : 'Ready', st.shutdown ? 'bad' : 'ok');
  const homed = ['X', 'Y', 'Z'].filter((a, i) => st.homed[i]).join('');
  setPill('st-homed', 'Homed: ' + (homed || 'none') + (st.qgl ? ' · QGL' : ''), homed === 'XYZ' ? 'ok' : '');
  const g = st.gcodePos;
  setPill('st-pos', `X${g[0].toFixed(1)} Y${g[1].toFixed(1)} Z${g[2].toFixed(2)}`);
  setPill('st-ext', `Hotend ${st.extruder.cur.toFixed(0)}°/${st.extruder.target.toFixed(0)}`, st.extruder.cur > 50 ? 'hot' : '');
  setPill('st-bed', `Bed ${st.bed.cur.toFixed(0)}°/${st.bed.target.toFixed(0)}`, st.bed.cur > 45 ? 'hot' : '');
  setPill('st-fan', `Fan ${Math.round(st.fan * 100)}%`);
  setPill('st-time', `Time ${fmtTime(st.time)}`);
}

// ---------------------------------------------------------------- console
const logEl = $('log');
const MAX_LOG = 1500;
function logLine(msg, cls) {
  const div = document.createElement('div');
  if (cls) div.className = cls;
  div.textContent = msg;
  logEl.append(div);
  while (logEl.childNodes.length > MAX_LOG) logEl.firstChild.remove();
  logEl.scrollTop = logEl.scrollHeight;
}

const history = [];
let histPos = 0;
function sendCommand(cmd) {
  cmd = cmd.trim();
  if (!cmd) return;
  history.push(cmd); histPos = history.length;
  logLine('> ' + cmd, 'cmd');
  if (!printer) {
    logLine(configErrors.length ? `!! Printer is not ready: config error. ${configErrors[0].message} (line ${configErrors[0].line})` : '!! Printer is not ready.', 'error');
    return;
  }
  try {
    for (const l of cmd.split('\n')) printer.runLine(l);
    logLine('ok', 'ok');
  } catch (e) {
    if (e instanceof GcodeError) logLine('!! ' + e.message, 'error');
    else { logLine('!! Internal simulator error: ' + e.message, 'error'); console.error(e); }
  }
  updateStatus();
  refreshView();
}

$('cmd-form').addEventListener('submit', (e) => { e.preventDefault(); const v = $('cmd').value; $('cmd').value = ''; sendCommand(v); });
$('cmd').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp' && histPos > 0) { histPos--; $('cmd').value = history[histPos]; e.preventDefault(); }
  if (e.key === 'ArrowDown') { histPos = Math.min(history.length, histPos + 1); $('cmd').value = history[histPos] || ''; e.preventDefault(); }
});

const QUICK = [
  ['G28', 'Home all axes'], ['QUAD_GANTRY_LEVEL', 'Level the gantry'], ['G32', 'Home + level + park (macro)'],
  ['M104 S240', 'Hotend to 240 (ABS)'], ['M140 S100', 'Bed to 100 (ABS)'], ['M109 S240', 'Wait for hotend'],
  ['G1 X175 Y175 Z10 F6000', 'Move to center'], ['G91\nG1 E10 F300\nG90', 'Extrude 10 mm'],
  ['M105', 'Temperatures'], ['M114', 'Position'], ['M84', 'Motors off'], ['TURN_OFF_HEATERS', 'Heaters off'],
  ['FIRMWARE_RESTART', 'Restart'], ['HELP', 'All commands'],
];
for (const [c, title] of QUICK) {
  const b = document.createElement('button');
  b.textContent = c.split('\n').join(' ; ');
  b.title = title;
  b.addEventListener('click', () => sendCommand(c));
  $('quick').append(b);
}
for (const [i, l] of LESSONS.entries()) {
  const o = document.createElement('option');
  o.value = String(i);
  o.textContent = l.name;
  $('lesson').append(o);
}
$('lesson-run').addEventListener('click', () => {
  const l = LESSONS[Number($('lesson').value)];
  if (!printer) { sendCommand('STATUS'); return; }
  logLine(`// LESSON: ${l.name}. ${l.learn}`, 'info');
  printer.reset();
  printer.log = logLine;
  for (const line of l.text.trim().split('\n')) {
    logLine('> ' + line, 'cmd');
    try { printer.runLine(line); logLine('ok', 'ok'); } catch (e) { logLine('!! ' + e.message, 'error'); break; }
  }
  updateStatus();
  refreshView();
});

// ---------------------------------------------------------------- G-code files
function setGcode(textValue, name) {
  gcodeText = textValue;
  const lines = textValue.split('\n');
  $('gc-run').disabled = false;
  $('gc-error').hidden = true;
  showStats({ File: name, Lines: lines.length.toLocaleString() });
  $('gc-preview').textContent = lines.slice(0, 300).join('\n') + (lines.length > 300 ? '\n...' : '');
}

$('gc-open').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > MAX_FILE) { showError(`File is too big (${(f.size / 1e6).toFixed(0)} MB). Limit is 200 MB.`); return; }
  setGcode(await f.text(), f.name);
});
$('gc-sample').addEventListener('click', () => {
  const s = printer ? printer.s : { nozzle: 0.4, filament: 1.75, max: [350, 350, 310] };
  const g = makeTestCube({ nozzle: s.nozzle, filament: s.filament, cx: s.max[0] / 2, cy: s.max[1] / 2 });
  setGcode(g, 'test-cube.gcode (made by the simulator)');
});
$('gc-stop').addEventListener('click', () => { runToken++; });
$('gc-run').addEventListener('click', runFile);

function showStats(obj) {
  const dl = $('gc-stats');
  dl.textContent = '';
  for (const [k, v] of Object.entries(obj)) {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    dl.append(dt, dd);
  }
}
function showError(msg, lines, lineNo) {
  const box = $('gc-error');
  box.hidden = false;
  box.textContent = msg;
  if (lines && lineNo) {
    const pre = $('gc-preview');
    pre.textContent = '';
    const from = Math.max(0, lineNo - 15), to = Math.min(lines.length, lineNo + 10);
    for (let i = from; i < to; i++) {
      const span = document.createElement('span');
      span.textContent = `${String(i + 1).padStart(7)}  ${lines[i]}\n`;
      if (i + 1 === lineNo) span.className = 'hl';
      pre.append(span);
    }
  }
}

async function runFile() {
  const r = runCheck();
  startPrinter(r);
  if (!printer) { showError('The printer.cfg has errors, so the printer cannot run the file. Fix them first.'); showTab('cfg'); return; }
  const token = ++runToken;
  const lines = gcodeText.split('\n');
  const p = printer;
  p.log = (m, c) => { if (c === 'error') logLine(m, c); }; // keep the console quiet during a file run
  $('gc-error').hidden = true;
  $('gc-run').disabled = true; $('gc-stop').disabled = false;
  const t0 = performance.now();
  let i = 0, error = null, layers = new Set();
  const CHUNK = 5000;
  try {
    for (; i < lines.length; i++) {
      p.runLine(lines[i], i + 1);
      if (i % CHUNK === 0) {
        $('gc-bar').style.width = `${(100 * i / lines.length).toFixed(1)}%`;
        await new Promise((res) => setTimeout(res, 0));
        if (token !== runToken) { error = new Error('Stopped by user.'); break; }
      }
    }
  } catch (e) {
    error = e;
  }
  $('gc-bar').style.width = `${(100 * i / lines.length).toFixed(1)}%`;
  for (let k = 0; k < p.segInfo.length; k++) if (p.segInfo[k].type === 'extrude') layers.add(Math.round(p.segments[k * 6 + 5] * 100));
  const st = p.status();
  const filArea = Math.PI * (p.s.filament / 2) ** 2;
  showStats({
    Result: error ? (error instanceof GcodeError ? `ERROR at line ${i + 1}` : error.message) : 'Finished with no errors',
    'Lines run': `${Math.min(i + (error ? 0 : 0), lines.length).toLocaleString()} of ${lines.length.toLocaleString()}`,
    'Print time (estimate)': fmtTime(st.printTime),
    'Total time incl. heating': fmtTime(st.time),
    'Filament used': `${(st.filament / 1000).toFixed(2)} m (${(st.filament * filArea / 1000 * 1.04).toFixed(1)} g ABS)`,
    Layers: layers.size.toLocaleString(),
    Moves: p.segInfo.length.toLocaleString(),
    'Run time in browser': `${((performance.now() - t0) / 1000).toFixed(1)} s`,
  });
  if (error instanceof GcodeError) {
    showError(`Line ${i + 1}: ${lines[i].trim()}\n!! ${error.message}`, lines, i + 1);
    logLine(`!! File stopped at line ${i + 1}: ${error.message}`, 'error');
  } else if (error && !(error.message === 'Stopped by user.')) {
    showError('Internal simulator error: ' + error.message);
    console.error(error);
  }
  p.log = logLine;
  $('gc-run').disabled = false; $('gc-stop').disabled = true;
  updateStatus();
  refreshView(true);
}

// ---------------------------------------------------------------- 3D view
const slider = $('v-slider');
let playing = 0;
function refreshView(focus) {
  if (!viewer) return;
  if (!printer) { viewer.setPath([], []); updateSlider(); return; }
  viewer.setPath(printer.segments, printer.segInfo);
  slider.max = String(printer.segInfo.length);
  slider.value = slider.max;
  viewer.setToolhead(printer.pos[0], printer.pos[1], printer.pos[2]);
  updateSlider();
  if (focus) {
    const ext = [];
    for (let k = 0; k < printer.segInfo.length; k++) if (printer.segInfo[k].type === 'extrude') ext.push(k);
    if (ext.length) {
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (const k of ext) for (let j = 0; j < 6; j++) { const v = printer.segments[k * 6 + j]; mn[j % 3] = Math.min(mn[j % 3], v); mx[j % 3] = Math.max(mx[j % 3], v); }
      viewer.focus(mn, mx);
    }
  }
}
function updateSlider() {
  const k = Number(slider.value), n = Number(slider.max);
  let label = `${k.toLocaleString()} / ${n.toLocaleString()}`;
  if (printer && k > 0 && printer.segInfo[k - 1]) {
    const inf = printer.segInfo[k - 1];
    label += ` · Z${printer.segments[(k - 1) * 6 + 5].toFixed(2)}` + (inf.line ? ` · line ${inf.line}` : '');
  }
  $('v-label').textContent = label;
}
slider.addEventListener('input', () => { viewer && viewer.showUpTo(Number(slider.value)); updateSlider(); });
$('v-play').addEventListener('click', () => {
  if (playing) { cancelAnimationFrame(playing); playing = 0; $('v-play').textContent = '▶'; return; }
  const n = Number(slider.max);
  if (!n) return;
  if (Number(slider.value) >= n) slider.value = '0';
  const step = Math.max(1, Math.round(n / 600));
  $('v-play').textContent = '❚❚';
  const tick = () => {
    slider.value = String(Math.min(n, Number(slider.value) + step));
    viewer.showUpTo(Number(slider.value));
    updateSlider();
    if (Number(slider.value) < n) playing = requestAnimationFrame(tick);
    else { playing = 0; $('v-play').textContent = '▶'; }
  };
  playing = requestAnimationFrame(tick);
});
$('v-travel').addEventListener('change', (e) => viewer && viewer.setTravelVisible(e.target.checked));
$('v-color').addEventListener('change', (e) => { if (viewer) { viewer.colorMode = e.target.value; refreshView(); } });
$('v-reset').addEventListener('click', () => viewer && viewer.resetCamera());
$('v-clear').addEventListener('click', () => { if (printer) { printer.segments = []; printer.segInfo = []; } refreshView(); });

// ---------------------------------------------------------------- start
try {
  viewer = new Viewer($('viewer'));
} catch (e) {
  $('viewer').textContent = '3D view is not available in this browser (WebGL is off). The rest of the simulator works.';
}
text.value = loadStoredConfig();
startPrinter(runCheck());
setInterval(() => { if (printer) updateStatus(); }, 1000);
