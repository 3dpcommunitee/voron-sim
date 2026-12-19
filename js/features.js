// Line types ("features") from slicer comments like ";TYPE:Outer wall".
// Works with OrcaSlicer, PrusaSlicer, Cura and the built-in slicer.
// Names and colors are the OrcaSlicer ones (src/libvgcode/src/ViewerImpl.cpp DEFAULT_EXTRUSION_ROLES_COLORS,
// src/slic3r/GUI/GCodeViewer.cpp to_string(EGCodeExtrusionRole)). The codes stay the same as before
// (13 = Custom: start / end G-code and the purge line), new line types have new codes.
export const FEATURES = [
  { code: 0, label: 'Unknown', color: 0xe6b3b3 },
  { code: 1, label: 'Outer wall', color: 0xff7d38, names: ['outer wall', 'external perimeter', 'wall-outer'] },
  { code: 2, label: 'Inner wall', color: 0xffe64d, names: ['inner wall', 'perimeter', 'wall-inner'] },
  { code: 3, label: 'Overhang wall', color: 0x1f1fff, names: ['overhang wall', 'overhang perimeter'] },
  { code: 4, label: 'Sparse infill', color: 0xb03029, names: ['sparse infill', 'internal infill', 'fill'] },
  { code: 5, label: 'Internal solid infill', color: 0x9654cc, names: ['internal solid infill', 'solid infill'] },
  { code: 6, label: 'Top surface', color: 0xf04040, names: ['top surface', 'top solid infill', 'skin'] },
  { code: 7, label: 'Bottom surface', color: 0x665cc7, names: ['bottom surface'] },
  { code: 8, label: 'Bridge', color: 0x4d80ba, names: ['bridge', 'bridge infill'] },
  { code: 9, label: 'Gap infill', color: 0xffffff, names: ['gap infill', 'gap fill'] },
  { code: 10, label: 'Skirt', color: 0x00876e, names: ['skirt', 'skirt/brim'] },
  { code: 11, label: 'Support', color: 0x00ff00, names: ['support', 'support material'] },
  { code: 12, label: 'Support interface', color: 0x008000, names: ['support interface', 'support material interface', 'support-interface'] },
  { code: 13, label: 'Custom', color: 0x5ed194, names: ['custom'] },
  { code: 14, label: 'Ironing', color: 0xff8c69, names: ['ironing'] },
  { code: 15, label: 'Brim', color: 0x003b6e, names: ['brim'] },
  { code: 16, label: 'Internal bridge', color: 0x4d80ba, names: ['internal bridge'] },
  { code: 17, label: 'Prime tower', color: 0xb3e3ab, names: ['prime tower', 'wipe tower'] },
  { code: 18, label: 'Support transition', color: 0x004000, names: ['support transition'] },
];
// The order of the rows in the Orca legend (the order of EGCodeExtrusionRole).
export const FEATURE_ORDER = [0, 2, 1, 3, 4, 5, 6, 14, 8, 9, 10, 11, 12, 17, 13, 7, 16, 15, 18];

const BY_NAME = new Map();
for (const f of FEATURES) for (const n of f.names || []) BY_NAME.set(n, f.code);

export function featureOfName(name) {
  const n = name.trim().toLowerCase();
  if (BY_NAME.has(n)) return BY_NAME.get(n);
  if (n.includes('ironing')) return 14;
  if (n.includes('support') && n.includes('interface')) return 12;
  if (n.includes('support') && n.includes('transition')) return 18;
  if (n.includes('tower')) return 17;
  if (n.includes('support')) return 11;
  if (n.includes('overhang')) return 3;
  if (n.includes('outer') || n.includes('external')) return 1;
  if (n.includes('perimeter') || n.includes('wall')) return 2;
  if (n.includes('bridge')) return n.includes('internal') ? 16 : 8;
  if (n.includes('top')) return 6;
  if (n.includes('bottom')) return 7;
  if (n.includes('solid')) return 5;
  if (n.includes('infill') || n.includes('fill')) return 4;
  if (n.includes('brim')) return 15;
  if (n.includes('skirt')) return 10;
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
