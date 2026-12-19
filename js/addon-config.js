// printer.cfg parts for the add-ons. KNOMI: the macros from BIGTREETECH KNOMI.cfg
// (https://github.com/bigtreetech/KNOMI/blob/master/KNOMI.cfg). KNOMI reads these variables from
// Moonraker to show homing, probing, QGL and heating. The Cosmetics KNOMI option adds them to
// printer.cfg between the two marker lines, and takes them out again when the option is off.
export const KNOMI_BEGIN = '# ---- KNOMI round LCD (added by the KNOMI option on the Cosmetics page; BIGTREETECH KNOMI.cfg) ----';
export const KNOMI_END = '# ---- end of KNOMI ----';
export const KNOMI_CFG = `[gcode_macro _KNOMI_STATUS]
variable_homing: False
variable_probing: False
variable_qgling: False
variable_heating_nozzle: False
variable_heating_bed: False
gcode:

[gcode_macro M109]
rename_existing: M109.1
gcode:
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=heating_nozzle VALUE=True
  M109.1 {rawparams}
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=heating_nozzle VALUE=False

[gcode_macro M190]
rename_existing: M190.1
gcode:
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=heating_bed VALUE=True
  M190.1 {rawparams}
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=heating_bed VALUE=False

[gcode_macro G28]
rename_existing: G28.1
gcode:
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=homing VALUE=True
  G28.1 {rawparams}
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=homing VALUE=False

[gcode_macro BED_MESH_CALIBRATE]
rename_existing: BTT_BED_MESH_CALIBRATE
gcode:
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=probing VALUE=True
  BTT_BED_MESH_CALIBRATE {rawparams}
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=probing VALUE=False

# For printer with QGL
[gcode_macro QUAD_GANTRY_LEVEL]
rename_existing: BTT_QUAD_GANTRY_LEVEL
gcode:
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=qgling VALUE=True
  BTT_QUAD_GANTRY_LEVEL {rawparams}
  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=qgling VALUE=False

## For printer without QGL but have Z_TILT
#[gcode_macro QUAD_GANTRY_LEVEL]
#gcode:
#  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=qgling VALUE=True
#  Z_TILT_ADJUST {rawparams}
#  SET_GCODE_VARIABLE MACRO=_KNOMI_STATUS VARIABLE=qgling VALUE=False`;

export const hasKnomi = (cfg) => /^\[gcode_macro _KNOMI_STATUS\]/mi.test(cfg);

export function addKnomi(cfg) {
  if (hasKnomi(cfg)) return { text: cfg, changed: false };
  // the stock config has no G28 / M109 / M190 / BED_MESH_CALIBRATE / QUAD_GANTRY_LEVEL macros;
  // a config that has its own cannot take KNOMI.cfg as it is (two macros with one name)
  const clash = ['G28', 'M109', 'M190', 'BED_MESH_CALIBRATE', 'QUAD_GANTRY_LEVEL'].filter((n) => new RegExp('^\\[gcode_macro ' + n + '\\]', 'mi').test(cfg));
  if (clash.length) return { text: cfg, changed: false, clash };
  const text = cfg.replace(/\n*$/, '\n') + '\n' + KNOMI_BEGIN + '\n' + KNOMI_CFG + '\n' + KNOMI_END + '\n';
  return { text, changed: true };
}

export function removeKnomi(cfg) {
  const a = cfg.indexOf(KNOMI_BEGIN), b = cfg.indexOf(KNOMI_END);
  if (a < 0 || b < a) return { text: cfg, changed: false };
  const text = (cfg.slice(0, a).replace(/\n+$/, '\n') + cfg.slice(b + KNOMI_END.length).replace(/^\n+/, '\n')).replace(/\n*$/, '\n');
  return { text, changed: true };
}
