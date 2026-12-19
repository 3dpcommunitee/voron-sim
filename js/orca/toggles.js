// Which settings OrcaSlicer hides or greys out, and why.
// This is a port of OrcaSlicer v2.5.4 (AGPL-3.0):
//   TabPrinter::toggle_options()                 src/slic3r/GUI/Tab.cpp
//   TabFilament::toggle_options()                src/slic3r/GUI/Tab.cpp
//   TabFilament::update_filament_overrides_page() src/slic3r/GUI/Tab.cpp
//   ConfigManipulation::toggle_print_fff_options() src/slic3r/GUI/ConfigManipulation.cpp
// The reason texts are Orca's own texts. They show as the tooltip of a greyed-out setting.
// The simulator printer is a Voron (not a Bambu Lab printer), so is_BBL_printer is always false here.
//
// state(kind, get, ctx) -> { hide: Map(key -> reason), off: Map(key -> reason), label: Map(key -> text), na: Set(key) }
//   kind: 'printer' | 'filament' | 'process'
//   get(key): value of the option in this preset (string, or array of strings)
//   ctx.printer(key), ctx.process(key): values of the selected printer / process preset
//   ctx.bed: plate type (curr_bed_type), ctx.mode: 0 simple, 1 advanced, 2 expert

const first = (v) => (Array.isArray(v) ? v[0] : v);
const S = (v) => String(first(v) ?? '');
const B = (v) => { const s = S(v); return s === '1' || s === 'true'; };
const N = (v) => { const n = parseFloat(S(v).replace('%', '')); return isNaN(n) ? 0 : n; };
const NIL = (v) => { const s = S(v); return s === '' || s === 'nil'; };

export function state(kind, get, ctx = {}) {
  const hide = new Map(), off = new Map(), label = new Map(), na = new Set();
  // toggle_line(key, on, reason): the whole line goes away when "on" is false
  const line = (k, on, why = '') => { if (!on) hide.set(k, why); else hide.delete(k); };
  // toggle_option / toggle_field(key, on, reason): the field is greyed out when "on" is false
  const field = (k, on, why = '') => { if (!on) off.set(k, why); else off.delete(k); };
  const g = (k) => get(k);
  const b = (k) => B(g(k)), n = (k) => N(g(k)), s = (k) => S(g(k));
  const P = ctx.printer || (() => undefined);
  const pb = (k) => B(P(k)), ps = (k) => S(P(k));
  if (kind === 'printer') printer(); else if (kind === 'filament') filament(); else process();
  return { hide, off, label, na };

  // ------------------------------------------------------------------ TabPrinter::toggle_options
  function printer() {
    const isBBL = false;
    const haveMultipleExtruders = true; // Orca sets this to true
    const flavor = s('gcode_flavor');
    // Basic information
    for (const el of ['scan_first_layer', 'bbl_calib_mark_logo', 'bbl_use_printhost']) line(el, isBBL, 'This setting requires a Bambu Lab printer.');
    for (const el of ['use_firmware_retraction', 'use_relative_e_distances', 'support_multi_bed_types', 'pellet_modded_printer', 'bed_mesh_max', 'bed_mesh_min', 'bed_mesh_probe_distance', 'adaptive_bed_mesh_margin', 'thumbnails']) line(el, !isBBL, 'This setting is unavailable for Bambu Lab printers.');
    const marlin2 = flavor === 'marlin2';
    line('enable_power_loss_recovery', isBBL || marlin2, 'Power loss recovery requires a Bambu Lab printer or the Marlin firmware G-code flavor.');
    const belt = b('belt_printer');
    field('build_plate_tilt_x', !belt, 'Build plate tilt is derived from the belt tilt on belt printers.');
    field('build_plate_tilt_y', !belt, 'Build plate tilt is derived from the belt tilt on belt printers.');
    const expert = (ctx.mode ?? 1) >= 2;
    const beltWhy = 'Enable belt printer mode to use this setting.';
    line('belt_printer_infinite_y', belt, beltWhy);
    line('belt_slice_rotation_angle', belt, beltWhy);
    line('belt_slice_rotation', belt, beltWhy);
    for (const el of ['gcode_remap_x', 'gcode_remap_y', 'gcode_remap_z']) line(el, belt, beltWhy);
    field('belt_slice_rotation_angle', belt && s('belt_slice_rotation') !== 'none', 'Enable belt printer mode and select a belt rotation axis to edit its angle.');
    line('belt_frame_tilt_decouple', belt && expert, 'Enable belt printer mode and select Expert or Developer settings visibility to use this setting.');
    line('belt_frame_tilt_angle', belt && expert && b('belt_frame_tilt_decouple'), 'Enable belt printer mode, select Expert or Developer settings visibility, and decouple the machine frame tilt to edit its angle.');
    line('belt_support_floor_offset', belt, beltWhy);
    line('parallel_printheads_count', b('support_parallel_printheads'), 'Enable support for parallel printheads to edit their count.');
    const extruders = Math.max(1, [].concat(g('nozzle_diameter') ?? ['0.4']).length);
    line('bed_exclude_volume_mode', extruders > 1, 'Collision volume mode selection requires multiple extruders.');
    line('bed_exclude_volumes', extruders <= 1 || s('bed_exclude_volume_mode') !== 'per_extruder', 'Select a shared collision volume mode or use a single-extruder printer to edit this setting.');
    line('fan_direction', b('auxiliary_fan'), 'Enable the auxiliary fan to edit its direction.');
    line('support_air_filtration', !b('support_cooling_filter'), 'Air filtration and the cooling filter are alternative accessories; disable cooling filter support to use air filtration.');
    line('cooling_filter_enabled', b('support_cooling_filter'), 'Enable cooling filter support in the printer profile to use this setting.');
    // Machine G-code (wrapping detection is for some Bambu Lab printers only)
    line('wrapping_detection_gcode', false, 'The selected printer does not support wrapping detection.');
    // Multimaterial
    line('enable_belt_purge_tower', belt, 'Enable belt printer mode to use the belt purge tower.');
    const wt2 = !isBBL && s('wipe_tower_type') === 'type2';
    line('wipe_tower_type', !isBBL && !belt, 'Wipe tower type selection is unavailable for Bambu Lab printers and belt printers.');
    for (const el of ['enable_filament_ramming', 'cooling_tube_retraction', 'cooling_tube_length', 'parking_pos_retraction', 'extra_loading_move', 'high_current_on_filament_swap']) field(el, wt2, 'Select wipe tower Type 2 on a non-Bambu printer to use this setting.');
    const semm = b('single_extruder_multi_material');
    field('extruders_count', !semm, 'Extruder count cannot be edited in single extruder multimaterial mode.');
    field('manual_filament_change', semm, 'Enable single extruder multimaterial mode to use manual filament changes.');
    field('purge_in_prime_tower', semm && wt2, 'Enable single extruder multimaterial mode with wipe tower Type 2 on a non-Bambu printer to use this setting.');
    const imex = b('is_imex');
    for (const el of ['imex_gantry_count', 'imex_tools_per_gantry', 'imex_nozzle_clearance_x', 'imex_nozzle_clearance_y', 'imex_carriage_margin', 'imex_tool_layout', 'imex_viz_theme', 'imex_firmware_managed_zones']) field(el, imex, 'Enable IDEX/IQEX printer mode to use this setting.');
    const tcWhy = 'Use multiple extruders with wipe tower Type 2 on a non-Bambu printer and disable single extruder multimaterial mode.';
    field('tool_change_on_wipe_tower', !semm && wt2 && extruders > 1, tcWhy);
    field('wait_for_temp_on_wipe_tower', !semm && wt2 && extruders > 1, tcWhy);
    // Extruder
    const haveRetract = n('retraction_length') > 0;
    const retractWhy = 'Set retraction length above zero or enable firmware retraction to use this setting.';
    const geoWhy = 'The extruder printable area and height are fixed by the printer profile.';
    const dualWhy = 'This setting is shown for printers with exactly two extruders.';
    field('extruder_printable_area', false, geoWhy);
    line('extruder_printable_area', extruders === 2, dualWhy);
    line('extruder_bed_exclude_volumes', extruders > 1 && s('bed_exclude_volume_mode') === 'per_extruder', 'Select per-extruder collision volumes on a printer with multiple extruders to edit this setting.');
    field('extruder_printable_height', false, geoWhy);
    line('extruder_printable_height', extruders === 2, dualWhy);
    const fwRetract = b('use_firmware_retraction');
    field('retraction_minimum_travel', haveRetract || fwRetract, retractWhy);
    const retraction = haveRetract || fwRetract;
    for (const el of ['z_hop', 'retract_when_changing_layer']) field(el, retraction, retractWhy);
    for (const el of ['retract_lift_above', 'retract_lift_below', 'retract_lift_enforce']) field(el, retraction && n('z_hop') > 0, 'Enable retraction and set Z hop above zero to use this setting.');
    // Orca writes "retract_length" here (not "retraction_length"), so that key is not greyed out in Orca either.
    for (const el of ['retraction_speed', 'deretraction_speed', 'retract_before_wipe', 'retract_after_wipe', 'retract_restart_extra', 'wipe_distance']) field(el, retraction && !fwRetract, 'Set retraction length above zero and disable firmware retraction to edit this setting.');
    const wipe = retraction && b('wipe');
    const rbw = n('retract_before_wipe'), raw = n('retract_after_wipe');
    field('retract_before_wipe', wipe && Math.abs(raw - 100) > 1e-6, 'Enable retraction and wiping, and set retract after wipe below 100% to edit retract before wipe.');
    field('retract_after_wipe', wipe && Math.abs(rbw - 100) > 1e-6, 'Enable retraction and wiping, and set retract before wipe below 100% to edit retract after wipe.');
    field('wipe_distance', wipe, 'Enable retraction and wiping to edit wipe distance.');
    field('retract_length_toolchange', haveMultipleExtruders, 'This setting requires multiple extruders.');
    field('retract_restart_extra_toolchange', haveMultipleExtruders && n('retract_length_toolchange') > 0, 'Use multiple extruders and set tool change retraction length above zero to edit this setting.');
    field('long_retractions_when_cut', !fwRetract && n('enable_long_retraction_when_cut') > 0, 'Disable firmware retraction and allow long retraction when cutting to use this setting.');
    line('retraction_distances_when_cut', b('long_retractions_when_cut'), 'Enable long retraction when cutting to edit the retraction distance.');
    field('travel_slope', s('z_hop_types') !== 'Normal Lift', 'Select a Z hop type other than Normal to edit travel slope.');
    // Motion ability
    const legacy = flavor === 'marlin', klipper = flavor === 'klipper', rrf = flavor === 'reprapfirmware';
    field('machine_max_acceleration_travel', !legacy && !klipper, 'Travel acceleration limits are unavailable for the Marlin legacy and Klipper G-code flavors.');
    field('machine_max_junction_deviation', marlin2, 'This setting requires the Marlin firmware G-code flavor.');
    let jerk = !marlin2;
    if (marlin2) jerk = [].concat(g('machine_max_junction_deviation') ?? []).every(v => N(v) === 0);
    for (const a of 'xyze') field('machine_max_jerk_' + a, jerk, 'Jerk limits are unavailable while Marlin uses nonzero junction deviation.');
    field('emit_machine_limits_to_gcode', legacy || marlin2 || rrf, 'Emitting machine limits requires the Marlin legacy, Marlin or RepRapFirmware G-code flavor.');
    const ra = b('resonance_avoidance');
    field('min_resonance_avoidance_speed', ra, 'Enable resonance avoidance to edit its speed range.');
    field('max_resonance_avoidance_speed', ra, 'Enable resonance avoidance to edit its speed range.');
    const isOk = marlin2 || rrf;
    for (const el of ['input_shaping_emit', 'input_shaping_type', 'input_shaping_freq_x', 'input_shaping_freq_y', 'input_shaping_damp_x', 'input_shaping_damp_y']) line(el, isOk, 'This input shaping setting requires the Marlin or RepRapFirmware G-code flavor.');
    if (isOk) {
      const emit = b('emit_machine_limits_to_gcode');
      field('input_shaping_emit', emit, 'Enable emitting machine limits to G-code to emit input shaping settings.');
      const ise = emit && b('input_shaping_emit');
      const why = 'Enable emitting machine limits and input shaping to G-code to edit this setting.';
      const whyY = 'Enable emitting machine limits and input shaping to G-code with the Marlin firmware G-code flavor to edit separate Y-axis values.';
      field('input_shaping_type', ise, why); field('input_shaping_freq_x', ise, why); field('input_shaping_damp_x', ise, why);
      field('input_shaping_freq_y', ise && !rrf, whyY); field('input_shaping_damp_y', ise && !rrf, whyY);
    }
  }

  // ------------------------------------------------------------------ TabFilament::toggle_options
  function filament() {
    const isBBL = false;
    // Cooling
    const obf = b('enable_overhang_bridge_fan');
    for (const el of ['overhang_fan_speed', 'overhang_fan_threshold', 'internal_bridge_fan_speed']) field(el, obf, 'Enable cooling for overhangs and bridges to edit this setting.');
    field('dont_slow_down_outer_wall', b('slow_down_for_layer_cooling'), 'Enable slowing down for layer cooling to use this setting.');
    line('initial_layer_fan_speed', n('close_fan_the_first_x_layers') <= 0, 'Set the number of initial layers without cooling to zero to override the first layer fan speed.');
    line('additional_cooling_fan_speed', pb('auxiliary_fan'), 'Enable the auxiliary fan in the printer profile to use this setting.');
    const airf = pb('support_air_filtration');
    for (const el of ['activate_air_filtration', 'during_print_exhaust_fan_speed', 'complete_print_exhaust_fan_speed']) line(el, airf, 'The selected printer does not support air filtration.');
    if (airf) {
      const aaf = b('activate_air_filtration');
      field('activate_air_filtration_during_print', aaf, 'Activate air filtration to edit this setting.');
      field('during_print_exhaust_fan_speed', aaf && b('activate_air_filtration_during_print'), 'Activate air filtration and enable it during printing to edit the exhaust fan speed.');
      field('activate_air_filtration_on_completion', aaf, 'Activate air filtration to edit this setting.');
      field('complete_print_exhaust_fan_speed', aaf && b('activate_air_filtration_on_completion'), 'Activate air filtration and enable it on completion to edit the exhaust fan speed.');
    }
    // Filament
    const pa = b('enable_pressure_advance');
    const paWhy = 'Enable pressure advance to use this setting.';
    field('pressure_advance', pa, paWhy);
    const BED1 = { 'Cool Plate': 'cool_plate_temp_initial_layer', 'Engineering Plate': 'eng_plate_temp_initial_layer', 'High Temp Plate': 'hot_plate_temp_initial_layer',
      'Textured PEI Plate': 'textured_plate_temp_initial_layer', 'Textured Cool Plate': 'textured_cool_plate_temp_initial_layer', 'Supertack Plate': 'supertack_plate_temp_initial_layer' };
    const bedKey = BED1[ctx.bed] || '';
    const bedKeys = ['supertack_plate_temp_initial_layer', 'cool_plate_temp_initial_layer', 'textured_cool_plate_temp_initial_layer', 'eng_plate_temp_initial_layer', 'textured_plate_temp_initial_layer', 'hot_plate_temp_initial_layer'];
    const multiBed = !bedKeys.includes(bedKey) || isBBL || pb('support_multi_bed_types');
    for (const k of bedKeys) line(k, multiBed || bedKey === k, 'Select this bed type or enable support for multiple bed types in the printer profile to show its temperature settings.');
    field('adaptive_pressure_advance', pa, paWhy);
    field('adaptive_pressure_advance_overhangs', pa, paWhy);
    const apa = b('adaptive_pressure_advance');
    const apaWhy = 'Enable pressure advance and adaptive pressure advance to use this setting.';
    for (const el of ['adaptive_pressure_advance_overhangs', 'adaptive_pressure_advance_model', 'adaptive_pressure_advance_bridges']) line(el, apa && pa, apaWhy);
    const pellet = pb('pellet_modded_printer');
    line('pellet_flow_coefficient', pellet, 'Enable the pellet printer option in the printer profile to use this setting.');
    line('filament_diameter', !pellet, 'Filament diameter is unavailable for pellet printers.');
    line('activate_chamber_temp_control', pb('support_chamber_temp_control'), 'The selected printer does not support chamber temperature control.');
    const cos = s('volumetric_speed_coefficients') || '0 0 0 0 0 0';
    field('filament_adaptive_volumetric_speed', cos !== '0 0 0 0 0 0', 'Set nonzero volumetric speed coefficients before enabling adaptive volumetric speed.');
    // Setting Overrides: a check box in front of each line. Not checked = the value is "nil" and the printer value is used.
    const over = ['filament_retraction_length', 'filament_z_hop', 'filament_z_hop_types', 'filament_retract_lift_above', 'filament_retract_lift_below', 'filament_retract_lift_enforce',
      'filament_retraction_speed', 'filament_deretraction_speed', 'filament_retract_restart_extra', 'filament_retract_length_toolchange', 'filament_retract_restart_extra_toolchange',
      'filament_retraction_minimum_travel', 'filament_retract_when_changing_layer', 'filament_wipe', 'filament_wipe_distance', 'filament_retract_before_wipe', 'filament_retract_after_wipe',
      'filament_long_retractions_when_cut', 'filament_retraction_distances_when_cut'];
    const haveLen = NIL(g('filament_retraction_length')) || n('filament_retraction_length') > 0;
    for (const k of over) {
      const dep = haveLen || k === 'filament_retraction_length' || k === 'filament_retract_length_toolchange' || k === 'filament_retract_restart_extra_toolchange';
      const checked = dep && !NIL(g(k));
      if (!dep) off.set(k + '#check', 'Set the filament retraction length above zero, or use the printer\'s value, to edit this setting.');
      if (!checked) na.add(k);
      const machine = N(P('enable_long_retraction_when_cut')) === 2;
      if (k === 'filament_long_retractions_when_cut') line(k, machine, 'The printer profile must allow filament overrides for long retraction when cutting.');
      else if (k === 'filament_retraction_distances_when_cut') line(k, B(g('filament_long_retractions_when_cut')) && machine, 'Allow long retraction when cutting in the printer profile and enable it in the filament profile to use this setting.');
      if (!checked) field(k, false, dep ? '' : 'Set the filament retraction length above zero, or use the printer\'s value, to edit this setting.');
    }
    for (const k of ['filament_ironing_flow', 'filament_ironing_spacing', 'filament_ironing_inset', 'filament_ironing_speed']) {
      if (NIL(g(k))) { na.add(k); field(k, false, ''); }
    }
    // Multimaterial
    const bbWhy = 'This setting is unavailable for Bambu Lab printers.';
    field('filament_minimal_purge_on_wipe_tower', !isBBL, bbWhy);
    const type1 = isBBL || ps('wipe_tower_type') !== 'type2';
    const multiNozzle = [].concat(P('extruder_max_nozzle_count') ?? []).some(v => N(v) > 1);
    line('filament_prime_volume', type1, 'Select wipe tower Type 1 in the printer settings to use this setting.');
    line('filament_prime_volume_nc', type1 && multiNozzle, 'Select wipe tower Type 1 on a printer whose extruder holds more than one nozzle to use this setting.');
    for (const el of ['filament_loading_speed_start', 'filament_loading_speed', 'filament_unloading_speed_start', 'filament_unloading_speed', 'filament_toolchange_delay', 'filament_cooling_moves', 'filament_cooling_initial_speed', 'filament_cooling_final_speed']) field(el, !isBBL, bbWhy);
    const mtr = b('filament_multitool_ramming');
    field('filament_multitool_ramming_volume', mtr, 'Enable multitool ramming to edit this setting.');
    field('filament_multitool_ramming_flow', mtr, 'Enable multitool ramming to edit this setting.');
    line('long_retractions_when_ec', false, 'This setting requires a Bambu Lab printer with multiple extruders.');
    line('retraction_distances_when_ec', false, 'Use a Bambu Lab printer with multiple extruders and enable long retraction when the extruder changes.');
  }

  // ------------------------------------------------------------------ ConfigManipulation::toggle_print_fff_options
  function process() {
    const isBBL = false;
    const flavor = ps('gcode_flavor');
    const marlin2 = flavor === 'marlin2', klipper = flavor === 'klipper';
    const belt = pb('belt_printer');
    let beltTilted = false;
    if (belt) { const t = Math.abs(N(P('belt_slice_rotation_angle'))); beltTilted = ['x', 'y'].includes(ps('belt_slice_rotation')) && t >= 1 && t <= 89; }
    const slope = n('max_volumetric_extrusion_rate_slope') > 0;
    const smoothWhy = 'Set the maximum volumetric extrusion rate slope above zero to use extrusion rate smoothing.';
    field('enable_arc_fitting', !slope && !belt, 'Arc fitting is unavailable for belt printers and when extrusion rate smoothing is enabled.');
    line('max_volumetric_extrusion_rate_slope_segment_length', slope, smoothWhy);
    line('extrusion_rate_smoothing_external_perimeter_only', slope, smoothWhy);
    const walls = n('wall_loops') > 0;
    const wallWhy = 'Set wall loops above zero to use this setting.';
    for (const el of ['extra_perimeters_on_overhangs', 'ensure_vertical_shell_thickness', 'detect_thin_wall', 'detect_overhang_wall', 'seam_position', 'staggered_inner_seams', 'wall_sequence', 'outer_wall_line_width', 'inner_wall_speed', 'outer_wall_speed', 'small_perimeter_speed', 'small_perimeter_threshold']) field(el, walls, wallWhy);
    const infill = n('sparse_infill_density') > 0;
    for (const el of ['sparse_infill_pattern', 'infill_combination', 'fill_multiline', 'infill_direction', 'infill_complete_top', 'minimum_sparse_infill_area', 'sparse_infill_filament_id', 'infill_shift_step', 'sparse_infill_rotate_template', 'symmetric_infill_y_axis']) line(el, infill, 'This setting is hidden because sparse infill density is zero.');
    const pat = s('sparse_infill_pattern');
    const anchor = infill && pat !== 'concentric' && pat !== 'spiralinset';
    const anchorWhy = 'Infill anchors require nonzero sparse infill density and a pattern other than Concentric or Spiral Inset.';
    line('infill_anchor', anchor, anchorWhy); line('infill_anchor_max', anchor, anchorWhy);
    line('infill_combination_max_layer_height', b('infill_combination') && infill, 'Enable infill combination and use nonzero sparse infill density to show this setting.');
    const multiline = ['gyroid', 'grid', 'rectilinear', 'tpmsd', 'tpmsfk', 'crosshatch', 'honeycomb', 'lateral-lattice', 'lateral-honeycomb', 'concentric', 'cubic', 'tri-hexagon', 'alignedrectilinear', 'lightning', '3dhoneycomb', 'adaptivecubic', 'supportcubic', 'triangles', 'quartercubic', 'archimedeanchords', 'hilbertcurve', 'octagramspiral'].includes(pat);
    const adaptivePat = infill && n('sparse_infill_density') < 100 && ['gyroid', 'tpmsd', 'tpmsfk'].includes(pat);
    line('adaptive_infill_mode', adaptivePat, 'Select Gyroid, TPMS-D or TPMS-FK infill with sparse infill density greater than zero and less than 100%.');
    const adaptive = adaptivePat && s('adaptive_infill_mode') !== 'disabled';
    const adWhy = 'Enable adaptive density for Gyroid, TPMS-D or TPMS-FK infill with sparse infill density greater than zero and less than 100%.';
    line('adaptive_infill_interior_density', adaptive, adWhy); line('adaptive_infill_gradient', adaptive, adWhy);
    line('gyroid_optimized', infill && pat === 'gyroid' && !adaptive, 'Select Gyroid infill with nonzero sparse infill density and disable adaptive density to use this setting.');
    if (infill) {
      field('fill_multiline', multiline, 'The selected sparse infill pattern does not support multiline infill.');
      const ia = pat !== 'line';
      field('infill_anchor_max', ia, 'The Line infill pattern does not support infill anchors.');
      field('infill_anchor', ia && n('infill_anchor_max') > 0, 'Select an infill pattern other than Line and set the maximum infill anchor length above zero.');
    }
    const crossZag = pat === 'crosszag', lockedZag = pat === 'lockedzag', zigZag = pat === 'zigzag';
    line('infill_shift_step', crossZag || lockedZag, 'Select the Cross Zag or Locked Zag sparse infill pattern to use this setting.');
    for (const el of ['skeleton_infill_density', 'skin_infill_density', 'infill_lock_depth', 'skin_infill_depth', 'skin_infill_line_width', 'skeleton_infill_line_width']) line(el, lockedZag, 'Select the Locked Zag sparse infill pattern to use this setting.');
    line('symmetric_infill_y_axis', zigZag || crossZag || lockedZag, 'Select the Zig Zag, Cross Zag or Locked Zag sparse infill pattern to use this setting.');
    line('infill_complete_top', infill && pat === '3dhoneycomb', 'Select 3D Honeycomb infill with nonzero sparse infill density to use this setting.');
    const vase = b('spiral_mode');
    const vaseWhy = 'Enable spiral vase mode to use this setting.';
    line('spiral_mode_smooth', vase, vaseWhy);
    line('spiral_mode_max_xy_smoothing', vase && b('spiral_mode_smooth'), 'Enable spiral vase mode and spiral smoothing to use this setting.');
    line('spiral_starting_flow_ratio', vase, vaseWhy); line('spiral_finishing_flow_ratio', vase, vaseWhy);
    const topLayers = n('top_shell_layers') > 0 || (vase && n('bottom_shell_layers') > 1);
    const topLayersWhy = 'This setting requires top shell layers, or more than one bottom shell layer in spiral vase mode.';
    const top = topLayers && n('top_surface_density') > 0;
    const topWhy = 'This setting requires a top shell with nonzero top surface density.';
    const bottom = n('bottom_shell_layers') > 0;
    const bottomWhy = 'Set bottom shell layers above zero to use this setting.';
    const solid = topLayers || bottom;
    const ml = n('fill_multiline') || 1;
    const smooth = ['hilbertcurve', 'octagramspiral', 'lightning', 'honeycomb', '3dhoneycomb', 'concentric', 'crosshatch'].includes(pat) || (['grid', 'triangles', 'tri-hexagon', 'cubic'].includes(pat) && ml > 1);
    line('sparse_infill_smooth_factor', infill && smooth, 'Use nonzero sparse infill density and an infill pattern and multiline setting that support infill smoothing.');
    field('top_surface_pattern', top, topWhy); field('bottom_surface_pattern', bottom, bottomWhy);
    field('top_surface_density', topLayers, topLayersWhy); field('bottom_surface_density', bottom, bottomWhy);
    field('top_layer_direction', top, topWhy); field('bottom_layer_direction', bottom, bottomWhy);
    line('top_surface_expansion', top, topWhy); line('top_surface_expansion_margin', top, topWhy);
    const tse = n('top_surface_expansion') > 0;
    const tseWhy = 'Set top surface expansion above zero to use this setting.';
    field('top_surface_expansion_margin', tse, tseWhy);
    line('top_surface_expansion_direction', top, topWhy); field('top_surface_expansion_direction', tse, tseWhy);
    const centered = (p) => p === 'archimedeanchords' || p === 'octagramspiral';
    line('center_of_surface_pattern', (top && centered(s('top_surface_pattern'))) || (bottom && centered(s('bottom_surface_pattern'))), 'Use a top or bottom shell with the Archimedean Chords or Octagram Spiral surface pattern.');
    const separable = ['monotonic', 'monotonicline', 'rectilinear', 'alignedrectilinear', 'zigzag', 'crosszag', 'lockedzag', 'line', 'grid', 'triangles', 'tri-hexagon', 'cubic', 'quartercubic', 'honeycomb', '3dhoneycomb', 'lateral-honeycomb', 'lateral-lattice', 'crosshatch', 'tpmsd', 'tpmsfk', 'gyroid', 'hilbertcurve', 'archimedeanchords', 'octagramspiral'];
    line('separated_infills', separable.includes(pat), 'The selected sparse infill pattern does not support separated infills.');
    const cfill = (p) => ['concentric', 'spiralinset', 'archimedeanchords', 'octagramspiral'].includes(p);
    line('top_surface_fill_order', top && cfill(s('top_surface_pattern')), 'Use a top shell with nonzero surface density and the Concentric, Spiral Inset, Archimedean Chords or Octagram Spiral surface pattern.');
    line('bottom_surface_fill_order', bottom && cfill(s('bottom_surface_pattern')), 'Use bottom shell layers and the Concentric, Spiral Inset, Archimedean Chords or Octagram Spiral surface pattern.');
    const iosWhy = 'Use nonzero sparse infill density or top or bottom shell layers to edit this setting.';
    for (const el of ['infill_direction', 'sparse_infill_line_width', 'gap_fill_target', 'filter_out_gap_fill', 'infill_wall_overlap', 'bridge_angle', 'internal_bridge_angle', 'relative_bridge_angle', 'solid_infill_direction', 'solid_infill_rotate_template', 'internal_solid_infill_pattern', 'internal_solid_filament_id', 'top_surface_filament_id', 'bottom_surface_filament_id', 'sparse_infill_speed', 'bridge_speed', 'internal_bridge_speed']) field(el, infill || solid, iosWhy);
    field('top_shell_thickness', !vase && topLayers, 'Disable spiral vase mode and set top shell layers above zero to edit top shell thickness.');
    field('bottom_shell_thickness', bottom, bottomWhy);
    field('gap_infill_speed', walls, wallWhy);
    field('top_surface_line_width', top, topWhy); field('top_surface_speed', top, topWhy);
    const defAcc = n('default_acceleration') > 0;
    for (const el of ['outer_wall_acceleration', 'inner_wall_acceleration', 'initial_layer_acceleration', 'initial_layer_travel_acceleration', 'top_surface_acceleration', 'travel_acceleration', 'bridge_acceleration', 'sparse_infill_acceleration', 'internal_solid_infill_acceleration']) field(el, defAcc, 'Set default acceleration above zero to edit acceleration for individual extrusion roles.');
    const jd = marlin2 && N(P('machine_max_junction_deviation')) > 0;
    line('default_junction_deviation', marlin2, 'This setting requires the Marlin firmware G-code flavor.');
    const jerks = ['outer_wall_jerk', 'inner_wall_jerk', 'initial_layer_jerk', 'initial_layer_travel_jerk', 'top_surface_jerk', 'travel_jerk', 'infill_jerk'];
    if (jd) {
      field('default_junction_deviation', true);
      field('default_jerk', false, 'Jerk settings are unavailable while the printer uses junction deviation.');
      for (const el of jerks) line(el, false, 'Jerk settings are unavailable while the printer uses junction deviation.');
    } else {
      field('default_junction_deviation', false, 'Set the printer junction deviation limit above zero with the Marlin firmware G-code flavor to edit this setting.');
      field('default_jerk', true);
      const dj = n('default_jerk') > 0;
      for (const el of jerks) { line(el, true); field(el, dj, 'Set default jerk above zero to edit jerk for individual extrusion roles.'); }
    }
    const skirt = n('skirt_loops') > 0 && !belt;
    const skirtWhy = 'Use a non-belt printer with skirt loops above zero to use this setting.';
    field('skirt_height', skirt && s('draft_shield') !== 'enabled', 'Use a non-belt printer with skirt loops above zero and disable the full-height draft shield to edit skirt height.');
    line('single_loop_draft_shield', skirt, skirtWhy);
    for (const el of ['skirt_type', 'min_skirt_length', 'skirt_distance', 'skirt_start_angle', 'skirt_speed', 'draft_shield']) field(el, skirt, skirtWhy);
    if (belt) { field('skirt_loops', false, 'Skirts are unavailable for belt printers.'); field('skirt_height', false, 'Skirts are unavailable for belt printers.'); }
    const bt = s('brim_type');
    const brim = bt !== 'no_brim';
    const brimWhy = 'Select a brim type other than No brim to use this setting.';
    field('brim_object_gap', brim, brimWhy);
    const flatWhy = 'Enable a brim on a printer without a tilted belt to use this setting.';
    field('brim_use_efc_outline', brim && !beltTilted, flatWhy); field('combine_brims', brim && !beltTilted, flatWhy);
    const bw = brim && bt !== 'auto_brim' && bt !== 'painted';
    field('brim_width', bw || (brim && beltTilted), 'Select a brim type with an editable width, or enable a brim on a tilted belt printer.');
    field('brim_flow_ratio', brim, brimWhy);
    for (const el of ['leading_brim_length', 'extra_brim_width']) { line(el, beltTilted, 'This setting requires a belt printer with a tilted slicing plane.'); field(el, beltTilted && brim, 'Enable a brim on a belt printer with a tilted slicing plane to use this setting.'); }
    const wfWhy = 'Enable walls or a brim to select the wall filament.';
    field('outer_wall_filament_id', walls || brim, wfWhy); field('inner_wall_filament_id', walls || brim, wfWhy);
    const autoEar = bt === 'brim_ears' && !beltTilted, paintEar = bt === 'painted' && !beltTilted;
    label.set('brim_width', autoEar ? 'Brim ear radius' : 'Brim width');
    const bwv = n('brim_width');
    field('brim_ears_max_angle', bwv > 0, 'Set brim width above zero to edit brim ear detection.');
    field('brim_ears_detection_length', bwv > 0, 'Set brim width above zero to edit brim ear detection.');
    field('brim_ears_outer_only', paintEar || bwv > 0, 'Use painted brim ears or set brim width above zero to edit this setting.');
    const aeWhy = 'Select automatic brim ears on a printer without a tilted belt to use this setting.';
    line('brim_ears_max_angle', autoEar, aeWhy); line('brim_ears_detection_length', autoEar, aeWhy);
    line('brim_ears_outer_only', autoEar || paintEar, 'Select automatic or painted brim ears on a printer without a tilted belt to use this setting.');
    line('elefant_foot_compensation_layers', n('elefant_foot_compensation') > 0 || n('elefant_foot_layers_density') < 100, 'Enable elephant foot compensation or set elephant foot layer density below 100% to use this setting.');
    const raft = n('raft_layers') > 0 && !belt;
    if (belt) field('raft_layers', false, 'Rafts are unavailable for belt printers.');
    const sup = b('enable_support') || raft;
    const esWhy = 'Enable support to edit this setting.';
    const supWhy = belt ? esWhy : 'Enable support or add raft layers to edit this setting.';
    const st = s('support_type');
    const isAuto = st === 'normal(auto)' || st === 'tree(auto)', isTree = st === 'tree(auto)' || st === 'tree(manual)';
    const iface = n('support_interface_top_layers') > 0 || n('support_interface_bottom_layers') > 0;
    const soluble = sup && n('support_top_z_distance') === 0;
    const style = s('support_style');
    for (const el of ['support_style', 'support_base_pattern', 'support_base_pattern_spacing', 'support_expansion', 'support_angle', 'support_interface_pattern', 'support_interface_top_layers', 'support_interface_bottom_layers', 'bridge_no_support', 'max_bridge_length', 'support_top_z_distance', 'support_bottom_z_distance', 'support_type', 'support_on_build_plate_only', 'support_critical_regions_only', 'support_interface_not_for_body', 'support_object_xy_distance', 'support_object_first_layer_gap', 'independent_support_layer_height']) field(el, sup, supWhy);
    field('support_threshold_angle', sup && isAuto, !sup ? supWhy : 'Select an automatic support type to edit the threshold angle.');
    field('support_threshold_overlap', n('support_threshold_angle') === 0 && sup && isAuto, !sup ? supWhy : 'Select an automatic support type and set the threshold angle to zero to edit threshold overlap.');
    const tree = b('enable_support') && isTree;
    const organic = tree && (style === 'organic' || style === 'default');
    const normalTree = tree && !organic;
    line('support_threshold_overlap', !tree, 'Threshold overlap is unavailable for tree supports.');
    for (const el of ['tree_support_branch_angle', 'tree_support_branch_distance', 'tree_support_branch_diameter', 'tree_support_auto_brim', 'tree_support_brim_width']) line(el, normalTree, 'Enable tree supports and select a style other than Organic or Default to show this setting.');
    for (const el of ['tree_support_branch_angle_organic', 'tree_support_branch_distance_organic', 'tree_support_branch_diameter_organic', 'tree_support_angle_slow', 'tree_support_tip_diameter', 'tree_support_top_rate', 'tree_support_branch_diameter_angle']) line(el, organic, 'Enable tree supports with the Organic or Default style to show this setting.');
    line('independent_support_layer_height', sup && !organic, !sup ? supWhy : 'Independent support layer height is unavailable for organic tree supports.');
    field('tree_support_brim_width', tree && !b('tree_support_auto_brim'), 'Enable tree supports and turn off automatic brim width to edit the tree support brim width.');
    line('max_bridge_length', tree, 'Enable tree supports to show the maximum bridge length.');
    line('bridge_no_support', !tree, 'Tree supports use maximum bridge length instead of the bridge support setting.');
    line('support_critical_regions_only', isAuto && tree, 'Enable automatic tree supports to show this setting.');
    for (const el of ['support_interface_filament', 'support_interface_loop_pattern', 'support_bottom_interface_spacing']) field(el, sup && iface, !sup ? supWhy : 'Set top or bottom support interface layers above zero to edit this setting.');
    const canIron = raft || (sup && n('support_interface_top_layers') > 0);
    field('support_ironing', canIron, 'Enable a raft, or enable supports with top interface layers, to use support ironing.');
    const supIron = canIron && b('support_ironing');
    for (const el of ['support_ironing_pattern', 'support_ironing_flow', 'support_ironing_spacing']) line(el, supIron, 'Enable support ironing with a raft or top support interface layers to show this setting.');
    field('support_interface_spacing', sup && iface && !supIron, !sup ? supWhy : !iface ? 'Set top or bottom support interface layers above zero to edit interface spacing.' : 'Support ironing requires a solid interface, so interface spacing cannot be edited.');
    for (const el of ['small_support_perimeter_speed', 'small_support_perimeter_threshold']) field(el, b('enable_support'), esWhy);
    field('inner_wall_line_width', walls || skirt || brim, 'Enable walls, a skirt or a brim to edit inner wall line width.');
    field('support_filament', sup || skirt, 'Enable support, a raft, or a skirt to select the support filament.');
    line('raft_contact_distance', raft && !soluble, !raft ? 'Add raft layers to show raft contact distance.' : 'Raft contact distance is unavailable when the top support Z distance is zero.');
    line('raft_expansion', raft, 'Add raft layers to show raft expansion.');
    field('raft_expansion', !(isTree && ['tree_slim', 'tree_strong', 'tree_hybrid'].includes(style)), 'Slim, Strong and Hybrid tree supports use first layer expansion instead of raft expansion.');
    field('raft_first_layer_density', sup, supWhy);
    field('raft_first_layer_expansion', sup && ((!normalTree || style === 'tree_hybrid') || raft), !sup ? supWhy : 'Add a raft or choose a tree support style other than Slim or Strong to edit first layer expansion.');
    const iron = s('ironing_type') !== 'no ironing';
    for (const el of ['ironing_pattern', 'ironing_flow', 'ironing_spacing', 'ironing_angle', 'ironing_inset', 'ironing_angle_fixed']) line(el, iron, 'Enable ironing to use this setting.');
    const rectIron = s('ironing_pattern') === 'rectilinear';
    for (const el of ['ironing_angle', 'ironing_angle_fixed']) field(el, iron && rectIron, 'Enable ironing with the Rectilinear pattern to edit ironing angles.');
    line('ironing_speed', iron || supIron, 'Enable ironing or support ironing to edit ironing speed.');
    const zaa = b('zaa_enabled');
    for (const el of ['zaa_minimize_perimeter_height', 'zaa_min_z', 'zaa_dont_alternate_fill_direction', 'ironing_expansion']) line(el, zaa, 'Enable Z contouring to use this setting.');
    field('print_order', s('print_sequence') !== 'by object', 'Print order cannot be edited when the print sequence is By object.');
    field('single_extruder_multi_material', !isBBL, 'This setting is unavailable for Bambu Lab printers.');
    const semm = pb('single_extruder_multi_material');
    const wt2 = !isBBL && ps('wipe_tower_type') === 'type2';
    field('ooze_prevention', !semm, 'This setting is unavailable in single extruder multimaterial mode.');
    const ooze = b('ooze_prevention');
    line('standby_temperature_delta', ooze, 'Enable ooze prevention to use this setting.');
    line('preheat_time', ooze, 'Enable ooze prevention to use this setting.');
    line('preheat_steps', ooze && n('preheat_steps') > 0, 'Enable ooze prevention and use a positive number of preheat steps to show this setting.');
    const tower = b('enable_prime_tower');
    line('belt_purge_tower_width', belt && pb('enable_belt_purge_tower'), 'Enable the belt purge tower in the belt printer settings to use this setting.');
    const ptWhy = 'Enable the prime tower on a non-belt printer to use this setting.';
    for (const el of ['prime_tower_width', 'prime_tower_brim_width', 'prime_tower_skip_points', 'wipe_tower_wall_type', 'prime_tower_infill_gap', 'prime_tower_enable_framework', 'enable_tower_interface_features']) line(el, tower && !belt, ptWhy);
    line('enable_tower_interface_cooldown_during_tower', tower && !belt && b('enable_tower_interface_features'), 'Enable the prime tower and tower interface features on a non-belt printer to use this setting.');
    const purgeInTower = pb('purge_in_prime_tower');
    for (const el of ['wipe_tower_rotation_angle', 'wipe_tower_cone_angle', 'wipe_tower_extra_spacing', 'wipe_tower_max_purge_speed', 'wipe_tower_bridging', 'wipe_tower_extra_flow']) line(el, tower && wt2 && !belt, 'Enable the prime tower and select wipe tower Type 2 on a non-Bambu, non-belt printer.');
    line('wipe_tower_no_sparse_layers', tower && !belt, ptWhy);
    line('wipe_tower_sparse_layers_combination', tower && !belt && !b('wipe_tower_no_sparse_layers'), 'Enable the prime tower on a non-belt printer and turn off skipping sparse tower layers to use layer combination.');
    const wall = s('wipe_tower_wall_type');
    const rib = wall === 'rib' && tower && !belt;
    const ribWhy = 'Enable the prime tower with Rib walls on a non-belt printer to use this setting.';
    line('wipe_tower_cone_angle', tower && wt2 && !belt && wall === 'cone', 'Enable a Type 2 prime tower with Cone walls on a non-Bambu, non-belt printer.');
    line('wipe_tower_extra_rib_length', rib, ribWhy); line('wipe_tower_rib_width', rib, ribWhy); line('wipe_tower_fillet_wall', rib, ribWhy);
    field('prime_tower_width', tower && !rib && !belt, 'Enable the prime tower on a non-belt printer and choose a wall type other than Rib to edit tower width.');
    line('single_extruder_multi_material_priming', !semm && tower && wt2 && !belt, 'Enable a Type 2 prime tower on a non-Bambu, non-belt printer and disable single extruder multimaterial mode.');
    const cyc = s('toolchange_ordering') === 'cyclic';
    line('toolchange_cyclic_order', cyc, 'Select Cyclic tool change ordering to use this setting.');
    line('toolchange_cyclic_first_layer', cyc, 'Select Cyclic tool change ordering to use this setting.');
    line('prime_volume', tower && (!purgeInTower || !semm), 'Enable the prime tower and either disable purging in the prime tower or disable single extruder multimaterial mode.');
    field('prime_volume', wt2, 'The Type 1 prime tower takes the prime volume from each filament, on its Multimaterial page.');
    for (const el of ['flush_into_infill', 'flush_into_support', 'flush_into_objects']) field(el, tower, 'Enable the prime tower to use this setting.');
    line('max_travel_detour_distance', b('reduce_crossing_wall'), 'Enable avoiding crossing walls to edit the maximum travel detour distance.');
    const otherFlow = b('set_other_flow_ratios');
    for (const el of ['first_layer_flow_ratio', 'outer_wall_flow_ratio', 'inner_wall_flow_ratio', 'overhang_flow_ratio', 'sparse_infill_flow_ratio', 'internal_solid_infill_flow_ratio', 'gap_fill_flow_ratio', 'support_flow_ratio', 'support_interface_flow_ratio']) line(el, otherFlow, 'Enable setting other flow ratios to use this setting.');
    const ohs = b('enable_overhang_speed');
    for (const el of ['overhang_1_4_speed', 'overhang_2_4_speed', 'overhang_3_4_speed', 'overhang_4_4_speed', 'slowdown_for_curled_perimeters']) line(el, ohs, 'Enable slowing down for overhangs to use this setting.');
    line('flush_into_objects', false, 'This setting is available in object settings rather than global print settings.');
    line('support_interface_not_for_body', n('support_interface_filament') > 0 && n('support_filament') === 0, 'Select a specific support interface filament and use the default support filament to show this setting.');
    const fuzzy = s('fuzzy_skin') !== 'disabled_fuzzy'; // Orca compares with Disabled_fuzzy only
    for (const el of ['fuzzy_skin_mode', 'fuzzy_skin_noise_type', 'fuzzy_skin_point_distance', 'fuzzy_skin_thickness', 'fuzzy_skin_first_layer']) line(el, fuzzy, 'Enable fuzzy skin to use this setting.');
    const noise = s('fuzzy_skin_noise_type');
    const ripple = noise === 'ripple';
    line('fuzzy_skin_scale', noise !== 'classic' && fuzzy && !ripple, 'Enable fuzzy skin and select a noise type other than Classic or Ripple to edit noise scale.');
    line('fuzzy_skin_octaves', noise !== 'classic' && noise !== 'voronoi' && fuzzy && !ripple, 'Enable fuzzy skin and select a noise type other than Classic, Voronoi or Ripple to edit noise octaves.');
    line('fuzzy_skin_persistence', (noise === 'perlin' || noise === 'billow') && fuzzy && !ripple, 'Enable fuzzy skin with Perlin or Billow noise to edit persistence.');
    for (const el of ['fuzzy_skin_ripples_per_layer', 'fuzzy_skin_ripple_offset', 'fuzzy_skin_layers_between_ripple_offset']) line(el, ripple && fuzzy, 'Enable fuzzy skin with Ripple noise to use this setting.');
    const arachne = s('wall_generator') === 'arachne';
    for (const el of ['wall_transition_length', 'wall_transition_filter_deviation', 'wall_transition_angle', 'min_feature_size', 'min_length_factor', 'min_bead_width', 'wall_distribution_count', 'initial_layer_min_bead_width', 'wall_maximum_resolution', 'wall_maximum_deviation']) line(el, arachne, 'Select the Arachne wall generator to use this setting.');
    field('detect_thin_wall', !arachne && walls, arachne ? 'Thin wall detection is unavailable with the Arachne wall generator.' : wallWhy);
    field('wipe_speed', !b('role_based_wipe_speed'), 'Disable role-based wipe speed to edit wipe speed manually.');
    line('wipe_inward_distance', b('wipe_inward'), 'Enable inward wiping to edit inward wipe distance.');
    for (const el of ['accel_to_decel_enable', 'accel_to_decel_factor']) line(el, klipper, 'This setting requires the Klipper G-code flavor.');
    if (klipper) field('accel_to_decel_factor', b('accel_to_decel_enable'), 'Enable acceleration to deceleration to edit its factor.');
    line('exclude_object_tolerance', klipper && b('exclude_object'), 'Enable excluding objects with the Klipper G-code flavor to edit the outline tolerance.');
    const mop = b('make_overhang_printable');
    line('make_overhang_printable_angle', mop, 'Enable making overhangs printable to use this setting.');
    line('make_overhang_printable_hole_size', mop, 'Enable making overhangs printable to use this setting.');
    line('only_one_wall_first_layer', bottom, bottomWhy);
    line('only_one_wall_top', topLayers, topLayersWhy);
    line('min_width_top_surface', (topLayers && b('only_one_wall_top')) || (n('min_length_factor') > 0.5 && arachne), 'Enable only one wall on top surfaces with top shell layers, or use Arachne with a minimum wall length factor above 0.5.');
    for (const el of ['hole_to_polyhole_threshold', 'hole_to_polyhole_twisted', 'hole_to_polyhole_max_edges']) line(el, b('hole_to_polyhole'), 'Enable converting holes to polyholes to use this setting.');
    const dow = b('detect_overhang_wall'), orv = b('overhang_reverse'), allowRev = !vase;
    line('unsupported_wall_last', dow, 'Enable overhang wall detection to use this setting.');
    line('overhang_reverse', allowRev, 'Reverse overhang direction is unavailable in spiral vase mode.');
    line('overhang_reverse_internal_only', allowRev && orv, 'Disable spiral vase mode and enable reverse overhang direction to use this setting.');
    line('overhang_reverse_threshold', dow && allowRev && orv && !b('overhang_reverse_internal_only'), 'Enable overhang wall detection and reverse overhang direction, disable spiral vase mode, and turn off reversing internal perimeters only.');
    line('timelapse_type', isBBL, 'This setting requires a Bambu Lab printer.');
    line('small_area_infill_flow_compensation_model', b('small_area_infill_flow_compensation'), 'Enable small area infill flow compensation to edit its model.');
    field('seam_slope_type', !vase && !belt, 'Scarf seams are unavailable in spiral vase mode and for belt printers.');
    const scarf = !vase && !belt && s('seam_slope_type') !== 'none';
    const scarfWhy = 'Enable scarf seams on a non-belt printer with spiral vase mode disabled to use this setting.';
    for (const el of ['seam_slope_conditional', 'seam_slope_start_height', 'seam_slope_entire_loop', 'seam_slope_min_length', 'seam_slope_steps', 'seam_slope_inner_walls', 'scarf_joint_speed', 'scarf_joint_flow_ratio']) line(el, scarf, scarfWhy);
    field('seam_slope_min_length', !b('seam_slope_entire_loop'), 'Disable scarfing the entire loop to edit the minimum scarf length.');
    const cond = scarf && b('seam_slope_conditional');
    const condWhy = 'Enable conditional scarf seams on a non-belt printer with spiral vase mode disabled to use this setting.';
    line('scarf_angle_threshold', cond, condWhy); line('scarf_overhang_threshold', cond, condWhy);
    const beam = b('interlocking_beam');
    line('mmu_segmented_region_interlocking_depth', !beam, 'Disable beam interlocking to edit segmented region interlocking depth.');
    for (const el of ['interlocking_beam_width', 'interlocking_orientation', 'interlocking_beam_layer_count', 'interlocking_depth', 'interlocking_boundary_avoidance']) line(el, beam, 'Enable beam interlocking to use this setting.');
    for (const el of ['lateral_lattice_angle_1', 'lateral_lattice_angle_2']) line(el, pat === 'lateral-lattice', 'Select the Lateral Lattice sparse infill pattern to use this setting.');
    for (const el of ['lightning_overhang_angle', 'lightning_prune_angle', 'lightning_straightening_angle']) line(el, pat === 'lightning' && infill, 'Select the Lightning sparse infill pattern to use this setting.');
    const octree = pat === 'adaptivecubic' || pat === 'supportcubic';
    field('sparse_infill_rotate_template', !octree, 'Infill rotation templates are unavailable for Adaptive Cubic and Support Cubic infill.');
    field('infill_direction', s('sparse_infill_rotate_template') === '' && !octree && (infill || solid), 'Clear the sparse infill rotation template and choose a pattern other than Adaptive Cubic or Support Cubic to edit infill direction.');
    field('solid_infill_direction', s('solid_infill_rotate_template') === '' && (infill || solid), 'Clear the solid infill rotation template to edit solid infill direction.');
    line('infill_overhang_angle', pat === 'lateral-honeycomb', 'Select the Lateral Honeycomb sparse infill pattern to use this setting.');
    line('enable_wrapping_detection', false, 'The selected printer does not support wrapping detection.');
  }
}
