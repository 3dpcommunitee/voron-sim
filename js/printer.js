// Virtual Voron printer. It runs G-code the way Klipper does and gives the
// same error text for the common errors. It is a model, not real Klipper:
// time is an estimate, heaters use a simple model, probes give made-up values.

import { compileTemplate, renderTemplate, parseLiteral, TemplateError } from './template.js';
import { getAddons as getAddonsRaw, maxTools, dockPos, SC_PATH, SC_IN_DOCK, CUT_X, CUT_PUSH, cutY } from './addon-geom.js';

export class GcodeError extends Error {}

const AMBIENT = 25;

function f3(n) { return n.toFixed(3); }

// the add-ons, with no more tools than fit on this printer
let printerX = 350;
const getAddons = () => { const a = getAddonsRaw(); const n = Math.min(a.sc, maxTools(printerX)); return { ...a, sc: n >= 2 ? n : 0 }; };

export class VirtualPrinter {
  constructor(settings, opts = {}) {
    this.s = settings;
    this.log = opts.log || (() => {});
    this.onChange = opts.onChange || (() => {});
    this.rng = mulberry32(opts.seed || 12345);
    this.macroCache = new Map();
    this.reset();
  }

  reset() {
    const s = this.s;
    this.pos = [0, 0, 0, 0]; // toolhead position (x, y, z, e)
    this.base = [0, 0, 0, 0]; // G92 / gcode offsets: gcode pos = pos - base
    this.homingOrigin = [0, 0, 0, 0];
    this.homed = [false, false, false];
    this.absolute = true;
    this.absE = true;
    this.feed = 25; // mm/s (F1500)
    this.speedFactor = 1;
    this.extrudeFactor = 1;
    this.maxVelocity = s.maxVelocity;
    this.maxAccel = s.maxAccel;
    this.scv = s.scv;
    this.time = 0; // simulated seconds
    this.printTime = 0; // seconds of motion only
    this.filamentUsed = 0;
    this.heaters = {
      extruder: { cur: AMBIENT, target: 0, maxPower: 1, range: 400, tau: 60, min: s.extruderMinTemp, max: s.extruderMaxTemp, exists: s.hasExtruder },
      heater_bed: { cur: AMBIENT, target: 0, maxPower: s.bedMaxPower, range: 250, tau: 300, min: s.bedMinTemp, max: s.bedMaxTemp, exists: s.hasBed },
    };
    this.fan = 0;
    this.shutdown = null;
    this.saved = new Map();
    this.qglApplied = false;
    this.gantryTilt = [0, 1, 2, 3].map(() => (this.rng() - 0.5) * 3); // mm, random start error
    this.motorsOn = false;
    this.macroVars = new Map();
    for (const [name, m] of this.s.macros) {
      const v = {};
      for (const [k, raw] of Object.entries(m.vars)) v[k] = parseLiteral(raw);
      this.macroVars.set(name, v);
    }
    this.segments = []; // flat list: x0,y0,z0,x1,y1,z1
    this.segInfo = []; // per segment: {type, line, t0, dt, speed, axis}
    this.history = [];
    this.nextSample = 0;
    this.depth = 0;
    this.currentLine = 0;
    this.lastLayerZ = null;
    printerX = this.s.max[0];
    // add-ons (Cosmetics page): active StealthChanger tool, Box Turtle lanes. Each change is kept
    // with its time in adLog, so the 3D playback shows the docks and lane LEDs at the right time.
    const A = getAddons();
    this.ad = { tool: A.sc ? 0 : null, lanes: A.bt ? ['ready', 'ready', 'ready', 'ready'] : null, loaded: null };
    this.adLog = [{ t: 0, ad: this.ad }];
  }

  // the add-ons were changed on the Cosmetics page: new start state when it does not fit
  syncAddons() {
    printerX = this.s.max[0];
    const A = getAddons();
    // no tool on the shuttle is only right after a tool was dropped (not at the start)
    const toolOk = A.sc ? (this.ad.tool === null ? this.adLog.length > 1 : this.ad.tool < A.sc) : this.ad.tool === null;
    const lanesOk = A.bt ? !!this.ad.lanes : !this.ad.lanes;
    if (toolOk && lanesOk) return;
    this.setAd({ tool: A.sc ? (toolOk ? this.ad.tool : 0) : null, lanes: A.bt ? (this.ad.lanes || ['ready', 'ready', 'ready', 'ready']) : null, loaded: A.bt ? this.ad.loaded : null });
  }

  setAd(patch) {
    this.ad = { ...this.ad, ...patch };
    this.adLog.push({ t: this.time, ad: this.ad });
    this.onChange();
  }

  // ------------------------------------------------------------ helpers
  gcodePos() { return this.pos.map((p, i) => p - this.base[i]); }

  status() {
    const gp = this.gcodePos();
    return {
      pos: this.pos.slice(), gcodePos: gp, homed: this.homed.slice(),
      extruder: { ...this.heaters.extruder }, bed: { ...this.heaters.heater_bed },
      fan: this.fan, time: this.time, printTime: this.printTime, filament: this.filamentUsed,
      shutdown: this.shutdown, qgl: this.qglApplied, absolute: this.absolute, absE: this.absE,
      speedFactor: this.speedFactor, extrudeFactor: this.extrudeFactor,
    };
  }

  advanceTime(dt) {
    if (dt <= 0) return;
    // step in pieces so long waits still give a smooth temperature curve
    let left = dt;
    while (left > 0) {
      const step = Math.min(left, 2);
      this.time += step;
      left -= step;
      for (const h of Object.values(this.heaters)) this.stepHeater(h, step);
      this.sample();
    }
  }

  // first order model: heater on -> moves to (ambient + range*maxPower), off -> to ambient
  stepHeater(h, dt) {
    const on = h.target > 0 && h.cur < h.target;
    const goal = on ? AMBIENT + h.range * h.maxPower : AMBIENT;
    let next = goal + (h.cur - goal) * Math.exp(-dt / h.tau);
    if (h.target > 0 && h.cur <= h.target && next > h.target) next = h.target; // PID holds target
    if (h.target > 0 && h.cur >= h.target - 0.5 && h.cur <= h.target + 0.5 && h.target <= AMBIENT + h.range * h.maxPower) next = h.target;
    h.cur = next;
  }

  heaterTimeTo(h, target) {
    const goal = AMBIENT + h.range * h.maxPower;
    if (target >= goal - 0.5) return Infinity;
    if (h.cur >= target) {
      // cooling (for MAXIMUM waits) is handled by the caller
      return 0;
    }
    return -h.tau * Math.log((goal - target) / (goal - h.cur));
  }

  addSeg(a, b, type, extra = {}) {
    this.segments.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    this.segInfo.push({ type, line: this.currentLine, t0: this.time, dt: extra.dt || 0, ...extra });
  }

  // Save temperatures and fan for the playback, about every 2 s of printer time.
  sample(force) {
    if (!force && this.time < this.nextSample) return;
    this.nextSample = this.time + 2;
    if (this.history.length > 300000) return;
    const e = this.heaters.extruder, b = this.heaters.heater_bed;
    this.history.push({ t: this.time, e: e.cur, et: e.target, b: b.cur, bt: b.target, fan: this.fan, sf: this.speedFactor });
  }

  // ------------------------------------------------------------ public API
  // Run one or more lines. Returns array of response strings. Throws GcodeError on error.
  runScript(text) {
    for (const raw of text.split('\n')) this.runLine(raw);
  }

  runLine(raw, lineNo) {
    if (lineNo !== undefined) this.currentLine = lineNo;
    let line = raw.replace(/;.*$/, '').trim();
    if (!line) return;
    // strip N line numbers and *checksum
    line = line.replace(/^N\d+\s*/i, '').replace(/\*\d+$/, '').trim();
    if (!line) return;
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)(.*)$/);
    if (!m) throw new GcodeError(`Malformed command '${line}'`);
    let cmd = m[1].toUpperCase();
    const rest = m[2];
    // Traditional G/M commands: letter + number
    const trad = line.match(/^([GMT])(\d+(?:\.\d+)?)(.*)$/i);
    if (trad) cmd = trad[1].toUpperCase() + String(parseInt(trad[2], 10));

    if (this.shutdown && !['FIRMWARE_RESTART', 'RESTART', 'STATUS', 'HELP', 'M105', 'M114', 'GET_POSITION'].includes(cmd)) {
      throw new GcodeError(`Printer is shutdown: ${this.shutdown}\nOnce the underlying issue is corrected, use the "FIRMWARE_RESTART" command to reset the firmware, reload the config, and restart the host software.`);
    }

    // A built-in command under its rename_existing name (KNOMI.cfg: "G28.1", "M109.1",
    // "BTT_QUAD_GANTRY_LEVEL"): run the built-in, not the macro that took its name
    const tok = line.split(/\s+/)[0].toUpperCase();
    if (!this.renames) { this.renames = new Map(); for (const [n, mm] of this.s.macros) if (mm.rename) this.renames.set(mm.rename, n); }
    const orig = this.renames.get(tok);
    if (orig && this.commands[orig]) {
      const r = line.slice(tok.length);
      const p2 = /^[GM]\d/.test(orig) ? parseTradParams(r) : parseExtParams(r);
      this.commands[orig].call(this, p2, orig + r, r);
      this.onChange();
      return;
    }

    // user macros first (they can override built-in commands)
    if (this.s.macros.has(cmd)) return this.runMacro(cmd, line, rest);

    const params = trad ? parseTradParams(trad[3]) : parseExtParams(rest);
    // T0, T1 ...: StealthChanger tool change, or Box Turtle lane change (AFC maps T0-T3 to lanes)
    const tn = /^T(\d+)$/.exec(cmd), A = getAddons();
    if (tn && (A.sc || A.bt)) {
      if (A.sc) this.selectTool(+tn[1]); else this.changeLane(+tn[1]);
      this.onChange();
      return;
    }
    const fn = this.commands[cmd];
    if (!fn) throw new GcodeError(`Unknown command:"${cmd}"`);
    fn.call(this, params, line, rest);
    this.onChange();
  }

  // ------------------------------------------------------------ macros
  runMacro(name, line, rest, renamedFrom) {
    if (this.depth > 20) throw new GcodeError(`Macro ${name} called recursively too many times`);
    const m = this.s.macros.get(name);
    let tree = this.macroCache.get(name);
    if (!tree) {
      try { tree = compileTemplate(m.gcode); } catch (e) {
        throw new GcodeError(`Error loading template 'gcode_macro ${name}:gcode': ${e.message}`);
      }
      this.macroCache.set(name, tree);
    }
    const params = {};
    // macros accept both "NAME KEY=VAL" and "G1 X10" style params
    const ext = parseExtParams(rest);
    Object.assign(params, ext);
    if (/^[GM]\d/.test(name)) Object.assign(params, parseTradParams(rest));
    const actions = [];
    const ctx = {
      printer: this.templatePrinter(),
      params,
      rawparams: rest.trim(),
      ...this.macroVars.get(name),
    };
    let out;
    try { out = renderTemplate(tree, ctx, actions); } catch (e) {
      if (e instanceof TemplateError) throw new GcodeError(`Error evaluating 'gcode_macro ${name}:gcode': ${e.message}`);
      throw e;
    }
    for (const a of actions) {
      if (a.__action === 'respond') this.log('// ' + a.msg, 'info');
      if (a.__action === 'estop') { this.shutdown = a.msg || 'Shutdown due to macro request'; throw new GcodeError(this.shutdown); }
    }
    this.depth++;
    try {
      for (const l of out.split('\n')) {
        if (!l.trim()) continue;
        // A macro that renames the built-in command calls the old name
        const first = l.trim().split(/\s+/)[0].toUpperCase();
        if (first === name && m.rename) {
          this.runLine(m.rename + l.trim().slice(first.length));
        } else if (first === name && !m.rename) {
          throw new GcodeError(`Macro ${name} calls itself. Use rename_existing to wrap a built-in command.`);
        } else {
          this.runLine(l);
        }
      }
    } finally { this.depth--; }
  }

  templatePrinter() {
    const gp = this.gcodePos();
    const mk = (a) => { const r = a.slice(); r.x = a[0]; r.y = a[1]; r.z = a[2]; r.e = a[3]; return r; };
    const p = {
      toolhead: {
        position: mk(this.pos), axis_minimum: mk([...this.s.min, 0]), axis_maximum: mk([...this.s.max, 0]),
        homed_axes: ['x', 'y', 'z'].filter((a, i) => this.homed[i]).join(''),
        max_velocity: this.maxVelocity, max_accel: this.maxAccel, square_corner_velocity: this.scv,
        estimated_print_time: this.time, print_time: this.time, extruder: 'extruder',
      },
      gcode_move: {
        gcode_position: mk(gp), position: mk(this.pos), homing_origin: mk(this.homingOrigin),
        speed_factor: this.speedFactor, extrude_factor: this.extrudeFactor, speed: this.feed * 60,
        absolute_coordinates: this.absolute, absolute_extrude: this.absE,
      },
      extruder: { temperature: round2(this.heaters.extruder.cur), target: this.heaters.extruder.target, can_extrude: this.heaters.extruder.cur >= this.s.minExtrudeTemp, power: 0 },
      heater_bed: { temperature: round2(this.heaters.heater_bed.cur), target: this.heaters.heater_bed.target, power: 0 },
      fan: { speed: this.fan },
      quad_gantry_level: { applied: this.qglApplied },
      idle_timeout: { state: 'Ready', printing_time: 0 },
      print_stats: { state: 'printing', filament_used: this.filamentUsed, print_duration: this.printTime },
      pause_resume: { is_paused: false },
      virtual_sdcard: { is_active: false, progress: 0 },
      configfile: { settings: {} },
      'gcode_macro': {},
    };
    for (const [n, v] of this.macroVars) p[`gcode_macro ${n}`] = v;
    for (const [n, v] of this.macroVars) p[`gcode_macro ${n.toLowerCase()}`] = v;
    return p;
  }

  // ------------------------------------------------------------ add-ons
  // A travel move made by a macro (tool change, cut): checked like G1, at speed v (mm/s)
  addonMove(x, y, z, v) {
    const end = [x, y, z, this.pos[3]];
    this.checkMove(end);
    this.move(end, Math.min(v, this.maxVelocity), 'travel');
  }

  needHomed(what) {
    if (!this.homed.every(Boolean)) throw new GcodeError(`${what}: home all axes first (G28)`);
  }

  // StealthChanger tool change (like klipper-toolchanger SELECT_TOOL with the StealthChanger
  // dock path): drop the active tool in its dock, take the new one, go back to the start point.
  selectTool(n) {
    const A = getAddons();
    if (!A.sc) throw new GcodeError('Unknown command:"SELECT_TOOL"');
    if (!(n >= 0 && n < A.sc)) throw new GcodeError(`Tool T${n} does not exist (this printer has ${A.sc} tools: T0-T${A.sc - 1})`);
    if (this.ad.tool === n) { this.log(`// T${n} is already on the shuttle`, 'info'); return; }
    this.needHomed('Tool change');
    const [X, Y, Z] = this.s.max;
    const v = 300, slow = 25;
    const start = this.pos.slice(0, 3);
    const d0 = dockPos(0, A.sc, X, Z);
    const safeY = Math.min(Y, d0[1] + 60);
    let [x, , z] = start;
    // away from the docks first: back to the safe Y, then the dock height
    this.addonMove(x, safeY, z, v);
    const a = this.ad.tool;
    if (a !== null && a !== undefined) {
      const d = dockPos(a, A.sc, X, Z);
      this.addonMove(x, safeY, d[2] + SC_PATH[0].z, v);
      this.addonMove(d[0], safeY, d[2] + SC_PATH[0].z, v);
      SC_PATH.forEach((p, i) => {
        this.addonMove(d[0], d[1] + p.y, d[2] + p.z, p.f ? slow * p.f : slow);
        if (i === SC_IN_DOCK) { this.setAd({ tool: null }); this.log(`// T${a} is in its dock`, 'info'); }
      });
      x = d[0]; z = d[2] + SC_PATH[SC_PATH.length - 1].z;
    } else {
      z = dockPos(n, A.sc, X, Z)[2] + SC_PATH[SC_PATH.length - 1].z;
      this.addonMove(x, safeY, z, v);
    }
    const d = dockPos(n, A.sc, X, Z);
    const last = SC_PATH[SC_PATH.length - 1];
    this.addonMove(x, d[1] + last.y, z, v);
    this.addonMove(d[0], d[1] + last.y, d[2] + last.z, v);
    for (let i = SC_PATH.length - 2; i >= 0; i--) {
      const p = SC_PATH[i];
      this.addonMove(d[0], d[1] + p.y, d[2] + p.z, slow);
      if (i === SC_IN_DOCK) { this.setAd({ tool: n }); }
    }
    this.addonMove(d[0], safeY, d[2] + SC_PATH[0].z, v);
    // back to the start point (height first when it is below the docks)
    this.addonMove(start[0], safeY, d[2] + SC_PATH[0].z, v);
    this.addonMove(start[0], safeY, start[2], v);
    this.addonMove(start[0], start[1], start[2], v);
    this.log(`// T${n} selected`, 'info');
  }

  // Box Turtle lane change (AFC: CHANGE_TOOL / T0-T3): cut and unload the loaded lane, load the new one
  changeLane(n) {
    const A = getAddons();
    if (!A.bt) throw new GcodeError('Unknown command:"CHANGE_TOOL"');
    if (!(n >= 0 && n < 4)) throw new GcodeError(`AFC: lane${n + 1} does not exist (Box Turtle has lane1-lane4)`);
    if (this.ad.loaded === n) { this.log(`// AFC: lane${n + 1} is already loaded`, 'info'); return; }
    if (this.ad.loaded !== null) this.unloadLane();
    const lanes = this.ad.lanes.slice(); lanes[n] = 'loading';
    this.setAd({ lanes });
    this.log(`// AFC: loading lane${n + 1}`, 'info');
    this.advanceTime(18);
    const l2 = this.ad.lanes.slice(); l2[n] = 'loaded';
    this.setAd({ lanes: l2, loaded: n });
    this.log(`// AFC: lane${n + 1} loaded to the toolhead`, 'info');
  }

  unloadLane() {
    const n = this.ad.loaded;
    if (n === null) { this.log('// AFC: no lane is loaded', 'info'); return; }
    this.cut();
    const lanes = this.ad.lanes.slice(); lanes[n] = 'loading';
    this.setAd({ lanes });
    this.log(`// AFC: unloading lane${n + 1}`, 'info');
    this.advanceTime(14);
    const l2 = this.ad.lanes.slice(); l2[n] = 'ready';
    this.setAd({ lanes: l2, loaded: null });
  }

  // FilamATrix cut (AFC_CUT): the cutting arm is pushed on the depressor pin two times
  cut() {
    const A = getAddons();
    if (!A.fx) { this.log('// AFC: no cutter (FilamATrix off on the Cosmetics page): tip forming only', 'info'); this.advanceTime(6); return; }
    this.needHomed('AFC_CUT');
    const Y = this.s.max[1];
    const start = this.pos.slice(0, 3), y = cutY(Y), v = 300;
    this.addonMove(CUT_X + 15, y, start[2], v);
    for (let i = 0; i < 2; i++) {
      this.addonMove(CUT_X - CUT_PUSH, y, start[2], 20);
      this.addonMove(CUT_X + 15, y, start[2], 40);
    }
    this.log('// AFC: filament cut', 'info');
    this.addonMove(start[0], start[1], start[2], v);
  }

  // ------------------------------------------------------------ motion
  checkMove(end) {
    const moved = [0, 1, 2].filter((i) => Math.abs(end[i] - this.pos[i]) > 1e-9);
    for (const i of moved) {
      if (!this.homed[i]) throw new GcodeError(`Must home axis first: ${f3(end[0])} ${f3(end[1])} ${f3(end[2])} [${f3(end[3])}]`);
    }
    for (const i of moved) {
      if (end[i] < this.s.min[i] - 1e-6 || end[i] > this.s.max[i] + 1e-6) {
        throw new GcodeError(`Move out of range: ${f3(end[0])} ${f3(end[1])} ${f3(end[2])} [${f3(end[3])}]`);
      }
    }
  }

  move(end, speed, type) {
    const d = [0, 1, 2, 3].map((i) => end[i] - this.pos[i]);
    const xyz = Math.hypot(d[0], d[1], d[2]);
    const de = d[3];
    if (xyz < 1e-9 && Math.abs(de) < 1e-9) return;
    const s = this.s;
    let vmax = Math.min(speed, this.maxVelocity);
    let accel = this.maxAccel;
    let dist = xyz;
    if (Math.abs(de) > 1e-9) {
      if (!s.hasExtruder) throw new GcodeError('Extrude when no extruder present');
      const h = this.heaters.extruder;
      if (h.cur < s.minExtrudeTemp) throw new GcodeError("Extrude below minimum temp\nSee the 'min_extrude_temp' config option for details");
      if (xyz < 1e-9) {
        if (Math.abs(de) > s.maxExtrudeOnlyDistance) {
          throw new GcodeError(`Extrude only move too long (${f3(Math.abs(de))}mm vs ${f3(s.maxExtrudeOnlyDistance)}mm)\nSee the 'max_extrude_only_distance' config option for details`);
        }
        dist = Math.abs(de);
        if (s.maxExtrudeOnlyVelocity) vmax = Math.min(vmax, s.maxExtrudeOnlyVelocity);
      } else if (de > 0) {
        const filArea = Math.PI * (s.filament / 2) ** 2;
        const area = de * filArea / xyz;
        if (area > s.maxExtrudeCrossSection) {
          throw new GcodeError(`Move exceeds maximum extrusion (${f3(area)}mm^2 vs ${f3(s.maxExtrudeCrossSection)}mm^2)\nSee the 'max_extrude_cross_section' config option for details`);
        }
      }
    }
    if (Math.abs(d[2]) > 1e-9 && xyz > 0) {
      const zr = xyz / Math.abs(d[2]);
      vmax = Math.min(vmax, s.maxZVelocity * zr);
      accel = Math.min(accel, s.maxZAccel * zr);
    }
    const t = trapTime(dist, vmax, accel);
    const start = this.pos.slice();
    if (xyz > 1e-9) {
      let segType = type;
      if (!segType) segType = de > 1e-9 ? 'extrude' : 'travel';
      const filArea = Math.PI * (s.filament / 2) ** 2;
      const width = de > 0 ? (de * filArea / xyz) / 0.2 : 0;
      this.addSeg(start, end, segType, { speed: vmax, width, dt: t, fil: this.filamentUsed + Math.max(0, de) });
    }
    if (de > 0) this.filamentUsed += de;
    this.pos = end.slice();
    this.motorsOn = true;
    this.printTime += t;
    this.advanceTime(t);
  }

  doG1(p) {
    const end = this.pos.slice();
    const axes = ['X', 'Y', 'Z'];
    axes.forEach((a, i) => {
      if (p[a] === undefined) return;
      const v = num(p[a], a);
      end[i] = this.absolute ? v + this.base[i] : this.pos[i] + v;
    });
    if (p.E !== undefined) {
      // Same rule as Klipper gcode_move.py
      const v = num(p.E, 'E') * this.extrudeFactor;
      end[3] = this.absolute && this.absE ? v + this.base[3] : this.pos[3] + v;
    }
    if (p.F !== undefined) {
      const f = num(p.F, 'F');
      if (f <= 0) throw new GcodeError(`Invalid speed in '${'G1 F' + p.F}'`);
      this.feed = f / 60;
    }
    this.checkMove(end);
    this.move(end, this.feed * this.speedFactor);
  }

  arc(p, clockwise) {
    if (!this.s.hasArcs) throw new GcodeError('Unknown command:"G2". Add a [gcode_arcs] section to use arcs.');
    if (p.I === undefined && p.J === undefined) throw new GcodeError('G2/G3 needs I and J. R form is not supported by Klipper.');
    const start = this.pos.slice();
    const end = this.pos.slice();
    ['X', 'Y', 'Z'].forEach((a, i) => {
      if (p[a] !== undefined) end[i] = this.absolute ? num(p[a], a) + this.base[i] : this.pos[i] + num(p[a], a);
    });
    let eEnd = start[3];
    if (p.E !== undefined) { const v = num(p.E, 'E') * this.extrudeFactor; eEnd = this.absolute && this.absE ? v + this.base[3] : start[3] + v; }
    if (p.F !== undefined) this.feed = num(p.F, 'F') / 60;
    const cx = start[0] + num(p.I || 0, 'I'), cy = start[1] + num(p.J || 0, 'J');
    const r = Math.hypot(start[0] - cx, start[1] - cy);
    let a0 = Math.atan2(start[1] - cy, start[0] - cx);
    let a1 = Math.atan2(end[1] - cy, end[0] - cx);
    let sweep = a1 - a0;
    if (clockwise && sweep >= 0) sweep -= 2 * Math.PI;
    if (!clockwise && sweep <= 0) sweep += 2 * Math.PI;
    const segs = Math.max(1, Math.ceil(Math.abs(sweep) * r / 1.0));
    for (let k = 1; k <= segs; k++) {
      const f = k / segs;
      const a = a0 + sweep * f;
      const pt = [cx + r * Math.cos(a), cy + r * Math.sin(a), start[2] + (end[2] - start[2]) * f, start[3] + (eEnd - start[3]) * f];
      if (k === segs) { pt[0] = end[0]; pt[1] = end[1]; }
      this.checkMove(pt);
      this.move(pt, this.feed * this.speedFactor);
    }
  }

  // Move used by homing and probing (no range check). Adds time and a path segment.
  simMove(to, speed, type, accel) {
    const from = this.pos.slice();
    const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const t = trapTime(d, speed, accel || this.maxAccel);
    this.addSeg(from, to, type, { dt: t, speed });
    this.pos = to.slice();
    this.advanceTime(t);
  }

  homeOne(i) {
    const s = this.s;
    const end = s.endstop[i];
    const positive = end >= (s.min[i] + s.max[i]) / 2;
    const dir = positive ? 1 : -1;
    const retract = s.homingRetract[i];
    const acc = i === 2 ? s.maxZAccel : this.maxAccel;
    // Klipper does not know the position, so it assumes it is far from the endstop
    if (!this.homed[i]) {
      const p = this.pos.slice();
      if (Math.abs(p[i] - end) < 1) p[i] = end - dir * 20;
      this.pos = p;
    }
    const to = this.pos.slice(); to[i] = end;
    this.simMove(to, s.homingSpeed[i], 'home', acc);
    if (retract > 0) {
      const back = this.pos.slice(); back[i] = end - dir * retract;
      this.simMove(back, s.homingSpeed[i], 'home', acc);
      const again = this.pos.slice(); again[i] = end;
      this.simMove(again, s.secondHomingSpeed[i], 'home', acc);
    }
    this.homed[i] = true;
  }

  homeAxes(axes) {
    const s = this.s;
    // Klipper homes in the order X, Y, Z
    if (axes.includes(0)) this.homeOne(0);
    if (axes.includes(1)) this.homeOne(1);
    if (axes.includes(2)) {
      if (s.safeZHome) {
        if (!this.homed[0] || !this.homed[1]) throw new GcodeError('Must home X and Y axes first');
        if (s.safeZHop && !this.homed[2]) {
          // Klipper sets Z to 0 and lifts by z_hop before it moves X/Y
          this.pos[2] = 0;
          const up = this.pos.slice(); up[2] = s.safeZHop;
          this.simMove(up, 15, 'home', s.maxZAccel);
        }
        const [hx, hy] = s.safeZHome;
        if (hx < s.min[0] || hx > s.max[0] || hy < s.min[1] || hy > s.max[1]) {
          throw new GcodeError(`Move out of range: ${f3(hx)} ${f3(hy)} ${f3(this.pos[2])} [${f3(this.pos[3])}]`);
        }
        this.simMove([hx, hy, this.pos[2], this.pos[3]], s.safeZSpeed, 'home');
      }
      this.homeOne(2);
      if (s.safeZHome && s.safeZHop) {
        const up = this.pos.slice(); up[2] = s.safeZHop;
        this.simMove(up, 15, 'home', s.maxZAccel);
      }
    }
    this.motorsOn = true;
  }

  setTemp(name, target, wait) {
    const h = this.heaters[name];
    if (!h || !h.exists) throw new GcodeError(`The config does not define heater '${name}'`);
    if (target !== 0 && (target < h.min || target > h.max)) {
      throw new GcodeError(`Requested temperature (${target.toFixed(1)}) out of range (${h.min.toFixed(1)}:${h.max.toFixed(1)})`);
    }
    h.target = target;
    if (wait && target > 0) this.waitTemp(name, target - 1, target + 1);
  }

  waitTemp(name, minT, maxT) {
    const h = this.heaters[name];
    if (h.cur < minT) {
      const t = this.heaterTimeTo(h, minT);
      if (!Number.isFinite(t)) {
        const reach = AMBIENT + h.range * h.maxPower;
        this.shutdown = `Heater ${name} not heating at expected rate`;
        throw new GcodeError(`Heater ${name} not heating at expected rate\nSIMULATOR: with max_power ${h.maxPower} this heater can only reach about ${reach.toFixed(0)} °C, but the target is ${h.target} °C. Raise max_power or lower the target.\nSee the 'verify_heater' section in docs/Config_Reference.md for the parameters that control this check.`);
      }
      this.log(`// Waiting for ${name} to reach ${minT.toFixed(0)} °C (about ${Math.ceil(t)} s simulated)`, 'info');
      this.advanceTime(t + 1);
      h.cur = Math.max(h.cur, Math.min(h.target || minT, minT + 1));
    }
    if (h.cur > maxT) {
      // cool down: exponential toward ambient
      if (maxT <= AMBIENT) throw new GcodeError(`${name} cannot cool below room temperature in the simulator`);
      const t = -h.tau * 1.5 * Math.log((maxT - AMBIENT) / (h.cur - AMBIENT));
      this.advanceTime(t);
      h.cur = maxT;
    }
  }

  // ------------------------------------------------------------ QGL
  quadGantryLevel(p) {
    const s = this.s;
    if (!s.hasQGL) throw new GcodeError('Unknown command:"QUAD_GANTRY_LEVEL"');
    if (!this.homed.every(Boolean)) throw new GcodeError('Must home axes first');
    const retries = p.RETRIES !== undefined ? num(p.RETRIES, 'RETRIES') : s.qglRetries;
    const tol = p.RETRY_TOLERANCE !== undefined ? num(p.RETRY_TOLERANCE, 'RETRY_TOLERANCE') : s.qglRetryTol;
    const [xo, yo] = s.probeOffset;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const zs = [];
      s.qglPoints.forEach(([px, py], i) => {
        const target = [px - xo, py - yo, s.qglHMZ, this.pos[3]];
        this.checkMove(target);
        this.simMove(target, s.qglSpeed, 'probe');
        const z = 2.0 + this.gantryTilt[i] + (this.rng() - 0.5) * 0.004;
        // probe down and lift, "samples" times
        for (let k = 0; k < s.probeSamples; k++) {
          const down = this.pos.slice(); down[2] = Math.max(s.min[2], s.qglHMZ - z);
          this.simMove(down, s.probeSpeed, 'probe', s.maxZAccel);
          const up = this.pos.slice(); up[2] = down[2] + s.probeRetract;
          this.simMove(up, s.probeSpeed, 'probe', s.maxZAccel);
        }
        const back = this.pos.slice(); back[2] = s.qglHMZ;
        this.simMove(back, s.probeSpeed, 'probe', s.maxZAccel);
        zs.push(z);
        this.log(`// probe at ${f3(px)},${f3(py)} is z=${z.toFixed(6)}`, 'info');
      });
      const range = Math.max(...zs) - Math.min(...zs);
      const mean = zs.reduce((a, b) => a + b, 0) / zs.length;
      const adjust = zs.map((z) => mean - z);
      const maxAdj = Math.max(...adjust.map(Math.abs));
      if (maxAdj > s.qglMaxAdjust) {
        throw new GcodeError(`Aborting quad_gantry_level required adjustment ${maxAdj.toFixed(6)} is greater than max_adjust ${s.qglMaxAdjust.toFixed(6)}`);
      }
      if (range <= tol) {
        this.log(`// Retries: ${attempt}/${retries} Probed points range: ${range.toFixed(6)} tolerance: ${tol.toFixed(6)}`, 'info');
        this.qglApplied = true;
        this.log('// Gantry is level.', 'ok');
        return;
      }
      this.log(`// Retries: ${attempt}/${retries} Probed points range: ${range.toFixed(6)} tolerance: ${tol.toFixed(6)}`, 'info');
      this.log(`// Making the following gantry adjustments: ${adjust.map((a, i) => `stepper_z${i || ''} = ${a.toFixed(6)}`).join(' ')}`, 'info');
      // Each adjustment removes most of the error (like a real gantry)
      this.gantryTilt = this.gantryTilt.map((t) => (t - this.gantryTilt.reduce((a, b) => a + b, 0) / 4) * (0.02 + this.rng() * 0.05));
    }
    throw new GcodeError('Too many retries: Probed points range is still greater than retry_tolerance');
  }
}

// ---------------------------------------------------------------- commands
VirtualPrinter.prototype.commands = {
  G0(p) { this.doG1(p); },
  G1(p) { this.doG1(p); },
  G2(p) { this.arc(p, true); },
  G3(p) { this.arc(p, false); },
  G4(p) { this.advanceTime((p.P !== undefined ? num(p.P, 'P') : 0) / 1000 + (p.S !== undefined ? num(p.S, 'S') : 0)); },
  G10() { /* firmware retract - accepted */ },
  G11() {},
  G17() {}, G21() {},
  G28(p) {
    const axes = [];
    if (p.X !== undefined) axes.push(0);
    if (p.Y !== undefined) axes.push(1);
    if (p.Z !== undefined) axes.push(2);
    this.homeAxes(axes.length ? axes : [0, 1, 2]);
  },
  G90() { this.absolute = true; },
  G91() { this.absolute = false; },
  G92(p) {
    const letters = ['X', 'Y', 'Z', 'E'];
    let any = false;
    letters.forEach((a, i) => {
      if (p[a] === undefined) return;
      any = true;
      this.base[i] = this.pos[i] - num(p[a], a);
    });
    if (!any) this.base = this.pos.slice();
  },
  M17() { this.motorsOn = true; },
  M18() { this.commands.M84.call(this); },
  M82() { this.absE = true; },
  M83() { this.absE = false; },
  M84() { this.homed = [false, false, false]; this.motorsOn = false; this.qglApplied = false; this.log('// Motors off. All axes must be homed again.', 'info'); },
  M104(p) { this.setTemp('extruder', num(p.S || 0, 'S'), false); },
  M109(p) { this.setTemp('extruder', num(p.S || 0, 'S'), true); },
  M140(p) { this.setTemp('heater_bed', num(p.S || 0, 'S'), false); },
  M190(p) { this.setTemp('heater_bed', num(p.S || 0, 'S'), true); },
  M105() {
    const e = this.heaters.extruder, b = this.heaters.heater_bed;
    this.log(`ok T:${e.cur.toFixed(1)} /${e.target.toFixed(1)} B:${b.cur.toFixed(1)} /${b.target.toFixed(1)}`);
  },
  M106(p) {
    if (!this.s.hasFan) throw new GcodeError('Unknown command:"M106"');
    this.fan = Math.max(0, Math.min(1, (p.S !== undefined ? num(p.S, 'S') : 255) / 255));
  },
  M107() { if (!this.s.hasFan) throw new GcodeError('Unknown command:"M107"'); this.fan = 0; },
  M112() { this.shutdown = 'Shutdown due to M112 command'; this.log('!! Shutdown due to M112 command', 'error'); },
  M114() {
    const g = this.gcodePos();
    this.log(`X:${f3(g[0])} Y:${f3(g[1])} Z:${f3(g[2])} E:${f3(g[3])}`);
  },
  M115() { this.log('FIRMWARE_NAME:Klipper (browser simulator) FIRMWARE_VERSION:sim-1'); },
  M117(p, line) { this.log('// Display: ' + line.replace(/^M117\s*/i, ''), 'info'); },
  M118(p, line) { this.log('// ' + line.replace(/^M118\s*/i, ''), 'info'); },
  M73() {}, M201() {}, M203() {}, M205() {}, M400() {}, M486() {}, M900() {},
  M204(p) {
    const v = p.S !== undefined ? num(p.S, 'S') : Math.min(num(p.P || this.maxAccel, 'P'), num(p.T || this.maxAccel, 'T'));
    this.maxAccel = Math.min(v, this.s.maxAccel * 10);
  },
  M220(p) { this.speedFactor = num(p.S || 100, 'S') / 100; },
  M221(p) { this.extrudeFactor = num(p.S || 100, 'S') / 100; },
  T0() {},
  SELECT_TOOL(p) {
    if (p.T === undefined) throw new GcodeError('SELECT_TOOL needs T=<tool number>');
    this.selectTool(parseInt(p.T, 10));
  },
  CHANGE_TOOL(p) {
    const m = /^lane(\d+)$/i.exec(p.LANE || '');
    if (!getAddons().bt) throw new GcodeError('Unknown command:"CHANGE_TOOL"');
    if (!m) throw new GcodeError('CHANGE_TOOL needs LANE=lane1 .. lane4');
    this.changeLane(parseInt(m[1], 10) - 1);
  },
  TOOL_UNLOAD() {
    if (!getAddons().bt) throw new GcodeError('Unknown command:"TOOL_UNLOAD"');
    this.unloadLane();
  },
  AFC_CUT() {
    if (!getAddons().bt && !getAddons().fx) throw new GcodeError('Unknown command:"AFC_CUT"');
    this.cut();
  },
  SET_HEATER_TEMPERATURE(p) {
    const name = (p.HEATER || '').toLowerCase();
    if (!this.heaters[name]) throw new GcodeError(`The value '${p.HEATER}' is not valid for HEATER`);
    this.setTemp(name, num(p.TARGET || 0, 'TARGET'), false);
  },
  TEMPERATURE_WAIT(p) {
    const name = (p.SENSOR || '').toLowerCase();
    if (!this.heaters[name]) throw new GcodeError(`Unknown sensor '${p.SENSOR}'`);
    if (p.MINIMUM === undefined && p.MAXIMUM === undefined) throw new GcodeError('Error on \'TEMPERATURE_WAIT\': missing MINIMUM or MAXIMUM.');
    this.waitTemp(name, p.MINIMUM !== undefined ? num(p.MINIMUM) : -Infinity, p.MAXIMUM !== undefined ? num(p.MAXIMUM) : Infinity);
  },
  TURN_OFF_HEATERS() { for (const h of Object.values(this.heaters)) h.target = 0; },
  SET_VELOCITY_LIMIT(p) {
    if (p.VELOCITY !== undefined) this.maxVelocity = num(p.VELOCITY);
    if (p.ACCEL !== undefined) this.maxAccel = num(p.ACCEL);
    if (p.SQUARE_CORNER_VELOCITY !== undefined) this.scv = num(p.SQUARE_CORNER_VELOCITY);
    this.log(`// max_velocity: ${this.maxVelocity.toFixed(6)}\n// max_accel: ${this.maxAccel.toFixed(6)}\n// square_corner_velocity: ${this.scv.toFixed(6)}`, 'info');
  },
  GET_POSITION() {
    const g = this.gcodePos();
    this.log(`// toolhead: X:${f3(this.pos[0])} Y:${f3(this.pos[1])} Z:${f3(this.pos[2])} E:${f3(this.pos[3])}\n// gcode: X:${f3(g[0])} Y:${f3(g[1])} Z:${f3(g[2])} E:${f3(g[3])}\n// gcode base: X:${f3(this.base[0])} Y:${f3(this.base[1])} Z:${f3(this.base[2])} E:${f3(this.base[3])}`, 'info');
  },
  SET_GCODE_OFFSET(p) {
    if (p.Z !== undefined) { const d = num(p.Z) - this.homingOrigin[2]; this.homingOrigin[2] = num(p.Z); this.base[2] += d; }
    if (p.Z_ADJUST !== undefined) { this.homingOrigin[2] += num(p.Z_ADJUST); this.base[2] += num(p.Z_ADJUST); }
  },
  SAVE_GCODE_STATE(p) {
    this.saved.set((p.NAME || 'default').toLowerCase(), {
      absolute: this.absolute, absE: this.absE, base: this.base.slice(), feed: this.feed,
      speedFactor: this.speedFactor, extrudeFactor: this.extrudeFactor, pos: this.gcodePos(), homingOrigin: this.homingOrigin.slice(),
    });
  },
  RESTORE_GCODE_STATE(p) {
    const st = this.saved.get((p.NAME || 'default').toLowerCase());
    if (!st) throw new GcodeError(`Unknown g-code state: ${p.NAME || 'default'}`);
    this.absolute = st.absolute; this.absE = st.absE; this.feed = st.feed;
    this.speedFactor = st.speedFactor; this.extrudeFactor = st.extrudeFactor; this.homingOrigin = st.homingOrigin;
    this.base = st.base.slice();
    // keep E where it is now (Klipper behavior)
    this.base[3] = this.pos[3] - st.pos[3];
    if (p.MOVE !== undefined && num(p.MOVE) === 1) {
      const end = this.pos.slice();
      for (let i = 0; i < 3; i++) end[i] = st.pos[i] + this.base[i];
      const sp = p.MOVE_SPEED !== undefined ? num(p.MOVE_SPEED) : this.feed;
      this.checkMove(end);
      this.move(end, sp);
    }
  },
  QUAD_GANTRY_LEVEL(p) { this.quadGantryLevel(p); },
  BED_MESH_CALIBRATE() {
    if (!this.s.hasBedMesh) throw new GcodeError('Unknown command:"BED_MESH_CALIBRATE"');
    if (!this.homed.every(Boolean)) throw new GcodeError('Must home axes first');
    this.advanceTime(60);
    this.log('// Mesh Bed Leveling Complete (simulated)', 'ok');
  },
  BED_MESH_CLEAR() {}, BED_MESH_PROFILE() {},
  PROBE() {
    if (!this.s.hasProbe) throw new GcodeError('Unknown command:"PROBE"');
    if (!this.homed.every(Boolean)) throw new GcodeError('Must home before probe');
    this.log(`// probe at ${f3(this.pos[0])},${f3(this.pos[1])} is z=${(1.5 + this.rng() * 0.01).toFixed(6)}`, 'info');
  },
  QUERY_PROBE() { this.log('// probe: open', 'info'); },
  QUERY_ENDSTOPS() { this.log('// x:open y:open z:open', 'info'); },
  EXCLUDE_OBJECT_DEFINE() {}, EXCLUDE_OBJECT_START() {}, EXCLUDE_OBJECT_END() {}, EXCLUDE_OBJECT() {},
  SET_PRESSURE_ADVANCE() {}, SET_RETRACTION() {}, SET_PRINT_STATS_INFO() {}, SET_IDLE_TIMEOUT() {},
  SET_FAN_SPEED() {}, SET_LED() {}, UPDATE_DELAYED_GCODE() {}, SET_KINEMATIC_POSITION(p) {
    ['X', 'Y', 'Z'].forEach((a, i) => { if (p[a] !== undefined) { this.pos[i] = num(p[a]); this.homed[i] = true; } });
  },
  PAUSE() { this.log('// Print paused (simulated)', 'info'); },
  RESUME() {}, CANCEL_PRINT() { this.log('// Print cancelled (simulated)', 'info'); },
  CLEAR_PAUSE() {}, SDCARD_RESET_FILE() {},
  RESPOND(p) { this.log('// ' + (p.MSG || ''), 'info'); },
  SET_GCODE_VARIABLE(p) {
    const m = (p.MACRO || '').toUpperCase();
    if (!this.macroVars.has(m)) throw new GcodeError(`Unknown gcode_macro: ${p.MACRO}`);
    const v = (p.VARIABLE || '').toLowerCase();
    if (!(v in this.macroVars.get(m))) throw new GcodeError(`Unknown gcode_macro variable '${p.VARIABLE}'`);
    this.macroVars.get(m)[v] = parseLiteral(p.VALUE || '');
    // KNOMI round LCD (BIGTREETECH KNOMI.cfg): its screen follows these variables
    if (m === '_KNOMI_STATUS') {
      const k = this.macroVars.get(m);
      const st = ['homing', 'probing', 'qgling', 'heating_nozzle', 'heating_bed'].find((n) => k[n] === true || k[n] === 'True');
      if ((st || null) !== (this.ad.knomi || null)) this.setAd({ knomi: st || null });
    }
  },
  M999() {},
  // pause_resume: the simulator pauses the playback (see app.js), so these do nothing here
  PAUSE_BASE() {}, RESUME_BASE() {}, CANCEL_PRINT_BASE() {},
  PAUSE() {}, RESUME() {}, CANCEL_PRINT() {},
  FIRMWARE_RESTART() { this.reset(); this.log('// Klipper state: Ready (simulated firmware restart)', 'ok'); },
  RESTART() { this.reset(); this.log('// Klipper state: Ready (simulated restart)', 'ok'); },
  STATUS() { this.log(this.shutdown ? `// Klipper state: Shutdown\n// ${this.shutdown}` : '// Klipper state: Ready', 'info'); },
  HELP() {
    const names = Object.keys(this.commands).filter((n) => /^[A-Z_]{4,}$/.test(n)).sort();
    this.log('// Built in commands: G0 G1 G2 G3 G4 G28 G90 G91 G92 M82 M83 M84 M104 M105 M106 M107 M109 M112 M114 M117 M140 M190 M204 M220 M221\n// ' + names.join(' ') + '\n// Macros: ' + [...this.s.macros.keys()].join(' '), 'info');
  },
};

// ---------------------------------------------------------------- param parsing
function parseTradParams(s) {
  const out = {};
  const re = /([A-Za-z])\s*([^\sA-Za-z]*)/g;
  let m;
  while ((m = re.exec(s))) out[m[1].toUpperCase()] = m[2];
  return out;
}
function parseExtParams(s) {
  const out = {};
  const re = /([A-Za-z_][A-Za-z0-9_]*)=("[^"]*"|'[^']*'|\S*)/g;
  let m;
  while ((m = re.exec(s))) out[m[1].toUpperCase()] = m[2].replace(/^["']|["']$/g, '');
  return out;
}
function num(v, name = 'value') {
  const n = Number(v);
  if (v === '' || Number.isNaN(n)) throw new GcodeError(`Unable to parse '${v}' as a number for ${name}`);
  return n;
}
function round2(n) { return Math.round(n * 100) / 100; }

// time for a move of length d with max speed v and accel a (start and end at rest)
export function trapTime(d, v, a) {
  if (d <= 0) return 0;
  if (v <= 0 || a <= 0) return 0;
  const dAccel = v * v / a; // accel + decel distance
  if (d >= dAccel) return d / v + v / a;
  return 2 * Math.sqrt(d / a);
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
