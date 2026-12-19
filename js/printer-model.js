// 3D model of a Voron 2.4 350. The Stealthburner toolhead and the bed plate are meshes made
// from the official Voron CAD files (GPL-3, see models/README.md). The rest is basic shapes.
// If the mesh files do not load, basic shapes are used for everything.
// Units are mm. Z is up. Nozzle tip position = (x, y, z) in printer coordinates.
// A Voron 2.4 has a "flying gantry": the bed does not move. The gantry moves in Z,
// the X beam moves in Y on the gantry, and the toolhead moves in X on the X beam.
import * as THREE from '../vendor/three.bundle.min.js';
import { loadVsm } from './model-loader.js';

const MODEL_URL = new URL('../models/', import.meta.url).href;

const M = {
  frame: new THREE.MeshStandardMaterial({ color: 0x33363d, metalness: 0.45, roughness: 0.5 }),
  frameEdge: new THREE.MeshStandardMaterial({ color: 0x2a2e36, metalness: 0.5, roughness: 0.5 }),
  rail: new THREE.MeshStandardMaterial({ color: 0xb8bec8, metalness: 0.9, roughness: 0.25 }),
  bed: new THREE.MeshStandardMaterial({ color: 0x8d96a3, metalness: 0.8, roughness: 0.35 }),
  pei: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.35, roughness: 0.6 }),
  black: new THREE.MeshStandardMaterial({ color: 0x24262b, metalness: 0.1, roughness: 0.55 }),
  red: new THREE.MeshStandardMaterial({ color: 0xd2232a, metalness: 0.05, roughness: 0.5 }),
  motor: new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.6, roughness: 0.4 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.9, roughness: 0.3 }),
  alu: new THREE.MeshStandardMaterial({ color: 0xc6ccd4, metalness: 0.85, roughness: 0.3 }),
  sock: new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.7 }),
  brush: new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.95 }),
  belt: new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.9 }),
  fan: new THREE.MeshStandardMaterial({ color: 0x18191c, metalness: 0.2, roughness: 0.6 }),
  ptfe: new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.5 }),
  chain: new THREE.MeshStandardMaterial({ color: 0x161719, metalness: 0.1, roughness: 0.7 }),
  logoDark: new THREE.MeshStandardMaterial({ color: 0x5a0c10, roughness: 0.8 }),
  pcb: new THREE.MeshStandardMaterial({ color: 0x1f5135, metalness: 0.2, roughness: 0.6 }),
  panel: new THREE.MeshStandardMaterial({ color: 0x16171a, metalness: 0.1, roughness: 0.8, side: THREE.DoubleSide }),
  glass: new THREE.MeshStandardMaterial({ color: 0x9fb4c8, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }),
  hw: new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.3, roughness: 0.6 }),
};
M.thMain = M.black.clone(); // toolhead printed parts (main / accent)
M.thAccent = M.red.clone();
// Stealthburner + Clockwork 2.5 printed pieces (tools/build_stealthburner.py names them "p:<id>").
// With "split toolhead" on, each piece has its own color (key 'sb_<id>'); off, main / accent / opaque.
// The default of each piece follows the official STL file names (VoronDesign/Voron-Stealthburner STLs/README.md):
// "[a]_" = accent, "[o]_" = opaque (light must not go through: black is usual), no prefix = main (base) color.
// The X carriage frames and the umbilical / chain anchor come from the printer repo (Voron-2): main color.
export const SB_PIECES = [
  ['body', 'Main body (top shroud) [a]', 'accent'],          // [a]_stealthburner_main_body.stl
  ['front', 'Printhead front', 'main'],                      // stealthburner_printhead_revo_voron_front.stl
  ['rear', 'Printhead rear', 'main'],                        // stealthburner_printhead_revo_voron_rear_cw2.stl
  ['ledcarrier', 'LED carrier and diffuser mask [o]', 'opaque'], // [o]_stealthburner_LED_carrier / _LED_diffuser_mask
  ['xcarriage', 'X carriage frames', 'main'],                // Voron-2 x_frame_V2TR_MGN12_left / right
  ['cwbody', 'Clockwork main body', 'main'],                 // main_body_ecas04.stl
  ['motorplate', 'Clockwork motor plate', 'main'],           // motor_plate.stl
  ['cover', 'Cable cover', 'main'],                          // cable_cover.stl
  ['anchor', 'Umbilical / chain anchor', 'main'],            // cable_anchor_umbilical.stl
  ['guidler', 'Guidler [a]', 'accent'],                      // [a]_guidler_a / _b
  ['latch', 'Latch [a]', 'accent'],                          // [a]_latch.stl
  ['shuttle', 'Latch shuttle [a]', 'accent'],                // [a]_latch_shuttle.stl
  ['small', 'PCB spacer and hall effect brackets [a]', 'accent'], // [a]_pcb_spacer, [a]_hall_effect_bracket
];
export const SB_OPAQUE = '#1b1c1f'; // start color of the "[o]_" pieces: black, so the LED light stays inside
const sbBaseMat = (d) => (d === 'accent' ? M.thAccent : d === 'opaque' ? M.hw : M.thMain);
M.sb = Object.fromEntries(SB_PIECES.map(([id, , d]) => [id, sbBaseMat(d).clone()]));
let sbSplit = null; // the last split choice: null = off
function syncPieces() {
  for (const [id, , d] of SB_PIECES) {
    const v = sbSplit && sbSplit['sb_' + id];
    if (v && /^#[0-9a-f]{6}$/i.test(v)) M.sb[id].color.set(v);
    else M.sb[id].color.copy(sbBaseMat(d).color);
  }
}

// Cosmetics: the colors people can change. Printed parts follow the Voron-2 STL names
// ("[a]_" files are accent, the rest primary). Values are '#rrggbb'.
export const COSMETIC_PARTS = [
  ['primary', 'Printed parts (primary)', 'Print files with no "[a]_" in the name: skirts, A/B drives, front idlers, XY joints, Z drives, Z joints, Z idler brackets, door hinges and handles, panel clips, exhaust housing and grill'],
  ['accent', 'Printed parts (accent)', 'Voron "[a]_" print files: front idler and Z belt tensioners, Z drive base plates, Z belt clips, belt guards, skirt fan grills, endstop pods, A drive cable cover, cable bridges, exhaust fan grill, filter mounts and cover. Also the front skirt logo'],
  ['thMain', 'Toolhead (main)', 'Stealthburner printhead front and rear, Clockwork body, motor plate, cable cover, X carriage. Tick "Split toolhead" for a color for each piece'],
  ['thAccent', 'Toolhead (accent)', 'Stealthburner main body (top shroud), Clockwork guidler, latch, latch shuttle, PCB spacer, hall effect brackets'],
  ['frame', 'Extrusions (frame)', '2020 extrusions (V2.4, Trident) or 1515 (V0): black or silver are common'],
  ['rail', 'Linear rails', 'MGN12 / MGN9 (V2.4, Trident) or MGN7 / MGN9 (V0): steel, or black (DLC / coated)'],
  ['motor', 'Stepper motors', 'Motor cases'],
  ['panel', 'Opaque panels', 'Back and bottom panels (ACM / Dibond)'],
];
export const COSMETIC_PRESETS = {
  'Voron black / red': { primary: '#24262b', accent: '#d2232a', thMain: '#24262b', thAccent: '#d2232a', frame: '#33363d', rail: '#b8bec8', motor: '#2b2f36', panel: '#16171a' },
  'Orange / blue': { primary: '#f26a1b', accent: '#2a62d6', thMain: '#f26a1b', thAccent: '#2a62d6', frame: '#33363d', rail: '#b8bec8', motor: '#2b2f36', panel: '#16171a' },
  'Black / blue': { primary: '#24262b', accent: '#2a62d6', thMain: '#24262b', thAccent: '#2a62d6', frame: '#33363d', rail: '#b8bec8', motor: '#2b2f36', panel: '#16171a' },
  'Grey / red': { primary: '#8b9099', accent: '#d2232a', thMain: '#8b9099', thAccent: '#d2232a', frame: '#33363d', rail: '#b8bec8', motor: '#2b2f36', panel: '#16171a' },
  'Silver frame / green': { primary: '#2a2c30', accent: '#2fbf4a', thMain: '#2a2c30', thAccent: '#2fbf4a', frame: '#c2c7cf', rail: '#b8bec8', motor: '#2b2f36', panel: '#e6e6e6' },
  'Purple / yellow': { primary: '#5b2a86', accent: '#f2c318', thMain: '#5b2a86', thAccent: '#f2c318', frame: '#33363d', rail: '#26282c', motor: '#2b2f36', panel: '#16171a' },
};
export const COSMETIC_DEFAULT = COSMETIC_PRESETS['Voron black / red'];
const COS_MATS = { primary: [M.black], accent: [M.red], thMain: [M.thMain], thAccent: [M.thAccent], frame: [M.frame, M.frameEdge], rail: [M.rail], motor: [M.motor], panel: [M.panel] };
// Set the colors (missing keys keep their color). Shared by all printer models on the page.
export function setCosmetics(c) {
  for (const [k, mats] of Object.entries(COS_MATS)) {
    if (!c || !/^#[0-9a-f]{6}$/i.test(c[k] || '')) continue;
    for (const m of mats) m.color.set(c[k]);
  }
  if (c) sbSplit = c.thSplit ? c : null;
  syncPieces();
  // the logo letters: accent face, darker sides
  M.logoDark.color.copy(M.red.color).multiplyScalar(0.45);
}

export const TOOLHEAD_COLORS = { voron: [0x24262b, 0xd2232a], 'orange-blue': [0xf26a1b, 0x2a62d6], 'black-blue': [0x24262b, 0x2a62d6], 'grey-red': [0x8b9099, 0xd2232a] };

// Textured PEI sheet (gray powder coat with small spots), made at run time (no image file).
function peiTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#7d8088'; g.fillRect(0, 0, 512, 512);
  const img = g.getImageData(0, 0, 512, 512), d = img.data;
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < d.length; i += 4) {
    const v = (rnd() - 0.5) * 70 + (rnd() < 0.04 ? 60 : 0);
    d[i] += v; d[i + 1] += v; d[i + 2] += v + 2;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Dark letters on the front skirt name plate (the letters in the CAD are very flat and do not
// show in the 3D view). A transparent picture just in front of the plate.
function nameplate(x = 173) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 200;
  const g = c.getContext('2d');
  g.fillStyle = '#3a0a0d';
  g.font = 'bold 150px Arial, Helvetica, sans-serif';
  g.textBaseline = 'middle';
  g.scale(1.46, 1); g.translate(-22, 0); // wide letters, like the CAD plate
  // the Voron mark: two slanted bars, then the name
  g.save(); g.translate(60, 100); g.transform(1, 0, -0.45, 1, 0, 0);
  g.fillRect(0, -62, 34, 124); g.fillRect(58, -10, 34, 72);
  g.restore();
  g.fillText('VORON', 190, 108);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const geo = new THREE.PlaneGeometry(64, 12.5);
  geo.rotateX(Math.PI / 2); // face to the front (-Y)
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.7, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.set(x, -28.6, -94.5);
  return m;
}

function box(w, d, h, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(r, h, mat, axis = 'z', seg = 24) {
  const g = new THREE.CylinderGeometry(r, r, h, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  return new THREE.Mesh(g, mat);
}
// 2020 extrusion from point a to point b (axis aligned)
function extrusion(a, b, size = 20) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const m = box(Math.abs(d[0]) || size, Math.abs(d[1]) || size, Math.abs(d[2]) || size, M.frame,
    (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return m;
}

// ---- fans. The CAD fan meshes have their turning part (rotor) as an own sub mesh "rotor:<fan>:<n>"
// (tools/fan_rotor.py). <fan>: part = part cooling fan ([fan], M106 / M107), hotend = hotend fan
// ([heater_fan hotend_fan]), ctrl = electronics bay fans ([controller_fan controller_fan]).
// The rotor turns around its own centre, on its thinnest axis. The mesh files are shared by all
// models (cache), so the geometry is not changed: a pivot group at the centre holds the mesh.
const FAN_RPS = { part: 3.2, hotend: 2.6, ctrl: 2.2 }; // turns a second shown at 100% (a real fan is too fast to see)
function rotorPivot(name, geo, mat, list) {
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox, c = bb.getCenter(new THREE.Vector3()), s = bb.getSize(new THREE.Vector3());
  const axis = s.x <= s.y && s.x <= s.z ? new THREE.Vector3(1, 0, 0) : s.y <= s.z ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const pivot = new THREE.Group();
  pivot.position.copy(c);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(-c.x, -c.y, -c.z);
  mesh.name = 'cad-' + name;
  pivot.add(mesh);
  list.push({ kind: name.split(':')[1], pivot, axis, angle: Math.random() * 6 });
  return pivot;
}

// Turn rotors for dt seconds at the fan speeds { part, hotend, ctrl } (0..1).
export function spinRotors(list, speed, dt) {
  for (const r of list) {
    const v = speed[r.kind] || 0;
    if (v <= 0.01) continue;
    r.angle = (r.angle + dt * v * (FAN_RPS[r.kind] || 2) * Math.PI * 2) % (Math.PI * 2);
    r.pivot.quaternion.setFromAxisAngle(r.axis, r.angle);
  }
}

// Air from the part cooling fan: two see-through cones from the Stealthburner duct exits to the
// nozzle, with moving streaks. Only shown while the part fan is on (brighter at higher speed).
function streakTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 64, 256);
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 64, y = rnd() * 256, h = 30 + rnd() * 70, w = 1.5 + rnd() * 2.5;
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    if (y + h > 256) g.fillRect(x, y - 256, w, h); // wrap: the texture repeats
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function airMaterial() {
  // additive blending (2 = THREE.AdditiveBlending): light streaks that show on dark and light parts
  return new THREE.MeshBasicMaterial({ color: 0x7cc8ff, map: streakTexture(), transparent: true, opacity: 0,
    depthWrite: false, side: THREE.DoubleSide, blending: 2 });
}
// one air cone from `from` to `to` (narrow end r0 at `from`)
function airCone(mat, from, to, r0, r1) {
  const len = from.distanceTo(to);
  const geo = new THREE.CylinderGeometry(r0, r1, len, 20, 1, true);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(from).add(to).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().sub(from).normalize());
  m.renderOrder = 11;
  return m;
}
function makeAirflow() {
  const grp = new THREE.Group();
  const mat = airMaterial();
  // duct exits of the Stealthburner (nozzle tip = 0,0,0), left and right of the nozzle, a little to the front
  for (const sx of [-1, 1]) grp.add(airCone(mat, new THREE.Vector3(sx * 19, -9, 9), new THREE.Vector3(-sx * 7, 2, -1.5), 2.2, 8));
  grp.visible = false;
  grp.userData.mat = mat;
  return grp;
}

M.pei.map = peiTexture();
if (!M.pei.map) M.pei.color.setHex(0x80838b);

export class PrinterModel {
  constructor(size = [350, 350, 310], onChange = null) {
    this.size = size;
    this.onChange = onChange;
    this.root = new THREE.Group();
    this.endstopMats = {};
    this.basicFrame = []; // basic shapes that the CAD frame replaces
    this.glassMeshes = [];
    this.panelMeshes = [];
    this.thMain = M.thMain; // toolhead print colors (main / accent), see setCosmetics
    this.thAccent = M.thAccent;
    this.cad = false;
    this.rotors = [];                         // turning fan parts (see rotorPivot)
    this.fanSpeed = { part: 0, hotend: 0, ctrl: 0 };
    this.build();
    this.loadCad();
  }

  // Replace the basic-shape toolhead and bed plate with the real Voron meshes.
  async loadCad() {
    const [X, Y] = this.size;
    try {
      const [sb, bed] = await Promise.all([
        loadVsm(MODEL_URL + 'stealthburner.vsm.gz'), loadVsm(MODEL_URL + 'bed350.vsm.gz')]);
      const mats = {
        black: this.thMain, red: this.thAccent, fan: M.fan, metal: M.alu, steel: M.rail, motor: M.motor,
        ptfe: M.ptfe, led: this.ledMat,
      };
      const th = new THREE.Group();
      for (const [name, geo] of Object.entries(sb)) {
        if (name.startsWith('rotor:')) { th.add(rotorPivot(name, geo, M.fan, this.rotors)); continue; }
        th.add(new THREE.Mesh(geo, name.startsWith('p:') ? (M.sb[name.slice(2)] || this.thMain) : (mats[name] || M.black)));
      }
      this.toolheadSimple.visible = false;
      this.toolhead.add(th);
      const plate = new THREE.Mesh(bed.bed, M.bed);
      plate.scale.set((X + 6) / 355, (Y + 6) / 355, 1);
      plate.position.set(X / 2, Y / 2 - 2, -0.6);
      this.bedSimple.visible = false;
      this.bedGroup.add(plate);
      this.cad = true;
      if (this.onChange) this.onChange();
    } catch (e) {
      console.warn('Voron CAD meshes not loaded, using basic shapes:', e);
      if (typeof window !== 'undefined' && window.__simError) window.__simError('Toolhead/bed 3D model did not load: ' + (e && e.message));
    }
    this.loadFrameCad();
  }

  // Frame, gantry and X beam from the Voron 2.4 CAD (250 size, stretched to 300 and 350,
  // see models/README.md). Stock sizes 250, 300 and 350 only; other sizes keep the basic shapes.
  // d = how much smaller than a 350 the printer is: parts on the right / rear side move by -d.
  async loadFrameCad() {
    const [X, Y] = this.size;
    if (X !== Y || ![250, 300, 350].includes(X)) return;
    const d = this.d = 350 - X;
    const pre = X === 350 ? 'printer_' : 'printer' + X + '_';
    try {
      const [st, ga, xb] = await Promise.all(['static', 'gantry', 'xbeam']
        .map((n) => loadVsm(MODEL_URL + pre + n + '.vsm.gz')));
      const mats = { frame: M.frame, steel: M.rail, alu: M.alu, motor: M.motor, belt: M.belt, ptfe: M.ptfe,
        fan: M.fan, red: M.red, accent: M.red, logo: M.red, logodark: M.logoDark, black: M.black, primary: M.black, hw: M.hw, pcb: M.pcb, panel: M.panel, glass: M.glass };
      const group = (set) => {
        const grp = new THREE.Group();
        for (const [name, geo] of Object.entries(set)) {
          if (name.startsWith('rotor:')) { grp.add(rotorPivot(name, geo, M.fan, this.rotors)); continue; }
          const mesh = new THREE.Mesh(geo, mats[name] || M.black);
          mesh.name = 'cad-' + name;
          if (name === 'glass') { mesh.renderOrder = 10; this.glassMeshes.push(mesh); }
          if (name === 'panel') this.panelMeshes.push(mesh);
          grp.add(mesh);
        }
        return grp;
      };
      for (const m of this.basicFrame) m.visible = false;
      // endstop lights moved onto the CAD endstop pods (right XY joint / B drive)
      this.xEndstopBox.position.set(398 - d, -12, -30);
      this.yEndstopBox.position.set(398 - d, 418 - d, -8);
      this.cadStatic = group(st); this.root.add(this.cadStatic);
      // air of the electronics bay fans (right skirt): into the bay, to the controller
      for (const r of this.rotors) {
        if (r.kind !== 'ctrl') continue;
        const c = r.pivot.position, dir = r.axis.clone().multiplyScalar(c.x > X / 2 ? -1 : 1);
        const cone = airCone(this.ctrlAir.userData.mat, c.clone().addScaledVector(dir, 8), c.clone().addScaledVector(dir, 75), 24, 30);
        this.ctrlAir.add(cone);
      }
      this.cadStatic.add(this.ctrlAir);
      const plate = nameplate(173 - d / 2);
      if (plate) this.cadStatic.add(plate);
      delete ga.belt; // the CAD belts are fixed in one place: use moving belts (makeBelts)
      this.gantry.add(group(ga));
      this.makeBelts();
      this.makeChains();
      this.xBeam.add(group(xb));
      if (this.panelsOn !== undefined) this.setPanels(this.panelsOn, this.opaqueOn);
      // Z belts at the CAD positions: a loop (2 strands) from the pulley at the bottom to the gantry
      for (const [i, [x, y]] of [[-63, 3.5], [-63, 426 - d], [413 - d, 426 - d], [413 - d, 3.5]].entries()) {
        const b = this.zBelts[i];
        b.mesh.position.x = x; b.mesh.position.y = y; b.bottom = -85; b.topOffset = -21;
        b.mesh.geometry = new THREE.BoxGeometry(34, 9, 1);
        b.mesh.material = M.belt;
      }
      this.setPosition(this.toolhead.position.x, this.toolhead.position.y, this.toolhead.position.z);
      this.frameCad = true;
      if (this.onChange) this.onChange();
    } catch (e) {
      console.warn('Voron frame CAD not loaded, using basic shapes:', e);
      if (typeof window !== 'undefined' && window.__simError) window.__simError('Frame 3D model did not load: ' + (e && e.message));
    }
  }

  // CoreXY A and B belts (from the CAD belt path, 350 size). Belt runs on the gantry sides change
  // length when the X beam moves in Y; the runs on the X beam move with the beam.
  // Cable chains (bought 10x11 chains, plain black: not a printed part). A chain is one fixed
  // end, a straight run, a half circle and a run to the moving end. The bend moves half as far
  // as the moving end, like a real chain. X chain: XY joint -> toolhead. Y chain: gantry -> X beam.
  makeChains() {
    const PITCH = 15.5;
    const mk = (parent, o) => {
      const r = (o.zHigh - o.zLow) / 2, zc = (o.zLow + o.zHigh) / 2;
      const n = Math.ceil((o.S + Math.PI * r) / PITCH) + 1;
      const geo = new THREE.BoxGeometry(o.axis === 'x' ? PITCH * 0.92 : 18, o.axis === 'x' ? 18 : PITCH * 0.92, 11);
      const inst = new THREE.InstancedMesh(geo, M.chain, n);
      inst.frustumCulled = false;
      parent.add(inst);
      const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
      const ax = o.axis === 'x' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      return (end) => {
        const bend = (o.fixed + end - o.S) / 2;
        const L1 = o.fixed - bend, arc = Math.PI * r, L2 = Math.max(0, end - bend);
        const total = L1 + arc + L2;
        for (let i = 0; i < n; i++) {
          const d = Math.min(total, (i + 0.5) * PITCH);
          let sPos, z, th = 0;
          if (d < L1) { sPos = o.fixed - d; z = o.zLow; }
          else if (d < L1 + arc) { th = (d - L1) / r; sPos = bend - r * Math.sin(th); z = zc - r * Math.cos(th); }
          else { sPos = bend + (d - L1 - arc); z = o.zHigh; th = Math.PI; }
          if (o.axis === 'x') p.set(sPos, o.c, z); else p.set(o.c, sPos, z);
          q.setFromAxisAngle(ax, o.axis === 'x' ? -th : th);
          mat.compose(p, q, one);
          inst.setMatrixAt(i, mat);
        }
        inst.instanceMatrix.needsUpdate = true;
      };
    };
    // values from the Voron 2.4 CAD (see tools/build_frame350.py), stretched to the 350 size
    const d = this.d || 0; // smaller printer: the fixed ends move in and the chains are shorter
    this.chainX = mk(this.xBeam, { axis: 'x', c: 0, zLow: 17.1, zHigh: 63.1, fixed: 353 - d, S: 411 - d });
    this.chainY = mk(this.gantry, { axis: 'y', c: 420 - d, zLow: 17.6, zHigh: 64.6, fixed: 386 - d, S: 420 - d });
  }

  makeBelts() {
    const W = 6, T = 1.6; // belt width (z) and thickness
    const run = (parent, x0, y0, x1, y1, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), M.belt);
      const set = (a, b, c, d) => {
        const dx = c - a, dy = d - b;
        m.position.set((a + c) / 2, (b + d) / 2, z);
        m.scale.set(Math.max(T, Math.abs(dx)), Math.max(T, Math.abs(dy)), W);
      };
      set(x0, y0, x1, y1);
      parent.add(m);
      return set;
    };
    const d = this.d || 0;                      // 350 values; right / rear side moves by -d
    const F = -10, R = 461 - d, RR = 468 - d;   // front idler, rear idler, rear cross run (printer y)
    const zA = 5, zB = -5;                      // A belt above B belt (gantry local z)
    // fixed runs on the gantry
    run(this.gantry, 408 - d, F, 408 - d, R, zA); // A outer right
    run(this.gantry, -51, RR, 364 - d, RR, zA);   // A rear run to the A drive
    run(this.gantry, -58, F, -58, R, zB);       // B outer left
    run(this.gantry, -14, RR, 401 - d, RR, zB);   // B rear run to the B drive
    // runs on the X beam (beam strand at X beam local y = -23)
    run(this.xBeam, -51, -23, 388 - d, -23, zA);
    run(this.xBeam, -38, -23, 401 - d, -23, zB);
    // runs that change with Y: from the XY joints to the front / rear idlers
    this.beltRuns = [
      { set: run(this.gantry, 394 - d, F, 394 - d, 100, zA), x: 394 - d, to: 'front' },  // A inner right
      { set: run(this.gantry, -58, 100, -58, R, zA), x: -58, to: 'rear' },   // A left, joint to rear
      { set: run(this.gantry, -44, F, -44, 100, zB), x: -44, to: 'front' },  // B inner left
      { set: run(this.gantry, 408 - d, 100, 408 - d, R, zB), x: 408 - d, to: 'rear' },   // B right, joint to rear
    ];
    this.beltF = F; this.beltR = R;
  }

  // Printed part colors of the toolhead. 'voron' = black / red, 'orange-blue' = orange / blue.
  setToolheadColors(name) {
    const c = TOOLHEAD_COLORS[name] || TOOLHEAD_COLORS.voron;
    this.thMain.color.setHex(c[0]); this.thAccent.color.setHex(c[1]);
    syncPieces();
    if (this.onChange) this.onChange();
  }

  setCosmetics(c) { setCosmetics(c); if (this.onChange) this.onChange(); }

  // Show or hide the clear panels and doors (they come with the CAD frame).
  setPanels(on, opaque = on) {
    this.panelsOn = on; this.opaqueOn = opaque;
    for (const m of this.glassMeshes) m.visible = on;
    for (const m of this.panelMeshes) m.visible = opaque;
    if (this.onChange) this.onChange();
  }

  build() {
    const [X, Y, Zmax] = this.size;
    const g = this.root;
    // ---- frame: corners near the Z belts (gantry_corners -60,-10 and X+60, Y+70)
    const x0 = -80, x1 = X + 80, y0 = -30, y1 = Y + 90;
    const zb = -150, zt = Zmax + 130;
    this.frame = new THREE.Group();
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) this.frame.add(extrusion([x, y, zb], [x, y, zt]));
    for (const z of [zb, -40, zt]) {
      this.frame.add(extrusion([x0, y0, z], [x1, y0, z]));
      this.frame.add(extrusion([x0, y1, z], [x1, y1, z]));
      this.frame.add(extrusion([x0, y0, z], [x0, y1, z]));
      this.frame.add(extrusion([x1, y0, z], [x1, y1, z]));
    }
    this.basicFrame.push(...this.frame.children);
    // Z motors (4, at the bottom corners) and belts up to the gantry
    this.zBelts = [];
    for (const [x, y] of [[x0 + 25, y0 + 25], [x0 + 25, y1 - 25], [x1 - 25, y1 - 25], [x1 - 25, y0 + 25]]) {
      const motor = box(42, 42, 48, M.motor, x, y, zb + 40);
      this.frame.add(motor);
      this.basicFrame.push(motor);
      const belt = box(9, 2, 1, M.belt, x, y - 18, 0);
      this.frame.add(belt);
      this.zBelts.push({ mesh: belt, bottom: zb + 64 });
    }
    g.add(this.frame);

    // ---- bed (fixed)
    const bed = new THREE.Group();
    this.bedSimple = box(X + 6, Y - 4, 8, M.bed, X / 2, (Y - 4) / 2, -4.6);
    bed.add(this.bedSimple);
    this.bedGroup = bed;
    bed.add(box(X, Y - 8, 0.6, M.pei, X / 2, (Y - 8) / 2 + 1, -0.3));
    // bed support extrusions
    bed.add(extrusion([60, -10, -30], [60, Y + 30, -30]));
    bed.add(extrusion([X - 60, -10, -30], [X - 60, Y + 30, -30]));
    for (const x of [60, X - 60]) bed.add(extrusion([x, Y / 2, -40], [x, Y / 2, -30]));
    this.basicFrame.push(...bed.children.slice(2));
    g.add(bed);

    // ---- Z endstop pin (behind the bed, at safe_z_home position)
    this.zPin = new THREE.Group();
    const zMat = new THREE.MeshStandardMaterial({ color: 0xc9a24a, emissive: 0x000000, metalness: 0.6, roughness: 0.4 });
    this.endstopMats.z = zMat;
    const pin = cyl(3.5, 12, zMat);
    pin.position.set(0, 0, -6.5);
    this.zPin.add(pin);
    this.zPin.add(box(16, 16, 20, M.black, 0, 6, -22));
    g.add(this.zPin);

    // ---- purge bucket and brush (behind the bed, left side)
    this.bucket = new THREE.Group();
    const bucketBody = box(40, 16, 22, M.black, 0, 0, -9);
    this.bucket.add(bucketBody);
    this.bucket.add(box(36, 12, 2, new THREE.MeshStandardMaterial({ color: 0x3d2b1f, roughness: 1 }), 0, 0, 1.5));
    this.brush = new THREE.Group();
    this.brush.add(box(42, 8, 8, M.red, 0, 0, -6));
    for (let i = 0; i < 14; i++) this.brush.add(box(2, 6, 4, M.brush, -19 + i * 3, 0, 0));
    g.add(this.bucket, this.brush);

    // ---- gantry (moves in Z)
    this.gantry = new THREE.Group();
    const gx0 = -50, gx1 = X + 50, gy0 = -20, gy1 = Y + 60;
    this.gantry.add(extrusion([gx0, gy0, 0], [gx1, gy0, 0]));
    this.gantry.add(extrusion([gx0, gy1, 0], [gx1, gy1, 0]));
    this.gantry.add(extrusion([gx0, gy0, 0], [gx0, gy1, 0]));
    this.gantry.add(extrusion([gx1, gy0, 0], [gx1, gy1, 0]));
    // Y rails on top of the side extrusions
    this.gantry.add(box(9, gy1 - gy0 - 30, 6, M.rail, gx0, (gy0 + gy1) / 2, 13));
    this.gantry.add(box(9, gy1 - gy0 - 30, 6, M.rail, gx1, (gy0 + gy1) / 2, 13));
    // A/B motors at the rear corners
    for (const x of [gx0, gx1]) {
      this.gantry.add(box(56, 56, 22, M.red, x, gy1 + 10, 18));
      const mot = box(42, 42, 48, M.motor, x, gy1 + 10, 53);
      this.gantry.add(mot);
    }
    // front idlers
    for (const x of [gx0, gx1]) this.gantry.add(box(36, 30, 22, M.red, x, gy0 - 4, 18));
    this.basicFrame.push(...this.gantry.children);
    // Y endstop (rear right, on the B drive side)
    const yMat = new THREE.MeshStandardMaterial({ color: 0x4a5058, emissive: 0x000000 });
    this.endstopMats.y = yMat;
    this.yEndstopBox = box(12, 6, 10, yMat, gx1 - 16, gy1 - 8, 22);
    this.gantry.add(this.yEndstopBox);
    this.gantryBottomOffset = 51; // X beam centre above the nozzle tip (from the Stealthburner CAD)
    g.add(this.gantry);

    // ---- X beam (moves in Y on the gantry)
    this.xBeam = new THREE.Group();
    const nXb = this.xBeam.children.length;
    this.xBeam.add(extrusion([gx0, 0, 0], [gx1, 0, 0]));
    this.xBeam.add(box(gx1 - gx0 - 40, 8, 12, M.rail, (gx0 + gx1) / 2, -14, 0));
    for (const x of [gx0, gx1]) this.xBeam.add(box(40, 44, 30, M.red, x, 0, 12));
    const xMat = new THREE.MeshStandardMaterial({ color: 0x4a5058, emissive: 0x000000 });
    this.endstopMats.x = xMat;
    this.basicFrame.push(...this.xBeam.children.slice(nXb));
    this.xEndstopBox = box(6, 12, 10, xMat, gx1 - 24, -12, 14);
    this.xBeam.add(this.xEndstopBox);
    this.gantry.add(this.xBeam);

    // ---- Stealthburner style toolhead (moves in X on the beam)
    this.toolhead = new THREE.Group();
    this.toolheadSimple = this.makeToolhead();
    this.toolhead.add(this.toolheadSimple);
    this.airflow = makeAirflow();
    this.toolhead.add(this.airflow);
    this.ctrlAir = new THREE.Group();          // filled when the CAD frame is loaded
    this.ctrlAir.userData.mat = airMaterial();
    this.ctrlAir.visible = false;
    g.add(this.toolhead);

    this.setPosition(X / 2, Y / 2, 30);
    this.placeFixed();
  }

  makeToolhead() {
    const t = new THREE.Group();
    // nozzle + heater block
    const nozzle = new THREE.Mesh(new THREE.ConeGeometry(3.2, 6, 18), M.brass);
    nozzle.geometry.rotateX(-Math.PI / 2);
    nozzle.position.set(0, 0, 3);
    t.add(nozzle);
    t.add(box(16, 20, 11, M.sock, 0, 2, 11.5));
    t.add(cyl(11, 14, M.alu, 'z', 20).translateZ(24));
    // main body
    t.add(box(56, 38, 66, M.black, 0, 6, 52));
    const front = cyl(28, 66, M.black, 'z', 32);
    front.scale.set(1, 0.55, 1);
    front.position.set(0, -12, 52);
    t.add(front);
    // logo LED window and nozzle LEDs
    this.ledMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.9 });
    const logo = new THREE.Mesh(new THREE.CircleGeometry(10, 6), this.ledMat);
    logo.rotation.x = Math.PI / 2;
    logo.position.set(0, -28, 62);
    t.add(logo);
    for (const x of [-12, 12]) {
      const l = box(6, 2, 3, this.ledMat, x, -24, 22);
      t.add(l);
    }
    // part cooling ducts (red accents)
    for (const s of [-1, 1]) {
      const duct = box(14, 30, 26, M.red, s * 24, 2, 24);
      duct.rotation.y = s * 0.35;
      t.add(duct);
    }
    // extruder (Clockwork style) and motor on the back
    t.add(box(50, 40, 30, M.black, 0, 6, 100));
    t.add(box(52, 4, 30, M.red, 0, -14, 100));
    const em = cyl(18, 22, M.motor, 'y', 24);
    em.position.set(0, 36, 100);
    t.add(em);
    // X carriage behind
    t.add(box(46, 14, 44, M.red, 0, 30, 48));
    return t;
  }

  placeFixed() {
    const [X, Y] = this.size;
    this.setZEndstopXY(X - 117, Y);
    this.bucket.position.set(45, Y + 6, 0);
    this.brush.position.set(100, Y, 0);
    this.setZEndstopTop(-0.5);
  }

  // Tilt of the gantry (radians): rx around the X axis (front/back), ry around the Y axis
  // (left/right). For the download kit camera, from the 4 physical Z corner heights.
  setGantryTilt(rx, ry) { this.gantry.rotation.set(rx, ry, 0); }

  setZEndstopXY(x, y) { this.zPin.position.x = x; this.zPin.position.y = y; }
  setZEndstopTop(z) { this.zPin.position.z = z; }
  setCleanArea(bucketX, brushStart, brushEnd, brushY, brushZ) {
    this.bucket.position.set(bucketX, brushY + 6, 0);
    this.brush.position.set((brushStart + brushEnd) / 2, brushY, brushZ - 1);
    this.brush.scale.x = Math.max(0.3, Math.abs(brushEnd - brushStart) / 40);
  }

  setPosition(x, y, z) {
    this.toolhead.position.set(x, y, z);
    this.gantry.position.z = z + this.gantryBottomOffset;
    this.xBeam.position.y = y + 52;
    if (this.beltRuns) {
      const yb = y + 52 - 23; // belt run on the X beam
      for (const r of this.beltRuns) {
        if (r.to === 'front') r.set(r.x, this.beltF, r.x, yb - 7);
        else r.set(r.x, yb + 6, r.x, this.beltR);
      }
    }
    if (this.chainX) { this.chainX(x - 4); this.chainY(y + 54); }
    for (const b of this.zBelts) {
      const top = this.gantry.position.z + (b.topOffset || 0);
      b.mesh.scale.z = Math.max(1, top - b.bottom);
      b.mesh.position.z = (top + b.bottom) / 2;
    }
  }

  setEndstops(x, y, z) {
    const on = (m, v) => { m.emissive.setHex(v ? 0x22ff66 : 0x000000); m.emissiveIntensity = v ? 1 : 0; };
    on(this.endstopMats.x, x); on(this.endstopMats.y, y); on(this.endstopMats.z, z);
  }

  setLed(hex) { this.ledMat.emissive.setHex(hex); this.ledMat.color.setHex(hex); }

  // Fan speeds 0..1: { part, hotend, ctrl }. Missing keys keep their value.
  setFans(f) {
    for (const k of Object.keys(this.fanSpeed)) if (f && Number.isFinite(f[k])) this.fanSpeed[k] = Math.max(0, Math.min(1, f[k]));
    const p = this.fanSpeed.part, c = this.fanSpeed.ctrl;
    this.airflow.visible = p > 0.01;
    this.airflow.userData.mat.opacity = 0.25 + 0.5 * p;
    this.ctrlAir.visible = c > 0.01;
    this.ctrlAir.userData.mat.opacity = 0.12 + 0.18 * c;
  }
  fansOn() { return Object.values(this.fanSpeed).some((v) => v > 0.01); }
  // turn the rotors for dt seconds (called by the viewer while a fan is on)
  animateFans(dt) {
    spinRotors(this.rotors, this.fanSpeed, dt);
    for (const [g, v] of [[this.airflow, this.fanSpeed.part], [this.ctrlAir, this.fanSpeed.ctrl]]) {
      const map = g.visible && g.userData.mat.map;
      if (map) map.offset.y = (map.offset.y + dt * (0.6 + 1.6 * v)) % 1;
    }
  }
}

// Other Voron printers for the Cosmetics page (still models, same color groups).
// v24*: the moving simulator model at that size (size: [X, Y, Z max]). The others are still models.
// Old ids 'v24' (350) and 'trident' (250) stay, so saved choices and share links still work.
export const COSMETIC_PRINTERS = {
  v24_250: { name: 'Voron 2.4 250', size: [250, 250, 210] },
  v24_300: { name: 'Voron 2.4 300', size: [300, 300, 260] },
  v24: { name: 'Voron 2.4 350', size: [350, 350, 310] },
  trident: { name: 'Voron Trident 250', file: 'trident250.vsm.gz' },
  trident300: { name: 'Voron Trident 300', file: 'trident300.vsm.gz' },
  trident350: { name: 'Voron Trident 350', file: 'trident350.vsm.gz' },
  v0: { name: 'Voron 0.2 (120)', file: 'v0.vsm.gz' },
};
export async function loadStillPrinter(id) {
  const p = COSMETIC_PRINTERS[id];
  if (!p || !p.file) return null;
  const set = await loadVsm(MODEL_URL + p.file);
  const mats = { frame: M.frame, steel: M.rail, alu: M.alu, motor: M.motor, belt: M.belt, ptfe: M.ptfe, chain: M.chain,
    fan: M.fan, accent: M.red, primary: M.black, thmain: M.thMain, thaccent: M.thAccent, hw: M.hw, pcb: M.pcb,
    panel: M.panel, glass: M.glass, pei: M.bed };
  const grp = new THREE.Group();
  grp.userData.glass = []; grp.userData.panel = []; grp.userData.rotors = [];
  for (const [name, geo] of Object.entries(set)) {
    if (name.startsWith('rotor:')) { grp.add(rotorPivot(name, geo, M.fan, grp.userData.rotors)); continue; }
    const mesh = new THREE.Mesh(geo, mats[name] || M.black);
    mesh.name = 'still-' + name;
    if (name === 'glass') { mesh.renderOrder = 10; grp.userData.glass.push(mesh); }
    if (name === 'panel') grp.userData.panel.push(mesh);
    grp.add(mesh);
  }
  return grp;
}
