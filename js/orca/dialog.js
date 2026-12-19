// The Printer settings / Material settings / Process settings windows, built like OrcaSlicer 2.5.4:
//   top panel   [undo] [preset combo] [save] [delete] [search] [advanced icon] [Simple/Advanced/Expert switch]
//   tab bar     one tab for each page (Tab::add_options_page), text only
//   pages       groups with icon + title + line (new_optgroup), one line for each option (append_single_option_line / Line)
//   fields      TextInput with side text (float, percent, string), SpinInput (int), ComboBox (enum),
//               CheckBox (bool), PointCtrl X/Y (point), ColourPicker "Pick ..." (color), code box (G-code)
// Which lines show and which fields are grey comes from js/orca/toggles.js (a port of Orca's toggle_options()).
// Page layout, labels, units and tooltips come from js/orca/orca-data.js (made by tools/extract_orca.py).
import { OPTS, TABS, PRESETS } from './orca-data.js';
import { state as toggleState } from './toggles.js';

const MODE_KEY = 'voronsim.orca.mode';
const MODES = ['Simple', 'Advanced', 'Expert'];
const WIKI = 'https://www.orcaslicer.com/wiki/';
const TITLES = { printer: 'Printer settings', filament: 'Material settings', process: 'Process settings' };

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const icon = (name, cls = 'ox-i') => { const i = el('img', cls); i.src = `img/orca/${name}.svg`; i.alt = ''; i.draggable = false; return i; };
const first = (v) => (Array.isArray(v) ? v[0] : v);
const isOn = (v) => { const s = String(first(v) ?? ''); return s === '1' || s === 'true'; };
const isNil = (v) => { const s = String(first(v) ?? ''); return s === 'nil'; };

let cssLoaded = false;
function loadCss() {
  if (cssLoaded || document.querySelector('link[href$="css/orca-dialog.css"]')) { cssLoaded = true; return; }
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'css/orca-dialog.css';
  document.head.append(l); cssLoaded = true;
}

export function getMode() {
  const m = parseInt(localStorage.getItem(MODE_KEY) ?? '', 10);
  return m >= 0 && m <= 2 ? m : 2; // Expert, like Crash's OrcaSlicer
}
function setMode(m) { try { localStorage.setItem(MODE_KEY, String(m)); } catch { /* private mode */ } }

// ---------------------------------------------------------------- fields
// One field for one option key. Returns the element; el.refresh() re-reads the value.
function makeField(conf, kind, key, ctx) {
  const o = OPTS[key] || { type: 'String' };
  const t = o.type;
  const get = () => conf.get(kind, key);
  const set = (v) => conf.set(kind, key, v);
  const box = el('span', 'ox-f');
  box.dataset.key = key;
  let refresh = () => {};
  const valText = (v) => (Array.isArray(v) ? (/^Points?$/.test(t) ? v.join(', ') : String(v[0] ?? '')) : String(v ?? ''));

  if (ctx.code) {
    const ta = el('textarea', 'ox-code');
    ta.spellcheck = false;
    ta.style.height = `${(ctx.h || 15) * 10}px`;
    refresh = () => { ta.value = valText(get()).replace(/\\n/g, '\n'); };
    ta.addEventListener('change', () => set(ta.value));
    box.classList.add('ox-wide'); box.append(ta);
  } else if (o.gui === 'color') {
    const b = el('button', 'ox-pick'); b.type = 'button';
    const inp = el('input'); inp.type = 'color'; inp.className = 'ox-pick-in'; inp.tabIndex = -1;
    refresh = () => {
      const c = valText(get());
      if (/^#[0-9a-f]{6}$/i.test(c)) { b.textContent = ''; b.style.background = c; b.title = c + '\nRight click to reset value to system default.'; inp.value = c; } else { b.textContent = 'Pick ...'; b.style.background = ''; b.title = o.tip || ''; }
    };
    b.addEventListener('click', () => inp.click());
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); conf.reset(kind, key); });
    inp.addEventListener('change', () => set(inp.value));
    box.append(b, inp);
  } else if (t === 'Bool' || t === 'Bools') {
    const c = el('button', 'ox-check'); c.type = 'button'; c.setAttribute('role', 'checkbox');
    const img = icon('check_off', 'ox-ci'); c.append(img);
    refresh = () => { const on = isOn(get()); c.setAttribute('aria-checked', String(on)); img.src = `img/orca/check_${on ? 'on' : 'off'}${c.disabled ? '_disabled' : ''}.svg`; };
    c.addEventListener('click', () => { if (!c.disabled) set(isOn(get()) ? '0' : '1'); });
    box.append(c);
    box.refreshDisabled = () => refresh();
  } else if (o.enum && !o.open) {
    const cb = comboBox(o.enum, (v) => set(v));
    refresh = () => cb.setValue(isNil(get()) ? (ctx.naValue ?? '') : String(first(get()) ?? ''));
    box.append(cb);
  } else if (/^Points?$/.test(t) && !ctx.wide && key !== 'thumbnails') {
    // PointCtrl: X [  ] mm   Y [  ] mm
    const xs = textInput('mm', 'X'), ys = textInput('mm', 'Y');
    refresh = () => { const [x, y] = valText(get()).split(',')[0].trim().split('x'); xs.input.value = x ?? '0'; ys.input.value = y ?? '0'; };
    const put = () => { const x = parseFloat(xs.input.value) || 0, y = parseFloat(ys.input.value) || 0; set(Array.isArray(get()) ? [`${x}x${y}`] : `${x}x${y}`); };
    xs.input.addEventListener('change', put); ys.input.addEventListener('change', put);
    box.append(xs, ys);
  } else {
    const isInt = /^Ints?$/.test(t) && !o.open;
    const openEnum = o.enum && o.open;
    const pctUnit = /^Percents?$/.test(t) && o.unit === '%';
    const ti = openEnum ? openCombo(o.enum, (v) => { ti.input.value = v; commit(); }) : isInt ? spinInput(o.unit, o) : textInput(o.unit);
    if (ctx.wide || /Points|Strings/.test(t) && ctx.wide) box.classList.add('ox-wide');
    const input = ti.input;
    input.inputMode = /String|Point/.test(t) ? 'text' : 'decimal';
    refresh = () => { const v = isNil(get()) ? (ctx.naValue ?? '') : valText(get()); input.value = pctUnit ? v.replace(/%$/, '') : v; };
    const commit = () => {
      let s = input.value.trim();
      if (/^(Int|Ints|Float|Floats)$/.test(t)) {
        let n = parseFloat(s);
        if (isNaN(n)) { refresh(); return; }
        if (o.min !== undefined) n = Math.max(o.min, n);
        if (o.max !== undefined) n = Math.min(o.max, n);
        if (/Int/.test(t)) n = Math.round(n);
        s = String(n);
      } else if (/^Percents?$/.test(t)) {
        const n = parseFloat(s);
        if (isNaN(n)) { refresh(); return; }
        s = Math.min(o.max ?? 1e9, Math.max(o.min ?? -1e9, n)) + '%';
      } else if (/FloatOrPercent|FloatsOrPercents/.test(t)) {
        const n = parseFloat(s);
        if (isNaN(n)) { refresh(); return; }
        s = s.includes('%') ? n + '%' : String(n);
      } else if (/Points/.test(t)) {
        s = s.split(/[,;]\s*/).filter(Boolean);
      }
      set(s);
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    ti.onStep = commit;
    box.append(ti);
  }
  box.refresh = () => { refresh(); };
  refresh();
  return box;
}

// TextInput: a rounded box, the value on the left, the side text (unit) on the right
function textInput(unit, prefix) {
  const w = el('span', 'ox-ti');
  if (prefix) w.append(el('span', 'ox-pre', prefix));
  const input = el('input'); input.type = 'text'; input.spellcheck = false;
  w.append(input);
  if (unit) w.append(el('span', 'ox-unit', unit));
  w.input = input;
  return w;
}

// Editable ComboBox (f_enum_open / i_enum_open / select_open): chevron on the left opens the list, the text can be typed
function openCombo(items, onPick) {
  const w = el('span', 'ox-ti ox-ocombo');
  const chev = el('button', 'ox-arr ox-ochev'); chev.type = 'button'; chev.tabIndex = -1; chev.append(icon('drop_down', 'ox-chev'));
  const input = el('input'); input.type = 'text'; input.spellcheck = false;
  w.append(chev, input);
  chev.addEventListener('click', () => { if (!input.disabled) openList(w, items.map(([v, l]) => ({ v, l, on: String(v) === input.value })), onPick); });
  w.input = input;
  return w;
}

// SpinInput: arrows on the left, value, unit
function spinInput(unit, o) {
  const w = el('span', 'ox-ti ox-spin');
  const arrows = el('span', 'ox-arrows');
  const up = el('button', 'ox-arr'); up.type = 'button'; up.tabIndex = -1; up.append(icon('spin_inc', 'ox-ai'));
  const dn = el('button', 'ox-arr'); dn.type = 'button'; dn.tabIndex = -1; dn.append(icon('spin_dec', 'ox-ai'));
  arrows.append(up, dn);
  const input = el('input'); input.type = 'text'; input.spellcheck = false;
  w.append(arrows, input);
  if (unit) w.append(el('span', 'ox-unit', unit));
  const step = (d) => {
    if (input.disabled) return;
    let n = (parseInt(input.value, 10) || 0) + d;
    if (o.min !== undefined) n = Math.max(o.min, n);
    if (o.max !== undefined) n = Math.min(o.max, n);
    input.value = String(n);
    w.onStep?.();
  };
  up.addEventListener('click', () => step(1));
  dn.addEventListener('click', () => step(-1));
  w.input = input;
  return w;
}

// ComboBox: chevron on the left, the label, a drop-down list
function comboBox(items, onPick, { wide = false } = {}) {
  const b = el('button', 'ox-combo' + (wide ? ' ox-combo-wide' : '')); b.type = 'button';
  const chev = icon('drop_down', 'ox-chev');
  const txt = el('span', 'ox-ctext');
  b.append(chev, txt);
  let value = '';
  b.setValue = (v) => {
    value = v;
    const it = items.find(([x]) => String(x) === String(v));
    txt.textContent = it ? it[1] : v;
    b.title = txt.textContent;
  };
  b.setItems = (list) => { items = list; b.setValue(value); };
  b.getValue = () => value;
  b.addEventListener('click', () => {
    if (b.disabled) return;
    openList(b, items.map(([v, l, grp]) => ({ v, l, grp, on: String(v) === String(value) })), (v) => { b.setValue(v); onPick(v); });
  });
  return b;
}

function openList(anchor, rows, onPick) {
  document.querySelector('.ox-drop')?.remove();
  const r = anchor.getBoundingClientRect();
  const list = el('div', 'ox-drop');
  list.style.left = `${r.left}px`;
  list.style.minWidth = `${r.width}px`;
  let lastGrp = null;
  for (const row of rows) {
    if (row.grp && row.grp !== lastGrp) { list.append(el('div', 'ox-drop-grp', row.grp)); lastGrp = row.grp; }
    const it = el('button', 'ox-drop-it' + (row.on ? ' on' : ''), row.l); it.type = 'button';
    it.addEventListener('click', () => { close(); onPick(row.v); });
    list.append(it);
  }
  document.body.append(list);
  const below = window.innerHeight - r.bottom;
  const h = Math.min(list.scrollHeight, 360);
  if (below < h + 8 && r.top > below) list.style.top = `${Math.max(4, r.top - h - 2)}px`; else list.style.top = `${r.bottom + 2}px`;
  list.style.maxHeight = '360px';
  list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  const close = () => { list.remove(); document.removeEventListener('pointerdown', away, true); };
  const away = (e) => { if (!list.contains(e.target) && !anchor.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('pointerdown', away, true));
}

// "Set ..." button (bed shape, ramming, compatible printers, plugin capabilities): edit the raw value
function setButton(conf, kind, key, label = 'Set ...') {
  const b = el('button', 'ox-btn', label); b.type = 'button';
  b.addEventListener('click', () => {
    const o = OPTS[key] || {};
    const v = conf.get(kind, key);
    const text = Array.isArray(v) ? v.join('\n') : String(v ?? '');
    miniDialog(o.full || o.label || key, (o.tip ? o.tip + '\n\n' : '') + 'One value on each line.', text, (nv) => {
      const lines = nv.split('\n').map(s => s.trim()).filter(Boolean);
      conf.set(kind, key, /s$/.test(o.type || '') ? lines : lines.join(','));
    });
  });
  return b;
}

function miniDialog(title, help, value, onOk, { input = false, okText = 'OK' } = {}) {
  const back = el('div', 'ox-back ox-back2');
  const d = el('div', 'ox-mini');
  const head = el('div', 'ox-title'); head.append(el('span', '', title));
  const x = el('button', 'ox-x', '×'); x.type = 'button'; head.append(x);
  const body = el('div', 'ox-mini-body');
  if (help) body.append(el('p', 'ox-help', help));
  const f = input ? el('input', 'ox-mini-in') : el('textarea', 'ox-code');
  if (input) f.type = 'text';
  f.value = value; body.append(f);
  const msg = el('p', 'ox-msg'); body.append(msg);
  const foot = el('div', 'ox-foot');
  const ok = el('button', 'ox-btn ox-ok', okText); ok.type = 'button';
  const cancel = el('button', 'ox-btn', 'Cancel'); cancel.type = 'button';
  foot.append(ok, cancel);
  d.append(head, body, foot); back.append(d); document.body.append(back);
  const close = () => back.remove();
  x.addEventListener('click', close); cancel.addEventListener('click', close);
  ok.addEventListener('click', () => { const r = onOk(f.value); if (r === false) return; if (typeof r === 'string') { msg.textContent = r; return; } close(); });
  f.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); if (input && e.key === 'Enter') ok.click(); });
  setTimeout(() => f.focus());
  return { close, msg };
}

// ---------------------------------------------------------------- the window
export function openDialog(conf, kind, { onClose, page } = {}) {
  loadCss();
  document.querySelector('.ox-back')?.remove();
  const pages = TABS[kind];
  let mode = getMode();
  let cur = Math.max(0, pages.findIndex(p => p.title === page));
  let searching = '';

  const back = el('div', 'ox-back');
  const win = el('div', 'ox-win ox-' + kind);
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-label', TITLES[kind]);
  // title bar
  const tbar = el('div', 'ox-title');
  const close = el('button', 'ox-x', '×'); close.type = 'button'; close.title = 'Close';
  tbar.append(el('span', '', TITLES[kind]), close);
  // top panel
  const top = el('div', 'ox-top');
  const undoAll = el('button', 'ox-ib'); undoAll.type = 'button';
  const undoImg = icon('dot'); undoAll.append(undoImg);
  const combo = comboBox([], (v) => conf.select(kind, v), { wide: true });
  const save = el('button', 'ox-ib'); save.type = 'button'; save.title = 'Save current ' + (kind === 'printer' ? 'Printer settings' : kind === 'filament' ? 'Filament settings' : 'Process settings'); save.append(icon('save'));
  const del = el('button', 'ox-ib'); del.type = 'button'; del.title = 'Delete this preset'; del.append(icon('cross'));
  const srch = el('button', 'ox-ib ox-wide-gap'); srch.type = 'button'; srch.title = 'Search in preset'; srch.append(icon('search'));
  const sbox = el('span', 'ox-search'); sbox.hidden = true;
  const sIn = el('input'); sIn.type = 'text'; sIn.placeholder = 'Search in preset...';
  sbox.append(icon('search'), sIn);
  top.append(undoAll, combo, save, del, srch, sbox);
  let modeSw = null;
  if (kind !== 'process') {
    // TabPrint has no mode switch; the Printer and Filament tabs have one
    const mi = el('button', 'ox-ib ox-wide-gap'); mi.type = 'button'; mi.title = 'Cycle settings visibility'; mi.append(icon('advanced'));
    modeSw = el('button', 'ox-mode'); modeSw.type = 'button';
    for (let i = 0; i < 3; i++) modeSw.append(el('i'));
    const thumb = el('b'); modeSw.append(thumb);
    const paintMode = () => { modeSw.dataset.sel = String(mode); modeSw.title = `Settings visibility: ${MODES[mode]}`; modeSw.setAttribute('aria-label', modeSw.title); };
    modeSw.paint = paintMode;
    modeSw.addEventListener('click', (e) => {
      const r = modeSw.getBoundingClientRect();
      mode = Math.max(0, Math.min(2, Math.floor((e.clientX - r.left) / (r.width / 3))));
      setMode(mode); paintMode(); draw();
    });
    mi.addEventListener('click', () => { mode = (mode + 1) % 3; setMode(mode); paintMode(); draw(); });
    top.append(mi, modeSw);
    paintMode();
  }
  // tabs
  const tabs = el('div', 'ox-tabs');
  const body = el('div', 'ox-body');
  win.append(tbar, top, tabs, body);
  back.append(win);
  document.body.append(back);

  const presetItems = () => {
    const items = [];
    const user = Object.keys(conf.user[kind]);
    for (const n of user) items.push([n, n + (n === conf.sel[kind] && conf.dirty(kind) ? ' (modified)' : ''), 'User presets']);
    const sys = kind === 'process' ? conf.processesFor() : Object.keys(PRESETS[kind]);
    for (const n of sys) items.push([n, n + (n === conf.sel[kind] && conf.dirty(kind) ? ' (modified)' : ''), 'System presets']);
    if (!items.some(i => i[0] === conf.sel[kind])) items.unshift([conf.sel[kind], conf.sel[kind], 'System presets']);
    return items;
  };

  const ctxFor = () => ({ printer: (k) => conf.get('printer', k), process: (k) => conf.get('process', k), bed: conf.bed, mode });

  // Is a line visible in this mode? Orca hides a line when all its options are above the mode.
  const lineMode = (ln) => Math.min(...ln.keys.map(k => OPTS[k]?.mode ?? 0));

  function drawTabs() {
    tabs.textContent = '';
    pages.forEach((p, i) => {
      const b = el('button', 'ox-tab' + (i === cur && !searching ? ' on' : ''), p.title); b.type = 'button';
      b.addEventListener('click', () => { cur = i; if (searching) endSearch(); draw(); body.scrollTop = 0; });
      tabs.append(b);
    });
  }

  function drawLine(ln, g, st) {
    const keys = ln.keys.filter(k => OPTS[k] || ln.widget);
    if (!keys.length) return null;
    if (keys.some(k => st.hide.has(k))) return null;
    if (!searching && lineMode(ln) > mode) return null;
    const o0 = OPTS[keys[0]] || {};
    let label = ln.label ?? (st.label.get(keys[0]) || o0.label || o0.full || keys[0]);
    if (searching) {
      const hay = (label + ' ' + keys.join(' ') + ' ' + keys.map(k => (OPTS[k]?.label || '') + ' ' + (OPTS[k]?.full || '')).join(' ')).toLowerCase();
      if (!hay.includes(searching)) return null;
    }
    const row = el('div', 'ox-line');
    const mod = keys.some(k => conf.modified(kind, k));
    row.classList.toggle('mod', mod);
    if (ln.wide || ln.code) row.classList.add('ox-line-wide');
    // Setting Overrides: check box in front of the label
    if (ln.check) {
      const k = keys[0];
      const c = el('button', 'ox-check ox-near'); c.type = 'button';
      const on = !isNil(conf.get(kind, k));
      const dis = st.off.has(k + '#check');
      c.disabled = dis;
      c.append(icon(`check_${on ? 'on' : 'off'}${dis ? '_disabled' : ''}`, 'ox-ci'));
      c.title = dis ? st.off.get(k + '#check') : (on ? 'Uncheck to use the value of the printer preset' : 'Check to set this value for the filament');
      c.addEventListener('click', () => {
        if (on) conf.set(kind, k, 'nil');
        else {
          const pk = k.replace(/^filament_/, '');
          const pv = conf.get(kind === 'filament' && /ironing/.test(k) ? 'process' : 'printer', pk);
          conf.set(kind, k, first(pv) ?? OPTS[k]?.def ?? '0');
        }
      });
      row.append(c);
      row.classList.add('ox-has-near');
    }
    const lab = el('span', 'ox-label', label);
    const tip = [];
    if (ln.path) tip.push(WIKI + ln.path.replace(/^\//, ''));
    const otip = o0.tip || '';
    if (otip) tip.push(otip);
    tip.push('parameter name\t' + keys.join(', '));
    lab.title = tip.join('\n\n');
    if (ln.path) {
      lab.classList.add('ox-link');
      lab.addEventListener('click', () => window.open(WIKI + ln.path, '_blank', 'noopener'));
    }
    if (!(g.nolabel && (ln.wide || ln.code))) row.append(lab); else row.classList.add('ox-nolabel');
    const fields = el('span', 'ox-fields');
    // undo arrow: shown when the value is not the preset value
    const undo = el('button', 'ox-undo'); undo.type = 'button';
    undo.title = 'Click to reset current value and attach to the global value.';
    undo.append(icon('undo', 'ox-ui'));
    undo.hidden = !mod;
    undo.addEventListener('click', () => { for (const k of keys) conf.reset(kind, k); });
    fields.append(undo);
    if (ln.widget) {
      if (ln.widget === 'compatible_printers' || ln.widget === 'compatible_prints') {
        const v = conf.get(kind, ln.widget);
        const all = !(Array.isArray(v) ? v.filter(Boolean).length : String(v || '').trim());
        const c = el('button', 'ox-check'); c.type = 'button';
        c.append(icon(`check_${all ? 'on' : 'off'}`, 'ox-ci'));
        c.addEventListener('click', () => conf.set(kind, ln.widget, all ? [conf.sel.printer] : ''));
        const sb = setButton(conf, kind, ln.widget);
        sb.disabled = all;
        fields.append(c, el('span', 'ox-sub', 'All'), sb);
      } else fields.append(setButton(conf, kind, ln.widget));
    } else {
      for (const k of keys) {
        const o = OPTS[k];
        if (!o) continue;
        if (o.plugin) { fields.append(setButton(conf, kind, k, 'Set ...')); continue; }
        if (keys.length > 1) {
          const sub = ln.sub?.[k] ?? o.label ?? '';
          if (sub && sub !== label) fields.append(el('span', 'ox-sub', sub));
        }
        let naValue;
        if (ln.check && isNil(conf.get(kind, k))) {
          const pk = k.replace(/^filament_/, '');
          naValue = String(first(conf.get(/ironing/.test(k) ? 'process' : 'printer', pk)) ?? '');
        }
        const f = makeField(conf, kind, k, { wide: ln.wide, code: ln.code, h: ln.h, naValue });
        if (st.off.has(k) || st.na.has(k)) {
          f.classList.add('ox-dis');
          for (const i of f.querySelectorAll('input, textarea, button')) i.disabled = true;
          f.refreshDisabled?.();
          const why = st.off.get(k);
          f.title = why || (st.na.has(k) ? 'N/A: the value of the ' + (/ironing/.test(k) ? 'process' : 'printer') + ' preset is used.' : '');
        } else {
          f.title = (o.full || o.label || k) + (o.tip ? '\n\n' + o.tip : '');
        }
        if (conf.modified(kind, k)) f.classList.add('mod');
        fields.append(f);
      }
    }
    row.append(fields);
    return row;
  }

  function drawPage(p, box, st, showPageName) {
    let n = 0;
    for (const g of p.groups) {
      const rows = g.lines.map(ln => drawLine(ln, g, st)).filter(Boolean);
      if (!rows.length) continue;
      const grp = el('div', 'ox-grp');
      const head = el('div', 'ox-ghead');
      if (g.icon) head.append(icon(g.icon, 'ox-gi'));
      head.append(el('span', 'ox-gt', showPageName ? `${p.title} > ${g.title}` : g.title), el('span', 'ox-gl'));
      grp.append(head, ...rows);
      box.append(grp);
      n += rows.length;
    }
    return n;
  }

  function draw() {
    const keep = body.scrollTop;
    combo.setItems(presetItems());
    combo.setValue(conf.sel[kind]);
    const dirty = conf.dirty(kind);
    undoImg.src = `img/orca/${dirty ? 'undo' : 'dot'}.svg`;
    undoAll.title = dirty ? 'Click to reset all settings to the last saved preset.' : 'All settings are the same as the saved preset.';
    undoAll.disabled = !dirty;
    del.disabled = !conf.isUser(kind, conf.sel[kind]);
    del.title = del.disabled ? 'System presets cannot be deleted' : 'Delete this preset';
    drawTabs();
    const st = toggleState(kind, (k) => conf.get(kind, k), ctxFor());
    body.textContent = '';
    let n = 0;
    if (searching) { for (const p of pages) n += drawPage(p, body, st, true); } else n = drawPage(pages[cur], body, st, false);
    if (!n) body.append(el('p', 'ox-empty', searching ? 'No setting matches.' : 'Nothing to show on this page in ' + MODES[mode] + ' mode.'));
    body.scrollTop = keep;
  }

  function endSearch() {
    searching = ''; sIn.value = '';
    sbox.hidden = true; combo.hidden = false; save.hidden = false; del.hidden = false; undoAll.hidden = false; srch.hidden = false;
  }
  srch.addEventListener('click', () => {
    sbox.hidden = false; combo.hidden = true; save.hidden = true; del.hidden = true; undoAll.hidden = true; srch.hidden = true;
    sIn.focus();
  });
  sIn.addEventListener('input', () => { searching = sIn.value.trim().toLowerCase(); draw(); });
  sIn.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); endSearch(); draw(); } });
  sIn.addEventListener('blur', () => { if (!sIn.value) { endSearch(); draw(); } });

  undoAll.addEventListener('click', () => { delete conf.edits[kind][conf.sel[kind]]; conf.changed({ kind, preset: true }); });
  save.addEventListener('click', () => {
    const base = conf.sel[kind].replace(/ @System| @Voron| \(modified\)/g, '');
    miniDialog('Save preset', 'Save ' + (kind === 'printer' ? 'printer' : kind) + ' preset as:', conf.isUser(kind, conf.sel[kind]) ? conf.sel[kind] : base + ' - Copy', (name) => {
      name = name.trim();
      if (!name) return 'The name is empty.';
      if (name in PRESETS[kind]) return 'The name cannot be the same as a system preset name.';
      if (conf.isUser(kind, name) && name === conf.sel[kind]) {
        Object.assign(conf.user[kind][name].values, conf.editsOf(kind));
        delete conf.edits[kind][name];
        conf.changed({ kind, preset: true });
        return true;
      }
      return conf.saveAs(kind, name) ? true : 'Could not save the preset.';
    }, { input: true, okText: 'Save' });
  });
  del.addEventListener('click', () => {
    if (del.disabled) return;
    const name = conf.sel[kind];
    miniDialog('Delete preset', `Are you sure to delete the selected preset?\n\n${name}`, '', () => { conf.deleteUser(kind, name); return true; }, { input: true, okText: 'Delete' })
      .msg.previousElementSibling.hidden = true;
  });

  const onConf = (what) => {
    if (what?.kind && what.kind !== kind && !(kind !== 'printer' && what.kind === 'printer')) return;
    const a = document.activeElement;
    const focusKey = a && body.contains(a) ? a.closest('[data-key]')?.dataset.key : null;
    draw();
    if (focusKey) body.querySelector(`[data-key="${focusKey}"] input, [data-key="${focusKey}"] textarea`)?.focus();
  };
  conf.onChange(onConf);
  const off = () => {
    back.remove();
    document.querySelector('.ox-drop')?.remove();
    conf.listeners = conf.listeners.filter(x => x !== onConf);
    document.removeEventListener('keydown', esc);
    onClose?.();
  };
  const esc = (e) => { if (e.key === 'Escape' && !document.querySelector('.ox-back2') && !document.querySelector('.ox-drop')) off(); };
  document.addEventListener('keydown', esc);
  close.addEventListener('click', off);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) off(); });
  draw();
  return { close: off, el: win, select: (title) => { const i = pages.findIndex(p => p.title === title); if (i >= 0) { cur = i; draw(); } } };
}
