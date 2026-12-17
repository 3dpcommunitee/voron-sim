// Simple tests. Run with: node tests/run.mjs
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../js/default-config.js';
import { checkConfig, printerSettings } from '../js/config.js';
import { VirtualPrinter } from '../js/printer.js';
import { makeTestCube, LESSONS } from '../js/sample-gcode.js';
import { compileTemplate, renderTemplate } from '../js/template.js';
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
