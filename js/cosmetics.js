// Cosmetics page: a still 3D Voron (2.4, Trident or V0, every size) with color pickers for the printed parts,
// extrusions, rails, motors and panels. Colors are kept in localStorage ('voronsim.cosmetics'),
// so the simulator (same site) uses them too. A share link keeps the colors in the URL hash.
import * as THREE from '../vendor/three.bundle.min.js';
import { Viewer } from './viewer.js';
import { COSMETIC_PARTS, SB_PIECES, COSMETIC_PRESETS, COSMETIC_DEFAULT, COSMETIC_PRINTERS, setCosmetics, loadStillPrinter } from './printer-model.js';

const KEY = 'voronsim.cosmetics';
const $ = (id) => document.getElementById(id);

function fromHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const c = {};
  for (const [k] of COSMETIC_PARTS) { const v = h.get(k); if (v && /^[0-9a-f]{6}$/i.test(v)) c[k] = '#' + v.toLowerCase(); }
  for (const [id] of SB_PIECES) { const v = h.get('sb_' + id); if (v && /^[0-9a-f]{6}$/i.test(v)) c['sb_' + id] = '#' + v.toLowerCase(); }
  if (h.get('split') === '1') c.thSplit = true;
  return Object.keys(c).length ? c : null;
}
function load() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* ignore */ }
  return { ...COSMETIC_DEFAULT, ...saved, ...(fromHash() || {}) };
}
let colors = load();

const viewer = new Viewer($('view'));
viewer.grid && (viewer.grid.visible = false);
setCosmetics(colors);
// park the toolhead in the middle, gantry up a little: nothing moves on this page
const park = () => { const n = viewer.size[0]; viewer.setToolhead(n / 2, n / 2, 60); };
park();
setTimeout(park, 1500); setTimeout(park, 4000); // after the CAD meshes load
// camera for a still model: front view, far enough to see all of it
function fitStill() {
  if (!still) return;
  const box = new THREE.Box3().setFromObject(still);
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const d = Math.max(sz.x, sz.z) * 1.9;
  viewer.camera.position.set(c.x, c.y - d, c.z + d * 0.22);
  viewer.controls.target.copy(c);
  viewer.controls.update(); viewer.render();
}
const front = () => {
  if (still) { fitStill(); return; }
  const n = viewer.size[0], k = n / 350; // same view for every Voron 2.4 size
  viewer.camera.position.set(n / 2, -1250 * k, 420 * k);
  viewer.controls.target.set(n / 2, 200 * k, 170 * k);
  viewer.controls.update(); viewer.render();
};
front();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(colors)); } catch { /* private mode */ }
}
function apply() { setCosmetics(colors); viewer.render(); save(); }

const pickers = {};
for (const [k, label, help] of COSMETIC_PARTS) {
  const row = document.createElement('label'); row.className = 'part';
  const inp = document.createElement('input'); inp.type = 'color'; inp.value = colors[k];
  const b = document.createElement('b'); b.textContent = label;
  const code = document.createElement('code'); code.textContent = colors[k];
  b.append(code);
  const sm = document.createElement('small'); sm.textContent = help;
  inp.addEventListener('input', () => { colors[k] = inp.value; code.textContent = inp.value; apply(); });
  row.append(inp, b, sm);
  $('c-parts').append(row);
  pickers[k] = { inp, code };
}
// Split toolhead: one color picker for each printed piece of the Stealthburner and Clockwork.
// Off: the pieces go back to the toolhead main / accent colors (the piece colors are kept for next time).
const sbPickers = {};
const sbBase = (d) => colors[d === 'accent' ? 'thAccent' : 'thMain'];
for (const [id, label, d] of SB_PIECES) {
  const k = 'sb_' + id;
  const row = document.createElement('label'); row.className = 'part';
  const inp = document.createElement('input'); inp.type = 'color';
  const b = document.createElement('b'); b.textContent = label;
  const code = document.createElement('code');
  b.append(code);
  const sm = document.createElement('small'); sm.textContent = d === 'accent' ? 'Starts as the toolhead accent color' : 'Starts as the toolhead main color';
  inp.addEventListener('input', () => { colors[k] = inp.value; code.textContent = inp.value; apply(); });
  row.append(inp, b, sm);
  $('c-sb-parts').append(row);
  sbPickers[id] = { inp, code, d };
}
function showSplit() {
  $('c-split').checked = !!colors.thSplit;
  $('c-sb-parts').hidden = !colors.thSplit;
  for (const [id, p] of Object.entries(sbPickers)) { const v = colors['sb_' + id] || sbBase(p.d); p.inp.value = v; p.code.textContent = v; }
}
$('c-split').addEventListener('change', () => {
  colors.thSplit = $('c-split').checked;
  // first time on: every piece starts at its main / accent color
  if (colors.thSplit) for (const [id, p] of Object.entries(sbPickers)) if (!colors['sb_' + id]) colors['sb_' + id] = sbBase(p.d);
  showSplit(); apply();
});
// on the still printers (Trident, V0) the toolhead is one model: split works on the Voron 2.4 only
const isV24 = (id) => !!(COSMETIC_PRINTERS[id] && COSMETIC_PRINTERS[id].size);
const splitAvail = (id) => { $('c-split-row').hidden = !isV24(id); $('c-sb-parts').hidden = !isV24(id) || !colors.thSplit; };
showSplit();
function setAll(c) {
  const split = colors.thSplit;
  colors = { ...COSMETIC_DEFAULT, ...c, thSplit: split };
  for (const [k, p] of Object.entries(pickers)) { p.inp.value = colors[k]; p.code.textContent = colors[k]; }
  // a preset or the default: the pieces follow the new main / accent colors
  for (const [id, p] of Object.entries(sbPickers)) colors['sb_' + id] = sbBase(p.d);
  showSplit();
  apply();
}

for (const name of Object.keys(COSMETIC_PRESETS)) {
  const o = document.createElement('option'); o.value = name; o.textContent = name; $('c-preset').append(o);
}
$('c-preset').addEventListener('change', (e) => { if (e.target.value) setAll(COSMETIC_PRESETS[e.target.value]); e.target.value = ''; });
$('c-default').addEventListener('click', () => setAll(COSMETIC_DEFAULT));

function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 2200); }
$('c-share').addEventListener('click', async () => {
  const h = new URLSearchParams();
  for (const [k] of COSMETIC_PARTS) h.set(k, colors[k].slice(1));
  if (colors.thSplit) { h.set('split', '1'); for (const [id] of SB_PIECES) if (colors['sb_' + id]) h.set('sb_' + id, colors['sb_' + id].slice(1)); }
  h.set('printer', $('c-printer').value);
  let base = location.href.split('#')[0];
  try { if (window.top !== window && window.top.location.origin === location.origin) base = new URL('cosmetics.html', location.href).href; } catch { /* other origin */ }
  const url = base + '#' + h.toString();
  try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { prompt('Copy this link:', url); }
});
$('c-png').addEventListener('click', () => {
  viewer.render();
  const a = document.createElement('a');
  a.href = viewer.renderer.domElement.toDataURL('image/png');
  a.download = 'my-voron-colors.png';
  a.click();
});
$('c-reset').addEventListener('click', () => viewer.resetCamera());
$('c-front').addEventListener('click', front);
// printer picker: Voron 2.4 (the simulator model) or a still model of another Voron
var still = null;
const panelsStill = () => { if (still) { for (const m of still.userData.glass) m.visible = $('c-glass').checked; for (const m of still.userData.panel) m.visible = $('c-opaque').checked; viewer.render(); } };
for (const [id, p] of Object.entries(COSMETIC_PRINTERS)) { const o = document.createElement('option'); o.value = id; o.textContent = p.name; $('c-printer').append(o); }
async function pickPrinter(id) {
  if (still) { viewer.scene.remove(still); still = null; }
  const p = COSMETIC_PRINTERS[id];
  if (p.size) {
    // Voron 2.4 at this size: build the model again when the size changes
    const [n, , z] = p.size;
    viewer.configure({ max: [n, n, z], endstop: [n, n, -0.5], safeZHome: [n - 117, n] });
    viewer.grid && (viewer.grid.visible = false);
    setCosmetics(colors);
    park(); setTimeout(park, 1500); setTimeout(park, 4000);
    setTimeout(() => panels(), 1500); setTimeout(() => panels(), 4000);
  }
  viewer.model.root.visible = !!p.size;
  splitAvail(id);
  if (!p.size) {
    $('c-printer').disabled = true;
    try { still = await loadStillPrinter(id); if (still) viewer.scene.add(still); } catch (e) { toast('Could not load the model: ' + e.message); }
    fitStill();
    $('c-printer').disabled = false;
    panelsStill();
  }
  if (p.size) front();
  viewer.render();
  try { localStorage.setItem('voronsim.cosmetics.printer', id); } catch { /* ignore */ }
}
$('c-printer').addEventListener('change', (e) => pickPrinter(e.target.value));
{ let id = new URLSearchParams(location.hash.slice(1)).get('printer') || ''; try { id = id || localStorage.getItem('voronsim.cosmetics.printer') || 'v24'; } catch { id = 'v24'; }
  if (!COSMETIC_PRINTERS[id]) id = 'v24'; $('c-printer').value = id; if (id !== 'v24') pickPrinter(id); }
const panels = () => { panelsStill(); viewer.model.setPanels($('c-glass').checked, $('c-opaque').checked); try { localStorage.setItem('voronsim.cosmetics.panels', JSON.stringify([$('c-glass').checked, $('c-opaque').checked])); } catch { /* ignore */ } };
try { const pv = JSON.parse(localStorage.getItem('voronsim.cosmetics.panels') || 'null'); if (pv) { $('c-glass').checked = pv[0]; $('c-opaque').checked = pv[1]; } } catch { /* ignore */ }
$('c-glass').addEventListener('change', panels);
$('c-opaque').addEventListener('change', panels);
// the CAD frame loads after a moment: apply the panel choice then too
setTimeout(panels, 1500); setTimeout(panels, 4000);
if (fromHash()) save();
if (new URLSearchParams(location.search).has('debug')) window.__cos = { viewer, get colors() { return colors; } };
