// OrcaSlicer-style settings for the browser slicer.
// The option list, labels, tooltips, page/group layout and the Voron + Generic presets come from
// the OrcaSlicer source (js/orca/orca-data.js, made by tools/extract_orca.py).
// The browser slicer (js/slicer/slicer.js) uses part of these options. toEngine() below lists them.
import { OPTS, TABS, PRESETS, ORCA_REV } from './orca-data.js';
import { openDialog as openOrcaDialog } from './dialog.js';

export { OPTS, TABS, PRESETS, ORCA_REV };

const SKEY = 'voronsim.orca';
const KINDS = ['printer', 'filament', 'process'];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const icon = (name, cls = 'oi') => { const i = el('img', cls); i.src = `img/orca/${name}.svg`; i.alt = ''; i.draggable = false; return i; };

// ---------------------------------------------------------------- which options the browser slicer uses
// Orca key -> what it does in the browser slicer. Options not in this list are shown like Orca,
// saved, exported and written to the G-code config block, but the browser slicer does not use them.
export const ENGINE_KEYS = new Set([
  'layer_height', 'initial_layer_print_height', 'line_width', 'initial_layer_line_width', 'wall_loops',
  'top_shell_layers', 'bottom_shell_layers', 'sparse_infill_density', 'sparse_infill_pattern', 'infill_wall_overlap',
  'outer_wall_speed', 'inner_wall_speed', 'sparse_infill_speed', 'internal_solid_infill_speed', 'top_surface_speed',
  'initial_layer_speed', 'travel_speed', 'retraction_length', 'retraction_speed', 'retraction_minimum_travel', 'z_hop',
  'skirt_loops', 'skirt_distance', 'brim_type', 'brim_width', 'enable_support', 'support_on_build_plate_only',
  'support_threshold_angle', 'support_object_xy_distance', 'support_base_pattern_spacing', 'support_interface_top_layers',
  'support_speed', 'support_interface_speed', 'ironing_type', 'ironing_spacing', 'ironing_flow', 'ironing_speed',
  'seam_position', 'wall_sequence', 'nozzle_temperature', 'nozzle_temperature_initial_layer', 'fan_max_speed',
  'close_fan_the_first_x_layers', 'filament_diameter', 'filament_density', 'filament_type', 'filament_cost',
  'cool_plate_temp', 'cool_plate_temp_initial_layer', 'eng_plate_temp', 'eng_plate_temp_initial_layer',
  'hot_plate_temp', 'hot_plate_temp_initial_layer', 'textured_plate_temp', 'textured_plate_temp_initial_layer',
  'textured_cool_plate_temp', 'textured_cool_plate_temp_initial_layer', 'supertack_plate_temp', 'supertack_plate_temp_initial_layer',
  'printable_area', 'printable_height', 'nozzle_diameter', 'machine_start_gcode', 'machine_end_gcode', 'curr_bed_type',
  'default_filament_colour',
]);

const BED_KEYS = {
  'Cool Plate': 'cool_plate_temp', 'Engineering Plate': 'eng_plate_temp', 'High Temp Plate': 'hot_plate_temp',
  'Textured PEI Plate': 'textured_plate_temp', 'Textured Cool Plate': 'textured_cool_plate_temp', 'Supertack Plate': 'supertack_plate_temp',
};

// ---------------------------------------------------------------- values
// Values are kept as Orca keeps them in its .json presets: strings ("0.2", "15%", "1" for on).
function defString(o) {
  if (!o || o.def === undefined || o.def === null) return '';
  if (typeof o.def === 'boolean') return o.def ? '1' : '0';
  if (Array.isArray(o.def)) return o.def.join(',');
  return String(o.def);
}
const first = (v) => (Array.isArray(v) ? v[0] : v);
export const num = (v, d = 0) => { const n = parseFloat(String(first(v) ?? '').replace('%', '')); return isNaN(n) ? d : n; };
const bool = (v) => { const s = String(first(v) ?? ''); return s === '1' || s === 'true'; };

function printerForBed(size) {
  const want = Math.round(size?.[0] || 350);
  const names = Object.keys(PRESETS.printer);
  return names.find(n => n === `Voron 2.4 ${want} 0.4 nozzle`) || names.find(n => n.includes(`${want} 0.4 nozzle`)) || 'Voron 2.4 350 0.4 nozzle';
}

export class OrcaConfig {
  constructor(bedSize) {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch { /* ignore */ }
    this.sel = { printer: s.sel?.printer, filament: s.sel?.filament, process: s.sel?.process };
    this.edits = { printer: {}, filament: {}, process: {}, ...(s.edits || {}) };
    this.user = { printer: {}, filament: {}, process: {}, ...(s.user || {}) };
    this.bed = s.bed || 'Textured PEI Plate';
    this.color = s.color || '#2196f3';
    this.advanced = s.advanced === undefined ? true : !!s.advanced; // Orca starts in simple mode; here all options show by default
    this.recent = Array.isArray(s.recent) ? s.recent : [];
    if (!this.exists('printer', this.sel.printer)) this.sel.printer = printerForBed(bedSize);
    const pr = this.preset('printer', this.sel.printer);
    if (!this.exists('process', this.sel.process)) this.sel.process = pr.default_print_profile && this.exists('process', pr.default_print_profile) ? pr.default_print_profile : '0.20mm Standard @Voron';
    if (!this.exists('filament', this.sel.filament)) this.sel.filament = 'Generic ABS @System';
    this.listeners = [];
  }
  onChange(fn) { this.listeners.push(fn); }
  changed(what) { this.save(); for (const f of this.listeners) f(what); }
  save() {
    try { localStorage.setItem(SKEY, JSON.stringify({ sel: this.sel, edits: this.edits, user: this.user, bed: this.bed, color: this.color, advanced: this.advanced, recent: this.recent })); } catch { /* private mode */ }
  }
  exists(kind, name) { return !!name && (name in PRESETS[kind] || name in this.user[kind]); }
  isUser(kind, name) { return name in this.user[kind]; }
  // all values of a preset (system preset, or user preset on top of its system parent)
  preset(kind, name) {
    if (name in this.user[kind]) {
      const u = this.user[kind][name];
      return { ...(PRESETS[kind][u.inherits] || {}), ...u.values };
    }
    return PRESETS[kind][name] || {};
  }
  presetValue(kind, key) {
    const p = this.preset(kind, this.sel[kind]);
    if (key in p) return Array.isArray(p[key]) && OPTS[key] && !/s$/.test(OPTS[key].type) ? p[key][0] : p[key];
    return defString(OPTS[key]);
  }
  editsOf(kind) { const n = this.sel[kind]; return (this.edits[kind][n] ||= {}); }
  get(kind, key) {
    const e = this.edits[kind][this.sel[kind]];
    if (e && key in e) return e[key];
    return this.presetValue(kind, key);
  }
  set(kind, key, value) {
    const e = this.editsOf(kind);
    if (String(value) === String(this.presetValue(kind, key))) delete e[key]; else e[key] = value;
    this.changed({ kind, key });
  }
  reset(kind, key) { delete this.editsOf(kind)[key]; this.changed({ kind, key }); }
  modified(kind, key) { const e = this.edits[kind][this.sel[kind]]; return !!e && key in e; }
  dirty(kind) { const e = this.edits[kind][this.sel[kind]]; return !!e && Object.keys(e).length > 0; }
  select(kind, name) {
    if (!this.exists(kind, name)) return;
    this.sel[kind] = name;
    if (kind === 'printer') {
      // keep a process that fits the nozzle
      const nd = num(this.get('printer', 'nozzle_diameter'), 0.4);
      const fits = this.processesFor().includes(this.sel.process);
      if (!fits) {
        const def = this.preset('printer', name).default_print_profile;
        this.sel.process = this.exists('process', def) ? def : (this.processesFor()[0] || this.sel.process);
      }
      void nd;
    }
    this.changed({ kind, preset: true });
  }
  saveAs(kind, name) {
    name = name.trim();
    if (!name || name in PRESETS[kind]) return false;
    const base = this.isUser(kind, this.sel[kind]) ? this.user[kind][this.sel[kind]].inherits : this.sel[kind];
    const values = { ...(this.isUser(kind, this.sel[kind]) ? this.user[kind][this.sel[kind]].values : {}), ...this.editsOf(kind) };
    this.user[kind][name] = { inherits: base, values };
    delete this.edits[kind][this.sel[kind]];
    this.sel[kind] = name;
    this.changed({ kind, preset: true });
    return true;
  }
  deleteUser(kind, name) {
    if (!this.isUser(kind, name)) return;
    const base = this.user[kind][name].inherits;
    delete this.user[kind][name];
    delete this.edits[kind][name];
    if (this.sel[kind] === name) this.sel[kind] = base;
    this.changed({ kind, preset: true });
  }
  // process presets made for the nozzle of the selected printer (like Orca's compatible list)
  processesFor() {
    const nd = String(num(this.get('printer', 'nozzle_diameter'), 0.4));
    return Object.keys(PRESETS.process).filter((n) => {
      const m = / (\d+(?:\.\d+)?) nozzle @/.exec(n);
      return m ? String(+m[1]) === nd : nd === '0.4';
    });
  }
  // one flat config like Orca writes to the end of the G-code
  full() {
    const out = {};
    for (const kind of KINDS) {
      const p = this.preset(kind, this.sel[kind]);
      for (const [k, v] of Object.entries(p)) if (k in OPTS) out[k] = v;
      Object.assign(out, this.edits[kind][this.sel[kind]] || {});
    }
    for (const k of Object.keys(OPTS)) if (!(k in out)) out[k] = defString(OPTS[k]);
    out.curr_bed_type = this.bed;
    out.printer_settings_id = this.sel.printer;
    out.filament_settings_id = this.sel.filament;
    out.print_settings_id = this.sel.process;
    out.filament_colour = this.color;
    return out;
  }
  bedSize() {
    const area = this.preset('printer', this.sel.printer).printable_area || ['0x0', '350x0', '350x350', '0x350'];
    let mx = 0, my = 0;
    for (const p of [].concat(area)) { const [x, y] = String(p).split('x').map(Number); mx = Math.max(mx, x || 0); my = Math.max(my, y || 0); }
    return [mx || 350, my || 350, num(this.get('printer', 'printable_height'), 310)];
  }
  // a preset file that desktop OrcaSlicer can import (File > Import > Import Configs)
  exportJson(kind) {
    const name = this.sel[kind];
    const base = this.isUser(kind, name) ? this.user[kind][name].inherits : name;
    const values = { ...(this.isUser(kind, name) ? this.user[kind][name].values : {}), ...this.editsOf(kind) };
    const type = kind === 'printer' ? 'machine' : kind;
    const out = { type, name: this.isUser(kind, name) ? name : `${name} (Voron Sim)`, inherits: base, from: 'User', instantiation: 'true' };
    for (const [k, v] of Object.entries(values)) out[k] = Array.isArray(v) ? v : (OPTS[k] && /s$/.test(OPTS[k].type) ? [String(v)] : String(v));
    return out;
  }
  importJson(obj) {
    const kind = obj.type === 'machine' ? 'printer' : obj.type;
    if (!KINDS.includes(kind) || !obj.name) throw new Error('This is not an OrcaSlicer printer, filament or process preset (.json).');
    let base = obj.inherits && obj.inherits in PRESETS[kind] ? obj.inherits : null;
    if (!base) base = kind === 'printer' ? this.sel.printer : kind === 'filament' ? 'Generic ABS @System' : this.sel.process;
    const values = {};
    for (const [k, v] of Object.entries(obj)) if (k in OPTS) values[k] = Array.isArray(v) && v.length === 1 ? v[0] : v;
    let name = String(obj.name);
    if (name in PRESETS[kind]) name += ' (imported)';
    this.user[kind][name] = { inherits: base, values };
    this.sel[kind] = name;
    this.changed({ kind, preset: true });
    return { kind, name, count: Object.keys(values).length };
  }
  addRecentColor(c) {
    this.recent = [c, ...this.recent.filter(x => x !== c)].slice(0, 16);
  }
}

// ---------------------------------------------------------------- Orca options -> browser slicer settings
export function toEngine(cfg) {
  const nd = num(cfg.nozzle_diameter, 0.4);
  const width = (v, d) => {
    const s = String(first(v) ?? '');
    const n = parseFloat(s);
    if (!(n > 0)) return d;
    return s.includes('%') ? nd * n / 100 : n;
  };
  const lw = width(cfg.line_width, nd * 1.125);
  const bedKey = BED_KEYS[cfg.curr_bed_type] || 'textured_plate_temp';
  const pattern = String(cfg.sparse_infill_pattern || 'grid');
  const infillPattern = pattern === 'gyroid' ? 'gyroid'
    : ['grid', 'rectilinear-grid', 'crosshatch', 'honeycomb', '3dhoneycomb', 'cubic', 'adaptivecubic', 'supportcubic', 'quartercubic'].includes(pattern) ? 'grid'
      : ['triangles', 'tri-hexagon', 'lightning', 'stars'].includes(pattern) ? 'triangles' : 'lines';
  const seam = String(cfg.seam_position || 'aligned');
  const wallSeq = String(cfg.wall_sequence || 'inner wall/outer wall');
  const area = [].concat(cfg.printable_area || []);
  let bx = 0, by = 0;
  for (const p of area) { const [x, y] = String(p).split('x').map(Number); bx = Math.max(bx, x || 0); by = Math.max(by, y || 0); }
  const filRetract = cfg.filament_retraction_length;
  const retractLength = filRetract !== undefined && filRetract !== '' && String(filRetract) !== 'nil' ? num(filRetract) : num(cfg.retraction_length, 0.5);
  return {
    material: String(first(cfg.filament_type) || 'ABS'),
    nozzleTemp: num(cfg.nozzle_temperature, 240),
    firstLayerNozzleTemp: num(cfg.nozzle_temperature_initial_layer, 0),
    bedTemp: num(cfg[bedKey], 100),
    firstLayerBedTemp: num(cfg[bedKey + '_initial_layer'], 0),
    fanPercent: num(cfg.fan_max_speed, 100),
    noFanFirstLayers: num(cfg.close_fan_the_first_x_layers, 1),
    filamentDensity: num(cfg.filament_density, 1.24),
    filamentDiameter: num(cfg.filament_diameter, 1.75),
    layerHeight: num(cfg.layer_height, 0.2),
    firstLayerHeight: num(cfg.initial_layer_print_height, 0.2),
    lineWidth: lw,
    firstLayerLineWidth: width(cfg.initial_layer_line_width, lw),
    wallLoops: Math.max(1, Math.round(num(cfg.wall_loops, 2))),
    topLayers: Math.round(num(cfg.top_shell_layers, 4)),
    bottomLayers: Math.round(num(cfg.bottom_shell_layers, 3)),
    infillDensity: num(cfg.sparse_infill_density, 15),
    infillPattern,
    infillOverlap: num(cfg.infill_wall_overlap, 15) / (String(cfg.infill_wall_overlap).includes('%') ? 100 : 1),
    outerWallSpeed: num(cfg.outer_wall_speed, 120),
    innerWallSpeed: num(cfg.inner_wall_speed, 180),
    sparseInfillSpeed: num(cfg.sparse_infill_speed, 200),
    solidInfillSpeed: num(cfg.internal_solid_infill_speed, 160),
    topSurfaceSpeed: num(cfg.top_surface_speed, 100),
    firstLayerSpeed: num(cfg.initial_layer_speed, 40),
    travelSpeed: num(cfg.travel_speed, 300),
    zSpeed: 15,
    retractLength,
    retractSpeed: num(cfg.retraction_speed, 35),
    retractMinTravel: num(cfg.retraction_minimum_travel, 2),
    skirtLoops: Math.round(num(cfg.skirt_loops, 0)),
    skirtDistance: num(cfg.skirt_distance, 2),
    brimWidth: String(cfg.brim_type) === 'no_brim' ? 0 : num(cfg.brim_width, 0),
    supportEnable: bool(cfg.enable_support) ? 'on' : 'off',
    supportBuildPlateOnly: bool(cfg.support_on_build_plate_only) ? 'on' : 'off',
    supportAngle: num(cfg.support_threshold_angle, 30) || 30,
    supportXYGap: num(cfg.support_object_xy_distance, 0.35),
    supportSpacing: num(cfg.support_base_pattern_spacing, 2.5),
    supportInterfaceLayers: Math.round(num(cfg.support_interface_top_layers, 2)),
    supportSpeed: num(cfg.support_speed, 150),
    supportInterfaceSpeed: num(cfg.support_interface_speed, 80),
    ironing: String(cfg.ironing_type || 'no ironing') === 'no ironing' ? 'off' : 'on',
    ironingSpacing: num(cfg.ironing_spacing, 0.1),
    ironingFlow: num(cfg.ironing_flow, 10),
    ironingSpeed: num(cfg.ironing_speed, 30),
    seamPosition: seam === 'nearest' ? 'nearest' : seam === 'random' ? 'random' : 'back',
    wallOrder: wallSeq.startsWith('outer') ? 'outer-inner' : 'inner-outer',
    zHop: num(cfg.z_hop, 0),
    bedSize: [bx || 350, by || 350, num(cfg.printable_height, 310)],
    startGcode: fillPlaceholders(String(cfg.machine_start_gcode || ''), cfg, bedKey),
    endGcode: fillPlaceholders(String(cfg.machine_end_gcode || ''), cfg, bedKey),
  };
}

// Orca placeholders like [nozzle_temperature_initial_layer] and {first_layer_print_min[0]}
function fillPlaceholders(text, cfg, bedKey) {
  if (!text.trim()) return '';
  const extra = {
    bed_temperature_initial_layer_single: cfg[bedKey + '_initial_layer'],
    bed_temperature_initial_layer: cfg[bedKey + '_initial_layer'],
    bed_temperature: cfg[bedKey],
    chamber_temperature: cfg.chamber_temperature,
  };
  const val = (k) => {
    const key = k.replace(/\[\d+\]$/, '');
    const v = key in extra ? extra[key] : cfg[key];
    if (v === undefined) return null;
    return String(first(v)).replace('%', '');
  };
  return text
    .replace(/\[([a-z_]+(?:\[\d+\])?)\]/g, (m, k) => val(k) ?? m)
    .replace(/\{([a-z_]+(?:\[\d+\])?)\}/g, (m, k) => val(k) ?? m);
}

// Orca writes all settings at the end of the G-code. We do the same, so the file says which settings made it.
export function configBlock(cfg) {
  const lines = ['; CONFIG_BLOCK_START'];
  for (const k of Object.keys(cfg).sort()) {
    let v = cfg[k];
    if (Array.isArray(v)) v = v.join(',');
    lines.push(`; ${k} = ${String(v).replace(/\n/g, '\\n')}`);
  }
  lines.push('; CONFIG_BLOCK_END');
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------- option widgets
// Make the input for one option, Orca style: text field + unit, check box, or drop-down.
function field(conf, kind, key, compact) {
  const o = OPTS[key];
  const wrap = el('span', 'of');
  if (!o) return wrap;
  const v = conf.get(kind, key);
  let input;
  const t = o.type;
  if (t === 'Bool' || t === 'Bools') {
    input = el('input');
    input.type = 'checkbox';
    input.checked = bool(v);
    input.addEventListener('change', () => conf.set(kind, key, input.checked ? '1' : '0'));
  } else if ((t === 'Enum' || o.enum) && o.enum && !o.open) {
    input = el('select');
    for (const [val, lab] of o.enum) { const op = el('option', '', lab); op.value = val; input.append(op); }
    input.value = String(first(v));
    if (input.selectedIndex < 0 && o.enum.length) { const op = el('option', '', String(first(v))); op.value = String(first(v)); input.append(op); input.value = op.value; }
    input.addEventListener('change', () => conf.set(kind, key, input.value));
  } else if (o.multiline || /gcode|notes|post_process|condition/.test(key)) {
    input = el('textarea', 'of-code');
    input.value = String(Array.isArray(v) ? v.join('\n') : v).replace(/\\n/g, '\n');
    input.rows = key.includes('notes') ? 4 : 8;
    input.spellcheck = false;
    input.addEventListener('change', () => conf.set(kind, key, input.value));
  } else {
    input = el('input');
    input.type = 'text';
    input.value = Array.isArray(v) ? v.join(', ') : String(v ?? '');
    input.inputMode = /String|Point/.test(t) ? 'text' : 'decimal';
    if (/Int|Float|Percent/.test(t)) input.classList.add('of-num');
    if (o.color) input.classList.add('of-color');
    input.addEventListener('change', () => {
      let s = input.value.trim();
      if (/^(Int|Ints|Float|Floats)$/.test(t)) {
        let n = parseFloat(s);
        if (isNaN(n)) { input.value = String(conf.get(kind, key)); return; }
        if (o.min !== undefined) n = Math.max(o.min, n);
        if (o.max !== undefined) n = Math.min(o.max, n);
        if (/Int/.test(t)) n = Math.round(n);
        s = String(n);
      } else if (/^Percent/.test(t)) {
        const n = parseFloat(s);
        if (isNaN(n)) { input.value = String(conf.get(kind, key)); return; }
        s = Math.min(o.max ?? 1e9, Math.max(o.min ?? -1e9, n)) + '%';
      } else if (/FloatOrPercent/.test(t)) {
        const n = parseFloat(s);
        if (isNaN(n)) { input.value = String(conf.get(kind, key)); return; }
        s = s.includes('%') ? n + '%' : String(n);
      } else if (/Points/.test(t)) {
        s = s.split(/[,;]\s*/).filter(Boolean);
      }
      input.value = Array.isArray(s) ? s.join(', ') : s;
      conf.set(kind, key, s);
    });
  }
  input.dataset.key = key;
  input.title = (o.full || o.label || key) + (o.tip ? '\n\n' + o.tip : '');
  if (compact && o.label) wrap.append(el('span', 'of-sub', o.label));
  wrap.append(input);
  if (o.unit) wrap.append(el('span', 'of-unit', o.unit.replace(/^mm\/s²$/, 'mm/s²')));
  return wrap;
}

// One settings line: [undo] label .......... field(s)
function line(conf, kind, ln, filter) {
  const keys = ln.keys.filter(k => OPTS[k]);
  if (!keys.length) return null;
  if (!conf.advanced && !filter && keys.every(k => OPTS[k].mode > 0)) return null;
  const o0 = OPTS[keys[0]];
  const label = ln.label || o0.label || o0.full || keys[0];
  if (filter) {
    const hay = (label + ' ' + keys.join(' ') + ' ' + keys.map(k => OPTS[k].label || '').join(' ')).toLowerCase();
    if (!hay.includes(filter)) return null;
  }
  const row = el('div', 'ol');
  const mod = keys.some(k => conf.modified(kind, k));
  const used = keys.some(k => ENGINE_KEYS.has(k));
  row.classList.toggle('mod', mod);
  row.classList.toggle('used', used);
  const undo = el('button', 'ol-undo');
  undo.type = 'button';
  undo.title = mod ? 'Changed from the preset. Click to go back to the preset value.' : 'Same as the preset';
  const ui = icon('undo', 'oi-s'); ui.hidden = !mod; undo.append(ui);
  undo.disabled = !mod;
  undo.addEventListener('click', () => { for (const k of keys) conf.reset(kind, k); });
  const lab = el('span', 'ol-label', label);
  lab.title = (o0.tip || '') + '\n\n' + keys.join(', ') + (used ? '\n✓ Used by the browser slicer.' : '\n○ Shown like OrcaSlicer. The browser slicer does not use it yet (it goes into the G-code config block and the preset export).');
  const dot = el('i', 'ol-dot');
  lab.prepend(dot);
  const fields = el('span', 'ol-fields');
  for (const k of keys) fields.append(field(conf, kind, k, keys.length > 1));
  row.append(undo, lab, fields);
  if (keys.some(k => OPTS[k].multiline || /gcode|notes/.test(k))) row.classList.add('ol-wide');
  return row;
}

export function renderPage(conf, kind, page, box, filter = '') {
  let n = 0;
  for (const g of page.groups) {
    const rows = g.lines.map(ln => line(conf, kind, ln, filter)).filter(Boolean);
    if (!rows.length) continue;
    const grp = el('div', 'og');
    const head = el('div', 'og-head');
    if (g.icon) head.append(icon(g.icon));
    head.append(el('span', '', g.title));
    grp.append(head, ...rows);
    box.append(grp);
    n += rows.length;
  }
  return n;
}

// ---------------------------------------------------------------- preset combo box
export function presetSelect(conf, kind, onPick) {
  const s = el('select', 'opreset');
  const fill = () => {
    s.textContent = '';
    const names = kind === 'process' ? conf.processesFor() : kind === 'printer'
      ? Object.keys(PRESETS.printer) : Object.keys(PRESETS.filament);
    const user = Object.keys(conf.user[kind]);
    if (user.length) {
      const og = el('optgroup'); og.label = 'User presets';
      for (const n of user) { const op = el('option', '', n); op.value = n; og.append(op); }
      s.append(og);
    }
    const og = el('optgroup'); og.label = 'System presets';
    for (const n of names) { const op = el('option', '', n); op.value = n; og.append(op); }
    if (!names.includes(conf.sel[kind]) && !user.includes(conf.sel[kind])) { const op = el('option', '', conf.sel[kind]); op.value = conf.sel[kind]; og.prepend(op); }
    s.append(og);
    s.value = conf.sel[kind];
    s.title = conf.sel[kind];
    // Orca puts "*" behind a preset with unsaved changes
    if (conf.dirty(kind)) { const op = s.selectedOptions[0]; if (op) op.textContent = conf.sel[kind] + ' *'; }
  };
  s.addEventListener('change', () => { conf.select(kind, s.value); onPick?.(s.value); });
  fill();
  s.refresh = fill;
  return s;
}

// ---------------------------------------------------------------- settings dialog (Printer / Filament, like Orca's settings window)
// The settings windows are in js/orca/dialog.js (built like OrcaSlicer 2.5.4).
export function openDialog(conf, kind, opts = {}) { return openOrcaDialog(conf, kind, opts); }
// eslint-disable-next-line no-unused-vars
function openDialogOld(conf, kind, { onClose } = {}) {
  const pages = TABS[kind];
  const back = el('div', 'odlg-back');
  const dlg = el('div', 'odlg');
  const head = el('div', 'odlg-head');
  const title = el('span', 'odlg-title', kind === 'printer' ? 'Printer settings' : kind === 'filament' ? 'Filament settings' : 'Process settings');
  const close = el('button', 'odlg-x', '×'); close.type = 'button'; close.title = 'Close';
  head.append(icon(kind === 'printer' ? 'printer' : kind === 'filament' ? 'filament' : 'custom-gcode_quality'), title, close);
  const bar = el('div', 'odlg-bar');
  const sel = presetSelect(conf, kind);
  const save = el('button', 'obtn', 'Save as…'); save.type = 'button';
  const del = el('button', 'obtn', 'Delete'); del.type = 'button';
  const exp = el('button', 'obtn', 'Export .json'); exp.type = 'button';
  exp.title = 'Save this preset as an OrcaSlicer .json file. Desktop OrcaSlicer: File > Import > Import Configs.';
  const adv = el('label', 'oswitch'); const advIn = el('input'); advIn.type = 'checkbox'; advIn.checked = conf.advanced; adv.append(advIn, el('span', '', 'Advanced'));
  const search = el('input', 'osearch'); search.type = 'search'; search.placeholder = 'Search settings';
  bar.append(sel, save, del, exp, search, adv);
  const nameRow = el('div', 'odlg-name'); nameRow.hidden = true;
  const nameIn = el('input'); nameIn.type = 'text'; nameIn.placeholder = 'Name of the new preset';
  const nameOk = el('button', 'obtn primary', 'Save'); nameOk.type = 'button';
  const nameMsg = el('span', 'muted');
  nameRow.append(nameIn, nameOk, nameMsg);
  const body = el('div', 'odlg-body');
  const nav = el('div', 'odlg-nav');
  const content = el('div', 'odlg-content');
  body.append(nav, content);
  dlg.append(head, bar, nameRow, body);
  back.append(dlg);
  document.body.append(back);
  let cur = 0;
  const draw = () => {
    nav.textContent = '';
    pages.forEach((p, i) => {
      const b = el('button', 'odlg-page' + (i === cur ? ' on' : '')); b.type = 'button';
      b.append(icon(p.icon), el('span', '', p.title));
      b.addEventListener('click', () => { cur = i; search.value = ''; draw(); });
      nav.append(b);
    });
    content.textContent = '';
    const f = search.value.trim().toLowerCase();
    let n = 0;
    if (f) for (const p of pages) n += renderPage(conf, kind, p, content, f);
    else n = renderPage(conf, kind, pages[cur], content);
    if (!n) content.append(el('p', 'muted', f ? 'No setting matches.' : 'Turn on "Advanced" to see the settings of this page.'));
    del.disabled = !conf.isUser(kind, conf.sel[kind]);
    sel.refresh();
  };
  const off = () => { back.remove(); conf.listeners = conf.listeners.filter(x => x !== onConf); onClose?.(); };
  const onConf = () => { if (document.activeElement && content.contains(document.activeElement)) { sel.refresh(); markMods(); return; } draw(); };
  const markMods = () => {
    for (const r of content.querySelectorAll('.ol')) {
      const keys = [...r.querySelectorAll('[data-key]')].map(x => x.dataset.key);
      const mod = keys.some(k => conf.modified(kind, k));
      r.classList.toggle('mod', mod);
      const u = r.querySelector('.ol-undo'); u.disabled = !mod; u.firstChild.hidden = !mod;
    }
  };
  conf.onChange(onConf);
  close.addEventListener('click', off);
  back.addEventListener('click', (e) => { if (e.target === back) off(); });
  document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { off(); document.removeEventListener('keydown', esc); } });
  search.addEventListener('input', draw);
  advIn.addEventListener('change', () => { conf.advanced = advIn.checked; conf.changed({ advanced: true }); });
  save.addEventListener('click', () => { nameRow.hidden = false; nameIn.value = conf.sel[kind].replace(/ @System| @Voron/, '') + ' - my'; nameIn.focus(); nameMsg.textContent = ''; });
  nameOk.addEventListener('click', () => {
    if (conf.saveAs(kind, nameIn.value)) { nameRow.hidden = true; } else nameMsg.textContent = 'Use a new name (not a system preset name).';
  });
  del.addEventListener('click', () => conf.deleteUser(kind, conf.sel[kind]));
  exp.addEventListener('click', () => {
    const data = conf.exportJson(kind);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 4)], { type: 'application/json' }));
    a.download = data.name.replace(/[^\w.@ -]+/g, '_') + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  draw();
  return { close: off };
}
