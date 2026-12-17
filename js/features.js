// Line types ("features") from slicer comments like ";TYPE:Outer wall".
// Works with OrcaSlicer, PrusaSlicer, Cura and the built-in slicer.
// Colors are close to the OrcaSlicer / PrusaSlicer preview colors.

export const FEATURES = [
  { code: 0, label: 'Other', color: 0x9e9e9e },
  { code: 1, label: 'Outer wall', color: 0xff7d38, names: ['outer wall', 'external perimeter', 'wall-outer'] },
  { code: 2, label: 'Inner wall', color: 0xffe64d, names: ['inner wall', 'perimeter', 'wall-inner'] },
  { code: 3, label: 'Overhang wall', color: 0x2f5cff, names: ['overhang wall', 'overhang perimeter'] },
  { code: 4, label: 'Sparse infill', color: 0xb03029, names: ['sparse infill', 'internal infill', 'fill'] },
  { code: 5, label: 'Internal solid infill', color: 0x9654cc, names: ['internal solid infill', 'solid infill'] },
  { code: 6, label: 'Top surface', color: 0xf04040, names: ['top surface', 'top solid infill', 'skin'] },
  { code: 7, label: 'Bottom surface', color: 0x4db6ac, names: ['bottom surface'] },
  { code: 8, label: 'Bridge', color: 0x4d80ba, names: ['bridge', 'bridge infill', 'internal bridge'] },
  { code: 9, label: 'Gap fill', color: 0xffffff, names: ['gap infill', 'gap fill'] },
  { code: 10, label: 'Skirt / brim', color: 0x00876e, names: ['skirt', 'brim', 'skirt/brim'] },
  { code: 11, label: 'Support', color: 0x00c853, names: ['support', 'support material'] },
  { code: 12, label: 'Support interface', color: 0x007e33, names: ['support interface', 'support material interface', 'support-interface'] },
  { code: 13, label: 'Custom (purge, start)', color: 0x6d8ab0, names: ['custom', 'wipe tower', 'prime tower'] },
  { code: 14, label: 'Ironing', color: 0xf8bbd0, names: ['ironing'] },
];

const BY_NAME = new Map();
for (const f of FEATURES) for (const n of f.names || []) BY_NAME.set(n, f.code);

export function featureOfName(name) {
  const n = name.trim().toLowerCase();
  if (BY_NAME.has(n)) return BY_NAME.get(n);
  if (n.includes('ironing')) return 14;
  if (n.includes('support') && n.includes('interface')) return 12;
  if (n.includes('support')) return 11;
  if (n.includes('overhang')) return 3;
  if (n.includes('outer') || n.includes('external')) return 1;
  if (n.includes('perimeter') || n.includes('wall')) return 2;
  if (n.includes('bridge')) return 8;
  if (n.includes('top')) return 6;
  if (n.includes('bottom')) return 7;
  if (n.includes('solid')) return 5;
  if (n.includes('infill') || n.includes('fill')) return 4;
  if (n.includes('skirt') || n.includes('brim')) return 10;
  return 0;
}

// Feature code for each line (index = line number, starting at 1).
export function lineFeatures(lines) {
  const out = new Uint8Array(lines.length + 2);
  let cur = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.charCodeAt(0) === 59 /* ; */) {
      if (l.startsWith(';TYPE:')) cur = featureOfName(l.slice(6));
    }
    out[i + 1] = cur;
  }
  return out;
}

// Feature code for each printer move (segInfo has the G-code line number).
export function segmentFeatures(segInfo, byLine) {
  const out = new Uint8Array(segInfo.length);
  for (let i = 0; i < segInfo.length; i++) out[i] = byLine[segInfo[i].line] || 0;
  return out;
}
