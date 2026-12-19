// "Preview" page, laid out like the OrcaSlicer preview: the G-code in 3D, a legend at the top left
// (view type, line types with time / percent / filament / show-hide, estimation), a layer slider on
// the right (top and bottom handle), a move slider at the bottom and a G-code window.
// Times come from the virtual printer (the same simulator the Device tab uses).
// "Print plate" sends the job to the Device tab.
import { Viewer } from './viewer.js';
import { FEATURES, lineFeatures, segmentFeatures } from './features.js';
import { checkWithRealKlipper } from './real-ui.js';
import { shared } from './orca/state.js';

const $ = (id) => document.getElementById(id);
// OrcaSlicer's range colors (low -> high)
const RANGE = [0x0b2c7a, 0x135985, 0x1c8891, 0x04d60f, 0xaaf200, 0xfcf903, 0xf5ce0a, 0xe38820, 0xd16830, 0xc2523c, 0x942616];
const MODES = {
  height: { label: 'Layer height', unit: 'mm', d: 2 },
  width: { label: 'Line width', unit: 'mm', d: 2 },
  speed: { label: 'Speed', unit: 'mm/s', d: 0 },
  fan: { label: 'Fan speed', unit: '%', d: 0 },
  temp: { label: 'Temperature', unit: '°C', d: 0 },
  flow: { label: 'Volumetric flow rate', unit: 'mm³/s', d: 2 },
  ltime: { label: 'Layer time', unit: 's', d: 1 },
};

function rangeColor(f) {
  f = Math.max(0, Math.min(1, f)) * (RANGE.length - 1);
  const i = Math.min(RANGE.length - 2, Math.floor(f)), t = f - i;
  const a = RANGE[i], b = RANGE[i + 1];
  const ch = (sh) => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

export function initPreview({ makePrinter, onPrint, fmtTime, getConfig }) {
  let viewer = null;
  let job = null; // { name, gcode, lines, file, printer, feats, error, ... }
  const hidden = new Set();
  let token = 0;
  let mode = 'type';

  function ensureViewer() {
    if (viewer) return viewer;
    viewer = new Viewer($('preview-view'));
    viewer.setModelVisible(false);
    viewer.colorMode = 'type';
    viewer.showTravel = false;
    viewer.scene.background.setHex(0x2b2b2f);
    return viewer;
  }

  // ---------------------------------------------------------------- per-move values for the view types
  function computeValues() {
    const p = job.printer, info = p.segInfo, sg = p.segments, n = info.length;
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
    // fan and temperature from the G-code lines
    const fanAt = new Float32Array(job.lines.length + 2), tempAt = new Float32Array(job.lines.length + 2);
    let fan = 0, temp = 0;
    for (let k = 0; k < job.lines.length; k++) {
      const l = job.lines[k];
      if (l.length < 2 || l[0] === ';') { fanAt[k + 1] = fan; tempAt[k + 1] = temp; continue; }
      const c = l.trimStart().slice(0, 4).toUpperCase();
      if (c.startsWith('M106')) { const m = /S([\d.]+)/i.exec(l); fan = m ? Math.min(100, +m[1] / 2.55) : 100; }
      else if (c.startsWith('M107')) fan = 0;
      else if (c.startsWith('M104') || c.startsWith('M109')) { const m = /S([\d.]+)/i.exec(l); if (m) temp = +m[1]; }
      fanAt[k + 1] = fan; tempAt[k + 1] = temp;
    }
    job.layerOf = layerOf;
    job.val = {
      height: (i) => lh[layerOf[i]] || 0,
      width: (i) => info[i].width || 0,
      speed: (i) => info[i].speed || 0,
      fan: (i) => fanAt[info[i].line] ?? 0,
      temp: (i) => tempAt[info[i].line] ?? 0,
      flow: (i) => (info[i].width || 0) * (lh[layerOf[i]] || 0) * (info[i].speed || 0),
      ltime: (i) => ltime[layerOf[i]] || 0,
    };
  }

  function colorFn() {
    if (mode === 'type') return null;
    if (mode === 'filament') { const c = parseInt((shared.conf?.color || '#2196f3').slice(1), 16); return () => c; }
    const f = job.val[mode];
    const info = job.printer.segInfo;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < info.length; i++) {
      if (info[i].type !== 'extrude' || job.feats[i] === 13) continue;
      const v = f(i); if (v < lo) lo = v; if (v > hi) hi = v;
    }
    if (!(hi >= lo)) { lo = 0; hi = 1; }
    job.range = [lo, hi];
    const span = hi - lo || 1;
    return (i) => rangeColor((f(i) - lo) / span);
  }

  function draw(keepLayer = true) {
    if (!job || !job.printer) return;
    const v = ensureViewer();
    const top = keepLayer ? +$('pv-layer').value : -1;
    const bot = keepLayer ? +$('pv-layer-lo').value : 0;
    const p = job.printer;
    v.setPath(p.segments, p.segInfo, { width: p.s.nozzle * 1.125, features: job.feats, hidden, colorOf: colorFn() });
    const n = v.layers.length;
    for (const id of ['pv-layer', 'pv-layer-lo']) $(id).max = Math.max(0, n - 1);
    $('pv-layer').value = top >= 0 && top < n ? top : n - 1;
    $('pv-layer-lo').value = Math.min(bot, +$('pv-layer').value);
    legend();
    showLayer();
  }

  // ---------------------------------------------------------------- sliders
  function layerRange(i) {
    const L = viewer.layers;
    const a = L[i].first;
    const b = i + 1 < L.length ? L[i + 1].first - 1 : viewer.n - 1;
    return [a, b];
  }
  function showLayer(keepMove = false) {
    if (!viewer || !viewer.layers.length) { $('pv-layer-label').textContent = '-'; $('pv-layer-lo-label').textContent = '-'; return; }
    let i = +$('pv-layer').value, lo = +$('pv-layer-lo').value;
    if (lo > i) { lo = i; $('pv-layer-lo').value = lo; }
    const L = viewer.layers;
    $('pv-layer-label').textContent = `${i + 1}\n${L[i].z.toFixed(2)}`;
    $('pv-layer-lo-label').textContent = `${lo + 1}\n${L[lo].z.toFixed(2)}`;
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
  }
  function showMove() {
    if (!viewer || !viewer.n) return;
    const k = +$('pv-move').value;
    const last = k >= viewer.n - 1;
    viewer.showTime(last ? viewer.totalTime : viewer.tEnd[k]);
    const info = job.printer.segInfo[k];
    const a = +$('pv-move').min;
    $('pv-move-label').textContent = `${k - a + 1} / ${+$('pv-move').max - a + 1}`;
    gcodeWindow(info ? info.line : 0);
  }
  function gcodeWindow(lineNo) {
    const box = $('pv-gcode');
    if (!job || !lineNo) { box.hidden = true; return; }
    box.hidden = false;
    box.textContent = '';
    const from = Math.max(1, lineNo - 4), to = Math.min(job.lines.length, lineNo + 6);
    for (let k = from; k <= to; k++) {
      const row = document.createElement('div');
      row.className = 'ogc-row' + (k === lineNo ? ' on' : '');
      const n = document.createElement('span'); n.className = 'ogc-n'; n.textContent = k;
      const t = document.createElement('span'); t.textContent = job.lines[k - 1];
      row.append(n, t);
      box.append(row);
    }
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

  // ---------------------------------------------------------------- legend
  function legend() {
    const t = $('pv-legend');
    t.textContent = '';
    if (!job || !job.times) return;
    const td = (txt, cls) => { const c = document.createElement('td'); if (cls) c.className = cls; c.textContent = txt; return c; };
    if (mode === 'type') {
      const hr = document.createElement('tr');
      for (const h of ['Line Type', 'Time', 'Percent', 'Used filament', 'Display']) { const th = document.createElement('th'); th.textContent = h; hr.append(th); }
      t.append(hr);
      for (const f of FEATURES) {
        if (!job.times[f.code]) continue;
        const tr = document.createElement('tr');
        tr.classList.toggle('off', hidden.has(f.code));
        const c1 = document.createElement('td');
        const sw = document.createElement('span');
        sw.className = 'swatch';
        sw.style.background = hex(f.color);
        c1.append(sw, document.createTextNode(f.label));
        const eye = document.createElement('button');
        eye.type = 'button'; eye.className = 'oeye';
        const img = document.createElement('img'); img.alt = ''; img.src = `img/orca/${hidden.has(f.code) ? 'design_eye_off' : 'design_eye'}.svg`;
        eye.append(img);
        eye.title = hidden.has(f.code) ? 'Show' : 'Hide';
        eye.addEventListener('click', () => { if (hidden.has(f.code)) hidden.delete(f.code); else hidden.add(f.code); draw(); });
        const c5 = document.createElement('td'); c5.append(eye);
        const g = job.filG[f.code];
        tr.append(c1, td(fmtTime(job.times[f.code]), 'num'), td((100 * job.times[f.code] / job.total).toFixed(1) + '%', 'num'),
          td(g > 0.005 ? `${(job.filMm[f.code] / 1000).toFixed(2)} m  ${g.toFixed(2)} g` : '', 'num'), c5);
        t.appendChild(tr);
      }
    } else if (mode === 'filament') {
      const tr = document.createElement('tr');
      const c1 = document.createElement('td');
      const sw = document.createElement('span'); sw.className = 'swatch'; sw.style.background = shared.conf?.color || '#2196f3';
      c1.append(sw, document.createTextNode('1  ' + (shared.conf?.sel.filament || 'Filament')));
      tr.append(c1, td(`${(job.filM).toFixed(2)} m  ${job.grams.toFixed(2)} g`, 'num'));
      t.append(tr);
    } else {
      const m = MODES[mode];
      const [lo, hi] = job.range || [0, 1];
      const hr = document.createElement('tr'); const th = document.createElement('th'); th.colSpan = 2; th.textContent = `${m.label} (${m.unit})`; hr.append(th); t.append(hr);
      for (let k = RANGE.length - 1; k >= 0; k--) {
        const v = lo + (hi - lo) * k / (RANGE.length - 1);
        const tr = document.createElement('tr');
        const c1 = document.createElement('td');
        const sw = document.createElement('span'); sw.className = 'swatch'; sw.style.background = hex(RANGE[k]);
        c1.append(sw, document.createTextNode(v.toFixed(m.d)));
        tr.append(c1);
        t.append(tr);
        if (hi === lo) break;
      }
    }
  }

  function stats(rows) {
    const dl = $('pv-stats');
    dl.textContent = '';
    for (const [k, v] of rows) {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      dl.append(dt, dd);
    }
  }

  // Load sliced G-code: run it in a fresh virtual printer to get moves and times.
  async function load(name, gcode, file) {
    const my = ++token;
    job = { name, gcode, file, printer: null };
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
    // time and filament per line type (moves only, without heating and homing waits)
    const times = new Array(FEATURES.length).fill(0);
    const filMm = new Array(FEATURES.length).fill(0);
    let total = 0, prevFil = 0;
    for (let k = 0; k < p.segInfo.length; k++) {
      const s = p.segInfo[k];
      if (s.type !== 'extrude') continue;
      times[job.feats[k]] += s.dt;
      total += s.dt;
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
    job.times = times; job.total = total || 1; job.filMm = filMm; job.filG = filMm.map(gOf);
    job.grams = g ? +g[1] : gOf(p.filamentUsed);
    const modelG = job.filG.reduce((a, b, k) => a + (k === 13 ? 0 : b), 0);
    computeValues();
    stats([
      ['Result', error ? `The printer would stop at line ${i + 1}` : 'Runs with no errors in the simulator'],
      ['Total filament', `${job.filM.toFixed(2)} m   ${job.grams.toFixed(2)} g`],
      ['Model filament', `${modelG.toFixed(2)} g`],
      ...(costKg ? [['Cost', (job.grams / 1000 * costKg).toFixed(2)]] : []),
      ['Prepare time', fmtTime(Math.max(0, p.time - p.printTime)) + ' (heat, home, QGL)'],
      ['Model printing time', fmtTime(p.printTime)],
      ['Total time', fmtTime(p.time)],
      ['Layers', String(new Set(p.segInfo.map((s, k) => (s.type === 'extrude' ? Math.round(p.segments[k * 6 + 5] * 1000) : null)).filter((z) => z !== null)).size)],
    ]);
    if (error) {
      $('pv-error').hidden = false;
      $('pv-error').textContent = `Line ${i + 1}: ${(lines[i] || '').trim()}\n!! ${error.message}`;
    }
    $('pv-print').disabled = !!error;
    draw(false);
    focusJob();
  }

  $('pv-layer').addEventListener('input', () => showLayer());
  $('pv-layer-lo').addEventListener('input', () => {
    if (+$('pv-layer-lo').value > +$('pv-layer').value) $('pv-layer-lo').value = $('pv-layer').value;
    showLayer(true);
  });
  $('pv-move').addEventListener('input', showMove);
  $('pv-travel').addEventListener('change', (e) => ensureViewer().setTravelVisible(e.target.checked));
  $('pv-color').addEventListener('change', (e) => { mode = e.target.value; ensureViewer().colorMode = mode === 'type' ? 'type' : 'layer'; draw(); });
  $('pv-focus').addEventListener('click', focusJob);
  // fold the legend (closed at the start on phones, where it covers the print)
  const fold = (on) => { $('pv-legend-box').classList.toggle('folded', on); $('pv-legend-fold').innerHTML = on ? '&#9656;' : '&#9662;'; };
  fold(window.matchMedia?.('(max-width: 760px)').matches);
  $('pv-legend-fold').addEventListener('click', () => fold(!$('pv-legend-box').classList.contains('folded')));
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
  };
}
