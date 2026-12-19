import { PRINTERS, v24SizeOf, v24Values } from './sizes.js';
// printer.cfg parser and checker.
// The parser follows the rules that Klipper uses (Python ConfigParser rules):
//  - "[section]" starts a section
//  - "key: value" or "key = value"
//  - lines that start with a space continue the value above
//  - "#" and ";" start a comment
//  - option names are not case sensitive (stored lowercase)
//  - the "#*#" SAVE_CONFIG block at the end is read as config too
// Error text copies the Klipper error text where possible, so people learn
// the same messages that a real printer shows.

const SAVE_CONFIG_MARK = '#*# <---------------------- SAVE_CONFIG ---------------------->';

// ---------------------------------------------------------------- parser

export function parseConfig(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const sections = new Map(); // name -> {name, line, options: Map}
  const problems = [];
  let cur = null;
  let lastOpt = null;
  let inSaveConfig = false;

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    let raw = lines[i];
    if (raw.trim() === SAVE_CONFIG_MARK.trim() || raw.startsWith('#*# <----')) {
      inSaveConfig = true;
      lastOpt = null;
      continue;
    }
    if (inSaveConfig) {
      if (raw.startsWith('#*#')) {
        raw = raw.slice(3).replace(/^ /, '');
        if (/^DO NOT EDIT THIS BLOCK/.test(raw)) continue;
      }
      else if (raw.trim() === '') continue;
      else {
        problems.push(err(lineNo, null, null,
          'Text after the SAVE_CONFIG block must start with "#*#". Klipper puts the SAVE_CONFIG block at the end of the file.'));
        continue;
      }
    }
    // Strip comments. Klipper strips from "#" or ";" to the end of the line.
    const stripped = raw.replace(/\s*[#;].*$/, '');
    const isIndented = /^[ \t]/.test(raw);

    if (stripped.trim() === '') {
      // Blank lines inside a multi-line value are kept (needed for macros).
      if (lastOpt && raw.trim() === '') lastOpt.blank = (lastOpt.blank || 0) + 1;
      continue;
    }

    if (isIndented && lastOpt) {
      const pad = lastOpt.blank ? '\n'.repeat(lastOpt.blank) : '';
      lastOpt.blank = 0;
      lastOpt.value += (lastOpt.value === '' ? '' : '\n') + pad + stripped.trim();
      lastOpt.endLine = lineNo;
      continue;
    }

    const sec = stripped.trim().match(/^\[([^\]]+)\]$/);
    if (sec) {
      const name = sec[1].trim().replace(/\s+/g, ' ');
      if (sections.has(name)) {
        cur = sections.get(name);
        cur.dupLines.push(lineNo);
      } else {
        cur = { name, line: lineNo, options: new Map(), dupLines: [], fromSave: inSaveConfig };
        sections.set(name, cur);
      }
      lastOpt = null;
      continue;
    }
    if (stripped.trim().startsWith('[')) {
      problems.push(err(lineNo, null, null, `Section header is not valid: '${stripped.trim()}'. Use the form [section name].`));
      lastOpt = null;
      continue;
    }

    const kv = stripped.match(/^\s*([^:=\s][^:=]*?)\s*[:=]\s*(.*)$/);
    if (!kv) {
      problems.push(err(lineNo, cur && cur.name, null,
        `Line is not "option: value" and is not a section header: '${stripped.trim()}'`));
      lastOpt = null;
      continue;
    }
    if (!cur) {
      problems.push(err(lineNo, null, kv[1], `File contains no section headers before option '${kv[1]}'`));
      lastOpt = null;
      continue;
    }
    const key = kv[1].toLowerCase();
    const opt = { key, value: kv[2].trim(), line: lineNo, endLine: lineNo, raw: kv[1] };
    if (cur.options.has(key) && !inSaveConfig) {
      problems.push(warn(lineNo, cur.name, key,
        `Option '${key}' in section '${cur.name}' is set two times. Klipper uses the last value (line ${lineNo}).`));
    }
    cur.options.set(key, opt);
    lastOpt = opt;
  }
  for (const s of sections.values()) {
    for (const d of s.dupLines) {
      problems.push(warn(d, s.name, null,
        `Section '${s.name}' is in the file two times (first at line ${s.line}). Klipper merges them; the last value of each option wins.`));
    }
  }
  return { sections, problems };
}

function err(line, section, option, message) { return { severity: 'error', line, section, option, message }; }
function warn(line, section, option, message) { return { severity: 'warning', line, section, option, message }; }
function info(line, section, option, message) { return { severity: 'info', line, section, option, message }; }

// ---------------------------------------------------------------- value types

const FLOAT_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const INT_RE = /^[+-]?\d+$/;
const BOOLS = { '1': true, yes: true, true: true, on: true, '0': false, no: false, false: false, off: false };

export const THERMISTORS = [
  'EPCOS 100K B57560G104F', 'ATC Semitec 104GT-2', 'ATC Semitec 104NT-4-R025H42G',
  'Generic 3950', 'Honeywell 100K 135-104LAG-J01', 'NTC 100K MGB18-104F39050L32',
  'SliceEngineering 450', 'TDK NTCG104LH104JT1', 'AD595', 'AD597', 'AD8494', 'AD8495',
  'AD8496', 'AD8497', 'PT100 INA826', 'PT1000', 'MAX6675', 'MAX31855', 'MAX31856',
  'MAX31865', 'BME280', 'BMP280', 'BME680', 'HTU21D', 'SI7013', 'SI7020', 'SI7021',
  'SHT21', 'SHT3X', 'LM75', 'AHT10', 'AHT20', 'AHT21', 'DS18B20', 'temperature_host',
  'temperature_mcu', 'temperature_combined',
];

// Option schemas. Each entry: [type, extra]
// types: float, int, bool, pin, str, choice, ratio, xy, points
const STEPPER_BASE = {
  step_pin: ['pin', { req: true }], dir_pin: ['pin', { req: true }], enable_pin: ['pin'],
  rotation_distance: ['float', { req: true, above: 0 }],
  microsteps: ['int', { req: true, min: 1 }],
  full_steps_per_rotation: ['int', { min: 1 }],
  gear_ratio: ['ratio'], step_pulse_duration: ['float', { min: 0, max: 0.001 }],
};
const RAIL = {
  ...STEPPER_BASE,
  endstop_pin: ['pin', { req: true }], position_endstop: ['float'],
  position_min: ['float'], position_max: ['float', { req: true }],
  homing_speed: ['float', { above: 0 }], second_homing_speed: ['float', { above: 0 }],
  homing_retract_speed: ['float', { above: 0 }], homing_retract_dist: ['float', { min: 0 }],
  homing_positive_dir: ['bool'],
};
const HEATER = {
  heater_pin: ['pin', { req: true }], max_power: ['float', { above: 0, max: 1 }],
  sensor_type: ['str', { req: true }], sensor_pin: ['pin'], pullup_resistor: ['float', { above: 0 }],
  inline_resistor: ['float', { min: 0 }], smooth_time: ['float', { above: 0 }],
  control: ['choice', { req: true, choices: ['watermark', 'pid'] }],
  pid_kp: ['float'], pid_ki: ['float'], pid_kd: ['float'], max_delta: ['float', { above: 0 }],
  pwm_cycle_time: ['float', { above: 0, max: 0.25 }],
  min_temp: ['float', { req: true, min: -273.15 }], max_temp: ['float', { req: true }],
  // spi/i2c sensor options
  spi_bus: ['str'], spi_speed: ['int'], spi_software_sclk_pin: ['pin'], spi_software_mosi_pin: ['pin'],
  spi_software_miso_pin: ['pin'], sensor_mcu: ['str'], i2c_address: ['int'], i2c_mcu: ['str'],
  i2c_bus: ['str'], rtd_nominal_r: ['float'], rtd_reference_r: ['float'], rtd_num_of_wires: ['int'],
  rtd_use_50Hz_filter: ['bool'], tc_type: ['str'], tc_use_50Hz_filter: ['bool'], tc_averaging_count: ['int'],
};
const FAN = {
  pin: ['pin', { req: true }], max_power: ['float', { above: 0, max: 1 }],
  shutdown_speed: ['float', { min: 0, max: 1 }], cycle_time: ['float', { above: 0 }],
  hardware_pwm: ['bool'], kick_start_time: ['float', { min: 0 }], off_below: ['float', { min: 0, max: 1 }],
  tachometer_pin: ['pin'], tachometer_ppr: ['int', { min: 1 }], tachometer_poll_interval: ['float', { above: 0 }],
  enable_pin: ['pin'],
};
const TMC_UART = {
  uart_pin: ['pin', { req: true }], tx_pin: ['pin'], select_pins: ['str'], uart_address: ['int', { min: 0, max: 3 }],
  interpolate: ['bool'], run_current: ['float', { req: true, above: 0, max: 2.0 }],
  hold_current: ['float', { above: 0, max: 2.0 }], home_current: ['float', { above: 0, max: 2.0 }],
  current_change_dwell_time: ['float', { min: 0 }],
  sense_resistor: ['float', { above: 0 }], stealthchop_threshold: ['float', { min: 0 }],
  coolstep_threshold: ['float', { min: 0 }], diag_pin: ['pin'],
};

const SCHEMAS = {
  mcu: {
    serial: ['str'], baud: ['int', { min: 2400 }], canbus_uuid: ['str'], canbus_interface: ['str'],
    restart_method: ['choice', { choices: ['arduino', 'cheetah', 'command', 'rpi_usb'] }],
  },
  printer: {
    kinematics: ['choice', { req: true, choices: ['cartesian', 'corexy', 'corexz', 'hybrid_corexy', 'hybrid_corexz', 'rotary_delta', 'delta', 'deltesian', 'polar', 'winch', 'limited_cartesian', 'limited_corexy', 'none'] }],
    max_velocity: ['float', { req: true, above: 0 }], max_accel: ['float', { req: true, above: 0 }],
    minimum_cruise_ratio: ['float', { min: 0, below: 1 }], max_accel_to_decel: ['float', { above: 0 }],
    square_corner_velocity: ['float', { min: 0 }],
    max_z_velocity: ['float', { above: 0 }], max_z_accel: ['float', { above: 0 }],
  },
  stepper_x: RAIL, stepper_y: RAIL, stepper_z: RAIL,
  stepper_zN: { ...STEPPER_BASE, endstop_pin: ['pin'] },
  extruder: {
    ...STEPPER_BASE, ...HEATER,
    nozzle_diameter: ['float', { req: true, above: 0 }], filament_diameter: ['float', { req: true }],
    max_extrude_cross_section: ['float', { above: 0 }], instantaneous_corner_velocity: ['float', { min: 0 }],
    max_extrude_only_distance: ['float', { min: 0 }], max_extrude_only_velocity: ['float', { above: 0 }],
    max_extrude_only_accel: ['float', { above: 0 }], pressure_advance: ['float', { min: 0 }],
    pressure_advance_smooth_time: ['float', { above: 0, max: 0.2 }], min_extrude_temp: ['float'],
    shared_heater: ['str'],
  },
  heater_bed: HEATER,
  'tmc2209': TMC_UART, 'tmc2208': TMC_UART,
  probe: {
    pin: ['pin', { req: true }], deactivate_on_each_sample: ['bool'],
    x_offset: ['float'], y_offset: ['float'], z_offset: ['float', { req: true }],
    speed: ['float', { above: 0 }], lift_speed: ['float', { above: 0 }],
    samples: ['int', { min: 1 }], sample_retract_dist: ['float', { above: 0 }],
    samples_result: ['choice', { choices: ['median', 'average'] }],
    samples_tolerance: ['float', { min: 0 }], samples_tolerance_retries: ['int', { min: 0 }],
    activate_gcode: ['str'], deactivate_gcode: ['str'],
  },
  fan: FAN,
  heater_fan: { ...FAN, heater: ['str'], heater_temp: ['float'], fan_speed: ['float', { min: 0, max: 1 }] },
  controller_fan: { ...FAN, fan_speed: ['float', { min: 0, max: 1 }], idle_timeout: ['int', { min: 0 }], idle_speed: ['float', { min: 0, max: 1 }], heater: ['str'], stepper: ['str'] },
  fan_generic: FAN,
  idle_timeout: { gcode: ['str'], timeout: ['float', { above: 0 }] },
  safe_z_home: {
    home_xy_position: ['xy', { req: true }], speed: ['float', { above: 0 }], z_hop: ['float'],
    z_hop_speed: ['float', { above: 0 }], move_to_previous: ['bool'],
  },
  quad_gantry_level: {
    gantry_corners: ['points', { req: true, count: 2 }], points: ['points', { req: true, count: 4 }],
    speed: ['float', { above: 0 }], horizontal_move_z: ['float'], retries: ['int', { min: 0 }],
    retry_tolerance: ['float', { min: 0 }], max_adjust: ['float', { above: 0 }],
  },
  bed_mesh: {
    mesh_min: ['xy'], mesh_max: ['xy'], probe_count: ['str'], speed: ['float', { above: 0 }],
    horizontal_move_z: ['float'], mesh_radius: ['float'], mesh_origin: ['xy'], round_probe_count: ['int'],
    mesh_pps: ['str'], algorithm: ['choice', { choices: ['lagrange', 'bicubic'] }],
    bicubic_tension: ['float', { min: 0, max: 2 }], fade_start: ['float'], fade_end: ['float'],
    fade_target: ['float'], split_delta_z: ['float'], move_check_distance: ['float'],
    zero_reference_position: ['xy'], adaptive_margin: ['float'], scan_overshoot: ['float'],
  },
  gcode_macro: { gcode: ['str', { req: true }], description: ['str'], rename_existing: ['str'] },
  board_pins: { aliases: ['str'], mcu: ['str'] },
  virtual_sdcard: { path: ['str', { req: true }], on_error_gcode: ['str'] },
  pause_resume: { recover_velocity: ['float', { above: 0 }] },
  display_status: {}, exclude_object: {}, gcode_arcs: { resolution: ['float', { above: 0 }] },
  firmware_retraction: { retract_length: ['float'], retract_speed: ['float'], unretract_extra_length: ['float'], unretract_speed: ['float'] },
  respond: { default_type: ['str'], default_prefix: ['str'] },
  save_variables: { filename: ['str', { req: true }] },
  force_move: { enable_force_move: ['bool'] },
  temperature_sensor: { sensor_type: ['str', { req: true }], sensor_pin: ['pin'], min_temp: ['float'], max_temp: ['float'], gcode_id: ['str'], pullup_resistor: ['float'], sensor_mcu: ['str'], spi_bus: ['str'], i2c_address: ['int'], i2c_mcu: ['str'], i2c_bus: ['str'] },
};

// Real Klipper sections that this simulator does not check in detail.
const KNOWN_OTHER = new Set(['adxl345', 'lis2dw', 'lis3dh', 'mpu9250', 'icm20948', 'resonance_tester', 'input_shaper',
  'bltouch', 'smart_effector', 'probe_eddy_current', 'ldc1612', 'servo', 'neopixel', 'dotstar', 'led',
  'pca9533', 'pca9632', 'output_pin', 'pwm_tool', 'pwm_cyclic', 'static_digital_output', 'multi_pin',
  'temperature_fan', 'temperature_probe', 'thermistor', 'adc_temperature', 'filament_switch_sensor',
  'filament_motion_sensor', 'tsl1401cl_filament_width_sensor', 'hall_filament_width_sensor',
  'manual_stepper', 'extruder_stepper', 'homing_override', 'endstop_phase', 'skew_correction', 'z_tilt',
  'z_tilt_ng', 'z_thermal_adjust', 'screws_tilt_adjust', 'bed_screws', 'bed_tilt', 'axis_twist_compensation',
  'delayed_gcode', 'menu', 'display', 'display_template', 'display_data', 'display_glyph', 'gcode_button',
  'duplicate_pin_override', 'sx1509', 'mcp4451', 'mcp4728', 'mcp4018', 'ad5206', 'tmc2130', 'tmc2660',
  'tmc5160', 'tmc2240', 'palette2', 'angle', 'samd_sercom', 'load_cell', 'dual_carriage', 'heater_generic',
  'verify_heater', 'temperature_combined', 'sdcard_loop', 'print_stats', 'gcode_move', 'motion_report',
  'query_adc', 'query_endstops', 'pid_calibrate', 'heaters', 'stepper_enable', 'tuning_tower',
  'save_config', 'safe_z_home', 'bed_mesh', 'firmware_retraction', 'controller_fan', 'heater_fan',
  'fan_generic', 'virtual_sdcard', 'pause_resume', 'display_status', 'exclude_object', 'gcode_arcs',
  'respond', 'save_variables', 'force_move', 'idle_timeout', 'quad_gantry_level', 'probe', 'fan',
  'board_pins', 'gcode_macro', 'temperature_sensor', 'heater_bed', 'printer', 'mcu', 'extruder',
  'tmc2209', 'tmc2208', 'endstop', 'replicape', 'linux_mcu', 'scanner', 'beacon', 'cartographer']);

// Sections that need a name after the type, like "[gcode_macro NAME]".
const NAMED = new Set(['gcode_macro', 'heater_fan', 'controller_fan', 'fan_generic', 'temperature_sensor',
  'tmc2209', 'tmc2208', 'tmc2130', 'tmc5160', 'tmc2660', 'tmc2240', 'output_pin', 'temperature_fan',
  'thermistor', 'neopixel', 'led', 'delayed_gcode', 'manual_stepper', 'extruder_stepper', 'filament_switch_sensor',
  'filament_motion_sensor', 'gcode_button', 'servo', 'heater_generic', 'adc_temperature', 'display_template',
  'menu', 'dotstar', 'static_digital_output', 'multi_pin', 'pwm_tool', 'pwm_cyclic', 'temperature_probe']);

// ---------------------------------------------------------------- helpers

function sectionType(name) {
  const parts = name.split(' ');
  const t = parts[0].toLowerCase();
  if (/^stepper_z\d+$/.test(t)) return 'stepper_zN';
  if (/^extruder\d+$/.test(t)) return 'extruder';
  return t;
}

export function parseFloatStrict(v) { return FLOAT_RE.test(v.trim()) ? parseFloat(v) : NaN; }

export function parsePoints(v) {
  const out = [];
  for (const part of v.split('\n')) {
    const t = part.trim();
    if (!t) continue;
    const nums = t.split(',').map((s) => parseFloatStrict(s));
    if (nums.length !== 2 || nums.some(Number.isNaN)) return null;
    out.push(nums);
  }
  return out;
}

export function parseGearRatio(v) {
  let r = 1;
  for (const part of v.split(',')) {
    const m = part.trim().match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
    if (!m) return NaN;
    r *= parseFloat(m[1]) / parseFloat(m[2]);
  }
  return r;
}

function checkValue(sec, opt, type, extra, out) {
  const v = opt.value;
  const where = `in section '${sec.name}'`;
  const unable = () => out.push(err(opt.line, sec.name, opt.key, `Unable to parse option '${opt.key}' ${where}`));
  if (type === 'float' || type === 'int') {
    const n = type === 'int' ? (INT_RE.test(v) ? parseInt(v, 10) : NaN) : parseFloatStrict(v);
    if (Number.isNaN(n)) return unable();
    if (extra.min !== undefined && n < extra.min) out.push(err(opt.line, sec.name, opt.key, `Option '${opt.key}' ${where} must have minimum of ${extra.min}`));
    if (extra.max !== undefined && n > extra.max) out.push(err(opt.line, sec.name, opt.key, `Option '${opt.key}' ${where} must have maximum of ${extra.max}`));
    if (extra.above !== undefined && !(n > extra.above)) out.push(err(opt.line, sec.name, opt.key, `Option '${opt.key}' ${where} must be above ${extra.above}`));
    if (extra.below !== undefined && !(n < extra.below)) out.push(err(opt.line, sec.name, opt.key, `Option '${opt.key}' ${where} must be below ${extra.below}`));
  } else if (type === 'bool') {
    if (!(v.toLowerCase() in BOOLS)) unable();
  } else if (type === 'choice') {
    if (!extra.choices.includes(v)) out.push(err(opt.line, sec.name, opt.key, `Choice '${v}' for option '${opt.key}' ${where} is not a valid choice`));
  } else if (type === 'ratio') {
    if (Number.isNaN(parseGearRatio(v))) unable();
  } else if (type === 'xy') {
    const p = v.split(',').map((s) => parseFloatStrict(s));
    if (p.length !== 2 || p.some(Number.isNaN)) unable();
  } else if (type === 'points') {
    const p = parsePoints(v);
    if (!p) return unable();
    if (extra.count && p.length !== extra.count) {
      out.push(err(opt.line, sec.name, opt.key, `Option '${opt.key}' ${where} needs exactly ${extra.count} points (one "x, y" per line). Found ${p.length}.`));
    }
  } else if (type === 'pin') {
    if (!/^[\^~!\s]*([A-Za-z_][\w]*:)?[\w<>\.]+$/.test(v)) out.push(err(opt.line, sec.name, opt.key, `Unable to parse pin '${v}' in option '${opt.key}' ${where}`));
  }
}

// STM32 pin names (the Octopus uses an STM32F446 or F429/H723).
const STM32_PIN = /^P[A-K](\d|1[0-5])$/;

function normalizePin(v, aliases) {
  let p = v.trim().replace(/^[\^~!\s]+/, '');
  let chip = 'mcu';
  const m = p.match(/^([A-Za-z_]\w*):(.*)$/);
  if (m) { chip = m[1]; p = m[2]; }
  if (chip === 'mcu' && aliases.has(p)) p = aliases.get(p);
  return { chip, pin: p };
}

// ---------------------------------------------------------------- checker

export function checkConfig(text) {
  const { sections, problems } = parseConfig(text);
  const out = [...problems];
  const get = (s, k) => (sections.get(s) ? sections.get(s).options.get(k) : undefined);
  const num = (s, k, dflt) => { const o = get(s, k); if (!o) return dflt; const n = parseFloatStrict(o.value); return Number.isNaN(n) ? dflt : n; };
  const mcuNames = new Set(['mcu']);
  for (const name of sections.keys()) {
    const p = name.split(' ');
    if (p[0] === 'mcu' && p[1]) mcuNames.add(p[1]);
  }

  // Pin aliases from [board_pins]
  const aliases = new Map();
  for (const [name, s] of sections) {
    if (sectionType(name) !== 'board_pins') continue;
    const a = s.options.get('aliases');
    if (!a) continue;
    for (const pair of a.value.split(/[,\n]/)) {
      const m = pair.trim().match(/^([\w]+)\s*=\s*(\S+)$/);
      if (m) aliases.set(m[1], m[2]);
    }
  }

  const heaters = new Set();
  const steppers = new Set();
  const pinUse = new Map(); // "chip:pin" -> [{section, option, line}]

  for (const [name, sec] of sections) {
    const type = sectionType(name);
    const hasName = name.includes(' ');
    if (type === 'include') {
      out.push(warn(sec.line, name, null, `The simulator cannot open other files. Paste the content of '${name.slice(8)}' into this file to check it.`));
      continue;
    }
    if (!KNOWN_OTHER.has(type) && type !== 'stepper_zN' && !/^stepper_[xyz]$/.test(type) && !(type === 'mcu')) {
      out.push(err(sec.line, name, null, `Section '${name}' is not a valid config section`));
      continue;
    }
    if (NAMED.has(type) && !hasName) {
      out.push(err(sec.line, name, null, `Section '${name}' needs a name, for example [${type} my_name]`));
      continue;
    }
    if (type === 'extruder' || type === 'heater_bed' || type === 'heater_generic') heaters.add(hasName ? name.split(' ')[1] : name);
    if (type === 'temperature_fan') heaters.add(name.split(' ')[1]);
    if (/^stepper_/.test(name) || type === 'extruder' || type === 'manual_stepper' || type === 'extruder_stepper') steppers.add(name);

    const schema = SCHEMAS[type];
    if (!schema) {
      out.push(info(sec.line, name, null, `Section '${name}' is a real Klipper section. The simulator does not check its options yet.`));
      continue;
    }
    for (const [key, opt] of sec.options) {
      let spec = schema[key];
      if (!spec && type === 'gcode_macro' && key.startsWith('variable_')) continue;
      if (!spec && /^tmc22/.test(type) && /^driver_/.test(key)) continue;
      if (!spec) {
        out.push(err(opt.line, name, key, `Option '${key}' is not valid in section '${name}'`));
        continue;
      }
      checkValue(sec, opt, spec[0], spec[1] || {}, out);
      if (spec[0] === 'pin') {
        let { chip, pin } = normalizePin(opt.value, aliases);
        if (chip === 'probe') {
          if (pin !== 'z_virtual_endstop') out.push(err(opt.line, name, key, `Unknown probe pin '${pin}'. Only 'probe:z_virtual_endstop' is valid.`));
          continue;
        }
        if (!mcuNames.has(chip)) {
          out.push(err(opt.line, name, key, `Unknown pin chip name '${chip}'`));
          continue;
        }
        if (chip === 'mcu' && !STM32_PIN.test(pin) && !/^<\w+>$/.test(pin)) {
          out.push(err(opt.line, name, key, `Unknown pin name '${pin}' for the main mcu (BigTreeTech Octopus, STM32). Valid names look like PA0 ... PG15.`));
        }
        if (/^<\w+>$/.test(pin)) {
          out.push(err(opt.line, name, key, `Pin '${pin}' is a power or ground pin. It cannot be used as a signal pin.`));
        }
        const id = `${chip}:${pin}`;
        if (!pinUse.has(id)) pinUse.set(id, []);
        pinUse.get(id).push({ section: name, option: key, line: opt.line });
      }
    }
    for (const [key, spec] of Object.entries(schema)) {
      if (spec[1] && spec[1].req && !sec.options.has(key)) {
        if (type === 'mcu' && key === 'serial') continue;
        out.push(err(sec.line, name, key, `Option '${key}' in section '${name}' must be specified`));
      }
    }
    if (type === 'mcu') {
      if (!sec.options.has('serial') && !sec.options.has('canbus_uuid')) {
        out.push(err(sec.line, name, 'serial', `Option 'serial' in section '${name}' must be specified`));
      }
      const s = sec.options.get('serial');
      if (s && /REPLACE|\{|\}/.test(s.value)) {
        out.push(err(s.line, name, 'serial', `The serial path is still a placeholder. On a real printer, run "ls /dev/serial/by-id/*" and paste the result here.`));
      }
    }
  }

  // Pins used two times
  for (const [id, uses] of pinUse) {
    if (uses.length < 2) continue;
    const allUart = uses.every((u) => u.option === 'uart_pin');
    if (allUart) {
      const addrs = uses.map((u) => (get(u.section, 'uart_address') || {}).value);
      if (new Set(addrs).size === addrs.length && addrs.every((a) => a !== undefined)) continue;
    }
    const pin = id.startsWith('mcu:') ? id.slice(4) : id;
    for (const u of uses.slice(1)) {
      out.push(err(u.line, u.section, u.option,
        `pin ${pin} used multiple times in config (also in [${uses[0].section}] ${uses[0].option}, line ${uses[0].line})`));
    }
  }

  // Required sections
  for (const req of ['mcu', 'printer']) {
    if (!sections.has(req)) out.push(err(1, null, null, `Section '${req}' must be specified`));
  }
  const kin = get('printer', 'kinematics');
  if (kin && kin.value !== 'none') {
    for (const axis of ['stepper_x', 'stepper_y', 'stepper_z']) {
      if (!sections.has(axis)) out.push(err(1, null, null, `Section '${axis}' must be specified`));
    }
  }
  if (kin && kin.value !== 'corexy') {
    out.push(warn(kin.line, 'printer', 'kinematics', `A Voron 2.4 uses 'corexy'. With '${kin.value}' the motors move the wrong way.`));
  }

  // Rails
  for (const axis of ['x', 'y', 'z']) {
    const name = `stepper_${axis}`;
    const sec = sections.get(name);
    if (!sec) continue;
    const endstop = get(name, 'endstop_pin');
    const virtualEnd = endstop && /probe\s*:\s*z_virtual_endstop/.test(endstop.value);
    const pmin = num(name, 'position_min', 0);
    const pmax = num(name, 'position_max', NaN);
    const pe = get(name, 'position_endstop');
    if (!virtualEnd && !pe) {
      out.push(err(sec.line, name, 'position_endstop', `Option 'position_endstop' in section '${name}' must be specified`));
    }
    if (!Number.isNaN(pmax) && !(pmax > pmin)) {
      out.push(err((get(name, 'position_max') || sec).line, name, 'position_max', `Option 'position_max' in section '${name}' must be above ${pmin}`));
    }
    if (pe && !virtualEnd) {
      const pev = parseFloatStrict(pe.value);
      if (!Number.isNaN(pev) && !Number.isNaN(pmax)) {
        if (pev < pmin || pev > pmax) {
          out.push(err(pe.line, name, 'position_endstop', `position_endstop in section '${name}' must be between position_min and position_max`));
        } else {
          const hpd = get(name, 'homing_positive_dir');
          const len = pmax - pmin;
          if (!hpd) {
            if (!(pev <= pmin + len / 4 || pev >= pmax - len / 4)) {
              out.push(err(sec.line, name, 'homing_positive_dir', `Unable to infer homing_positive_dir in section '${name}'`));
            }
          } else {
            const pos = BOOLS[hpd.value.toLowerCase()];
            if ((pos === true && pev === pmin) || (pos === false && pev === pmax)) {
              out.push(err(hpd.line, name, 'homing_positive_dir', `Invalid homing_positive_dir / position_endstop in '${name}'`));
            }
          }
        }
      }
    }
    if ((axis === 'x' || axis === 'y') && !Number.isNaN(pmax) && !PRINTERS.v24.sizes.includes(pmax)) {
      out.push(info((get(name, 'position_max') || sec).line, name, 'position_max', `A Voron 2.4 has position_max: 250, 300 or 350 on X and Y (the printer size). This file has ${pmax}.`));
    }
    if (axis === 'z' && !Number.isNaN(pmax)) {
      const size = v24SizeOf(num('stepper_x', 'position_max', NaN), num('stepper_y', 'position_max', NaN));
      const zmax = size ? PRINTERS.v24.z[size] : 310;
      if (pmax > zmax + 30) {
        out.push(warn((get(name, 'position_max') || sec).line, name, 'position_max', `A Voron 2.4 ${size || 350} has about ${zmax} mm of Z travel. ${pmax} can crash the gantry into the top.`));
      }
    }
  }
  // Step distance sanity (resolution)
  for (const name of steppers) {
    const rd = num(name, 'rotation_distance', NaN);
    const ms = num(name, 'microsteps', NaN);
    const fs = num(name, 'full_steps_per_rotation', 200);
    const go = get(name, 'gear_ratio');
    const gr = go ? parseGearRatio(go.value) : 1;
    if ([rd, ms].some(Number.isNaN) || Number.isNaN(gr)) continue;
    if (fs % 4 !== 0) out.push(err((get(name, 'full_steps_per_rotation') || sections.get(name)).line, name, 'full_steps_per_rotation', `full_steps_per_rotation invalid in section '${name}'`));
    if (ms & (ms - 1)) out.push(warn(get(name, 'microsteps').line, name, 'microsteps', `microsteps should be a power of 2 (1, 2, 4 ... 256). TMC drivers only support those values.`));
    const stepDist = rd / (fs * ms * gr);
    sections.get(name).stepDist = stepDist;
  }

  // Z steppers must match the Z rail
  const zrd = num('stepper_z', 'rotation_distance', NaN);
  for (const n of ['stepper_z1', 'stepper_z2', 'stepper_z3']) {
    if (!sections.has(n)) {
      if (kin && kin.value === 'corexy') out.push(warn(1, null, null, `A Voron 2.4 has 4 Z motors. Section '${n}' is missing.`));
      continue;
    }
    const rd = num(n, 'rotation_distance', NaN);
    if (!Number.isNaN(zrd) && !Number.isNaN(rd) && rd !== zrd) {
      out.push(warn(get(n, 'rotation_distance').line, n, 'rotation_distance', `rotation_distance (${rd}) is not the same as in [stepper_z] (${zrd}). The 4 Z motors will move different distances and twist the gantry.`));
    }
  }

  // TMC driver sections must point to a stepper
  for (const [name, sec] of sections) {
    const t = sectionType(name);
    if (!/^tmc\d+$/.test(t) || !name.includes(' ')) continue;
    const target = name.split(' ').slice(1).join(' ');
    if (!sections.has(target)) {
      out.push(err(sec.line, name, null, `Could not find config section '[${target}]' required by tmc driver`));
    }
    const rc = get(name, 'run_current');
    const rcv = rc ? parseFloatStrict(rc.value) : NaN;
    if (/^tmc220[89]$/.test(t) && rcv > 1.4 && rcv <= 2.0) {
      out.push(warn(rc.line, name, 'run_current', `run_current ${rcv} A is high. Stock Voron value is 0.8 A (X/Y/Z) and 0.5 A (extruder). Check the motor data sheet: use about 70% of rated current. Too much current makes the motor and driver hot.`));
    }
  }

  // Heaters
  for (const [name, sec] of sections) {
    const t = sectionType(name);
    if (!SCHEMAS[t] || !SCHEMAS[t].heater_pin) continue;
    const ctl = get(name, 'control');
    if (ctl && ctl.value === 'pid') {
      for (const k of ['pid_kp', 'pid_ki', 'pid_kd']) {
        if (!sec.options.has(k)) out.push(err(sec.line, name, k, `Option '${k}' in section '${name}' must be specified`));
      }
    }
    const st = get(name, 'sensor_type');
    const customThermistors = [...sections.keys()].filter((n) => n.startsWith('thermistor ')).map((n) => n.slice(11));
    if (st && !THERMISTORS.includes(st.value) && !customThermistors.includes(st.value)) {
      out.push(err(st.line, name, 'sensor_type', `Choice '${st.value}' for option 'sensor_type' in section '${name}' is not a valid choice`));
    }
    if (st && /^(MAX|PT100|AD8)/.test(st.value) === false && !get(name, 'sensor_pin') && !/^(temperature_|BME|BMP|HTU|SHT|SI70|LM75|AHT|DS18)/.test(st.value)) {
      out.push(err(sec.line, name, 'sensor_pin', `Option 'sensor_pin' in section '${name}' must be specified`));
    }
    const mn = num(name, 'min_temp', NaN);
    const mx = num(name, 'max_temp', NaN);
    if (!Number.isNaN(mn) && !Number.isNaN(mx) && !(mx > mn)) {
      out.push(err(get(name, 'max_temp').line, name, 'max_temp', `Option 'max_temp' in section '${name}' must be above ${mn}`));
    }
    const met = get(name, 'min_extrude_temp');
    if (met && !Number.isNaN(mn) && !Number.isNaN(mx)) {
      const v = parseFloatStrict(met.value);
      if (v < mn) out.push(err(met.line, name, 'min_extrude_temp', `Option 'min_extrude_temp' in section '${name}' must have minimum of ${mn}`));
      if (v > mx) out.push(err(met.line, name, 'min_extrude_temp', `Option 'min_extrude_temp' in section '${name}' must have maximum of ${mx}`));
    }
    if (t === 'heater_bed' && mx > 130) out.push(warn(get(name, 'max_temp').line, name, 'max_temp', `Bed max_temp ${mx} °C is high. Stock Voron is 120 °C. Silicone heater adhesive and magnetic sheets fail above about 130 °C.`));
    if (t === 'extruder' && mx > 300) out.push(warn(get(name, 'max_temp').line, name, 'max_temp', `Hotend max_temp ${mx} °C is high. PTFE-lined hotends release toxic fumes above about 250 °C, and many thermistors are not accurate above 300 °C.`));
    if (t === 'heater_bed') {
      const mp = num(name, 'max_power', 1);
      if (mp > 0.6) out.push(info((get(name, 'max_power') || sec).line, name, 'max_power', `Bed max_power ${mp}. The stock value 0.6 protects a small SSR. Formula: 4 / (bed watts / mains volts).`));
    }
  }
  const ex = sections.get('extruder');
  if (!ex) out.push(warn(1, null, null, `There is no [extruder] section. The printer can move but cannot print.`));
  if (ex) {
    const nd = num('extruder', 'nozzle_diameter', NaN);
    const fd = num('extruder', 'filament_diameter', NaN);
    if (!Number.isNaN(nd) && !Number.isNaN(fd) && fd < nd) {
      out.push(err(get('extruder', 'filament_diameter').line, 'extruder', 'filament_diameter', `Option 'filament_diameter' in section 'extruder' must have minimum of ${nd}`));
    }
  }

  // Fans that point to heaters/steppers
  for (const [name, sec] of sections) {
    const t = sectionType(name);
    if (t !== 'heater_fan' && t !== 'controller_fan') continue;
    const h = get(name, 'heater');
    if (h) {
      for (const hn of h.value.split(',').map((s) => s.trim())) {
        if (hn && !heaters.has(hn)) out.push(err(h.line, name, 'heater', `Unknown heater '${hn}'`));
      }
    } else if (t === 'heater_fan') {
      if (!heaters.has('extruder')) out.push(err(sec.line, name, 'heater', `Unknown heater 'extruder'`));
    }
  }

  // Probe related
  const hasProbe = ['probe', 'bltouch', 'smart_effector', 'probe_eddy_current', 'beacon', 'cartographer', 'scanner'].some((p) => [...sections.keys()].some((n) => n.split(' ')[0] === p));
  const qgl = sections.get('quad_gantry_level');
  if (qgl && !hasProbe) out.push(err(qgl.line, 'quad_gantry_level', null, `quad_gantry_level needs a probe. Add a [probe] section.`));
  if (sections.has('bed_mesh') && !hasProbe) out.push(err(sections.get('bed_mesh').line, 'bed_mesh', null, `bed_mesh needs a probe. Add a [probe] section.`));
  const zEnd = get('stepper_z', 'endstop_pin');
  if (zEnd && /probe\s*:/.test(zEnd.value) && !hasProbe) {
    out.push(err(zEnd.line, 'stepper_z', 'endstop_pin', `Unknown pin chip name 'probe'`));
  }
  const xmax = num('stepper_x', 'position_max', 350), ymax = num('stepper_y', 'position_max', 350);
  const xmin = num('stepper_x', 'position_min', 0), ymin = num('stepper_y', 'position_min', 0);
  const xo = num('probe', 'x_offset', 0), yo = num('probe', 'y_offset', 0);
  if (qgl) {
    const pts = qgl.options.get('points');
    const p = pts ? parsePoints(pts.value) : null;
    if (p) {
      p.forEach(([x, y], i) => {
        const nx = x - xo, ny = y - yo;
        if (nx < xmin || nx > xmax || ny < ymin || ny > ymax) {
          out.push(err(pts.line + i + 1, 'quad_gantry_level', 'points', `Probe point ${i + 1} (${x}, ${y}) needs the nozzle at (${nx}, ${ny}), which is out of range. Remember the probe offset (${xo}, ${yo}).`));
        }
      });
    }
    const gc = qgl.options.get('gantry_corners');
    const g = gc ? parsePoints(gc.value) : null;
    const gsize = v24SizeOf(xmax, ymax);
    if (g && g.length === 2 && gsize) {
      const [[a, b], [c, d]] = g;
      const [[sa, sb], [sc, sd]] = v24Values(gsize).corners;
      if (a !== sa || b !== sb || c !== sc || d !== sd) {
        out.push(info(gc.line, 'quad_gantry_level', 'gantry_corners', `Stock gantry_corners for a ${gsize} are ${sa},${sb} and ${sc},${sd}.`));
      }
    }
  }
  const szh = sections.get('safe_z_home');
  if (szh) {
    const h = szh.options.get('home_xy_position');
    const p = h ? h.value.split(',').map((s) => parseFloatStrict(s)) : [];
    if (p.length === 2 && !p.some(Number.isNaN)) {
      if (p[0] < xmin || p[0] > xmax || p[1] < ymin || p[1] > ymax) {
        out.push(err(h.line, 'safe_z_home', 'home_xy_position', `Move out of range: home_xy_position ${p[0]},${p[1]} is outside the X/Y limits (${xmin}-${xmax}, ${ymin}-${ymax}). G28 will fail.`));
      }
    }
  }

  // Printer limits sanity
  const mv = get('printer', 'max_velocity');
  if (mv && parseFloatStrict(mv.value) > 700) out.push(warn(mv.line, 'printer', 'max_velocity', `max_velocity ${mv.value} mm/s is very high for a stock Voron (stock 300). Expect skipped steps.`));
  const ma = get('printer', 'max_accel');
  if (ma && parseFloatStrict(ma.value) > 20000) out.push(warn(ma.line, 'printer', 'max_accel', `max_accel ${ma.value} mm/s² is very high (stock 3000). Run input shaper tests before you go high.`));
  const mzv = get('printer', 'max_z_velocity');
  if (mzv && parseFloatStrict(mzv.value) > 30) out.push(warn(mzv.line, 'printer', 'max_z_velocity', `max_z_velocity ${mzv.value} is high. Stock is 15 (12 V/24 V TMC2209). Z motors can skip and drop the gantry out of level.`));
  if (get('printer', 'max_accel_to_decel')) out.push(warn(get('printer', 'max_accel_to_decel').line, 'printer', 'max_accel_to_decel', `max_accel_to_decel is deprecated in new Klipper. Use minimum_cruise_ratio.`));

  out.sort((a, b) => (a.line || 0) - (b.line || 0));
  return { sections, problems: out, aliases };
}

// Build a simple settings object that the virtual printer uses.
export function printerSettings(sections) {
  const g = (s, k, d) => {
    const sec = sections.get(s);
    if (!sec || !sec.options.has(k)) return d;
    const n = parseFloatStrict(sec.options.get(k).value);
    return Number.isNaN(n) ? d : n;
  };
  const str = (s, k, d) => (sections.get(s) && sections.get(s).options.has(k) ? sections.get(s).options.get(k).value : d);
  const nozzle = g('extruder', 'nozzle_diameter', 0.4);
  const fil = g('extruder', 'filament_diameter', 1.75);
  const macros = new Map();
  for (const [name, sec] of sections) {
    if (name.startsWith('gcode_macro ') && sec.options.has('gcode')) {
      const vars = {};
      for (const [k, o] of sec.options) if (k.startsWith('variable_')) vars[k.slice(9)] = o.value;
      macros.set(name.slice(12).trim().toUpperCase(), {
        gcode: sec.options.get('gcode').value,
        rename: (str(name, 'rename_existing', '') || '').toUpperCase(),
        description: str(name, 'description', ''),
        vars,
        line: sec.options.get('gcode').line,
      });
    }
  }
  const szh = str('safe_z_home', 'home_xy_position', null);
  const qglPts = sections.get('quad_gantry_level') && sections.get('quad_gantry_level').options.get('points');
  return {
    min: [g('stepper_x', 'position_min', 0), g('stepper_y', 'position_min', 0), g('stepper_z', 'position_min', 0)],
    max: [g('stepper_x', 'position_max', 350), g('stepper_y', 'position_max', 350), g('stepper_z', 'position_max', 310)],
    endstop: [g('stepper_x', 'position_endstop', 350), g('stepper_y', 'position_endstop', 350), g('stepper_z', 'position_endstop', 0)],
    homingSpeed: [g('stepper_x', 'homing_speed', 5), g('stepper_y', 'homing_speed', 5), g('stepper_z', 'homing_speed', 5)],
    secondHomingSpeed: ['x', 'y', 'z'].map((a) => g(`stepper_${a}`, 'second_homing_speed', g(`stepper_${a}`, 'homing_speed', 5) / 2)),
    homingRetract: ['x', 'y', 'z'].map((a) => g(`stepper_${a}`, 'homing_retract_dist', 5)),
    probeSpeed: g('probe', 'speed', 5),
    probeSamples: g('probe', 'samples', 1),
    probeRetract: g('probe', 'sample_retract_dist', 2),
    maxVelocity: g('printer', 'max_velocity', 300),
    maxAccel: g('printer', 'max_accel', 3000),
    maxZVelocity: g('printer', 'max_z_velocity', g('printer', 'max_velocity', 300)),
    maxZAccel: g('printer', 'max_z_accel', g('printer', 'max_accel', 3000)),
    scv: g('printer', 'square_corner_velocity', 5),
    hasExtruder: sections.has('extruder'),
    nozzle, filament: fil,
    maxExtrudeOnlyDistance: g('extruder', 'max_extrude_only_distance', 50),
    maxExtrudeOnlyVelocity: g('extruder', 'max_extrude_only_velocity', null),
    maxExtrudeCrossSection: g('extruder', 'max_extrude_cross_section', 4 * nozzle * nozzle),
    minExtrudeTemp: g('extruder', 'min_extrude_temp', 170),
    extruderMaxTemp: g('extruder', 'max_temp', 270),
    extruderMinTemp: g('extruder', 'min_temp', 0),
    hasBed: sections.has('heater_bed'),
    bedMaxTemp: g('heater_bed', 'max_temp', 120),
    bedMinTemp: g('heater_bed', 'min_temp', 0),
    bedMaxPower: g('heater_bed', 'max_power', 1),
    hasFan: sections.has('fan'),
    // [heater_fan x] / [controller_fan x]: when Klipper turns them on (see Printer.fanSpeeds)
    autoFans: [...sections.keys()].filter((n) => /^(heater_fan|controller_fan)\s/.test(n)).map((n) => ({
      type: n.split(/\s+/)[0], name: n.split(/\s+/).slice(1).join(' '),
      heaters: String(str(n, 'heater', 'extruder')).split(',').map((x) => x.trim()).filter(Boolean),
      heaterTemp: g(n, 'heater_temp', 50), speed: g(n, 'fan_speed', 1), maxPower: g(n, 'max_power', 1),
      idleTimeout: g(n, 'idle_timeout', 30), idleSpeed: g(n, 'idle_speed', g(n, 'fan_speed', 1)),
    })),
    safeZHome: szh ? szh.split(',').map(Number) : null,
    safeZHop: g('safe_z_home', 'z_hop', 0),
    safeZSpeed: g('safe_z_home', 'speed', 50),
    hasQGL: sections.has('quad_gantry_level'),
    qglPoints: qglPts ? (parsePoints(qglPts.value) || []) : [],
    qglRetryTol: g('quad_gantry_level', 'retry_tolerance', 0.0075),
    qglRetries: g('quad_gantry_level', 'retries', 0),
    qglHMZ: g('quad_gantry_level', 'horizontal_move_z', 5),
    qglSpeed: g('quad_gantry_level', 'speed', 50),
    qglMaxAdjust: g('quad_gantry_level', 'max_adjust', 4),
    probeOffset: [g('probe', 'x_offset', 0), g('probe', 'y_offset', 0), g('probe', 'z_offset', 0)],
    hasProbe: sections.has('probe'),
    hasBedMesh: sections.has('bed_mesh'),
    hasArcs: sections.has('gcode_arcs'),
    sensors: [...sections.keys()].filter((n) => n.startsWith('temperature_sensor ')).map((n) => ({
      name: n.slice(19), type: (sections.get(n).options.get('sensor_type') || { value: '' }).value,
    })),
    idleTimeout: g('idle_timeout', 'timeout', 600),
    macros,
  };
}
