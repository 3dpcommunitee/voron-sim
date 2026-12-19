// Printer sizes. Every official size of the Voron printers in this project.
// Values from the official Voron Design Octopus configs (GPL-3.0):
//   Voron-2  firmware/klipper_configurations/Octopus/Voron2_Octopus_Config.cfg
//   Voron-Trident  Firmware/Octopus/Trident_Octopus_Config.cfg
// The simulator moves a Voron 2.4. Trident and V0 are still models (Cosmetics page).

export const PRINTERS = {
  v24: { name: 'Voron 2.4', sizes: [250, 300, 350], z: { 250: 210, 300: 260, 350: 310 } },
  trident: { name: 'Voron Trident', sizes: [250, 300, 350], z: { 250: 250, 300: 250, 350: 250 } },
  v0: { name: 'Voron 0.2', sizes: [120], z: { 120: 120 } },
};

// Voron 2.4 printer.cfg values that change with the size.
// The Z endstop pin is on the rear extrusion: it moves with the right half of the frame,
// so it is (size - 117) on X. SIM: measure it on a real printer.
export function v24Values(size) {
  return {
    xy: size,
    z: PRINTERS.v24.z[size],
    zPin: [size - 117, size],
    corners: [[-60, -10], [size + 60, size + 70]],
    points: [[50, 25], [50, size - 75], [size - 50, size - 75], [size - 50, 25]],
  };
}

// The size of a Voron 2.4 printer.cfg: X max, or null when it is not a stock size.
export function v24SizeOf(xmax, ymax) {
  return xmax === ymax && PRINTERS.v24.sizes.includes(xmax) ? xmax : null;
}

// Change one option in one section. Multi-line values (indented lines after "key:") are replaced too.
// value: a string, or an array of lines for a multi-line value. Returns the new text and true
// when the option was found.
function setOption(lines, section, key, value) {
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const h = /^\[([^\]]+)\]/.exec(lines[i]);
    if (h) { cur = h[1].trim().toLowerCase(); continue; }
    if (cur !== section) continue;
    const m = new RegExp('^(' + key + ')\\s*[:=]').exec(lines[i]);
    if (!m) continue;
    let j = i + 1;
    while (j < lines.length && /^\s+\S/.test(lines[j]) && !/^\s*[#;]/.test(lines[j])) j++;
    if (Array.isArray(value)) lines.splice(i, j - i, key + ':', ...value.map((v) => '   ' + v));
    else lines.splice(i, j - i, key + ': ' + value);
    return true;
  }
  return false;
}

// Set a Voron 2.4 printer.cfg to a stock size. Only the values that change with the size are
// changed; everything else in the file stays. Returns { text, changes }.
export function setV24Size(text, size) {
  const v = v24Values(size);
  const lines = text.split('\n');
  const changes = [];
  const set = (sec, key, val, what) => { if (setOption(lines, sec, key, val)) changes.push(`[${sec}] ${key}: ${what || val}`); };
  set('stepper_x', 'position_endstop', v.xy);
  set('stepper_x', 'position_max', v.xy);
  set('stepper_y', 'position_endstop', v.xy);
  set('stepper_y', 'position_max', v.xy);
  set('stepper_z', 'position_max', v.z);
  set('safe_z_home', 'home_xy_position', v.zPin.join(','));
  set('quad_gantry_level', 'gantry_corners', v.corners.map((p) => p.join(',')), v.corners.map((p) => p.join(',')).join(' '));
  set('quad_gantry_level', 'points', v.points.map((p) => p.join(',')), v.points.map((p) => p.join(',')).join(' '));
  set('gcode_macro clean_nozzle', 'variable_brush_y', v.xy);
  let out = lines.join('\n');
  // the name in the first comment line
  out = out.replace(/^# Voron 2\.4 (250|300|350)\b/m, '# Voron 2.4 ' + size);
  return { text: out, changes };
}
