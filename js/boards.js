// Board swap: change the controller board in a printer.cfg. Only the board side changes:
// pins, stepper driver type and driver pins, the MCU chip in the serial path and [board_pins].
// Sizes, speeds, currents, macros and the rest stay as the user has them.
import { BOARDS } from './boards-data.js';
export { BOARDS };

const HEADER = /^\[([^\]]+)\]/;
// options that a new driver section takes over from the old one
const TMC_KEEP = ['run_current', 'hold_current', 'stealthchop_threshold', 'interpolate'];

function sections(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(HEADER);
    if (m) { if (out.length) out[out.length - 1].end = i; out.push({ name: m[1].trim(), start: i, end: lines.length }); }
  }
  return out;
}
const optRe = (k) => new RegExp(`^${k}\\s*[:=]`);

// The section in the user's config that matches a section name of the board file.
function findSection(secs, name) {
  const exact = secs.find((s) => s.name === name);
  if (exact) return exact;
  // controller fan: [controller_fan controller_fan] or [heater_fan controller_fan]
  const word = name.split(' ')[1];
  if (word === 'controller_fan') return secs.find((s) => / controller_fan$/.test(s.name));
  return null;
}

// Which board a printer.cfg is for (most matching step pins), or null.
export function detectBoard(cfg) {
  const lines = cfg.split('\n'); const secs = sections(lines);
  let best = null, bestN = 0;
  for (const b of BOARDS) {
    let n = 0;
    for (const st of ['stepper_x', 'stepper_y', 'stepper_z', 'extruder']) {
      const s = findSection(secs, st); const want = b.sections[st]?.step_pin;
      if (!s || !want) continue;
      for (let i = s.start + 1; i < s.end; i++) if (optRe('step_pin').test(lines[i]) && lines[i].split(/[:=]/)[1].split('#')[0].trim() === want) n++;
    }
    if (n > bestN) { bestN = n; best = b; }
  }
  return bestN >= 2 ? best : null;
}

// Returns { text, changes: [string] }.
export function swapBoard(cfg, toId) {
  const b = BOARDS.find((x) => x.id === toId);
  if (!b) throw new Error('Unknown board ' + toId);
  let lines = cfg.split('\n');
  const changes = [];

  // 1. driver sections (type can change, for example TMC2209 -> TMC5160 on the Leviathan A/B)
  for (const [stepper, type] of Object.entries(b.drivers)) {
    const secs = sections(lines);
    const old = secs.find((s) => /^tmc\d+ /.test(s.name) && s.name.split(' ')[1] === stepper);
    if (old && old.name.split(' ')[0] === type) continue; // same driver: pins are set in step 2
    const want = b.sections[`${type} ${stepper}`] || {};
    const keep = {};
    let last = old ? old.start : -1;
    if (old) {
      for (let i = old.start + 1; i < old.end; i++) {
        const m = lines[i].match(/^(\w+)\s*[:=]\s*(.*)$/);
        if (m) { last = i; if (TMC_KEEP.includes(m[1])) keep[m[1]] = m[2]; }
      }
    }
    const body = [`[${type} ${stepper}]`];
    for (const [k, v] of Object.entries(want)) body.push(`${k}: ${v}`);
    for (const k of TMC_KEEP) if (keep[k] !== undefined) body.push(`${k}: ${keep[k]}`);
    if (type === 'tmc5160' && keep.run_current === undefined) body.push('run_current: 0.8');
    if (old) {
      const oldType = old.name.split(' ')[0];
      lines.splice(old.start, last - old.start + 1, ...body);
      changes.push(oldType === type ? `[${type} ${stepper}]: driver pins` : `[${stepper}] driver: ${oldType.toUpperCase()} -> ${type.toUpperCase()}`);
    } else {
      const st = findSection(sections(lines), stepper);
      if (!st) continue;
      lines.splice(st.end, 0, ...body, '');
      changes.push(`[${type} ${stepper}]: added`);
    }
  }

  // 2. pins of the other sections
  for (const [name, opts] of Object.entries(b.sections)) {
    const secs = sections(lines);
    const s = findSection(secs, name);
    if (!s) continue;
    if (name === 'board_pins') {
      // replace the aliases block (it has continuation lines)
      let i = s.start + 1;
      while (i < s.end && !optRe('aliases').test(lines[i])) i++;
      if (i >= s.end) continue;
      let j = i + 1;
      while (j < s.end && /^\s+\S/.test(lines[j])) j++;
      const parts = opts.aliases.split(/,\s*/).filter(Boolean);
      const block = ['aliases:'];
      for (let k = 0; k < parts.length; k += 4) block.push('    ' + parts.slice(k, k + 4).join(', ') + (k + 4 < parts.length ? ',' : ''));
      lines.splice(i, j - i, ...block);
      changes.push('[board_pins]: EXP1 / EXP2 aliases');
      continue;
    }
    for (const [k, v] of Object.entries(opts)) {
      let found = false;
      for (let i = s.start + 1; i < s.end; i++) {
        if (!optRe(k).test(lines[i])) continue;
        found = true;
        const cur = lines[i].split(/[:=]/).slice(1).join(':').split('#')[0].trim();
        if (cur !== v) { lines[i] = `${k}: ${v}`; changes.push(`[${s.name}] ${k}: ${cur} -> ${v}`); }
        break;
      }
      if (!found && k.endsWith('pin')) { lines.splice(s.start + 1, 0, `${k}: ${v}`); changes.push(`[${s.name}] ${k}: added ${v}`); }
    }
  }

  // 3. MCU chip in the serial path, and the "Board:" note at the top
  for (let i = 0; i < lines.length; i++) {
    if (/^serial\s*:/.test(lines[i]) && /stm32\w+xx/.test(lines[i])) {
      const n = lines[i].replace(/stm32\w+xx/, b.mcu);
      if (n !== lines[i]) { lines[i] = n; changes.push(`[mcu] serial: ${b.mcu}`); }
    }
    if (/^# Board: /.test(lines[i])) lines[i] = `# Board: ${b.name}, ${b.driverText}`;
  }
  return { text: lines.join('\n'), changes };
}
