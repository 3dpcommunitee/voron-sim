// Stock Voron 2.4 350 printer.cfg for the simulator.
// Based on VoronDesign/Voron-2 "Voron2_Octopus_Config.cfg" (GPL-3.0),
// with the 350 mm values selected and the placeholders filled in.
export const DEFAULT_CONFIG = `# Voron 2.4 350 - super basic stock printer.cfg (simulator)
# Board: BigTreeTech Octopus 1.1, TMC2209 drivers
# Based on the official Voron Design config (GPL-3.0).
# Lines marked "SIM:" are values you must measure on a real printer.

[mcu]
serial: /dev/serial/by-id/usb-Klipper_stm32f446xx_SIMULATOR-if00
restart_method: command

[printer]
kinematics: corexy
max_velocity: 300
max_accel: 3000
max_z_velocity: 15
max_z_accel: 350
square_corner_velocity: 5.0

#####################################################################
#   X/Y Stepper Settings
#####################################################################

## B Stepper - Left
[stepper_x]
step_pin: PF13
dir_pin: !PF12
enable_pin: !PF14
rotation_distance: 40
microsteps: 32
full_steps_per_rotation: 200
endstop_pin: PG6
position_min: 0
position_endstop: 350
position_max: 350
homing_speed: 25
homing_retract_dist: 5
homing_positive_dir: true

[tmc2209 stepper_x]
uart_pin: PC4
interpolate: false
run_current: 0.8
sense_resistor: 0.110
stealthchop_threshold: 0

## A Stepper - Right
[stepper_y]
step_pin: PG0
dir_pin: !PG1
enable_pin: !PF15
rotation_distance: 40
microsteps: 32
full_steps_per_rotation: 200
endstop_pin: PG9
position_min: 0
position_endstop: 350
position_max: 350
homing_speed: 25
homing_retract_dist: 5
homing_positive_dir: true

[tmc2209 stepper_y]
uart_pin: PD11
interpolate: false
run_current: 0.8
sense_resistor: 0.110
stealthchop_threshold: 0

#####################################################################
#   Z Stepper Settings
#####################################################################

## Z0 Stepper - Front Left
[stepper_z]
step_pin: PF11
dir_pin: !PG3
enable_pin: !PG5
rotation_distance: 40
gear_ratio: 80:16
microsteps: 32
endstop_pin: PG10
## SIM: run Z_ENDSTOP_CALIBRATE on a real printer
position_endstop: -0.5
position_max: 310
position_min: -5
homing_speed: 8
second_homing_speed: 3
homing_retract_dist: 3

[tmc2209 stepper_z]
uart_pin: PC6
interpolate: false
run_current: 0.8
sense_resistor: 0.110
stealthchop_threshold: 0

## Z1 Stepper - Rear Left
[stepper_z1]
step_pin: PG4
dir_pin: PC1
enable_pin: !PA0
rotation_distance: 40
gear_ratio: 80:16
microsteps: 32

[tmc2209 stepper_z1]
uart_pin: PC7
interpolate: false
run_current: 0.8
sense_resistor: 0.110
stealthchop_threshold: 0

## Z2 Stepper - Rear Right
[stepper_z2]
step_pin: PF9
dir_pin: !PF10
enable_pin: !PG2
rotation_distance: 40
gear_ratio: 80:16
microsteps: 32

[tmc2209 stepper_z2]
uart_pin: PF2
interpolate: false
run_current: 0.8
sense_resistor: 0.110
stealthchop_threshold: 0

## Z3 Stepper - Front Right
[stepper_z3]
step_pin: PC13
dir_pin: PF0
enable_pin: !PF1
rotation_distance: 40
gear_ratio: 80:16
microsteps: 32

[tmc2209 stepper_z3]
uart_pin: PE4
interpolate: false
run_current: 0.8
sense_resistor: 0.110
stealthchop_threshold: 0

#####################################################################
#   Extruder
#####################################################################

[extruder]
step_pin: PE2
dir_pin: PE3
enable_pin: !PD4
## Bondtech 5mm drive gears (Clockwork 2 / Stealthburner)
rotation_distance: 22.6789511
gear_ratio: 50:10
microsteps: 32
full_steps_per_rotation: 200
nozzle_diameter: 0.400
filament_diameter: 1.75
## Octopus 1.1 hotend heater output
heater_pin: PA2
sensor_type: Generic 3950
sensor_pin: PF4
min_temp: 10
max_temp: 270
max_power: 1.0
min_extrude_temp: 170
control: pid
pid_kp: 26.213
pid_ki: 1.304
pid_kd: 131.721
pressure_advance: 0.05
pressure_advance_smooth_time: 0.040

[tmc2209 extruder]
uart_pin: PE1
interpolate: false
run_current: 0.5
sense_resistor: 0.110
stealthchop_threshold: 0

#####################################################################
#   Bed Heater
#####################################################################

[heater_bed]
## Default SSR wiring from the Voron docs
heater_pin: PA3
sensor_type: Generic 3950
sensor_pin: PF3
## SIM: max_power = 4 / (bed watts / mains volts). 0.6 is the stock value.
max_power: 0.6
min_temp: 0
max_temp: 120
control: pid
pid_kp: 58.437
pid_ki: 2.347
pid_kd: 363.769

#####################################################################
#   Extra temperature sensors (shown in the Temperatures card)
#####################################################################

[temperature_sensor octopus]
sensor_type: temperature_mcu
min_temp: 0
max_temp: 100

[temperature_sensor raspberry_pi]
sensor_type: temperature_host
min_temp: 10
max_temp: 100

#####################################################################
#   Probe (inductive, used for QUAD_GANTRY_LEVEL)
#####################################################################

[probe]
pin: ~!PB7
x_offset: 0
y_offset: 25.0
z_offset: 0
speed: 10.0
samples: 3
samples_result: median
sample_retract_dist: 3.0
samples_tolerance: 0.006
samples_tolerance_retries: 3

#####################################################################
#   Fans
#####################################################################

## Print cooling fan
[fan]
pin: PA8
kick_start_time: 0.5
off_below: 0.10

## Hotend fan
[heater_fan hotend_fan]
pin: PE5
max_power: 1.0
kick_start_time: 0.5
heater: extruder
heater_temp: 50.0

## Controller fan
[controller_fan controller_fan]
pin: PD12
kick_start_time: 0.5
heater: heater_bed

#####################################################################
#   Homing and Gantry Adjustment Routines
#####################################################################

[idle_timeout]
timeout: 1800

[safe_z_home]
## SIM: XY location of the Z endstop switch on your printer
home_xy_position: 233,350
speed: 100
z_hop: 10

[quad_gantry_level]
gantry_corners:
   -60,-10
   410,420
points:
   50,25
   50,275
   300,275
   300,25
speed: 100
horizontal_move_z: 10
retries: 5
retry_tolerance: 0.0075
max_adjust: 10

#####################################################################
#   Mainsail needs these (the same as mainsail.cfg from KIAUH)
#####################################################################

[virtual_sdcard]
path: ~/printer_data/gcodes
on_error_gcode: CANCEL_PRINT

[pause_resume]

[display_status]

[exclude_object]

[gcode_macro PAUSE]
description: Pause the print, lift the nozzle 10 mm
rename_existing: PAUSE_BASE
gcode:
    PAUSE_BASE
    G91
    G1 Z10 F900
    G90

[gcode_macro RESUME]
description: Resume the print
rename_existing: RESUME_BASE
gcode:
    RESUME_BASE

[gcode_macro CANCEL_PRINT]
description: Cancel the print, heaters and fan off
rename_existing: CANCEL_PRINT_BASE
gcode:
    TURN_OFF_HEATERS
    M107
    CANCEL_PRINT_BASE

#####################################################################
#   Macros
#####################################################################

[gcode_macro PARK]
description: Move the toolhead to the center, 30 mm above the bed
gcode:
    {% set th = printer.toolhead %}
    G0 X{th.axis_maximum.x//2} Y{th.axis_maximum.y//2} Z30

[gcode_macro G32]
description: Home, level the gantry (QGL), home again, then park
gcode:
    SAVE_GCODE_STATE NAME=STATE_G32
    G90
    G28
    QUAD_GANTRY_LEVEL
    G28
    PARK
    RESTORE_GCODE_STATE NAME=STATE_G32

[gcode_macro CLEAN_NOZZLE]
description: Wipe the nozzle on the brush behind the bed (purge bucket)
variable_bucket_x: 45
variable_brush_start: 80
variable_brush_end: 120
variable_brush_y: 350
variable_brush_z: 1
variable_wipes: 3
gcode:
    {% if "xyz" not in printer.toolhead.homed_axes %}
        G28
    {% endif %}
    SAVE_GCODE_STATE NAME=CLEAN_NOZZLE
    G90
    G1 Z10 F3000
    G1 X{bucket_x} Y{brush_y} F18000
    G1 Z{brush_z} F1500
    {% for wipe in range(wipes) %}
        G1 X{brush_end} F9000
        G1 X{brush_start} F9000
    {% endfor %}
    G1 X{bucket_x} F18000
    G1 Z10 F3000
    RESTORE_GCODE_STATE NAME=CLEAN_NOZZLE

[gcode_macro PRINT_START]
description: Start of every print: home, level, clean the nozzle
gcode:
    G32                            ; home all axes
    CLEAN_NOZZLE                   ; wipe nozzle on the brush
    G90                            ; absolute positioning
    G1 Z20 F3000                   ; move nozzle away from bed

[gcode_macro PRINT_END]
description: End of every print: retract, heaters off, park at the rear
gcode:
    {% set th = printer.toolhead %}
    {% set x_safe = th.position.x + 20 * (1 if th.axis_maximum.x - th.position.x > 20 else -1) %}
    {% set y_safe = th.position.y + 20 * (1 if th.axis_maximum.y - th.position.y > 20 else -1) %}
    {% set z_safe = [th.position.z + 2, th.axis_maximum.z]|min %}
    SAVE_GCODE_STATE NAME=STATE_PRINT_END
    M400                           ; wait for buffer to clear
    G92 E0                         ; zero the extruder
    G1 E-5.0 F1800                 ; retract filament
    TURN_OFF_HEATERS
    G90                                      ; absolute positioning
    G0 X{x_safe} Y{y_safe} Z{z_safe} F20000  ; move nozzle to remove stringing
    G0 X{th.axis_maximum.x//2} Y{th.axis_maximum.y - 2} F3600  ; park nozzle at rear
    M107                                     ; turn off fan
    RESTORE_GCODE_STATE NAME=STATE_PRINT_END MOVE=0
`;

// Sections that Mainsail and the sample prints need. An old printer.cfg saved in the browser
// (from an earlier version) may not have them: add the missing ones from the stock config.
const NEEDED = ['virtual_sdcard', 'pause_resume', 'display_status', 'exclude_object', 'gcode_macro pause',
  'gcode_macro resume', 'gcode_macro cancel_print', 'gcode_macro park', 'gcode_macro g32',
  'gcode_macro clean_nozzle', 'gcode_macro print_start', 'gcode_macro print_end'];
export function addMissingSections(cfg) {
  const have = new Set([...cfg.matchAll(/^\[([^\]]+)\]/gm)].map((m) => m[1].trim().toLowerCase().replace(/\s+/g, ' ')));
  const lines = DEFAULT_CONFIG.split('\n');
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\[([^\]]+)\]/);
    if (!m) continue;
    const name = m[1].trim().toLowerCase().replace(/\s+/g, ' ');
    if (!NEEDED.includes(name) || have.has(name)) continue;
    let j = i + 1;
    while (j < lines.length && !/^\[/.test(lines[j]) && !/^#{5,}/.test(lines[j])) j++;
    blocks.push(lines.slice(i, j).join('\n').replace(/\n+$/, ''));
  }
  if (!blocks.length) return { text: cfg, added: [] };
  const text = cfg.replace(/\n*$/, '\n') + '\n# Added by the simulator: sections that Mainsail needs (were missing)\n' + blocks.join('\n\n') + '\n';
  return { text, added: blocks.map((b) => b.split('\n')[0]) };
}
