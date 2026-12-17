// Common names for G-code commands, so people can type "Home" or "QGL"
// and see what G-code each button sends.
export const COMMANDS = [
  { name: 'Home all', gcode: 'G28', desc: 'Home X, Y, then Z (at the Z endstop pin)' },
  { name: 'Home X', gcode: 'G28 X', desc: 'Home only X' },
  { name: 'Home Y', gcode: 'G28 Y', desc: 'Home only Y' },
  { name: 'Home Z', gcode: 'G28 Z', desc: 'Home only Z (X and Y must be homed first)' },
  { name: 'QGL', gcode: 'QUAD_GANTRY_LEVEL', desc: 'Quad gantry level: probe 4 points and level the gantry' },
  { name: 'Home and level', gcode: 'G32', desc: 'Macro: home, QGL, home again, park' },
  { name: 'Park', gcode: 'PARK', desc: 'Macro: move to the center, 30 mm up' },
  { name: 'Clean nozzle', gcode: 'CLEAN_NOZZLE', desc: 'Macro: wipe the nozzle on the brush behind the bed' },
  { name: 'Print start', gcode: 'PRINT_START', desc: 'Macro: start-of-print routine' },
  { name: 'Print end', gcode: 'PRINT_END', desc: 'Macro: end-of-print routine' },
  { name: 'Motors off', gcode: 'M84', desc: 'Turn off the motors. All axes must be homed again.' },
  { name: 'Move to center', gcode: 'G90\nG1 X175 Y175 F6000', desc: 'Absolute move to the bed center' },
  { name: 'Heat hotend', gcode: 'M104 S240', desc: 'Set hotend target, do not wait' },
  { name: 'Heat hotend and wait', gcode: 'M109 S240', desc: 'Set hotend target and wait until it is there' },
  { name: 'Heat bed', gcode: 'M140 S100', desc: 'Set bed target, do not wait' },
  { name: 'Heat bed and wait', gcode: 'M190 S100', desc: 'Set bed target and wait' },
  { name: 'Cooldown', gcode: 'TURN_OFF_HEATERS', desc: 'Turn off all heaters' },
  { name: 'Fan on', gcode: 'M106 S255', desc: 'Part cooling fan 100% (S is 0-255)' },
  { name: 'Fan off', gcode: 'M107', desc: 'Part cooling fan off' },
  { name: 'Extrude 10 mm', gcode: 'M83\nG1 E10 F300', desc: 'Push 10 mm of filament (hotend must be 170 °C or more)' },
  { name: 'Retract 5 mm', gcode: 'M83\nG1 E-5 F1800', desc: 'Pull filament back 5 mm' },
  { name: 'Absolute mode', gcode: 'G90', desc: 'Positions are from the origin' },
  { name: 'Relative mode', gcode: 'G91', desc: 'Positions are from where the toolhead is now' },
  { name: 'Zero extruder', gcode: 'G92 E0', desc: 'Set the extruder position to 0' },
  { name: 'Position', gcode: 'M114', desc: 'Show the G-code position' },
  { name: 'Where am I', gcode: 'GET_POSITION', desc: 'Show toolhead and G-code positions' },
  { name: 'Temperatures', gcode: 'M105', desc: 'Show temperatures' },
  { name: 'Speed 150%', gcode: 'M220 S150', desc: 'Speed factor (100 = normal)' },
  { name: 'Flow 95%', gcode: 'M221 S95', desc: 'Flow (extrude) factor (100 = normal)' },
  { name: 'Velocity limit', gcode: 'SET_VELOCITY_LIMIT VELOCITY=300 ACCEL=3000', desc: 'Change speed and acceleration limits' },
  { name: 'Emergency stop', gcode: 'M112', desc: 'Stop everything now (needs Firmware restart)' },
  { name: 'Firmware restart', gcode: 'FIRMWARE_RESTART', desc: 'Restart Klipper and reload printer.cfg' },
  { name: 'Status', gcode: 'STATUS', desc: 'Klipper state' },
  { name: 'Help', gcode: 'HELP', desc: 'List all commands' },
];

const BY_NAME = new Map();
for (const c of COMMANDS) BY_NAME.set(c.name.toLowerCase(), c.gcode);
// extra short names
for (const [k, v] of Object.entries({ home: 'G28', 'home xy': 'G28 X Y', level: 'QUAD_GANTRY_LEVEL', 'level gantry': 'QUAD_GANTRY_LEVEL', 'quad gantry level': 'QUAD_GANTRY_LEVEL', estop: 'M112', 'e-stop': 'M112', 'heaters off': 'TURN_OFF_HEATERS', 'disable motors': 'M84', restart: 'FIRMWARE_RESTART' })) BY_NAME.set(k, v);

export function resolveAlias(text) {
  const key = text.trim().toLowerCase().replace(/\s+/g, ' ');
  return BY_NAME.get(key) || text;
}

const LABELS = { G32: 'Home + Level', PARK: 'Park', CLEAN_NOZZLE: 'Clean Nozzle', PRINT_START: 'Print Start', PRINT_END: 'Print End' };
export function macroLabel(name) {
  if (LABELS[name]) return LABELS[name];
  return name.toLowerCase().split('_').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}
