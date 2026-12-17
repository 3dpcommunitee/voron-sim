// "Preview" page: shows the sliced G-code layer by layer, colored by line type, with the
// print time from the virtual printer (the same simulator the Device tab uses).
// "Print" sends the job to the Device tab.
import { Viewer } from './viewer.js';
import { FEATURES, lineFeatures, segmentFeatures } from './features.js';
import { checkWithRealKlipper } from './real-ui.js';

const $ = (id) => document.getElementById(id);

export function initPreview({ makePrinter, onPrint, fmtTime, getConfig }) {
  let viewer = null;
  let job = null; // { name, gcode, file, printer, feats, error }
  const hidden = new Set();
  let token = 0;

  function ensureViewer() {
    if (viewer) return viewer;
    viewer = new Viewer($('preview-view'));
    viewer.setModelVisible(false);
    viewer.colorMode = 'type';
    viewer.showTravel = false;
    return viewer;
  }

  function draw(keepLayer = true) {
    if (!job || !job.printer) return;
    const v = ensureViewer();
    const layer = keepLayer ? +$('pv-layer').value : -1;
    const p = job.printer;
    v.setPath(p.segments, p.segInfo, { width: p.s.nozzle * 1.125, features: job.feats, hidden });
    const n = v.layers.length;
    const sl = $('pv-layer');
    sl.max = Math.max(0, n - 1);
    sl.value = layer >= 0 && layer < n ? layer : n - 1;
    showLayer();
  }

  function showLayer() {
    if (!viewer || !viewer.layers.length) { $('pv-layer-label').textContent = '-'; return; }
    const i = +$('pv-layer').value;
    const L = viewer.layers[i];
    const last = i === viewer.layers.length - 1;
    viewer.showTime(last ? viewer.totalTime : L.tEnd);
    $('pv-layer-label').textContent = `${i + 1} / ${viewer.layers.length} · Z ${L.z.toFixed(2)}`;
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

  function legend(times, total) {
    const t = $('pv-legend');
    t.textContent = '';
    for (const f of FEATURES) {
      if (!times[f.code]) continue;
      const tr = document.createElement('tr');
      const c1 = document.createElement('td');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !hidden.has(f.code);
      cb.addEventListener('change', () => { if (cb.checked) hidden.delete(f.code); else hidden.add(f.code); draw(); });
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.background = '#' + f.color.toString(16).padStart(6, '0');
      const lab = document.createElement('label');
      lab.append(cb, sw, document.createTextNode(f.label));
      c1.appendChild(lab);
      const c2 = document.createElement('td');
      c2.className = 'num';
      c2.textContent = fmtTime(times[f.code]);
      const c3 = document.createElement('td');
      c3.className = 'num';
      c3.textContent = (100 * times[f.code] / total).toFixed(1) + '%';
      tr.append(c1, c2, c3);
      t.appendChild(tr);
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
    // time per line type (moves only, without heating and homing waits)
    const times = new Array(FEATURES.length).fill(0);
    let total = 0;
    for (let k = 0; k < p.segInfo.length; k++) {
      if (p.segInfo[k].type !== 'extrude') continue;
      times[job.feats[k]] += p.segInfo[k].dt;
      total += p.segInfo[k].dt;
    }
    const filArea = Math.PI * (p.s.filament / 2) ** 2;
    const g = /filament used \[g\] = ([\d.]+)/.exec(gcode);
    const mm = /filament used \[mm\] = ([\d.]+)/.exec(gcode);
    const filM = (mm ? +mm[1] : p.filamentUsed) / 1000;
    stats([
      ['Result', error ? `The printer would stop at line ${i + 1}` : 'Runs with no errors'],
      ['Print time', fmtTime(p.printTime) + ' (from the simulator)'],
      ['With heating, homing, QGL', fmtTime(p.time)],
      ['Filament', `${filM.toFixed(2)} m` + (g ? ` · ${(+g[1]).toFixed(1)} g` : ` · ${(p.filamentUsed * filArea / 1000 * 1.04).toFixed(1)} g`)],
      ['Layers', String(new Set(p.segInfo.map((s, k) => (s.type === 'extrude' ? Math.round(p.segments[k * 6 + 5] * 1000) : null)).filter((z) => z !== null)).size)],
      ['Moves', p.segInfo.length.toLocaleString()],
    ]);
    if (error) {
      $('pv-error').hidden = false;
      $('pv-error').textContent = `Line ${i + 1}: ${(lines[i] || '').trim()}\n!! ${error.message}`;
    }
    legend(times, total || 1);
    $('pv-print').disabled = !!error;
    draw(false);
    focusJob();
  }

  $('pv-layer').addEventListener('input', showLayer);
  $('pv-travel').addEventListener('change', (e) => ensureViewer().setTravelVisible(e.target.checked));
  $('pv-color').addEventListener('change', (e) => { ensureViewer().colorMode = e.target.value; draw(); });
  $('pv-focus').addEventListener('click', focusJob);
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

  return {
    load,
    show() { ensureViewer().resize(); },
    configure(s) { ensureViewer().configure(s); viewer.setModelVisible(false); },
  };
}
