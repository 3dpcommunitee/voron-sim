// Simple tests. Run with: node tests/run.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_CONFIG } from '../js/default-config.js';
import { setV24Size, v24Values, PRINTERS } from '../js/sizes.js';
import { checkConfig, printerSettings } from '../js/config.js';
import { VirtualPrinter } from '../js/printer.js';
import { makeTestCube, LESSONS } from '../js/sample-gcode.js';
import { compileTemplate, renderTemplate } from '../js/template.js';
import { slice, _internal as SL } from '../js/slicer/slicer.js';
import { featureOfName, lineFeatures } from '../js/features.js';
import { OrcaConfig, toEngine, configBlock, TABS, OPTS } from '../js/orca/orca-ui.js';
import { parseSTL, parseOBJ, writeSTL, rotationMatrix, transformTris, centerTris } from '../js/mesh-io.js';

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n     ', e.message); }
}
const errorsOf = (cfg) => checkConfig(cfg).problems.filter((p) => p.severity === 'error').map((p) => p.message);
const newPrinter = (cfg = DEFAULT_CONFIG) => new VirtualPrinter(printerSettings(checkConfig(cfg).sections), { log: () => {} });

test('stock config has no errors and no warnings', () => {
  const p = checkConfig(DEFAULT_CONFIG).problems.filter((x) => x.severity !== 'info');
  assert.deepEqual(p, []);
});
test('printer sizes 250 / 300 / 350: stock values, no errors or warnings, size back again', () => {
  for (const n of [250, 300, 350]) {
    const r = setV24Size(DEFAULT_CONFIG, n);
    assert.equal(r.changes.length, 9);
    const c = checkConfig(r.text);
    assert.deepEqual(c.problems.filter((x) => x.severity !== 'info').map((x) => x.message), []);
    assert.ok(!c.problems.some((x) => /gantry_corners|position_max/.test(x.message)), 'no size notes');
    const s = printerSettings(c.sections);
    assert.deepEqual(s.max, [n, n, PRINTERS.v24.z[n]]);
    assert.deepEqual(s.safeZHome, v24Values(n).zPin);
    const pr = new VirtualPrinter(s, { log: () => {} });
    pr.runLine('G28');
    assert.deepEqual(pr.pos.slice(0, 3), [n - 117, n, 10]);
    pr.runLine(`G1 X${n} Y${n} F6000`);
    assert.throws(() => pr.runLine(`G1 X${n + 1} F6000`), /Move out of range/);
    pr.runLine('QUAD_GANTRY_LEVEL');
    assert.ok(r.text.startsWith('# Voron 2.4 ' + n));
  }
  assert.equal(setV24Size(setV24Size(DEFAULT_CONFIG, 250).text, 350).text, DEFAULT_CONFIG);
  assert.ok(setV24Size(DEFAULT_CONFIG, 250).text.includes('gantry_corners:\n   -60,-10\n   310,320\npoints:\n   50,25\n   50,175\n   200,175\n   200,25'));
});
test('kit size configs are the kit printer.cfg at each size (tools: node tests/run.mjs --write-kit-sizes)', () => {
  const kit = fs.readFileSync(new URL('../kit/config/printer.cfg', import.meta.url), 'utf8');
  for (const n of [250, 300, 350]) {
    const f = new URL(`../kit/config/sizes/printer-${n}.cfg`, import.meta.url);
    if (process.argv.includes('--write-kit-sizes')) fs.writeFileSync(f, setV24Size(kit, n).text);
    assert.equal(fs.readFileSync(f, 'utf8'), setV24Size(kit, n).text, `kit/config/sizes/printer-${n}.cfg is old`);
  }
});
test('position_endstop out of range', () => {
  const e = errorsOf(DEFAULT_CONFIG.replace('position_endstop: 350\nposition_max: 350', 'position_endstop: 360\nposition_max: 350'));
  assert.ok(e.some((m) => m.includes("position_endstop in section 'stepper_x' must be between")));
});
test('unknown option', () => {
  assert.ok(errorsOf(DEFAULT_CONFIG.replace('[fan]', '[fan]\nspeed: 1')).includes("Option 'speed' is not valid in section 'fan'"));
});
test('missing required option', () => {
  assert.ok(errorsOf(DEFAULT_CONFIG.replace('rotation_distance: 40\nmicrosteps: 32\nfull_steps_per_rotation: 200\nendstop_pin: PG6', 'microsteps: 32\nfull_steps_per_rotation: 200\nendstop_pin: PG6'))
    .includes("Option 'rotation_distance' in section 'stepper_x' must be specified"));
});
test('pin used two times', () => {
  assert.ok(errorsOf(DEFAULT_CONFIG.replace('pin: PA8', 'pin: PF13')).some((m) => m.startsWith('pin PF13 used multiple times')));
});
test('bad pin name', () => {
  assert.ok(errorsOf(DEFAULT_CONFIG.replace('pin: PA8', 'pin: PZ8')).some((m) => m.includes("Unknown pin name 'PZ8'")));
});
test('tmc2209 run_current maximum', () => {
  assert.ok(errorsOf(DEFAULT_CONFIG.replace('run_current: 0.5', 'run_current: 2.5')).some((m) => m.includes('must have maximum of 2')));
});
test('bad section name', () => {
  assert.ok(errorsOf(DEFAULT_CONFIG + '\n[stepper_q]\nstep_pin: PA9\n').includes("Section 'stepper_q' is not a valid config section"));
});
test('SAVE_CONFIG block is read', () => {
  const cfg = DEFAULT_CONFIG + '\n#*# <---------------------- SAVE_CONFIG ---------------------->\n#*# DO NOT EDIT THIS BLOCK OR BELOW. The contents are auto-generated.\n#*#\n#*# [stepper_z]\n#*# position_endstop = 0.8\n';
  const r = checkConfig(cfg);
  assert.equal(r.sections.get('stepper_z').options.get('position_endstop').value, '0.8');
  assert.deepEqual(r.problems.filter((p) => p.severity === 'error'), []);
});
test('template math', () => {
  const t = compileTemplate('{% set th = printer.toolhead %}G0 X{th.axis_maximum.x//2} Z{[5, 3]|min} {"a" if 2 > 1 else "b"}');
  assert.equal(renderTemplate(t, { printer: { toolhead: { axis_maximum: { x: 350 } } } }), 'G0 X175 Z3 a');
});
test('template params and default', () => {
  const t = compileTemplate('M104 S{params.TEMP|default(240)|int}');
  assert.equal(renderTemplate(t, { params: {} }), 'M104 S240');
  assert.equal(renderTemplate(t, { params: { TEMP: '250.5' } }), 'M104 S250');
});
test('move before home gives Klipper error', () => {
  const p = newPrinter();
  assert.throws(() => p.runLine('G1 X10'), /Must home axis first: 10.000 0.000 0.000 \[0.000\]/);
});
test('G28 uses safe_z_home and z_hop', () => {
  const p = newPrinter();
  p.runLine('G28');
  assert.deepEqual(p.pos.slice(0, 3), [233, 350, 10]);
});
test('test cube runs with no errors', () => {
  const p = newPrinter();
  const lines = makeTestCube().split('\n');
  lines.forEach((l, i) => p.runLine(l, i + 1));
  assert.ok(p.qglApplied);
  assert.ok(p.filamentUsed > 500);
  assert.ok(p.printTime > 60);
});
test('every lesson except the weak bed gives an error', () => {
  for (const l of LESSONS.filter((x) => x.name !== 'Weak bed heater')) {
    const p = newPrinter();
    assert.throws(() => l.text.trim().split('\n').forEach((x) => p.runLine(x)), undefined, l.name);
  }
});
test('weak bed heater fails with low max_power', () => {
  const p = newPrinter(DEFAULT_CONFIG.replace('max_power: 0.6', 'max_power: 0.3'));
  assert.throws(() => p.runLine('M190 S115'), /not heating at expected rate/);
});
test('relative E (M83) and G92', () => {
  const p = newPrinter();
  p.runLine('M109 S240'); p.runLine('M83'); p.runLine('G1 E5 F300'); p.runLine('G1 E5 F300');
  assert.equal(p.gcodePos()[3], 10);
  p.runLine('G92 E0');
  assert.equal(p.gcodePos()[3], 0);
});

test('STL binary round trip and ASCII STL', () => {
  const tri = new Float32Array([0, 0, 0, 10, 0, 0, 0, 20, 0, 0, 0, 5, 10, 0, 5, 0, 20, 5]);
  assert.deepEqual([...parseSTL(writeSTL(tri))], [...tri]);
  const ascii = 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n';
  assert.deepEqual([...parseSTL(new TextEncoder().encode(ascii).buffer)], [0, 0, 0, 1, 0, 0, 0, 1, 0]);
});
test('OBJ quad becomes two triangles', () => {
  const t = parseOBJ('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\n');
  assert.equal(t.length, 18);
});
test('rotate 90 deg about X turns a tall box on its side', () => {
  const t = centerTris(new Float32Array([0, 0, 0, 10, 0, 0, 0, 20, 40, 0, 0, 0, 10, 20, 0, 0, 20, 40]));
  const r = transformTris(t, [2, 2, 2], rotationMatrix(90, 0, 0));
  const size = [0, 1, 2].map((k) => Math.round(r.max[k] - r.min[k]));
  assert.deepEqual(size, [20, 80, 40]);
});

// a closed box as triangles (x0..x1, y0..y1, 0..h)
function boxTris(x0, y0, x1, y1, h) {
  const v = [[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [x0, y0, h], [x1, y0, h], [x1, y1, h], [x0, y1, h]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return new Float32Array(f.flatMap((t) => t.flatMap((i) => v[i])));
}
test('slicer: 20 mm cube gives 100 layers and a square outline', () => {
  const out = SL.sliceMesh(boxTris(165, 165, 185, 185, 20), [0.125, 10]);
  assert.equal(out[0].length, 1);
  assert.ok(Math.abs(SL.area(out[1]) - 400) < 0.01);
  const r = slice(boxTris(165, 165, 185, 185, 20), {});
  assert.equal(r.stats.layers, 100);
  assert.ok(r.gcode.includes(';TYPE:Outer wall') && r.gcode.includes(';TYPE:Sparse infill') && r.gcode.includes(';TYPE:Top surface'));
});
test('slicer: G-code from the slicer runs in the virtual printer without errors', () => {
  const r = slice(boxTris(160, 160, 190, 180, 6), { infillDensity: 20 });
  const p = newPrinter();
  for (const line of r.gcode.split('\n')) p.runLine(line);
  assert.ok(p.time > 60);
});
test('slicer: object outside the bed is refused', () => {
  assert.throws(() => slice(boxTris(340, 10, 360, 30, 5), {}), /outside the build volume/);
});

test('OrcaSlicer settings: pages, Voron presets, and a slice with them runs in the virtual printer', () => {
  assert.deepEqual(TABS.process.map(p => p.title), ['Quality', 'Strength', 'Speed', 'Support', 'Multimaterial', 'Others']);
  assert.ok(Object.keys(OPTS).length > 500);
  const conf = new OrcaConfig([350, 350, 310]);
  assert.equal(conf.sel.printer, 'Voron 2.4 350 0.4 nozzle');
  assert.equal(conf.sel.process, '0.20mm Standard @Voron');
  conf.set('process', 'sparse_infill_density', '25%');
  assert.ok(conf.modified('process', 'sparse_infill_density'));
  const full = conf.full();
  const s = toEngine(full);
  assert.equal(s.layerHeight, 0.2);
  assert.equal(s.infillDensity, 25);
  assert.deepEqual(s.bedSize.slice(0, 2), [350, 350]);
  assert.ok(/PRINT_START EXTRUDER=\d+ BED=\d+/.test(s.startGcode), s.startGcode);
  const r = slice(boxTris(160, 160, 190, 180, 4), s);
  const g = r.gcode + configBlock(full);
  assert.ok(g.includes('; sparse_infill_density = 25%') && g.includes('; printer_settings_id = Voron 2.4 350 0.4 nozzle'));
  const p = newPrinter();
  for (const line of g.split('\n')) p.runLine(line);
  assert.ok(p.time > 30);
  conf.select('printer', 'Voron Trident 250 0.4 nozzle');
  assert.deepEqual(conf.bedSize().slice(0, 2), [250, 250]);
});

test('slicer: supports under an overhang, brim, gyroid and ironing', () => {
  const col = boxTris(170, 170, 180, 180, 10), slab = boxTris(160, 170, 190, 180, 13);
  // slab only from z 10 to 13
  for (let i = 2; i < slab.length; i += 3) slab[i] = slab[i] === 0 ? 10 : slab[i];
  const t = new Float32Array(col.length + slab.length); t.set(col); t.set(slab, col.length);
  const off = slice(t, {});
  assert.ok(!off.gcode.includes(';TYPE:Support'));
  const on = slice(t, { supportEnable: 'on', brimWidth: 3, infillPattern: 'gyroid', ironing: 'on', zHop: 0.4 });
  for (const ty of ['Support', 'Support interface', 'Brim', 'Ironing']) assert.ok(on.gcode.includes(';TYPE:' + ty), ty);
  const p = newPrinter();
  for (const line of on.gcode.split('\n')) p.runLine(line);
});
test('line types from Orca, Prusa and Cura comments', () => {
  assert.equal(featureOfName('Outer wall'), 1);
  assert.equal(featureOfName('External perimeter'), 1);
  assert.equal(featureOfName('Perimeter'), 2);
  assert.equal(featureOfName('Solid infill'), 5);
  assert.equal(featureOfName('WALL-OUTER'), 1);
  assert.equal(featureOfName('Support material interface'), 12);
  const f = lineFeatures([';TYPE:Inner wall', 'G1 X1 E1', ';TYPE:Top surface', 'G1 X2 E1']);
  assert.deepEqual([f[2], f[4]], [2, 6]);
});

const { addMissingSections } = await import('../js/default-config.js');
test('old saved printer.cfg gets the sections Mainsail needs', () => {
  const old = DEFAULT_CONFIG.split(/\n(?=\[virtual_sdcard\])/)[0];
  assert.ok(!old.includes('[pause_resume]'));
  const r = addMissingSections(old);
  for (const s of ['[virtual_sdcard]', '[pause_resume]', '[display_status]', '[gcode_macro PAUSE]', '[gcode_macro RESUME]', '[gcode_macro CANCEL_PRINT]']) assert.ok(r.text.includes(s), s);
  assert.ok(!checkConfig(r.text).problems.some((p) => p.severity === 'error'));
  assert.equal(addMissingSections(DEFAULT_CONFIG).added.length, 0);
});
const { execFileSync } = await import('node:child_process');
test('web pages have the current module versions (run tools/stamp_modules.py)', () => {
  execFileSync('python3', [new URL('../tools/stamp_modules.py', import.meta.url).pathname, '--check']);
});
const { swapBoard, detectBoard } = await import('../js/boards.js');
test('board swap: Leviathan and Spider pins, driver type, and back', () => {
  assert.equal(detectBoard(DEFAULT_CONFIG).id, 'octopus');
  const lev = swapBoard(DEFAULT_CONFIG, 'leviathan').text;
  assert.equal(detectBoard(lev).id, 'leviathan');
  assert.ok(lev.includes('[tmc5160 stepper_x]\ncs_pin: PE15\nspi_bus: spi4'));
  assert.ok(!checkConfig(lev).problems.some((p) => p.severity === 'error'));
  const sp = swapBoard(DEFAULT_CONFIG, 'spider').text;
  assert.ok(!checkConfig(sp).problems.some((p) => p.severity === 'error'));
  const back = swapBoard(lev, 'octopus').text;
  assert.equal(detectBoard(back).id, 'octopus');
  assert.ok(back.includes('[tmc2209 stepper_x]\nuart_pin: PC4'));
});

const { setAddons } = await import('../js/addon-geom.js');
test('add-ons: StealthChanger tool change goes through the dock path and back', () => {
  setAddons({ sc: 5 });
  const p = newPrinter();
  assert.throws(() => p.runScript('T1'), /home all axes/);
  p.runScript('G28\nG1 X100 Y100 Z20 F6000');
  assert.equal(p.ad.tool, 0);
  p.runScript('T2');
  assert.equal(p.ad.tool, 2);
  assert.deepEqual(p.pos.slice(0, 3).map(Math.round), [100, 100, 20]);
  // states: T0 on, none (T0 in dock), T2 on
  assert.deepEqual(p.adLog.map((a) => a.ad.tool), [0, null, 2]);
  // the tool was dropped at dock 0 (X 23) and taken at dock 2 (X 175), dock Z 302.9
  const ends = []; for (let k = 0; k < p.segInfo.length; k++) ends.push(p.segments.slice(k * 6 + 3, k * 6 + 6).map((v) => Math.round(v * 10) / 10));
  assert.ok(ends.some((e) => e[0] === 23 && e[1] === 12.9 && e[2] === 302.9));
  assert.ok(ends.some((e) => e[0] === 175 && e[1] === 12.9 && e[2] === 302.9));
  assert.throws(() => p.runScript('T7'), /does not exist/);
  p.runScript('SELECT_TOOL T=0'); assert.equal(p.ad.tool, 0);
  setAddons({});
  const q = newPrinter();
  q.runScript('G28\nT0'); // T0 alone is a no-op without add-ons
  assert.throws(() => q.runScript('T1'), /Unknown command/);
});
test('add-ons: Box Turtle lane change with FilamATrix cut', () => {
  setAddons({ bt: true, fx: true });
  const p = newPrinter();
  p.runScript('G28\nG1 X100 Y100 Z20 F6000\nT1');
  assert.equal(p.ad.loaded, 1);
  assert.deepEqual(p.ad.lanes, ['ready', 'loaded', 'ready', 'ready']);
  const n0 = p.segInfo.length;
  p.runScript('CHANGE_TOOL LANE=lane3');
  assert.equal(p.ad.loaded, 2);
  // the cut pushed the arm on the depressor: nozzle at X 22 (30 - 8), Y = 340
  let cut = 0; for (let k = n0; k < p.segInfo.length; k++) if (Math.abs(p.segments[k * 6 + 3] - 22) < 0.01 && Math.abs(p.segments[k * 6 + 4] - 340) < 0.01) cut++;
  assert.equal(cut, 2);
  assert.ok(p.adLog.some((a) => a.ad.lanes && a.ad.lanes[1] === 'loading' && a.ad.loaded === 1));
  setAddons({});
});

const KC = await import('../js/addon-config.js');
test('add-ons: KNOMI option adds KNOMI.cfg to printer.cfg, the macros run, and it comes out again', () => {
  const k = KC.addKnomi(DEFAULT_CONFIG);
  assert.ok(k.changed && KC.hasKnomi(k.text));
  assert.ok(!checkConfig(k.text).problems.some((x) => x.severity === 'error'));
  const p = newPrinter(k.text);
  p.runScript('G28\nQUAD_GANTRY_LEVEL\nM190 S60\nM109 S200');
  assert.equal(p.heaters.extruder.target, 200);
  // KNOMI states were logged: homing, qgling, heating bed, heating nozzle, then back to none
  const ks = p.adLog.map((a) => a.ad.knomi).filter((x, i, a) => x !== a[i - 1]);
  assert.deepEqual(ks, ['homing', null, 'qgling', null, 'heating_bed', null, 'heating_nozzle', null]);
  const back = KC.removeKnomi(k.text);
  assert.ok(back.changed && !KC.hasKnomi(back.text));
  assert.equal(back.text, DEFAULT_CONFIG.replace(/\n*$/, '\n'));
});

// Real Klipper (Pyodide, WebAssembly) in Node. Skip with NO_KLIPPER=1.
if (!process.env.NO_KLIPPER) {
  try {
    const { loadPyodide } = await import('../vendor/pyodide/pyodide.mjs');
    const { readFileSync } = await import('node:fs');
    const root = new URL('..', import.meta.url).pathname;
    const py = await loadPyodide({ indexURL: root + 'vendor/pyodide/' });
    await py.loadPackage(['cffi', 'jinja2'], { messageCallback: () => {} });
    py.unpackArchive(new Uint8Array(readFileSync(root + 'klipper-web/klippy.zip')), 'zip', { extractDir: '/' });
    py.FS.writeFile('/mcu.dict', new Uint8Array(readFileSync(root + 'klipper-web/mcu-octopus-f446.dict')));
    py.runPython("import sys; sys.path.insert(0, '/klippy'); sys.dont_write_bytecode = True");
    const run = (cfg, gc) => { py.globals.set('CFG', cfg); py.globals.set('GC', gc); return JSON.parse(py.runPython('import json, webrun\njson.dumps(webrun.run(CFG, GC, "/mcu.dict"))')); };
    test('real Klipper: stock config starts, homes, and stops on a move out of range', () => {
      const r = run(DEFAULT_CONFIG, 'G28\nG1 X100 Y100 Z10 F6000\nM114\nG1 X400\n');
      assert.equal(r.state, 'ready', r.state_message);
      assert.ok(r.responses.includes('X:100.000 Y:100.000 Z:10.000 E:0.000'));
      assert.ok(r.responses.some((m) => m.startsWith('!! Move out of range: 400.000')));
    });
    test('real Klipper: config error has the Klipper message', () => {
      const r = run(DEFAULT_CONFIG.replace('[fan]', '[fan]\nspeed: 1'), 'M114\n');
      assert.equal(r.state, 'error');
      assert.ok(r.state_message.includes("Option 'speed' is not valid in section 'fan'"), r.state_message);
    });
    for (const id of ['leviathan', 'spider']) {
      test(`real Klipper: ${id} board swap starts and homes`, () => {
        const r = run(swapBoard(DEFAULT_CONFIG, id).text, 'G28\nM114\n');
        assert.equal(r.state, 'ready', r.state_message);
      });
    }
  } catch (e) {
    fail++; console.log('FAIL real Klipper could not start', '\n     ', e.message);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
