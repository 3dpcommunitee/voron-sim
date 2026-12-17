// Slicer settings: defaults, material presets and the list the Process panel shows.
// Names follow OrcaSlicer where possible. Values are for a stock Voron 2.4, 0.4 mm nozzle.

export const MATERIALS = {
  PLA: { nozzleTemp: 215, bedTemp: 60, fanPercent: 100, filamentDensity: 1.24 },
  PETG: { nozzleTemp: 240, bedTemp: 80, fanPercent: 40, filamentDensity: 1.27 },
  ABS: { nozzleTemp: 255, bedTemp: 105, fanPercent: 30, filamentDensity: 1.04 },
  ASA: { nozzleTemp: 260, bedTemp: 105, fanPercent: 30, filamentDensity: 1.07 },
};

export const DEFAULTS = {
  material: 'ABS',
  ...MATERIALS.ABS,
  firstLayerNozzleTemp: 0, // 0 = same as nozzleTemp
  firstLayerBedTemp: 0,
  noFanFirstLayers: 1,
  layerHeight: 0.2,
  firstLayerHeight: 0.25,
  lineWidth: 0.45,
  firstLayerLineWidth: 0.5,
  wallLoops: 2,
  topLayers: 5,
  bottomLayers: 4,
  infillDensity: 15,
  infillPattern: 'grid',
  infillOverlap: 0.15,
  outerWallSpeed: 120,
  innerWallSpeed: 180,
  sparseInfillSpeed: 200,
  solidInfillSpeed: 160,
  topSurfaceSpeed: 100,
  firstLayerSpeed: 40,
  travelSpeed: 300,
  zSpeed: 15,
  retractLength: 0.5,
  retractSpeed: 35,
  retractMinTravel: 2,
  skirtLoops: 1,
  skirtDistance: 5,
  filamentDiameter: 1.75,
  bedSize: [350, 350, 310],
};

// What the Process panel shows (group, key, label, type, limits, help)
export const FIELDS = [
  { group: 'Filament', key: 'material', label: 'Material', type: 'select', options: Object.keys(MATERIALS), help: 'Sets nozzle and bed temperature and fan speed.' },
  { group: 'Filament', key: 'nozzleTemp', label: 'Nozzle temperature', unit: '°C', min: 150, max: 300, step: 5 },
  { group: 'Filament', key: 'bedTemp', label: 'Bed temperature', unit: '°C', min: 0, max: 120, step: 5 },
  { group: 'Filament', key: 'fanPercent', label: 'Part cooling fan', unit: '%', min: 0, max: 100, step: 5, help: 'Off for the first layer.' },
  { group: 'Quality', key: 'layerHeight', label: 'Layer height', unit: 'mm', min: 0.06, max: 0.32, step: 0.02 },
  { group: 'Quality', key: 'firstLayerHeight', label: 'First layer height', unit: 'mm', min: 0.1, max: 0.35, step: 0.05 },
  { group: 'Quality', key: 'lineWidth', label: 'Line width', unit: 'mm', min: 0.3, max: 0.7, step: 0.05 },
  { group: 'Strength', key: 'wallLoops', label: 'Wall loops', min: 1, max: 8, step: 1 },
  { group: 'Strength', key: 'topLayers', label: 'Top shell layers', min: 0, max: 15, step: 1 },
  { group: 'Strength', key: 'bottomLayers', label: 'Bottom shell layers', min: 0, max: 15, step: 1 },
  { group: 'Strength', key: 'infillDensity', label: 'Sparse infill density', unit: '%', min: 0, max: 100, step: 5 },
  { group: 'Strength', key: 'infillPattern', label: 'Sparse infill pattern', type: 'select', options: ['grid', 'lines', 'triangles'] },
  { group: 'Speed', key: 'outerWallSpeed', label: 'Outer wall', unit: 'mm/s', min: 10, max: 500, step: 10 },
  { group: 'Speed', key: 'innerWallSpeed', label: 'Inner wall', unit: 'mm/s', min: 10, max: 500, step: 10 },
  { group: 'Speed', key: 'sparseInfillSpeed', label: 'Sparse infill', unit: 'mm/s', min: 10, max: 500, step: 10 },
  { group: 'Speed', key: 'solidInfillSpeed', label: 'Solid infill', unit: 'mm/s', min: 10, max: 500, step: 10 },
  { group: 'Speed', key: 'topSurfaceSpeed', label: 'Top surface', unit: 'mm/s', min: 10, max: 500, step: 10 },
  { group: 'Speed', key: 'firstLayerSpeed', label: 'First layer', unit: 'mm/s', min: 5, max: 200, step: 5 },
  { group: 'Speed', key: 'travelSpeed', label: 'Travel', unit: 'mm/s', min: 50, max: 500, step: 10 },
  { group: 'Other', key: 'retractLength', label: 'Retraction length', unit: 'mm', min: 0, max: 5, step: 0.1 },
  { group: 'Other', key: 'skirtLoops', label: 'Skirt loops', min: 0, max: 5, step: 1 },
];
