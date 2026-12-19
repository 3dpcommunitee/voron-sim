// Add-ons for the Voron 2.4 model: Box Turtle (filament changer with lane LEDs), StealthChanger
// (tool changer: shuttle, tools, DraftShift Modular Docks with KNOMI round LCDs) and the FilamATrix
// filament cutter. Meshes are made from the official open source CAD (GPL-3.0) with
// tools/build_addons.py, see models/README.md.
// The choices and colors are kept with the other cosmetics (localStorage 'voronsim.cosmetics'):
//   c.bt (Box Turtle on top), c.sc (number of StealthChanger tools, 0 = off), c.fx (FilamATrix),
//   c.knomi (BIGTREETECH KNOMI round LCD on the Stealthburner face, on every StealthChanger tool),
//   colors btMain, btAccent, btLed, spool1..4, scDock, scTool1..5.
// Units mm, Z up, printer coordinates (nozzle tip of the toolhead = toolhead group origin).
import * as THREE from '../vendor/three.bundle.min.js';
import { loadVsm } from './model-loader.js';
import { maxTools, dockPos as dockXYZ, CUT_X, CUT_PUSH, cutY, AFC_LED } from './addon-geom.js';

const MODEL_URL = new URL('../models/', import.meta.url).href;
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, metalness: 0.05, roughness: 0.55, ...o });

// Materials shared by all printer models on a page (like M in printer-model.js)
export const AM = {
  btMain: std(0x24262b), btAccent: std(0xd2232a), flex: std(0x1c1c1e, { roughness: 0.9 }),
  frame: std(0x2a2e36, { metalness: 0.5, roughness: 0.5 }), ptfe: std(0xe8e8e8),
  btLed: [1, 2, 3, 4].map(() => std(0x22ff66, { emissive: 0x22ff66, emissiveIntensity: 0.9, transparent: true, opacity: 0.92 })),
  btLedBar: std(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.55, transparent: true, opacity: 0.9 }),
  spool: [1, 2, 3, 4].map(() => std(0x808080, { roughness: 0.45 })),
  spoolSide: std(0x151517, { roughness: 0.6, side: THREE.DoubleSide }),
  scDock: std(0x24262b), scDockAccent: std(0xd2232a), silicone: std(0xb02020, { roughness: 0.9 }),
  pcb: std(0x1f5135, { metalness: 0.2, roughness: 0.6 }), metal: std(0xc6ccd4, { metalness: 0.85, roughness: 0.3 }),
  steel: std(0xb8bec8, { metalness: 0.9, roughness: 0.25 }), hw: std(0x1b1c1f, { metalness: 0.3, roughness: 0.6 }),
  scTool: [1, 2, 3, 4, 5].map(() => std(0x24262b)),
};

// The colors on the Cosmetics page for the add-ons: [key, label, help, group]
export const ADDON_PARTS = [
  ['btMain', 'Box Turtle (main)', 'Trays, spooler frames, corners, fascia, Apex extruders', 'bt'],
  ['btAccent', 'Box Turtle (accent)', 'Box Turtle "[a]_" files: skirts, buttons, hub, spooler covers, rollers, lids', 'bt'],
  ['btLed', 'Lane LEDs', 'Light in each lane (AFC "ready" color). The simulator changes it for each lane', 'bt'],
  ['spool1', 'Lane 1 filament', 'Filament color in lane 1', 'bt'],
  ['spool2', 'Lane 2 filament', 'Filament color in lane 2', 'bt'],
  ['spool3', 'Lane 3 filament', 'Filament color in lane 3', 'bt'],
  ['spool4', 'Lane 4 filament', 'Filament color in lane 4', 'bt'],
  ['scDock', 'Docks (main)', 'DraftShift Modular Dock frame, base and back', 'sc'],
  ['scTool1', 'Tool T1 (main)', 'Stealthburner main color of tool T1 (T0 uses the toolhead colors)', 'sc'],
  ['scTool2', 'Tool T2 (main)', 'Stealthburner main color of tool T2', 'sc'],
  ['scTool3', 'Tool T3 (main)', 'Stealthburner main color of tool T3', 'sc'],
  ['scTool4', 'Tool T4 (main)', 'Stealthburner main color of tool T4', 'sc'],
  ['scTool5', 'Tool T5 (main)', 'Stealthburner main color of tool T5', 'sc'],
];
export const ADDON_DEFAULT = {
  btMain: '#24262b', btAccent: '#d2232a', btLed: '#22ff66',
  spool1: '#e8e8e8', spool2: '#f26a1b', spool3: '#2a62d6', spool4: '#2fbf4a',
  scDock: '#24262b', scDockAccent: '#d2232a',
  scTool1: '#f26a1b', scTool2: '#2a62d6', scTool3: '#2fbf4a', scTool4: '#f2c318', scTool5: '#8b9099',
};
const ADDON_MATS = {
  btMain: [AM.btMain], btAccent: [AM.btAccent], scDock: [AM.scDock], scDockAccent: [AM.scDockAccent],
  spool1: [AM.spool[0]], spool2: [AM.spool[1]], spool3: [AM.spool[2]], spool4: [AM.spool[3]],
  scTool1: [AM.scTool[0]], scTool2: [AM.scTool[1]], scTool3: [AM.scTool[2]], scTool4: [AM.scTool[3]], scTool5: [AM.scTool[4]],
};
const hex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
let ledColor = '#22ff66';
// Colors of the add-on parts (missing keys keep their color)
export function setAddonColors(c) {
  if (!c) return;
  c = { ...ADDON_DEFAULT, ...c };
  for (const [k, mats] of Object.entries(ADDON_MATS)) if (hex(c[k])) for (const m of mats) m.color.set(c[k]);
  if (hex(c.btLed)) { ledColor = c.btLed; for (const m of AM.btLed) { m.color.set(c.btLed); m.emissive.set(c.btLed); } }
}
// One lane LED (simulator: AFC lane state). hex '#rrggbb', or null = the Cosmetics color.
export function setLaneLed(lane, color) {
  const m = AM.btLed[lane]; if (!m) return;
  const v = color || ledColor; m.color.set(v); m.emissive.set(v);
}

export { maxTools };

// The KNOMI round LCD picture (240 x 240), drawn here (not the BIGTREETECH animations):
// two eyes, the tool name, and the printer state from the KNOMI.cfg variables.
// o = { title: 'T0', state: 'standby' | 'docked' | 'homing' | 'probing' | 'qgling' |
//       'heating_nozzle' | 'heating_bed' | 'printing', color: ring color }
const KNOMI_TEXT = { standby: 'Ready', docked: 'Docked', homing: 'Homing', probing: 'Probing', qgling: 'QGL',
  heating_nozzle: 'Heating nozzle', heating_bed: 'Heating bed', printing: 'Printing' };
export function drawKnomi(ctx, o) {
  const g = ctx, st = o.state || 'standby';
  g.fillStyle = '#000'; g.fillRect(0, 0, 240, 240);
  g.lineWidth = 10; g.strokeStyle = o.color || '#2a9df4'; g.beginPath(); g.arc(120, 120, 110, 0, Math.PI * 2); g.stroke();
  const hot = st.startsWith('heating');
  g.fillStyle = hot ? '#ff7a2a' : st === 'docked' ? '#5a6b7a' : '#7fe0ff';
  const eye = (x) => {
    if (st === 'docked') { g.fillRect(x - 22, 98, 44, 8); return; }            // closed eyes: asleep in the dock
    const look = st === 'homing' || st === 'qgling' ? 10 : st === 'probing' ? 0 : 0;
    const h = st === 'printing' ? 30 : 52;
    g.beginPath(); g.roundRect(x - 18 + look, 102 - h / 2 + (st === 'probing' ? 12 : 0), 36, h, 14); g.fill();
  };
  eye(82); eye(158);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 30px Arial, Helvetica, sans-serif'; g.fillText(o.title || '', 120, 40);
  g.font = '26px Arial, Helvetica, sans-serif'; g.fillStyle = hot ? '#ffb347' : '#cfe8ff';
  g.fillText(KNOMI_TEXT[st] || st, 120, 176);
}

export class AddOns {
  // model: PrinterModel. Parts are added to model.root (Box Turtle, docks), model.gantry
  // (FilamATrix depressor) and model.toolhead (shuttle, tool T0 backplate, cutter).
  constructor(model) {
    this.model = model;
    this.want = { bt: false, sc: 0, fx: false, knomi: false };
    this.sets = {};
    this.faces = [];   // KNOMI screens: { tool, ctx, tex, state }
    this.simState = 'standby'; // printer state for the KNOMI on the active tool
    this.motion = 'idle';
    this.tools = [];   // docked tool groups, index = tool number (0 = on the shuttle)
    this.activeTool = 0;
  }

  async load(name) {
    if (!this.sets[name]) this.sets[name] = loadVsm(MODEL_URL + name + '.vsm.gz');
    return this.sets[name];
  }

  // size of the printer and the top of the frame (CAD frame: top extrusion at Z max + 161.9)
  get dims() {
    const [X, Y, Z] = this.model.size;
    const d = 350 - X;
    return { X, Y, Z, d, zTop: Z + 161.9, frontY: -30, cy: 215 - d / 2 };
  }

  // Apply the cosmetics object: shows or hides the add-ons (loads the meshes the first time)
  async apply(c) {
    if (!c) return;
    setAddonColors(c);
    const X = this.model.size[0];
    const sc = Math.max(0, Math.min(maxTools(X), parseInt(c.sc, 10) || 0));
    const want = { bt: !!c.bt, sc, fx: !!c.fx, knomi: !!c.knomi };
    const old = this.want; this.want = want;
    const v24 = [250, 300, 350].includes(X) && this.model.size[1] === X;
    try {
      if (want.bt !== old.bt || !this.bt) await this.showBoxTurtle(want.bt && v24);
      if (want.knomi !== old.knomi || this.knomiOn === undefined) await this.showKnomi(want.knomi && v24);
      if (want.sc !== old.sc || want.knomi !== old.knomi || !this.dockGroup) await this.showStealthChanger(v24 ? want.sc : 0);
      if (want.fx !== old.fx || !this.fxGroup) await this.showFilamatrix(want.fx && v24);
    } catch (e) {
      console.warn('add-on model not loaded', e);
      if (typeof window !== 'undefined' && window.__simError) window.__simError('Add-on 3D model did not load: ' + (e && e.message));
    }
    this.model.onChange && this.model.onChange();
  }

  // ---------------------------------------------------------------- Box Turtle
  async showBoxTurtle(on) {
    if (!on) { if (this.bt) this.bt.visible = false; return; }
    if (!this.bt) {
      const set = await this.load('boxturtle');
      const g = new THREE.Group(); g.name = 'boxturtle';
      const mats = { primary: AM.btMain, accent: AM.btAccent, flex: AM.flex, frame: AM.frame, ptfe: AM.ptfe, ledbar: AM.btLedBar };
      for (const [n, geo] of Object.entries(set)) {
        if (n.startsWith('leg')) continue;
        const lane = /^led(\d)$/.exec(n);
        g.add(new THREE.Mesh(geo, lane ? AM.btLed[lane[1] - 1] : (mats[n] || AM.btMain)));
      }
      // Voron hard mount legs (one STL per printer size): a 40 mm riser under each corner
      const legGeo = set['leg' + this.model.size[0]] || set.leg350;
      if (legGeo) {
        legGeo.computeBoundingBox();
        const lc = legGeo.boundingBox.getCenter(new THREE.Vector3());
        for (const [x, y, r] of [[-40, 0, Math.PI], [340, 0, 0], [-40, 240, Math.PI], [340, 240, 0]]) {
          const leg = new THREE.Mesh(legGeo, AM.btMain);
          leg.geometry = legGeo;
          const holder = new THREE.Group();
          leg.position.set(-lc.x, -lc.y, 0);
          holder.add(leg); holder.rotation.z = r; holder.position.set(x, y, -50);
          g.add(holder);
        }
      }
      // spools on the respooler wheel and the tray roller (1 kg spools: 200 mm, 65 mm wide)
      const R = 100, W = 65;
      const sc = spoolCenter(R);
      for (let i = 0; i < 4; i++) {
        const sp = new THREE.Group();
        const core = new THREE.Mesh(new THREE.CylinderGeometry(R - 14, R - 14, W - 6, 48), AM.spool[i]);
        core.rotation.z = Math.PI / 2; sp.add(core);
        for (const s of [-1, 1]) {
          const fl = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 3, 48), AM.spoolSide);
          fl.rotation.z = Math.PI / 2; fl.position.x = s * (W / 2 - 1.5); sp.add(fl);
        }
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(27, 27, W + 1, 32), AM.spoolSide);
        hub.rotation.z = Math.PI / 2; sp.add(hub);
        sp.position.set(15 + i * 90, sc[0], sc[1]);
        g.add(sp);
      }
      this.bt = g;
      this.model.root.add(g);
    }
    // centred on top of the printer, its frame 40 mm (the legs) above the top extrusions
    const { X, cy, zTop } = this.dims;
    this.bt.position.set(X / 2 - 150, cy - 120, zTop + 10 + 40);
    this.bt.visible = true;
  }

  // ---------------------------------------------------------------- StealthChanger
  // Tool n (1..): a copy of the Stealthburner with the tool color, docked at dock n.
  // Tool 0: the normal toolhead, on the shuttle. The X carriage of the Stealthburner is
  // replaced by the StealthChanger shuttle (stays on the X carriage) and the backplate (on each tool).
  async showStealthChanger(n) {
    const m = this.model;
    for (const t of this.tools) if (t.parent) t.parent.remove(t); // a tool can be on the shuttle
    if (!n) {
      this.tools = []; this.activeTool = 0;
      this.faces = this.faces.filter((f) => f.tool === 0 && this.knomi0);
      this.refreshT0();
      if (this.fxGroup) this.fxGroup.visible = !!this.fxOn;
      this.drawFaces();
      if (this.dockGroup) this.dockGroup.visible = false;
      if (this.shuttle) this.shuttle.visible = false;
      if (this.bp0) this.bp0.visible = false;
      this.nTools = 0;
      return;
    }
    const [shuttle, bp, dock] = await Promise.all(['sc_shuttle', 'sc_backplate', 'sc_dock'].map((s) => this.load(s)));
    if (!m.sbSet) await m.cadReady;
    if (!this.shuttle) {
      this.shuttle = new THREE.Group(); this.shuttle.name = 'sc-shuttle';
      for (const [k, geo] of Object.entries(shuttle)) this.shuttle.add(new THREE.Mesh(geo, k === 'metal' ? AM.metal : m.thMain));
      m.toolhead.add(this.shuttle);
      this.bp0 = new THREE.Group();
      for (const [k, geo] of Object.entries(bp)) this.bp0.add(new THREE.Mesh(geo, k === 'pcb' ? AM.pcb : m.thMain));
      m.toolhead.add(this.bp0);
    }
    this.shuttle.visible = true; this.bp0.visible = true;
    if (this.dockGroup) { m.root.remove(this.dockGroup); }
    const g = this.dockGroup = new THREE.Group(); g.name = 'sc-docks';
    this.tools = [];
    const dockMats = { primary: AM.scDock, silicone: AM.silicone };
    this.faces = this.faces.filter((f) => f.tool === 0 && this.knomi0); // T0 face stays
    for (let i = 0; i < n; i++) {
      const dk = new THREE.Group();
      // the KNOMI box of the Modular Dock is not used: the KNOMI is on each tool face
      for (const [k, geo] of Object.entries(dock)) if (dockMats[k]) dk.add(new THREE.Mesh(geo, dockMats[k]));
      dk.position.copy(this.dockPos(i, n));
      g.add(dk);
      // the tool in its dock (tool 0 starts on the shuttle)
      const tool = this.makeTool(i, bp);
      tool.position.copy(this.dockPos(i, n));
      g.add(tool);
      this.tools.push(tool);
    }
    m.root.add(g);
    this.nTools = n;
    this.showActive(Math.min(this.activeTool ?? 0, n - 1));
  }

  // ---------------------------------------------------------------- simulation
  // ad = the simulator add-on state (js/printer.js): { tool, lanes: [state x4], loaded }
  setSim(ad) {
    this.simAd = ad;
    this.simState = ad.knomi || 'standby';
    if (this.knomiOn) this.drawFaces();
    if (this.nTools && ad.tool !== undefined) this.showActive(ad.tool === null ? null : Math.min(ad.tool, this.nTools - 1));
    for (let i = 0; i < 4; i++) {
      const st = ad.lanes && ad.lanes[i];
      setLaneLed(i, !st || st === 'ready' ? null : AFC_LED[st]);
    }
    this.model.onChange && this.model.onChange();
  }

  // Which pieces of the normal toolhead (tool T0) show: StealthChanger takes the X carriage,
  // FilamATrix changes the Clockwork body, KNOMI changes the main body (and covers the logo LED).
  t0Part(part) {
    if (part === 'p:xcarriage' && this.tools.length) return false;
    if (part === 'p:cwbody' && this.fxOn) return false;
    if ((part === 'p:body' || part === 'p:ledcarrier') && this.knomiOn) return false;
    return true;
  }
  refreshT0() {
    const m = this.model;
    const on = !this.tools.length || this.activeTool === 0;
    if (m.sbGroup) for (const c of m.sbGroup.children) c.visible = on ? this.t0Part(c.userData.part) : c.userData.part === 'steel';
    if (this.knomi0) this.knomi0.visible = on && !!this.knomiOn;
  }

  // k = tool on the shuttle (null = none). T0 on the shuttle is the normal toolhead model.
  showActive(k) {
    const m = this.model;
    if (!this.tools.length) return;
    this.activeTool = k;
    this.refreshT0();
    if (this.bp0) this.bp0.visible = k === 0;
    if (this.fxGroup) this.fxGroup.visible = k === 0 && !!this.fxOn;
    this.tools.forEach((t, i) => {
      if (i === k) {
        if (k === 0) { t.visible = false; return; }
        m.toolhead.add(t); t.position.set(0, 0, 0); t.visible = true;
      } else {
        this.dockGroup.add(t); t.position.copy(this.dockPos(i)); t.visible = true;
      }
    });
    this.drawFaces();
  }

  // ---------------------------------------------------------------- KNOMI
  // A KNOMI face for a Stealthburner: the BIGTREETECH "StealthBurner Main Body for KNOMI" and the
  // round LCD (1.28 inch, 240 x 240) in its top opening (centre X 0, Z 101, radius 16.9).
  makeKnomiFace(bodyMat, tool) {
    const g = new THREE.Group(); g.name = 'knomi';
    g.add(new THREE.Mesh(this.knomiSet.body, bodyMat));
    const board = new THREE.Mesh(new THREE.CylinderGeometry(18.5, 18.5, 2, 40), AM.pcb);
    board.position.set(0, -33.5, 101); g.add(board);
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas'); cv.width = cv.height = 240;
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(16.3, 48), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      disc.rotation.x = Math.PI / 2; disc.position.set(0, -34.8, 101);
      g.add(disc);
      this.faces.push({ tool, ctx: cv.getContext('2d'), tex, key: '' });
    }
    return g;
  }

  async showKnomi(on) {
    const m = this.model;
    this.knomiOn = on;
    if (on) {
      this.knomiSet = await this.load('knomi');
      if (!m.sbSet) await m.cadReady;
      if (!this.knomi0) {
        this.knomi0 = this.makeKnomiFace(m.M.sb.body || m.thMain, 0);
        m.toolhead.add(this.knomi0);
      }
    }
    this.refreshT0();
    this.drawFaces();
  }

  // the picture on every KNOMI: the active tool shows the printer state, docked tools sleep
  drawFaces() {
    const n = this.tools.length;
    for (const f of this.faces) {
      const active = n ? f.tool === this.activeTool : true;
      const state = active ? (this.simState !== 'standby' ? this.simState : this.motion === 'extrude' ? 'printing' : 'standby') : 'docked';
      const o = { title: n ? 'T' + f.tool : '', state, color: active ? '#2a9df4' : '#3a4a5a' };
      const key = JSON.stringify(o);
      if (key === f.key) continue;
      f.key = key; drawKnomi(f.ctx, o); f.tex.needsUpdate = true;
    }
  }

  // move type from the viewer ('extrude', 'travel' ...): KNOMI shows "Printing"
  setMotion(type) {
    const mo = type === 'extrude' ? 'extrude' : 'idle';
    if (mo === this.motion) return;
    this.motion = mo; if (this.knomiOn) this.drawFaces();
  }

  // toolhead moved: the FilamATrix arm is pushed in when it touches the depressor screw
  update(x, y) {
    if (!this.fxArm || !this.fxOn) return;
    const Y = this.model.size[1];
    const press = Math.abs(y - cutY(Y)) < 12 ? Math.max(0, Math.min(CUT_PUSH, CUT_X - x)) : 0;
    this.fxArm.position.x = press;
  }

  // nozzle tip of a docked tool (dock origin): dock top bar on the front top extrusion
  dockPos(i, n = this.nTools) {
    const [X, , Z] = this.model.size;
    return new THREE.Vector3(...dockXYZ(i, n, X, Z));
  }

  makeTool(i, bp) {
    const m = this.model;
    const t = new THREE.Group(); t.name = 'sc-tool' + i;
    const main = i === 0 ? m.thMain : AM.scTool[(i - 1) % 5];
    const mats = { fan: m.M.fan, metal: m.M.alu, steel: m.M.rail, motor: m.M.motor, ptfe: m.M.ptfe, led: m.ledMat };
    for (const [k, geo] of Object.entries(m.sbSet)) {
      if (k === 'p:xcarriage' || k === 'steel') continue; // carriage block stays on the rail
      if (this.knomiOn && (k === 'p:body' || k === 'p:ledcarrier')) continue; // KNOMI face instead
      let mat = mats[k] || main;
      if (k.startsWith('p:')) mat = (m.SB_ACCENT.has(k.slice(2)) ? m.thAccent : main);
      t.add(new THREE.Mesh(geo, mat));
    }
    for (const [k, geo] of Object.entries(bp)) t.add(new THREE.Mesh(geo, k === 'pcb' ? AM.pcb : main));
    if (this.knomiOn && this.knomiSet) t.add(this.makeKnomiFace(m.SB_ACCENT.has('body') ? m.thAccent : main, i));
    return t;
  }

  setXCarriage(on) {
    const m = this.model;
    if (!m.sbGroup) return;
    for (const c of m.sbGroup.children) if (c.userData.piece === 'xcarriage') c.visible = on;
  }

  // ---------------------------------------------------------------- FilamATrix
  // The Clockwork 2 main body is changed for the FilamATrix one, the cutting arm and blade holder
  // go on its left side, and the Beefy Depressor goes on the left gantry extrusion near the rear.
  async showFilamatrix(on) {
    const m = this.model;
    if (!on) {
      if (this.fxGroup) this.fxGroup.visible = false;
      if (this.depGroup) this.depGroup.visible = false;
      this.fxOn = false;
      this.refreshT0();
      return;
    }
    const [fx, dep] = await Promise.all([this.load('filamatrix'), this.load('fx_depressor')]);
    if (!m.sbSet) await m.cadReady;
    if (!this.fxGroup) {
      this.fxGroup = new THREE.Group(); this.fxGroup.name = 'filamatrix';
      this.fxArm = new THREE.Group(); // the arm turns when the depressor pushes it (simulation)
      for (const [k, geo] of Object.entries(fx)) {
        const mat = k === 'accent' ? m.thAccent : k === 'steel' ? AM.steel : (m.M.sb.cwbody || m.thMain);
        (k === 'primary' ? this.fxGroup : this.fxArm).add(new THREE.Mesh(geo, mat));
      }
      this.fxGroup.add(this.fxArm);
      m.toolhead.add(this.fxGroup);
      this.depGroup = new THREE.Group(); this.depGroup.name = 'fx-depressor';
      for (const [k, geo] of Object.entries(dep)) this.depGroup.add(new THREE.Mesh(geo, k === 'hw' ? AM.hw : m.M.black));
      m.gantry.add(this.depGroup);
    }
    // depressor: on the left gantry extrusion, screw tip at X = -10 (the cutting arm touches it
    // with the toolhead near X 30), near the rear (Y max - 10), at the height of the arm top
    const { Y } = this.dims;
    this.depGroup.position.set(CUT_X - 40, cutY(Y), 37);
    this.fxOn = true;
    this.fxGroup.visible = this.activeTool === 0 || !this.tools.length; this.depGroup.visible = true;
    this.refreshT0();
  }

  setPiece(id, on) {
    const m = this.model;
    if (!m.sbGroup) return;
    for (const c of m.sbGroup.children) if (c.userData.piece === id) c.visible = on;
  }
}

// Centre (y, z) of a spool of radius R on a Box Turtle lane: it lies on the respooler wheel
// (centre y 45, z 90, r 24) and the tray idler roller (centre y 210, z 86, r 9), Box Turtle CAD.
function spoolCenter(R) {
  const a = [45, 90, R + 24], b = [210, 86, R + 9];
  const dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz);
  const l = (a[2] * a[2] - b[2] * b[2] + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a[2] * a[2] - l * l));
  const px = a[0] + l * dx / d, pz = a[1] + l * dz / d;
  // the upper of the two points
  const c1 = [px - h * dz / d, pz + h * dx / d], c2 = [px + h * dz / d, pz - h * dx / d];
  return c1[1] > c2[1] ? c1 : c2;
}
