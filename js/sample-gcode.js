// Makes a simple test print: a 20 mm hollow cube with 2 walls and zig-zag infill.
// The G-code is made here so the project does not copy any slicer output.

export function makeTestCube({ size = 20, height = 20, layer = 0.2, nozzle = 0.4, filament = 1.75, cx = 175, cy = 175 } = {}) {
  const width = nozzle * 1.125;
  const filArea = Math.PI * (filament / 2) ** 2;
  const ePerMm = (width * layer) / filArea;
  const out = [];
  let e = 0;
  const p = (s) => out.push(s);
  const f = (n) => (Math.round(n * 1000) / 1000).toString();
  let x = 0, y = 0;
  const travel = (nx, ny, speed = 300) => { p(`G1 X${f(nx)} Y${f(ny)} F${speed * 60}`); x = nx; y = ny; };
  const extrude = (nx, ny, speed) => {
    const d = Math.hypot(nx - x, ny - y);
    e += d * ePerMm;
    p(`G1 X${f(nx)} Y${f(ny)} E${f(e)} F${speed * 60}`);
    x = nx; y = ny;
  };
  const retract = () => { e -= 0.5; p(`G1 E${f(e)} F2100`); };
  const unretract = () => { e += 0.5; p(`G1 E${f(e)} F2100`); };

  p('; Voron 2.4 350 simulator test cube');
  p(`; size ${size} mm, height ${height} mm, layer ${layer} mm, ABS`);
  p('M140 S100 ; bed temp');
  p('M104 S240 ; hotend temp');
  p('PRINT_START');
  p('M190 S100');
  p('M109 S240');
  p('G90');
  p('M83 ; relative E for the purge line');
  p('G1 X100 Y20 Z0.3 F18000');
  p('G1 X200 Y20 E15 F1500 ; purge line');
  p('G1 Z1 F3000');
  p('M82 ; absolute E');
  p('G92 E0');
  const layers = Math.round(height / layer);
  for (let L = 0; L < layers; L++) {
    const z = layer * (L + 1);
    p(`;LAYER:${L}`);
    if (L === 2) p('M106 S255 ; fan on');
    retract();
    p(`G1 Z${f(z + 0.4)} F900`);
    const speed = L === 0 ? 30 : 120;
    for (let w = 0; w < 2; w++) {
      const h = size / 2 - width / 2 - w * width;
      travel(cx - h, cy - h);
      p(`G1 Z${f(z)} F900`);
      if (w === 0) unretract();
      extrude(cx + h, cy - h, speed);
      extrude(cx + h, cy + h, speed);
      extrude(cx - h, cy + h, speed);
      extrude(cx - h, cy - h, speed);
    }
    // infill: zig-zag lines, 20% density, direction changes each layer
    const inner = size / 2 - 2 * width;
    const step = width * 5;
    const lines = [];
    for (let t = -inner + step / 2; t < inner; t += step) lines.push(t);
    lines.forEach((t, i) => {
      const a = i % 2 === 0 ? -inner : inner;
      const b = -a;
      if (L % 2 === 0) { travel(cx + a, cy + t); extrude(cx + b, cy + t, speed * 1.5); }
      else { travel(cx + t, cy + a); extrude(cx + t, cy + b, speed * 1.5); }
    });
  }
  retract();
  p('PRINT_END');
  return out.join('\n') + '\n';
}

// Short G-code files that each show one common error.
export const LESSONS = [
  { name: 'Move before homing', text: 'G90\nG1 X100 Y100 F6000\n', learn: 'Klipper does not know where the toolhead is until G28 homes it.' },
  { name: 'Move out of range', text: 'G28\nG1 X360 Y100 F6000\n', learn: 'X is 0-350 on a 350 printer (position_min / position_max).' },
  { name: 'Cold extrusion', text: 'G28\nG1 Z10\nG1 E5 F300\n', learn: "Klipper blocks extrusion below min_extrude_temp (170 °C) to protect the extruder." },
  { name: 'Too much plastic', text: 'G28\nM109 S240\nG1 Z0.3 F600\nG1 X110 E50 F1200\n', learn: 'A short move with a lot of filament means the slicer settings are wrong. Klipper checks max_extrude_cross_section.' },
  { name: 'Hot end too hot', text: 'M104 S300\n', learn: 'The target is above max_temp in [extruder]. This protects the hotend.' },
  { name: 'Weak bed heater', text: 'SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=115\nM190 S115\n', learn: 'Change max_power in [heater_bed] to 0.3 first, then run this. A low max_power cannot reach a high target.' },
];
