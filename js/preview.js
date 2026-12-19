// "Preview" page, made like the OrcaSlicer preview. Source used (OrcaSlicer, AGPL-3.0):
//  - src/slic3r/GUI/GCodeViewer.cpp: the view types and their order (update_by_mode), the legend
//    (render_legend: columns "Line Type / Time / % / Usage / Display", the Travel row, the option rows
//    Retract / Unretract / Wipe / Seams, "Total estimation", time format short_time, weight format
//    format_compact_weight), the move properties window (Type, Line Type, Width, ... Time).
//  - src/libvgcode/src/ViewerImpl.cpp: the line type and option colors. ColorRange.hpp: the 11 range colors.
//  - src/slic3r/GUI/IMSlider.cpp: the layer slider (two handles, one-layer mode, right-click menu:
//    Add Pause, Add Custom G-code, Jump to layer; edit and delete of the marks).
// Times come from the virtual printer (the same simulator the Device tab uses), not from Orca's estimator.
import * as THREE from '../vendor/three.bundle.min.js';
import { Viewer } from './viewer.js';
import { FEATURES, FEATURE_ORDER, lineFeatures, segmentFeatures } from './features.js';
import { checkWithRealKlipper } from './real-ui.js';
import { shared } from './orca/state.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// libvgcode ColorRange.hpp DEFAULT_RANGES_COLORS (low -> high)
const RANGE = [0x0b2c7a, 0x135985, 0x1c8891, 0x04d60f, 0xaaf200, 0xfcf903, 0xf5ce0a, 0xe38820, 0xd16830, 0xc2523c, 0x942616];
// libvgcode ViewerImpl.cpp DEFAULT_OPTIONS_COLORS
const OPT = {
  travel: { label: 'Travel', color: 0x38489b },
  wipe: { label: 'Wipe', color: 0xffff00 },
  retract: { label: 'Retract', color: 0xcd22d6 },
  unretract: { label: 'Unretract', color: 0x49adcf },
  seam: { label: 'Seams', color: 0xe6e6e6 },
};
// GCodeViewer::update_by_mode: the order of the view type list. title = legend title, d = decimals.
const VIEWS = [
  { id: 'summary', name: 'Summary' },
  { id: 'type', name: 'Line Type' },
  { id: 'filament', name: 'Filament' },
  { id: 'speed', name: 'Speed', title: 'Speed (mm/s)', d: 0, travel: true, detail: 'Speed: ' },
  { id: 'aspeed', name: 'Actual Speed', title: 'Actual Speed (mm/s)', d: 0, travel: true, detail: 'Speed: ' },
  { id: 'accel', name: 'Acceleration', title: 'Acceleration (mm/s²)', d: 0, travel: true, detail: 'Acceleration: ' },
  { id: 'jerk', name: 'Jerk', title: 'Jerk (mm/s)', d: 1, travel: true, detail: 'Jerk: ' },
  { id: 'height', name: 'Layer Height', title: 'Layer height (mm)', d: 2, detail: 'Height: ' },
  { id: 'width', name: 'Line Width', title: 'Line width (mm)', d: 2, detail: 'Width: ' },
  { id: 'flow', name: 'Flow', title: 'Volumetric flow rate (mm³/s)', d: 2, detail: 'Flow: ' },
  { id: 'aflow', name: 'Actual Flow', title: 'Actual volumetric flow rate (mm³/s)', d: 2, detail: 'Flow: ' },
  { id: 'ltime', name: 'Layer Time', title: 'Layer Time', d: 1, detail: 'Layer Time: ' },
  { id: 'ltlog', name: 'Layer Time (log)', title: 'Layer Time (log)', d: 1, log: true, detail: 'Layer Time: ' },
  { id: 'fan', name: 'Fan Speed', title: 'Fan speed (%)', d: 0, detail: 'Fan: ' },
  { id: 'temp', name: 'Temperature', title: 'Temperature (℃)', d: 0, detail: 'Temperature: ' },
  { id: 'pa', name: 'Pressure Advance', title: 'Pressure Advance', d: 3, detail: 'PA: ', dd: 4 },
];
const VIEW = Object.fromEntries(VIEWS.map((v) => [v.id, v]));
const VIEW_KEY = 'voronsim.preview.view';
const OPT_KEY = 'voronsim.preview.options';
const PALETTE_N = RANGE.length;

function rangeColor(f) {
  f = Math.max(0, Math.min(1, f)) * (PALETTE_N - 1);
  const i = Math.min(PALETTE_N - 2, Math.floor(f)), t = f - i;
  const a = RANGE[i], b = RANGE[i + 1];
  const ch = (sh) => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

// libslic3r Utils.hpp short_time(get_time_dhms(t))
export function shortTime(sec) {
  if (!(sec > 0)) return '0s';
  let s = sec;
  let d = Math.floor(s / 86400); s -= d * 86400;
  let h = Math.floor(s / 3600); s -= h * 3600;
  let m = Math.floor(s / 60); s -= m * 60;
  const S = Math.floor(s);
  if (d + h > 0 && S >= 30) { if (++m === 60) { m = 0; if (++h === 24) { h = 0; d++; } } }
  if (d > 0) return `${d}d${h}h${m}m`;
  if (h > 0) return `${h}h${m}m`;
  if (m > 0) return `${m}m${S}s`;
  if (S >= 1) return `${S}s`;
  return '<1s';
}
// GCodeViewer.cpp format_compact_weight / format_percent / format_compact_count / format_distance
const fmtG = (g) => (g >= 1000 ? `${(g / 1000).toFixed(2)}kg` : `${g.toFixed(2)}g`);
const fmtPct = (p) => (p === 0 ? '0' : p > 0.001 ? (p * 100).toFixed(1) : '<0.1');
const fmtCount = (n) => {
  if (n < 1000) return String(n);
  const suf = ['', 'K', 'M', 'B']; let i = 0, div = 1;
  while (i + 1 < suf.length && n / div >= 1000) { div *= 1000; i++; }
  const whole = Math.floor(n / div), tenths = Math.floor((n % div) * 10 / div);
  return whole + (tenths ? '.' + tenths : '') + suf[i];
};
const fmtDist = (mm) => (Math.abs(mm) < 1000 ? `${mm.toFixed(0)}mm` : `${(mm / 1000).toFixed(2)}m`);

function eyeButton(visible, onClick) {
  const b = el('button', 'oeye'); b.type = 'button';
  const img = el('img'); img.alt = ''; img.src = `img/orca/${visible ? 'design_eye' : 'design_eye_off'}.svg`;
  b.append(img); b.title = visible ? 'Hide' : 'Show';
  b.addEventListener('click', onClick);
  return b;
}

export function initPreview({ makePrinter, onPrint, fmtTime, getConfig }) {
  let viewer = null;
  let job = null; // { name, gcode, lines, file, printer, feats, error, ... }
  const hidden = new Set();
  let token = 0;
  let mode = localStorage.getItem(VIEW_KEY) || 'type';
  if (!VIEW[mode]) mode = 'type';
  let opts = { travel: false, retract: false, unretract: false, wipe: false, seam: false };
  try { Object.assign(opts, JSON.parse(localStorage.getItem(OPT_KEY) || '{}')); } catch { /* ignore */ }
  let oneLayer = false;
  let propsOpen = false;
  let markers = null; // THREE.Points for retract / unretract / wipe / seam
  const saveOpts = () => { try { localStorage.setItem(OPT_KEY, JSON.stringify(opts)); } catch { /* private mode */ } };

  function ensureViewer() {
    if (viewer) return viewer;
    viewer = new Viewer($('preview-view'));
    viewer.setModelVisible(false);
    viewer.colorMode = 'type';
    viewer.showTravel = opts.travel;
    viewer.travelColor = OPT.travel.color;
    viewer.scene.background.setHex(0x2b2b2f);
    return viewer;
  }

  // ---------------------------------------------------------------- per-move values for the view types
  function computeValues() {
    const p = job.printer, info = p.segInfo, sg = p.segments, n = info.length;
    const filArea = Math.PI * (p.s.filament / 2) ** 2;
    // layer of every move, and layer heights / times
    const layerOf = new Int32Array(n);
    const lz = [], lt = [];
    let lastZ = 0, L = -1;
    for (let i = 0; i < n; i++) {
      if (info[i].type === 'extrude') {
        const z = sg[i * 6 + 5];
        if (Math.abs(z - lastZ) > 1e-4) {
          if (z > lastZ || L < 0) { L++; lz.push(z); lt.push(info[i].t0); } else lz[L] = z;
          lastZ = z;
        }
      }
      layerOf[i] = Math.max(0, L);
    }
    const lh = lz.map((z, k) => (k ? z - lz[k - 1] : z));
    const ltime = lt.map((t, k) => (k + 1 < lt.length ? lt[k + 1] : p.time) - t);
    // fan, temperature, pressure advance, ;WIDTH: and ;HEIGHT: from the G-code lines
    const N = job.lines.length + 2;
    const fanAt = new Float32Array(N), tempAt = new Float32Array(N), paAt = new Float32Array(N);
    const wAt = new Float32Array(N), hAt = new Float32Array(N);
    let pa = 0;
    const cfgPa = /^\s*pressure_advance\s*[:=]\s*([\d.]+)/m.exec(getConfig?.() || '');
    if (cfgPa) pa = +cfgPa[1];
    let fan = 0, temp = 0, w = 0, h = 0;
    for (let k = 0; k < job.lines.length; k++) {
      const l = job.lines[k];
      if (l[0] === ';') {
        if (l.startsWith(';WIDTH:')) w = parseFloat(l.slice(7)) || 0;
        else if (l.startsWith(';HEIGHT:')) h = parseFloat(l.slice(8)) || 0;
      } else if (l.length > 2) {
        const c = l.trimStart().toUpperCase();
        if (c.startsWith('M106')) { const m = /S([\d.]+)/i.exec(l); fan = m ? Math.min(100, +m[1] / 2.55) : 100; }
        else if (c.startsWith('M107')) fan = 0;
        else if (c.startsWith('M104') || c.startsWith('M109')) { const m = /S([\d.]+)/i.exec(l); if (m) temp = +m[1]; }
        else if (c.startsWith('SET_PRESSURE_ADVANCE')) { const m = /ADVANCE=([\d.]+)/i.exec(l); if (m) pa = +m[1]; }
        else if (c.startsWith('M900')) { const m = /K([\d.]+)/i.exec(l); if (m) pa = +m[1]; }
        else if (c.startsWith('SET_FAN_SPEED') && /FAN=fan\b/i.test(l)) { const m = /SPEED=([\d.]+)/i.exec(l); if (m) fan = +m[1] * 100; }
      }
      fanAt[k + 1] = fan; tempAt[k + 1] = temp; paAt[k + 1] = pa; wAt[k + 1] = w; hAt[k + 1] = h;
    }
    const len = (i) => { const b = i * 6; return Math.hypot(sg[b + 3] - sg[b], sg[b + 4] - sg[b + 1], sg[b + 5] - sg[b + 2]); };
    const area = (i) => { const l = len(i); return l > 1e-9 && info[i].de > 0 ? info[i].de * filArea / l : 0; };
    const height = (i) => hAt[info[i].line] || lh[layerOf[i]] || 0;
    const aspeed = (i) => (info[i].dt > 0 ? len(i) / info[i].dt : info[i].speed || 0);
    job.layerOf = layerOf;
    job.len = len;
    job.val = {
      speed: (i) => info[i].speed || 0,
      aspeed,
      accel: (i) => info[i].accel || 0,
      jerk: (i) => info[i].scv || 0,
      height,
      width: (i) => wAt[info[i].line] || (height(i) > 0 ? area(i) / height(i) : info[i].width || 0),
      flow: (i) => area(i) * (info[i].speed || 0),
      aflow: (i) => area(i) * aspeed(i),
      ltime: (i) => ltime[layerOf[i]] || 0,
      ltlog: (i) => ltime[layerOf[i]] || 0,
      fan: (i) => fanAt[info[i].line] ?? 0,
      temp: (i) => tempAt[info[i].line] ?? 0,
      pa: (i) => paAt[info[i].line] ?? 0,
    };
  }

  // retract / unretract / wipe / seam points (Orca shows them as marks on the path)
  function computeOptions() {
    const p = job.printer, info = p.segInfo, sg = p.segments, lines = job.lines;
    const lineSeg = new Int32Array(lines.length + 2).fill(-1); // first move at or after a line
    for (let i = info.length - 1; i >= 0; i--) lineSeg[info[i].line] = i;
    for (let k = lines.length; k >= 1; k--) if (lineSeg[k] < 0) lineSeg[k] = lineSeg[k + 1] ?? -1;
    const posAt = (segIdx) => { const i = Math.max(0, segIdx < 0 ? info.length - 1 : segIdx); const b = i * 6; return [sg[b], sg[b + 1], sg[b + 2]]; };
    const pts = { retract: [], unretract: [], wipe: [], seam: [] };
    const st = { retract: { n: 0, mm: 0 }, unretract: { n: 0, mm: 0 }, wipe: { n: 0, mm: 0, t: 0 }, seam: { n: 0, mm: 0 } };
    let rel = true, lastE = 0, inWipe = false, prevType = -1;
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k];
      if (l[0] === ';') {
        if (l.startsWith(';WIPE_START')) inWipe = true;
        else if (l.startsWith(';WIPE_END')) inWipe = false;
        continue;
      }
      const c = l.trimStart().toUpperCase();
      if (c.startsWith('M83')) rel = true;
      else if (c.startsWith('M82')) rel = false;
      else if (c.startsWith('G92')) { const m = /E([-\d.]+)/i.exec(l); if (m) lastE = +m[1]; }
      else if (c.startsWith('G10') || c.startsWith('G11')) {
        const kind = c.startsWith('G10') ? 'retract' : 'unretract';
        const s = lineSeg[k + 1];
        pts[kind].push({ seg: s, p: posAt(s - 1) }); st[kind].n++;
      } else if (c.startsWith('G1') || c.startsWith('G0')) {
        const m = /E([-\d.]+)/i.exec(l);
        const hasXY = /[XY][-\d.]/i.test(l.split(';')[0]);
        if (m) {
          const e = +m[1], de = rel ? e : e - lastE;
          if (!rel) lastE = e;
          if (!hasXY && Math.abs(de) > 1e-6) {
            const kind = de < 0 ? 'retract' : 'unretract';
            const s = lineSeg[k + 1];
            pts[kind].push({ seg: s, p: posAt(s - 1) }); st[kind].n++; st[kind].mm += Math.abs(de);
          } else if (inWipe && hasXY) { st.wipe.n++; }
        }
      }
    }
    // seams: the first move of each outer wall loop
    const feats = job.feats;
    for (let i = 0; i < info.length; i++) {
      if (info[i].type !== 'extrude') { if (info[i].type === 'travel') prevType = -1; continue; }
      if (feats[i] === 1 && prevType !== 1) { const b = i * 6; pts.seam.push({ seg: i, p: [sg[b], sg[b + 1], sg[b + 2]] }); st.seam.n++; }
      prevType = feats[i];
    }
    // wipe moves: travel moves inside ;WIPE_START .. ;WIPE_END
    let w = false; const wipeLine = new Uint8Array(lines.length + 2);
    for (let k = 0; k < lines.length; k++) { if (lines[k].startsWith(';WIPE_START')) w = true; else if (lines[k].startsWith(';WIPE_END')) w = false; wipeLine[k + 1] = w ? 1 : 0; }
    for (let i = 0; i < info.length; i++) if (wipeLine[info[i].line]) { st.wipe.mm += job.len(i); st.wipe.t += info[i].dt; const b = i * 6; pts.wipe.push({ seg: i, p: [sg[b], sg[b + 1], sg[b + 2]] }); }
    job.optPts = pts; job.optStats = st;
    buildMarkers();
  }

  function buildMarkers() {
    const v = ensureViewer();
    if (markers) { v.scene.remove(markers); markers.geometry.dispose(); markers.material.dispose(); markers = null; }
    if (!job?.optPts) return;
    const all = [];
    for (const k of ['retract', 'unretract', 'wipe', 'seam']) if (opts[k]) for (const m of job.optPts[k]) all.push({ ...m, c: OPT[k].color });
    if (!all.length) return;
    all.sort((a, b) => a.seg - b.seg);
    // small boxes (the three.js bundle has no Points): one instance per mark
    const size = (job.printer.s.nozzle || 0.4) * 1.6;
    markers = new THREE.InstancedMesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial(), all.length);
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    all.forEach((m, j) => { m4.makeTranslation(m.p[0], m.p[1], m.p[2] + 0.1); markers.setMatrixAt(j, m4); c.setHex(m.c); markers.setColorAt(j, c); });
    markers.instanceMatrix.needsUpdate = true;
    if (markers.instanceColor) markers.instanceColor.needsUpdate = true;
    markers.userData.segs = Int32Array.from(all, (m) => m.seg);
    v.scene.add(markers);
  }
  function updateMarkers() {
    if (!markers || !viewer) return;
    const segs = markers.userData.segs, k = viewer.k ?? viewer.n;
    let lo = 0, hi = segs.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (segs[mid] <= k) lo = mid + 1; else hi = mid; }
    markers.count = lo;
    markers.material.clippingPlanes = viewer.zClip !== null && viewer.zClip !== undefined ? [viewer.clipPlane] : null;
  }

  function colorFn() {
    if (mode === 'type') return null;
    if (mode === 'filament' || mode === 'summary') { const c = parseInt((shared.conf?.color || '#2196f3').slice(1), 16); return () => c; }
    const f = job.val[mode];
    const info = job.printer.segInfo;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < info.length; i++) {
      if (info[i].type !== 'extrude') continue;
      const v = f(i); if (v < lo) lo = v; if (v > hi) hi = v;
    }
    if (!(hi >= lo)) { lo = 0; hi = 1; }
    job.range = [lo, hi];
    if (VIEW[mode].log) {
      const a = Math.log(Math.max(lo, 1e-3)), b = Math.log(Math.max(hi, 1e-3)), span = b - a || 1;
      return (i) => rangeColor((Math.log(Math.max(f(i), 1e-3)) - a) / span);
    }
    const span = hi - lo || 1;
    return (i) => rangeColor((f(i) - lo) / span);
  }
  // the 11 values of the legend (ColorRange::get_values)
  function rangeValues() {
    const [lo, hi] = job.range || [0, 1];
    if (hi - lo < 1e-9) return [lo];
    const out = [];
    for (let k = 0; k < PALETTE_N; k++) {
      const f = k / (PALETTE_N - 1);
      out.push(VIEW[mode].log ? Math.exp(Math.log(Math.max(lo, 1e-3)) + (Math.log(Math.max(hi, 1e-3)) - Math.log(Math.max(lo, 1e-3))) * f) : lo + (hi - lo) * f);
    }
    return out;
  }

  function draw(keepLayer = true) {
    if (!job || !job.printer) return;
    const v = ensureViewer();
    const top = keepLayer ? +$('pv-layer').value : -1;
    const bot = keepLayer ? +$('pv-layer-lo').value : 0;
    const p = job.printer;
    v.colorMode = mode === 'type' ? 'type' : 'layer';
    v.setPath(p.segments, p.segInfo, { width: p.s.nozzle * 1.125, features: job.feats, hidden, colorOf: colorFn(), travelColor: OPT.travel.color });
    v.setTravelVisible(opts.travel);
    const n = v.layers.length;
    for (const id of ['pv-layer', 'pv-layer-lo']) $(id).max = Math.max(0, n - 1);
    $('pv-layer').value = top >= 0 && top < n ? top : n - 1;
    $('pv-layer-lo').value = Math.min(bot, +$('pv-layer').value);
    legend();
    ticks();
    showLayer();
  }

  // ---------------------------------------------------------------- sliders (IMSlider)
  function layerRange(i) {
    const L = viewer.layers;
    const a = L[i].first;
    const b = i + 1 < L.length ? L[i + 1].first - 1 : viewer.n - 1;
    return [a, b];
  }
  function showLayer(keepMove = false) {
    if (!viewer || !viewer.layers.length) { $('pv-layer-label').textContent = '-'; $('pv-layer-lo-label').textContent = '-'; return; }
    let i = +$('pv-layer').value, lo = +$('pv-layer-lo').value;
    if (oneLayer) { lo = i; $('pv-layer-lo').value = lo; }
    if (lo > i) { lo = i; $('pv-layer-lo').value = lo; }
    const L = viewer.layers;
    $('pv-layer-label').textContent = `${i + 1}\n${L[i].z.toFixed(2)}`;
    $('pv-layer-lo-label').textContent = `${lo + 1}\n${L[lo].z.toFixed(2)}`;
    $('pv-vs').classList.toggle('one', oneLayer);
    positionLabels();
    // bottom handle: hide layers below it
    viewer.setZClip(lo > 0 ? (L[lo - 1].z + L[lo].z) / 2 : null);
    const [a, b] = layerRange(i);
    const mv = $('pv-move');
    mv.min = a; mv.max = b;
    if (!keepMove) mv.value = b;
    showMove();
  }
  function positionLabels() {
    const track = document.querySelector('#pv-vs .ovs-track');
    const h = track.clientHeight - 16;
    const max = +$('pv-layer').max || 1;
    const top = $('pv-layer-label'), bot = $('pv-layer-lo-label');
    top.style.top = (8 + h * (1 - (+$('pv-layer').value) / max) - 6) + 'px';
    bot.style.top = (8 + h * (1 - (+$('pv-layer-lo').value) / max) + 22) + 'px';
    for (const t of document.querySelectorAll('#pv-ticks .ovs-tick')) t.style.top = (8 + h * (1 - (+t.dataset.layer) / max)) + 'px';
  }
  function showMove() {
    if (!viewer || !viewer.n) return;
    const k = +$('pv-move').value;
    const last = k >= viewer.n - 1;
    viewer.showTime(last ? viewer.totalTime : viewer.tEnd[k]);
    updateMarkers();
    const info = job.printer.segInfo[k];
    const a = +$('pv-move').min;
    $('pv-move-label').textContent = `${k - a + 1} / ${+$('pv-move').max - a + 1}`;
    gcodeWindow(info ? info.line : 0);
    properties(k);
  }
  function gcodeWindow(lineNo) {
    const box = $('pv-gcode');
    if (!job || !lineNo) { box.hidden = true; return; }
    box.hidden = false;
    box.textContent = '';
    const from = Math.max(1, lineNo - 4), to = Math.min(job.lines.length, lineNo + 6);
    for (let k = from; k <= to; k++) {
      const row = el('div', 'ogc-row' + (k === lineNo ? ' on' : ''));
      row.append(el('span', 'ogc-n', String(k)), el('span', '', job.lines[k - 1]));
      box.append(row);
    }
  }
  // The move properties window over the horizontal slider (GCodeViewer SequentialView::render)
  function properties(k) {
    const box = $('pv-props');
    if (!box) return;
    const info = job?.printer?.segInfo[k];
    if (!info) { box.hidden = true; return; }
    box.hidden = false;
    const isExt = info.type === 'extrude';
    const fc = job.feats[k];
    const role = isExt ? (FEATURES[fc]?.label || 'Unknown') : 'N/A';
    const typeName = isExt ? 'Extrude' : info.type === 'travel' ? 'Travel' : info.type[0].toUpperCase() + info.type.slice(1);
    const V = job.val;
    const vw = VIEW[mode];
    let detail;
    if (mode === 'type' || mode === 'summary' || mode === 'filament') detail = isExt ? role : typeName;
    else if (['height', 'width', 'flow', 'aflow'].includes(mode) && !isExt) detail = vw.detail + 'N/A';
    else detail = vw.detail + V[mode](k).toFixed(vw.dd ?? vw.d);
    box.textContent = '';
    const head = el('div', 'opr-head');
    head.append(el('span', 'opr-detail', detail));
    const tgl = el('button', 'oib opr-tgl', propsOpen ? '▾' : '▸'); tgl.type = 'button'; tgl.title = propsOpen ? 'Hide properties' : 'Show properties';
    tgl.addEventListener('click', () => { propsOpen = !propsOpen; properties(k); });
    head.append(tgl);
    box.append(head);
    if (!propsOpen) return;
    const b = k * 6, sg = job.printer.segments;
    const rows = [
      ['Type', typeName],
      ['Line Type', role],
      ['Width', isExt ? `${V.width(k).toFixed(3)} mm` : 'N/A'],
      ['Height', isExt ? `${V.height(k).toFixed(3)} mm` : 'N/A'],
      ['Position', `${sg[b + 3].toFixed(3)}, ${sg[b + 4].toFixed(3)}, ${sg[b + 5].toFixed(3)}`],
      ['Length', `${job.len(k).toFixed(3)} mm`],
      ['Layer', String(job.layerOf[k] + 1)],
      ['Speed', `${(info.speed || 0).toFixed(1)} mm/s`],
      ['Acceleration', `${(info.accel || 0).toFixed(0)} mm/s²`],
      ['Jerk', `${(info.scv || 0).toFixed(1)} mm/s`],
      ['Flow rate', isExt ? `${V.flow(k).toFixed(3)} mm³/s` : 'N/A'],
      ['Fan speed', `${V.fan(k).toFixed(0)} %`],
      ['Temperature', `${V.temp(k).toFixed(0)} ℃`],
      ['Pressure Advance', V.pa(k).toFixed(4)],
      ['Time', shortTime(info.t0 + info.dt)],
    ];
    const t = el('table', 'opr-table');
    for (const [a, v] of rows) { const tr = el('tr'); tr.append(el('td', 'k', a), el('td', 'v', v)); t.append(tr); }
    box.append(t);
  }

  // zoom to the printed objects (not the purge line)
  function focusJob() {
    if (!viewer || !job || !job.printer) return;
    const p = job.printer, sg = p.segments;
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < p.segInfo.length; k++) {
      if (p.segInfo[k].type !== 'extrude' || job.feats[k] === 13) continue;
      for (let j = 0; j < 6; j++) { const v = sg[k * 6 + j]; mn[j % 3] = Math.min(mn[j % 3], v); mx[j % 3] = Math.max(mx[j % 3], v); }
    }
    if (mn[0] < Infinity) viewer.focus(mn, mx); else viewer.resetCamera();
  }

  // ---------------------------------------------------------------- legend (GCodeViewer::render_legend)
  function legend() {
    const box = $('pv-legend');
    box.textContent = '';
    if (!job || !job.times) return;
    const t = el('table', 'olg-table');
    const head = (cols) => { const tr = el('tr', 'olg-hr'); for (const [txt, span] of cols) { const th = el('th', '', txt); if (span) th.colSpan = span; tr.append(th); } t.append(tr); };
    const swatch = (c) => { const s = el('span', 'swatch'); s.style.background = typeof c === 'number' ? hex(c) : c; return s; };
    const row = (color, cells, visible, toggle) => {
      const tr = el('tr', visible === false ? 'off' : '');
      const c1 = el('td', 'olg-name'); if (color !== null) c1.append(swatch(color)); c1.append(document.createTextNode(cells[0]));
      tr.append(c1);
      for (const c of cells.slice(1)) tr.append(el('td', 'num', c));
      if (toggle) { const td = el('td', 'olg-eye'); td.append(eyeButton(visible, toggle)); tr.append(td); }
      t.append(tr);
      return tr;
    };
    const total = job.total;
    const optRows = (full) => {
      for (const k of ['retract', 'unretract', 'wipe', 'seam']) {
        const s = job.optStats?.[k];
        if (!s || !s.n) continue;
        const tm = k === 'wipe' && s.t > 0 ? shortTime(s.t) : '';
        const pc = k === 'wipe' && s.t > 0 ? fmtPct(s.t / total) : '';
        row(OPT[k].color, full ? [OPT[k].label, tm, pc, k === 'seam' ? '' : fmtDist(s.mm), fmtCount(s.n)] : [OPT[k].label], opts[k],
          () => { opts[k] = !opts[k]; saveOpts(); buildMarkers(); updateMarkers(); legend(); viewer.render(); });
      }
    };
    const travelToggle = () => { opts.travel = !opts.travel; saveOpts(); viewer.setTravelVisible(opts.travel); legend(); };
    const vw = VIEW[mode];
    if (mode === 'type') {
      head([['Line Type'], ['Time'], ['%'], ['Usage', 2], ['']]);
      for (const code of FEATURE_ORDER) {
        const f = FEATURES[code];
        if (!job.present.has(code)) continue;
        row(f.color, [f.label, job.times[code] > 0 ? shortTime(job.times[code]) : '', fmtPct(job.times[code] / total),
          `${(job.filMm[code] / 1000).toFixed(2)}m`, fmtG(job.filG[code])], !hidden.has(code),
        () => { if (hidden.has(code)) hidden.delete(code); else hidden.add(code); draw(); });
      }
      row(OPT.travel.color, ['Travel', job.travelTime > 0 ? shortTime(job.travelTime) : '', fmtPct(job.travelTime / total), fmtDist(job.travelMm), fmtCount(job.travelN)], opts.travel, travelToggle);
      optRows(true);
    } else if (mode === 'filament') {
      const supG = job.filG[11] + job.filG[12] + job.filG[18];
      const cols = [['Filament'], ['Model']]; if (supG > 0.005) cols.push(['Support']); cols.push(['Total'], ['']);
      head(cols);
      const mdl = job.grams - supG, mM = job.filM * (job.grams > 0 ? mdl / job.grams : 1);
      const cells = ['1', `${mM.toFixed(2)} m ${fmtG(mdl)}`];
      if (supG > 0.005) cells.push(`${(job.filM - mM).toFixed(2)} m ${fmtG(supG)}`);
      cells.push(`${job.filM.toFixed(2)} m ${fmtG(job.grams)}`);
      row(shared.conf?.color || '#2196f3', cells, true, null);
      head([['Options'], ['']]);
      row(OPT.travel.color, ['Travel'], opts.travel, travelToggle);
      optRows(false);
    } else if (mode === 'summary') {
      const p = el('div', 'olg-sum');
      p.append(el('div', '', `Total: ${job.filM.toFixed(2)} m / ${fmtG(job.grams)}`), el('div', '', `Cost: ${job.cost.toFixed(2)}`), el('div', '', `Total time: ${shortTime(job.printer.time)}`));
      box.append(p);
    } else {
      const tr = el('tr', 'olg-hr'); const th = el('th', 'olg-title', vw.title); th.colSpan = 2; tr.append(th); t.append(tr);
      const vals = rangeValues();
      const fmt = (v) => ((mode === 'ltime' || mode === 'ltlog') ? shortTime(v) : v.toFixed(vw.d));
      if (vals.length === 1) row(RANGE[0], [fmt(vals[0])]);
      else for (let k = vals.length - 1; k >= 0; k--) row(RANGE[k], [fmt(vals[k])]);
      if (vw.travel) {
        head([['Options'], ['']]);
        row(OPT.travel.color, ['Travel'], opts.travel, travelToggle);
      }
    }
    if (t.rows.length) box.append(t);
    // total estimated printing time section
    if (mode === 'summary') return;
    const est = el('div', 'olg-est');
    est.append(el('div', 'olg-etitle', mode === 'type' ? 'Total estimation' : 'Time Estimation'));
    const dl = el('dl', 'olg-dl');
    const kv = (k, v) => dl.append(el('dt', '', k + ':'), el('dd', '', v));
    if (mode === 'type') {
      kv('Total Filament', `${job.filM.toFixed(2)} m  ${fmtG(job.grams)}`);
      kv('Model Filament', `${job.modelM.toFixed(2)} m  ${fmtG(job.modelG)}`);
      kv('Cost', job.cost.toFixed(2));
    }
    const prep = Math.max(0, job.printer.time - job.printer.printTime);
    if (prep > 0) kv('Prepare time', shortTime(prep));
    kv('Model printing time', shortTime(job.printer.printTime));
    kv('Total time', shortTime(job.printer.time));
    est.append(dl);
    box.append(est);
  }

  // ---------------------------------------------------------------- layer marks: pause / custom G-code (IMSlider ticks)
  function ticks() {
    const box = $('pv-ticks');
    if (!box) return;
    box.textContent = '';
    for (const tk of job?.ticks || []) {
      const d = el('div', 'ovs-tick ' + tk.kind);
      d.dataset.layer = tk.layer;
      d.title = (tk.kind === 'pause' ? 'Pause: ' : 'Custom G-code: ') + tk.code + ` (layer ${tk.layer + 1})`;
      box.append(d);
    }
    positionLabels();
  }
  // first G-code line of a layer: the ;LAYER_CHANGE line before its first move
  function layerStartLine(layer) {
    const i = viewer.layers[layer].first;
    let ln = job.printer.segInfo[i].line;
    for (let k = ln - 1; k >= Math.max(0, ln - 400); k--) if (/^;\s*LAYER_CHANGE/.test(job.lines[k])) return k + 1;
    return ln - 1;
  }
  function addTick(kind, code) {
    const layer = +$('pv-layer').value;
    const at = layerStartLine(layer); // index in lines: insert after the ;LAYER_CHANGE line
    const ins = kind === 'pause' ? [';PAUSE_PRINT', code] : [';CUSTOM_GCODE', ...code.split('\n')];
    const lines = job.lines.slice(0, at).concat(ins, job.lines.slice(at));
    const tk = (job.ticks || []).filter((t) => t.layer !== layer);
    tk.push({ layer, kind, code });
    reload(lines.join('\n'), tk, layer);
  }
  function deleteTick(layer) {
    const tk = job.ticks.find((t) => t.layer === layer);
    if (!tk) return;
    const at = layerStartLine(layer);
    const mark = tk.kind === 'pause' ? ';PAUSE_PRINT' : ';CUSTOM_GCODE';
    let k = at; while (k < job.lines.length && job.lines[k] !== mark) k++;
    if (k >= job.lines.length) return;
    const n = tk.kind === 'pause' ? 2 : 1 + tk.code.split('\n').length;
    const lines = job.lines.slice(0, k).concat(job.lines.slice(k + n));
    return reload(lines.join('\n'), job.ticks.filter((t) => t !== tk), layer);
  }
  async function reload(gcode, tk, layer) {
    const name = job.name;
    await load(name, gcode, null, true);
    job.ticks = tk;
    ticks();
    if (job.file) { job.file.text = gcode; job.file.size = gcode.length; }
    $('pv-layer').value = Math.min(layer, +$('pv-layer').max);
    showLayer();
  }
  function closeMenu() { $('pv-menu').hidden = true; }
  function openMenu(x, y) {
    if (!viewer?.layers?.length) return;
    const m = $('pv-menu');
    m.textContent = '';
    const layer = +$('pv-layer').value;
    const tk = job.ticks?.find((t) => t.layer === layer);
    const item = (txt, fn, tip) => { const b = el('button', 'omenu-item', txt); b.type = 'button'; if (tip) b.title = tip; b.addEventListener('click', () => { closeMenu(); fn(); }); m.append(b); };
    if (tk) {
      if (tk.kind === 'pause') item('Delete Pause', () => deleteTick(layer));
      else { item('Edit Custom G-code', () => customDialog(tk.code, (c) => { deleteTickThen(layer, () => addTick('custom', c)); })); item('Delete Custom G-code', () => deleteTick(layer)); }
    } else {
      const pauseCode = (shared.conf?.get?.('printer', 'machine_pause_gcode') || 'PAUSE').replace(/\\n/g, '\n');
      item('Add Pause', () => addTick('pause', pauseCode), 'Insert a pause command at the beginning of this layer.');
      item('Add Custom G-code', () => customDialog('', (c) => addTick('custom', c)), 'Insert custom G-code at the beginning of this layer.');
      item('Jump to layer', jumpDialog);
    }
    m.hidden = false;
    const r = $('pv-canvas').getBoundingClientRect();
    m.style.left = Math.min(x - r.left, r.width - m.offsetWidth - 8) + 'px';
    m.style.top = Math.min(y - r.top, r.height - m.offsetHeight - 8) + 'px';
  }
  async function deleteTickThen(layer, fn) { await deleteTick(layer); fn(); }
  function dialog(title, body, onOk) {
    const d = $('pv-dlg');
    $('pv-dlg-title').textContent = title;
    const b = $('pv-dlg-body'); b.textContent = ''; b.append(...body);
    d.hidden = false;
    const ok = $('pv-dlg-ok'), cancel = $('pv-dlg-cancel');
    const done = (run) => { d.hidden = true; ok.onclick = cancel.onclick = null; if (run) onOk(); };
    ok.onclick = () => done(true);
    cancel.onclick = () => done(false);
    d.onkeydown = (e) => { if (e.key === 'Escape') done(false); else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') done(true); };
    body.find((x) => x.focus)?.focus();
  }
  function customDialog(code, fn) {
    const ta = el('textarea'); ta.rows = 6; ta.value = code; ta.spellcheck = false;
    dialog('Custom G-code', [el('p', '', 'Enter Custom G-code used on current layer:'), ta], () => { if (ta.value.trim()) fn(ta.value.trim()); });
  }
  function jumpDialog() {
    const n = viewer.layers.length;
    const inp = el('input'); inp.type = 'number'; inp.min = 1; inp.max = n; inp.value = +$('pv-layer').value + 1;
    dialog('Jump to layer', [el('p', '', `Please enter the layer number. (1 - ${n}):`), inp], () => {
      const v = Math.round(+inp.value);
      if (v >= 1 && v <= n) { $('pv-layer').value = v - 1; showLayer(); }
    });
  }

  // Load sliced G-code: run it in a fresh virtual printer to get moves and times.
  async function load(name, gcode, file, keepFile) {
    const my = ++token;
    const prevFile = keepFile ? job?.file : file;
    job = { name, gcode, file: prevFile, printer: null, ticks: [] };
    $('pv-name').textContent = name;
    $('pv-name').title = name;
    $('pv-empty').hidden = true;
    $('pv-error').hidden = true;
    $('pv-print').disabled = true;
    $('pv-export').disabled = false;
    $('pv-real').disabled = false;
    $('pv-real-out').hidden = true;
    $('pv-pbar').hidden = false;
    stats([['Status', 'Running the G-code in the virtual printer…']]);
    $('pv-legend').textContent = '';
    const p = makePrinter();
    if (!p) {
      stats([['Status', 'printer.cfg has errors. Fix them on the Machine page first.']]);
      $('pv-pbar').hidden = true;
      return;
    }
    p.log = () => {};
    const lines = gcode.split('\n');
    job.lines = lines;
    let i = 0, error = null;
    try {
      for (; i < lines.length; i++) {
        // the simulator would stop at a pause: the preview only needs the moves
        if (/^\s*(PAUSE|M601|M0|M1)\b/i.test(lines[i])) continue;
        p.runLine(lines[i], i + 1);
        if (i % 5000 === 0) {
          $('pv-bar').style.width = `${(100 * i / lines.length).toFixed(1)}%`;
          await new Promise((res) => setTimeout(res, 0));
          if (my !== token) return;
        }
      }
    } catch (e) { error = e; }
    $('pv-pbar').hidden = true;
    const byLine = lineFeatures(lines);
    job.printer = p;
    job.feats = segmentFeatures(p.segInfo, byLine);
    job.error = error;
    // time and filament per line type, and the travel row
    const times = new Array(FEATURES.length).fill(0);
    const filMm = new Array(FEATURES.length).fill(0);
    const present = new Set();
    let prevFil = 0, travelTime = 0, travelMm = 0, travelN = 0;
    for (let k = 0; k < p.segInfo.length; k++) {
      const s = p.segInfo[k];
      if (s.type === 'travel') {
        travelTime += s.dt; travelN++;
        const b = k * 6, sg = p.segments; travelMm += Math.hypot(sg[b + 3] - sg[b], sg[b + 4] - sg[b + 1], sg[b + 5] - sg[b + 2]);
        continue;
      }
      if (s.type !== 'extrude') continue;
      present.add(job.feats[k]);
      times[job.feats[k]] += s.dt;
      if (s.fil !== undefined) { filMm[job.feats[k]] += Math.max(0, s.fil - prevFil); prevFil = s.fil; }
    }
    const conf = shared.conf;
    const density = conf ? parseFloat(conf.get('filament', 'filament_density')) || 1.24 : 1.24;
    const costKg = conf ? parseFloat(conf.get('filament', 'filament_cost')) || 0 : 0;
    const filArea = Math.PI * (p.s.filament / 2) ** 2;
    const gOf = (mm) => mm * filArea / 1000 * density;
    const g = /filament used \[g\] = ([\d.]+)/.exec(gcode);
    const mm = /filament used \[mm\] = ([\d.]+)/.exec(gcode);
    job.filM = (mm ? +mm[1] : p.filamentUsed) / 1000;
    // per line type: share of the moves, scaled to the total the slicer wrote (retract / unretract cancel out)
    const sumMm = filMm.reduce((a, b) => a + b, 0);
    if (sumMm > 0) for (let k = 0; k < filMm.length; k++) filMm[k] *= job.filM * 1000 / sumMm;
    job.times = times; job.filMm = filMm; job.filG = filMm.map(gOf); job.present = present;
    job.travelTime = travelTime; job.travelMm = travelMm; job.travelN = travelN;
    job.total = p.time || 1; // Orca: percent of the total estimated time
    job.grams = g ? +g[1] : gOf(p.filamentUsed);
    // Model Filament = total without support, flush and prime tower (as Orca)
    const exG = job.filG[11] + job.filG[12] + job.filG[18] + job.filG[17];
    const exM = (filMm[11] + filMm[12] + filMm[18] + filMm[17]) / 1000;
    job.modelG = job.grams - exG; job.modelM = job.filM - exM;
    job.cost = job.grams / 1000 * costKg;
    computeValues();
    computeOptions();
    const layersN = new Set(p.segInfo.map((s, k) => (s.type === 'extrude' ? Math.round(p.segments[k * 6 + 5] * 1000) : null)).filter((z) => z !== null)).size;
    stats([
      ['Result', error ? `The printer would stop at line ${i + 1}` : 'Runs with no errors in the simulator'],
      ['Layers', String(layersN)],
      ['Total time', fmtTime(p.time)],
    ]);
    if (error) {
      $('pv-error').hidden = false;
      $('pv-error').textContent = `Line ${i + 1}: ${(lines[i] || '').trim()}\n!! ${error.message}`;
    }
    $('pv-print').disabled = !!error;
    draw(false);
    if (!keepFile) focusJob();
  }
  function stats(rows) {
    const dl = $('pv-stats');
    dl.textContent = '';
    for (const [k, v] of rows) dl.append(el('dt', '', k), el('dd', '', v));
  }

  // ---------------------------------------------------------------- view type list (Orca combo box)
  const sel = $('pv-color');
  sel.textContent = '';
  for (const v of VIEWS) { const o = el('option', '', v.name); o.value = v.id; sel.append(o); }
  sel.value = mode;
  sel.addEventListener('change', (e) => { mode = e.target.value; try { localStorage.setItem(VIEW_KEY, mode); } catch { /* ignore */ } if (job?.printer) { draw(); } });

  $('pv-layer').addEventListener('input', () => showLayer());
  $('pv-layer-lo').addEventListener('input', () => {
    if (+$('pv-layer-lo').value > +$('pv-layer').value) $('pv-layer-lo').value = $('pv-layer').value;
    if (oneLayer) $('pv-layer').value = $('pv-layer-lo').value;
    showLayer(true);
  });
  $('pv-move').addEventListener('input', showMove);
  $('pv-focus').addEventListener('click', focusJob);
  $('pv-one').addEventListener('click', () => {
    oneLayer = !oneLayer;
    $('pv-one').classList.toggle('on', oneLayer);
    $('pv-one').title = oneLayer ? 'Show all layers up to the handle' : 'Show one layer only';
    showLayer();
  });
  $('pv-vs').addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY); });
  $('pv-cog').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left - 170, r.top - 110); });
  document.addEventListener('pointerdown', (e) => { if (!$('pv-menu').hidden && !$('pv-menu').contains(e.target) && e.target !== $('pv-cog')) closeMenu(); });
  // fold the legend (closed at the start on phones, where it covers the print)
  const fold = (on) => { $('pv-legend-box').classList.toggle('folded', on); $('pv-legend-fold').innerHTML = on ? '&#9656;' : '&#9662;'; };
  fold(window.matchMedia?.('(max-width: 760px)').matches);
  $('pv-legend-fold').addEventListener('click', () => fold(!$('pv-legend-box').classList.contains('folded')));
  $('pv-sim-fold')?.addEventListener('click', () => $('pv-sim').classList.toggle('folded'));
  $('pv-print').addEventListener('click', () => { if (job && !job.error) onPrint(job); });
  $('pv-real').addEventListener('click', () => {
    if (job) checkWithRealKlipper($('pv-real-out'), $('pv-real'), getConfig(), job.gcode, job.name);
  });
  $('pv-export').addEventListener('click', () => {
    if (!job) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([job.gcode], { type: 'text/plain' }));
    a.download = job.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  // OrcaSlicer keys in the preview: up/down = layer, left/right = move
  document.addEventListener('keydown', (e) => {
    if (!$('page-preview').classList.contains('active') || !viewer || !viewer.n) return;
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '') && document.activeElement.type !== 'range') return;
    if (!$('pv-dlg').hidden) return;
    const step = (id, d) => { const s = $(id); s.value = Math.max(+s.min, Math.min(+s.max, +s.value + d)); };
    if (e.key === 'ArrowUp') { step('pv-layer', 1); showLayer(); }
    else if (e.key === 'ArrowDown') { step('pv-layer', -1); showLayer(); }
    else if (e.key === 'ArrowRight') { step('pv-move', 1); showMove(); }
    else if (e.key === 'ArrowLeft') { step('pv-move', -1); showMove(); }
    else return;
    e.preventDefault();
  });
  new ResizeObserver(() => { if (viewer && viewer.layers?.length) positionLabels(); }).observe($('pv-vs'));

  return {
    load,
    show() {
      // the Orca sidebar (printer / filament / process) is shared with Prepare
      const side = $('orca-side'), slot = $('pv-side-slot');
      if (side && slot && side.parentElement !== slot) slot.append(side);
      ensureViewer().resize();
    },
    configure(s) { ensureViewer().configure(s); viewer.setModelVisible(false); },
    get job() { return job; },
    exportGcode() { $('pv-export').click(); },
  };
}
