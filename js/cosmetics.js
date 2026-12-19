// Cosmetics page: a still 3D Voron (2.4, Trident or V0, every size) with color pickers for the printed parts,
// extrusions, rails, motors and panels. Colors are kept in localStorage ('voronsim.cosmetics'),
// so the simulator (same site) uses them too. A share link keeps the colors in the URL hash.
import * as THREE from '../vendor/three.bundle.min.js';
import { Viewer } from './viewer.js';
import { openPicker, closePicker, pickerOpenFor, isHex } from './color-picker.js';
import { COSMETIC_PARTS, SB_PIECES, SB_OPAQUE, SB_FACES, COSMETIC_PRESETS, COSMETIC_DEFAULT, COSMETIC_PRINTERS, setCosmetics, loadStillPrinter } from './printer-model.js';

const KEY = 'voronsim.cosmetics';
// Default 1 / 2 / 3: three shared colors. A part (or toolhead piece) with "1", "2" or "3" ticked
// takes that default color; change the default and all its parts change. Kept in the same
// object: colors.def1..def3 and colors.link = { partKey: 1|2|3 }.
const DEFS = [1, 2, 3];
const DEF_HELP = { 1: 'Main color', 2: 'Accent color', 3: 'Third color' };
const $ = (id) => document.getElementById(id);

function fromHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const c = {};
  for (const [k] of COSMETIC_PARTS) { const v = h.get(k); if (v && /^[0-9a-f]{6}$/i.test(v)) c[k] = '#' + v.toLowerCase(); }
  for (const [id] of SB_PIECES) { const v = h.get('sb_' + id); if (v && /^[0-9a-f]{6}$/i.test(v)) c['sb_' + id] = '#' + v.toLowerCase(); }
  if (h.get('split') === '1') c.thSplit = true;
  const fc = h.get('face'); if (fc && SB_FACES.some(([f]) => f === fc)) c.sbFace = fc;
  for (const n of DEFS) { const v = h.get('d' + n); if (v && /^[0-9a-f]{6}$/i.test(v)) c['def' + n] = '#' + v.toLowerCase(); }
  const lk = h.get('links');
  if (lk) { c.link = {}; for (const pair of lk.split(',')) { const [k, n] = pair.split(':'); if (k && DEFS.includes(+n)) c.link[k] = +n; } }
  if (!Object.keys(c).length) return null;
  // an older share link (no defaults in it): the defaults come from its colors, nothing linked
  if (!lk) c.link = {};
  if (!c.def1 && c.primary) { c.def1 = c.primary; c.def2 = c.accent || c.primary; c.def3 = c.frame || c.def2; }
  return c;
}
function load() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* ignore */ }
  return { ...COSMETIC_DEFAULT, ...saved, ...(fromHash() || {}) };
}
let colors = load();
// first time with defaults: Default 1 = primary, 2 = accent, 3 = frame color, and the
// printed parts / toolhead with the same color are linked (frame is not linked).
function initDefaults(c) {
  if (isHex(c.def1) && c.link && typeof c.link === 'object') return c;
  c.def1 = c.def1 || c.primary; c.def2 = c.def2 || c.accent; c.def3 = c.def3 || c.frame;
  c.link = {};
  for (const k of ['primary', 'thMain']) if (c[k] === c.def1) c.link[k] = 1;
  for (const k of ['accent', 'thAccent']) if (c[k] === c.def2) c.link[k] = 2;
  return c;
}
// every linked part takes the color of its default
function resolveLinks() {
  for (const [k, n] of Object.entries(colors.link || {})) if (isHex(colors['def' + n])) colors[k] = colors['def' + n];
}
colors = initDefaults(colors); resolveLinks();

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

// One color row: swatch button (opens the picker), name, hex, help text, and Default 1/2/3 toggles.
const rows = {}; // key -> { sw, code, links: [btn1, btn2, btn3], label }
function makeRow(parent, k, label, help, withLinks = true) {
  const row = document.createElement('div'); row.className = 'part';
  const sw = document.createElement('button'); sw.className = 'sw'; sw.type = 'button';
  sw.title = 'Change color: ' + label; sw.setAttribute('aria-label', 'Color of ' + label);
  const b = document.createElement('b'); b.textContent = label;
  const code = document.createElement('code');
  b.append(code);
  const sm = document.createElement('small'); sm.textContent = help;
  row.append(sw, b, sm);
  const r = { sw, code, label, links: [] };
  if (withLinks) {
    const lk = document.createElement('div'); lk.className = 'links';
    const t = document.createElement('span'); t.textContent = 'Default:'; lk.append(t);
    for (const n of DEFS) {
      const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = n;
      btn.title = `Use Default ${n} for this part (click again to stop)`;
      btn.addEventListener('click', () => {
        colors.link = colors.link || {};
        if (colors.link[k] === n) delete colors.link[k]; else colors.link[k] = n;
        resolveLinks(); showAll(); apply();
      });
      lk.append(btn); r.links.push(btn);
    }
    row.append(lk);
  }
  sw.addEventListener('click', () => {
    if (pickerOpenFor(sw)) { closePicker(); return; }
    openPicker(sw, label, colors[k], (hex) => setColor(k, hex));
  });
  parent.append(row);
  rows[k] = r;
  return r;
}
// a new color for a part, a piece or a default
function setColor(k, hex) {
  if (colors[k] === hex) return;
  const n = colors.link && colors.link[k];
  if (n) { delete colors.link[k]; toast(`${rows[k].label}: no longer uses Default ${n}`); }
  colors[k] = hex;
  if (/^def\d$/.test(k)) resolveLinks();
  showAll(); apply();
}
function showRow(k) {
  const r = rows[k]; if (!r) return;
  const v = colors[k] || '#808080', n = colors.link && colors.link[k];
  r.sw.style.background = v; r.code.textContent = v;
  r.sw.textContent = n ? String(n) : '';
  r.sw.classList.toggle('linked', !!n);
  r.links.forEach((btn, i) => { btn.classList.toggle('on', n === i + 1); btn.style.setProperty('--dc', colors['def' + (i + 1)]); btn.setAttribute('aria-pressed', n === i + 1); });
}
function showAll() { for (const k of Object.keys(rows)) showRow(k); }

// an old cached cosmetics.html (no Default box) with this new script: make the box here
if (!$('c-defs')) {
  const sec = document.createElement('div'); sec.className = 'sec'; sec.textContent = 'Default colors';
  const box = document.createElement('div'); box.id = 'c-defs';
  const at = $('c-glass').closest('label'); at.before(sec, box);
}
for (const n of DEFS) makeRow($('c-defs'), 'def' + n, 'Default ' + n, DEF_HELP[n] + ': all parts with "' + n + '" ticked use it', false);
for (const [k, label, help] of COSMETIC_PARTS) makeRow($('c-parts'), k, label, help);
// Split toolhead: one color for each printed piece of the Stealthburner and Clockwork.
// Off: the pieces go back to the toolhead main / accent colors (the piece colors are kept for next time).
const sbPieces = {};
const sbBase = (d) => (d === 'opaque' ? SB_OPAQUE : colors[d === 'accent' ? 'thAccent' : 'thMain']);
for (const [id, label, d] of SB_PIECES) {
  makeRow($('c-sb-parts'), 'sb_' + id, label, d === 'accent' ? 'Starts as the toolhead accent color' : d === 'opaque' ? 'Starts black: an opaque color keeps the LED light inside' : 'Starts as the toolhead main color');
  sbPieces[id] = d;
}
function showSplit() {
  $('c-split').checked = !!colors.thSplit;
  $('c-sb-parts').hidden = !colors.thSplit;
  for (const [id, d] of Object.entries(sbPieces)) if (!colors['sb_' + id]) colors['sb_' + id] = sbBase(d);
  showAll();
}
$('c-split').addEventListener('change', () => {
  colors.thSplit = $('c-split').checked;
  // first time on: every piece starts at its main / accent color
  if (colors.thSplit) for (const [id, d] of Object.entries(sbPieces)) if (!colors['sb_' + id]) colors['sb_' + id] = sbBase(d);
  showSplit(); apply();
});
// on the still printers (Trident, V0) the toolhead is one model: split works on the Voron 2.4 only
const isV24 = (id) => !!(COSMETIC_PRINTERS[id] && COSMETIC_PRINTERS[id].size);
// Stealthburner face: stock or a community face (Voron 2.4 only, like split).
// An old cached cosmetics.html has no face box: make it here.
if (!$('c-face')) {
  const sec = document.createElement('div'); sec.className = 'sec'; sec.id = 'c-face-sec'; sec.textContent = 'Stealthburner face';
  const sel = document.createElement('select'); sel.id = 'c-face'; sel.setAttribute('aria-label', 'Stealthburner face');
  const src = document.createElement('p'); src.className = 'muted'; src.id = 'c-face-src';
  $('c-split-row').before(sec, sel, src);
}
for (const [id, name] of SB_FACES) { const o = document.createElement('option'); o.value = id; o.textContent = name; $('c-face').append(o); }
function showFace() {
  const f = SB_FACES.find(([id]) => id === colors.sbFace) || SB_FACES[0];
  $('c-face').value = f[0];
  const src = $('c-face-src'); src.textContent = '';
  const a = document.createElement('a'); a.href = f[3]; a.target = '_blank'; a.rel = 'noopener'; a.textContent = f[2];
  src.append('Design: ', a, f[0] === 'stock' ? '' : '. Main body: toolhead accent color. Pattern: toolhead main color (tick Split toolhead to pick its own color).');
}
$('c-face').addEventListener('change', (e) => { colors.sbFace = e.target.value; showFace(); apply(); });
showFace();
const splitAvail = (id) => {
  $('c-split-row').hidden = !isV24(id); $('c-sb-parts').hidden = !isV24(id) || !colors.thSplit;
  for (const el of [$('c-face'), $('c-face-src'), $('c-face-sec')]) if (el) el.hidden = !isV24(id);
};
showSplit();
function setAll(c) {
  const { thSplit, link, def3, sbFace } = colors;
  // a preset or the Voron default: Default 1 / 2 take its primary / accent color; links stay
  colors = { ...COSMETIC_DEFAULT, ...c, thSplit, link, def1: c.primary, def2: c.accent, def3, sbFace };
  // the pieces follow the new main / accent colors
  for (const [id, d] of Object.entries(sbPieces)) colors['sb_' + id] = sbBase(d);
  resolveLinks();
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
  for (const n of DEFS) h.set('d' + n, colors['def' + n].slice(1));
  const lk = Object.entries(colors.link || {}).map(([k, n]) => k + ':' + n).join(',');
  if (lk) h.set('links', lk);
  if (colors.thSplit) { h.set('split', '1'); for (const [id] of SB_PIECES) if (colors['sb_' + id]) h.set('sb_' + id, colors['sb_' + id].slice(1)); }
  if (colors.sbFace && colors.sbFace !== 'stock') h.set('face', colors.sbFace);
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
