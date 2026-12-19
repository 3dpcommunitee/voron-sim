// Color picker for the Cosmetics page (works the same on PC and phone).
// - Big saturation/brightness square + hue bar: drag with the mouse, or use the arrow keys
//   (1 step; Shift + arrow = 10 steps) for fine control.
// - Hex box and R / G / B and H / S / L number boxes for exact values.
// - Small buttons for small steps: lighter, darker, more / less color.
// - Eyedropper (Chrome / Edge on PC): pick a color from anywhere on the screen.
// - "Recent": the last 64 colors you used (kept in this browser).
// - "Saved": your own list of up to 96 colors (star button adds; right-click or long-press removes).
// One picker element is shared; open(anchor, color, onChange) shows it next to a row.

const RECENT_KEY = 'voronsim.colors.recent';
const SAVED_KEY = 'voronsim.colors.saved';
const RECENT_MAX = 64, SAVED_MAX = 96;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const isHex = (s) => /^#[0-9a-f]{6}$/i.test(s || '');
export function normHex(s) {
  s = String(s || '').trim().toLowerCase();
  if (!s.startsWith('#')) s = '#' + s;
  if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  return isHex(s) ? s : null;
}
export const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx];
}
export function hsvToRgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5) * 255, f(3) * 255, f(1) * 255];
}
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return [rgbToHsv(r * 255, g * 255, b * 255)[0], s, l];
}
export function hslToRgb(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function readList(key) { try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a.filter(isHex) : []; } catch { return []; } }
function writeList(key, a) { try { localStorage.setItem(key, JSON.stringify(a)); } catch { /* private mode */ } }
export function addRecent(hex) {
  if (!isHex(hex)) return;
  const a = readList(RECENT_KEY).filter((c) => c !== hex);
  a.unshift(hex); writeList(RECENT_KEY, a.slice(0, RECENT_MAX));
}

const CSS = `
.cp { position: fixed; z-index: 50; width: 300px; background: #232427; border: 1px solid #444; border-radius: 8px; padding: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.6); color: #e8e8e8; font: 13px/1.3 Roboto, "Segoe UI", system-ui, sans-serif; user-select: none; }
.cp[hidden] { display: none; }
/* Windows high contrast (forced colors): keep the real colors in the color areas and swatches */
.cp-sv, .cp-hue, .cp-dot, .cp-knob, .cp-sw, .cp-sw i, .cp-grid button { forced-color-adjust: none; }
.cp-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.cp-head b { flex: 1; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-sv { position: relative; height: 170px; border-radius: 4px; cursor: crosshair; touch-action: none; outline: none; }
.cp-sv:focus-visible, .cp-hue:focus-visible { box-shadow: 0 0 0 2px #6ab0ff; }
.cp-sv .cp-dot { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1px #000, inset 0 0 0 1px #000; pointer-events: none; }
.cp-hue { position: relative; height: 16px; margin: 10px 0 8px; border-radius: 8px; cursor: pointer; touch-action: none; outline: none;
  background: linear-gradient(to right, #f00 0%, #ff0 16.66%, #0f0 33.33%, #0ff 50%, #00f 66.66%, #f0f 83.33%, #f00 100%); }
.cp-hue .cp-knob { position: absolute; top: -3px; width: 10px; height: 22px; margin-left: -5px; border: 2px solid #fff; border-radius: 4px; box-shadow: 0 0 0 1px #000; pointer-events: none; }
.cp-row { display: flex; gap: 6px; align-items: center; margin: 6px 0; }
.cp-sw { width: 38px; height: 30px; border-radius: 4px; border: 1px solid #555; flex: none; display: flex; }
.cp-sw i { flex: 1; } .cp-sw i:first-child { border-radius: 3px 0 0 3px; } .cp-sw i:last-child { border-radius: 0 3px 3px 0; }
.cp input[type=text], .cp input[type=number] { font: inherit; color: #eee; background: #18191b; border: 1px solid #3a3b3f; border-radius: 4px; padding: 5px 4px; width: 100%; min-width: 0; }
.cp input.bad { border-color: #d2232a; }
.cp-num { display: grid; grid-template-columns: 14px 1fr 14px 1fr 14px 1fr; gap: 4px; align-items: center; font-size: 11.5px; color: #9aa0a6; }
.cp-num input { text-align: center; padding: 4px 2px; }
.cp button { font: inherit; color: #eee; background: #2f3034; border: 1px solid #3f4045; border-radius: 4px; padding: 5px 8px; cursor: pointer; }
.cp button:hover { background: #3a3c40; }
.cp-steps button { flex: 1; padding: 4px 2px; font-size: 12px; }
.cp h4 { margin: 10px 0 4px; font-size: 11.5px; font-weight: 500; color: #9aa0a6; display: flex; justify-content: space-between; align-items: center; }
.cp h4 button { padding: 2px 8px; font-size: 11.5px; }
.cp-grid { display: grid; grid-template-columns: repeat(12, 1fr); gap: 3px; max-height: 92px; overflow-y: auto; }
.cp-grid button { aspect-ratio: 1; padding: 0; border-radius: 3px; border: 1px solid rgba(255,255,255,.15); min-width: 0; }
.cp-grid button:hover { outline: 2px solid #fff; }
.cp-grid em { grid-column: 1 / -1; font-size: 11.5px; color: #777; }
@media (max-width: 760px) {
  .cp { left: 0 !important; right: 0; top: auto !important; bottom: 0; width: auto; border-radius: 10px 10px 0 0; max-height: 75vh; overflow-y: auto; }
  .cp-sv { height: 140px; }
  .cp-grid { grid-template-columns: repeat(10, 1fr); }
}`;

let el = null, st = null; // st: { h, s, v, onChange, start, anchor }
const q = (s) => el.querySelector(s);

function build() {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  el = document.createElement('div'); el.className = 'cp'; el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.innerHTML = `
    <div class="cp-head"><b class="cp-title"></b><button class="cp-close" title="Close (Esc)">✕</button></div>
    <div class="cp-sv" tabindex="0" title="Drag, or use the arrow keys (Shift = bigger steps)"><div class="cp-dot"></div></div>
    <div class="cp-hue" tabindex="0" title="Hue: drag, or use the arrow keys"><div class="cp-knob"></div></div>
    <div class="cp-row">
      <div class="cp-sw" title="Left: the color before you opened this. Right: new color. Click left to undo."><i class="cp-old"></i><i class="cp-new"></i></div>
      <input type="text" class="cp-hex" maxlength="7" spellcheck="false" aria-label="Hex color" title="Hex, for example #d2232a">
      <button class="cp-eye" title="Pick a color from the screen" hidden>Eyedropper</button>
    </div>
    <div class="cp-num">
      <span>R</span><input type="number" class="cp-r" min="0" max="255"><span>G</span><input type="number" class="cp-g" min="0" max="255"><span>B</span><input type="number" class="cp-b" min="0" max="255">
      <span>H</span><input type="number" class="cp-hh" min="0" max="359"><span>S</span><input type="number" class="cp-ss" min="0" max="100"><span>L</span><input type="number" class="cp-ll" min="0" max="100">
    </div>
    <div class="cp-row cp-steps">
      <button data-step="l-" title="Darker (2%)">Darker</button><button data-step="l+" title="Lighter (2%)">Lighter</button>
      <button data-step="s-" title="Less color (5%)">Duller</button><button data-step="s+" title="More color (5%)">Stronger</button>
    </div>
    <h4>Saved colors <button class="cp-save" title="Add this color to your saved colors">★ Save color</button></h4>
    <div class="cp-grid cp-saved"></div>
    <h4>Recent colors <button class="cp-clear" title="Clear the recent list">Clear</button></h4>
    <div class="cp-grid cp-recent"></div>`;
  document.body.append(el);

  drag(q('.cp-sv'), (x, y, r) => { st.s = clamp(x / r.width, 0, 1); st.v = 1 - clamp(y / r.height, 0, 1); fromHsv(); });
  drag(q('.cp-hue'), (x, y, r) => { st.h = clamp(x / r.width, 0, 1) * 359.9; fromHsv(); });
  q('.cp-sv').addEventListener('keydown', (e) => {
    const d = (e.shiftKey ? 10 : 1) / 100;
    const k = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key];
    if (!k) return; e.preventDefault();
    st.s = clamp(st.s + k[0], 0, 1); st.v = clamp(st.v + k[1], 0, 1); fromHsv(); commitSoon();
  });
  q('.cp-hue').addEventListener('keydown', (e) => {
    const d = e.shiftKey ? 10 : 1;
    const k = { ArrowLeft: -d, ArrowDown: -d, ArrowRight: d, ArrowUp: d }[e.key];
    if (!k) return; e.preventDefault();
    st.h = (st.h + k + 360) % 360; fromHsv(); commitSoon();
  });
  q('.cp-hex').addEventListener('input', (e) => {
    const h = normHex(e.target.value);
    e.target.classList.toggle('bad', !h);
    if (h && e.target.value.replace('#', '').length === 6) setHex(h, 'hex');
  });
  q('.cp-hex').addEventListener('change', (e) => { const h = normHex(e.target.value); if (h) { setHex(h, ''); commit(); } else { e.target.classList.remove('bad'); show(''); } });
  for (const c of ['r', 'g', 'b']) q('.cp-' + c).addEventListener('input', () => {
    const v = ['r', 'g', 'b'].map((n) => +q('.cp-' + n).value);
    if (v.every((x) => Number.isFinite(x) && x >= 0 && x <= 255)) setHex(rgbToHex(...v), 'rgb');
  });
  for (const c of ['hh', 'ss', 'll']) q('.cp-' + c).addEventListener('input', () => {
    const [h, s, l] = ['hh', 'ss', 'll'].map((n) => +q('.cp-' + n).value);
    if ([h, s, l].every(Number.isFinite)) setHex(rgbToHex(...hslToRgb(clamp(h, 0, 359.9), clamp(s, 0, 100) / 100, clamp(l, 0, 100) / 100)), 'hsl');
  });
  for (const n of el.querySelectorAll('.cp-num input')) n.addEventListener('change', commit);
  for (const b of el.querySelectorAll('[data-step]')) b.addEventListener('click', () => {
    let [h, s, l] = rgbToHsl(...hexToRgb(cur()));
    const t = b.dataset.step;
    if (t[0] === 'l') l = clamp(l + (t[1] === '+' ? 0.02 : -0.02), 0, 1); else s = clamp(s + (t[1] === '+' ? 0.05 : -0.05), 0, 1);
    setHex(rgbToHex(...hslToRgb(h, s, l)), ''); commitSoon();
  });
  q('.cp-old').addEventListener('click', () => { setHex(st.start, ''); });
  q('.cp-close').addEventListener('click', close);
  q('.cp-save').addEventListener('click', () => {
    const a = readList(SAVED_KEY).filter((c) => c !== cur());
    a.unshift(cur()); writeList(SAVED_KEY, a.slice(0, SAVED_MAX)); lists();
  });
  q('.cp-clear').addEventListener('click', () => { writeList(RECENT_KEY, []); lists(); });
  if (window.EyeDropper) {
    q('.cp-eye').hidden = false;
    q('.cp-eye').addEventListener('click', async () => {
      try { const r = await new window.EyeDropper().open(); const h = normHex(r.sRGBHex); if (h) { setHex(h, ''); commit(); } } catch { /* cancelled */ }
    });
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.hidden) close(); });
  document.addEventListener('pointerdown', (e) => {
    if (el.hidden || el.contains(e.target) || (st.anchor && st.anchor.contains(e.target))) return;
    close();
  }, true);
}

function drag(area, fn) {
  const at = (e) => { const r = area.getBoundingClientRect(); fn(e.clientX - r.left, e.clientY - r.top, r); };
  area.addEventListener('pointerdown', (e) => {
    area.setPointerCapture(e.pointerId); area.focus({ preventScroll: true }); at(e);
    const mv = (ev) => at(ev);
    const up = () => { area.removeEventListener('pointermove', mv); area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', up); commit(); };
    area.addEventListener('pointermove', mv); area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
  });
}

const cur = () => rgbToHex(...hsvToRgb(st.h, st.s, st.v));
function setHex(hex, from) {
  const [h, s, v] = rgbToHsv(...hexToRgb(hex));
  // keep the hue when the color is gray or black (the hue is then not known from the color)
  if (s > 0 && v > 0) st.h = h;
  st.s = s; st.v = v;
  show(from); st.onChange(hex);
}
function fromHsv() { show(''); st.onChange(cur()); }
// draw everything; "from" = the box the person types in now (do not overwrite it while typing)
function show(from) {
  const hex = cur(), [r, g, b] = hexToRgb(hex), [hh, ss, ll] = rgbToHsl(r, g, b);
  const sv = q('.cp-sv');
  sv.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${st.h}, 100%, 50%))`;
  q('.cp-dot').style.left = (st.s * 100) + '%'; q('.cp-dot').style.top = ((1 - st.v) * 100) + '%';
  q('.cp-dot').style.background = hex;
  q('.cp-knob').style.left = (st.h / 360 * 100) + '%';
  q('.cp-knob').style.background = `hsl(${st.h}, 100%, 50%)`;
  q('.cp-new').style.background = hex; q('.cp-old').style.background = st.start;
  if (from !== 'hex') { q('.cp-hex').value = hex; q('.cp-hex').classList.remove('bad'); }
  if (from !== 'rgb') { q('.cp-r').value = r; q('.cp-g').value = g; q('.cp-b').value = b; }
  if (from !== 'hsl') { q('.cp-hh').value = Math.round(hh); q('.cp-ss').value = Math.round(ss * 100); q('.cp-ll').value = Math.round(ll * 100); }
}
function lists() {
  for (const [sel, key, saved] of [['.cp-saved', SAVED_KEY, true], ['.cp-recent', RECENT_KEY, false]]) {
    const box = q(sel); box.textContent = '';
    const a = readList(key);
    if (!a.length) { const e = document.createElement('em'); e.textContent = saved ? 'No saved colors yet. Click "★ Save color".' : 'Colors you use show here.'; box.append(e); }
    for (const c of a) {
      const b = document.createElement('button'); b.style.background = c;
      b.title = c + (saved ? ' (right-click or long-press to remove)' : '');
      b.addEventListener('click', () => { setHex(c, ''); commit(); });
      if (saved) {
        const rm = (e) => { e.preventDefault(); writeList(SAVED_KEY, readList(SAVED_KEY).filter((x) => x !== c)); lists(); };
        b.addEventListener('contextmenu', rm);
      }
      box.append(b);
    }
  }
}
let commitT = 0;
function commit() { clearTimeout(commitT); if (st) { addRecent(cur()); lists(); } }
function commitSoon() { clearTimeout(commitT); commitT = setTimeout(commit, 800); }

function place(anchor) {
  if (matchMedia('(max-width: 760px)').matches) return; // phone: bottom sheet (CSS)
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  // left of the color row (the list is on the right side of the page); else below it
  let x = r.left - w - 10, y = r.top - 20;
  if (x < 8) { x = clamp(r.left, 8, innerWidth - w - 8); y = r.bottom + 6; }
  el.style.left = x + 'px'; el.style.top = clamp(y, 8, innerHeight - h - 8) + 'px';
}

// Open the picker for one color. onChange(hex) is called at each change (live preview).
export function openPicker(anchor, title, hex, onChange) {
  if (!el) build();
  if (st && !el.hidden && cur() !== st.start) commit();
  hex = normHex(hex) || '#808080';
  const [h, s, v] = rgbToHsv(...hexToRgb(hex));
  st = { h, s, v, onChange, start: hex, anchor };
  q('.cp-title').textContent = title;
  el.hidden = false;
  show(''); lists(); place(anchor);
}
export function closePicker() { if (el && !el.hidden) close(); }
function close() { if (cur() !== st.start) commit(); clearTimeout(commitT); el.hidden = true; st = null; }
export const pickerOpenFor = (anchor) => !!(el && !el.hidden && st && st.anchor === anchor);
