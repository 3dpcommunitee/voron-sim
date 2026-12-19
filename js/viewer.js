// 3D view: printer model, printed lines (as solid 3D lines with light and shade), and playback.
import * as THREE from '../vendor/three.bundle.min.js';
import { PrinterModel, spinRotors } from './printer-model.js';
import { FEATURES } from './features.js';

const FEATURE_COLORS = FEATURES.map((f) => new THREE.Color(f.color));

const OTHER_COLORS = {
  travel: new THREE.Color(0x8a94a6),
  home: new THREE.Color(0x3d8bff),
  probe: new THREE.Color(0xc04dff),
};
const LED = { idle: 0xf2f2f2, home: 0x2f7bff, probe: 0xb44dff, extrude: 0xffffff, travel: 0xffffff, wait: 0xff5a1f };
const MAX_SOLID = 600000; // above this many extrusion moves, draw thin lines (faster)

// ---- chamber camera places. Frame inside (all sizes): X -70 .. X+70, Y -20 .. Y+80,
// Z -40 (bed level 0) .. Zmax+120. The Z belts are in the corners (X -80..-46, Y -1..8), so
// the camera sits in front of them and a little in from the side. Real chamber cameras sit in a corner of the frame, not in the
// middle of the front, so the default is the top front left corner, looking down on the bed.
export const CAM_KEY = 'voronsim.webcam';
export const CAM_PLACES = {
  tl: { name: 'Top left', pose: (X, Y, Z) => [[-38, -16, Z + 85], [X * 0.55, Y * 0.55, 0]] },
  tr: { name: 'Top right', pose: (X, Y, Z) => [[X + 38, -16, Z + 85], [X * 0.45, Y * 0.55, 0]] },
  bl: { name: 'Bottom left', pose: (X, Y, Z) => [[-38, -16, 30], [X * 0.62, Y * 0.66, 0]] },
  br: { name: 'Bottom right', pose: (X, Y, Z) => [[X + 38, -16, 30], [X * 0.38, Y * 0.66, 0]] },
  front: { name: 'Front middle (old)', pose: (X, Y) => [[X * 0.5, -30, 58], [X * 0.5, Y * 0.62, 0]] },
};
// fine adjust: height and closer/farther in mm, turn and tilt in degrees, fov = lens angle
export const CAM_DEFAULT = { place: 'tl', height: 0, dist: 0, pan: 0, tilt: 0, fov: 72 };
export const CAM_LIMITS = { height: [-150, 150], dist: [-150, 250], pan: [-45, 45], tilt: [-40, 40], fov: [35, 110] };

export function normCamOpts(o) {
  const r = { ...CAM_DEFAULT };
  if (o && typeof o === 'object') {
    if (CAM_PLACES[o.place]) r.place = o.place;
    for (const [k, [lo, hi]] of Object.entries(CAM_LIMITS)) {
      const v = Number(o[k]);
      if (Number.isFinite(v)) r[k] = Math.min(hi, Math.max(lo, v));
    }
  }
  return r;
}
export function loadCamOpts() {
  try { return normCamOpts(JSON.parse(localStorage.getItem(CAM_KEY) || 'null')); } catch { return { ...CAM_DEFAULT }; }
}
export function saveCamOpts(o) {
  const n = normCamOpts(o);
  try { localStorage.setItem(CAM_KEY, JSON.stringify(n)); } catch { /* private mode */ }
  return n;
}

export class Viewer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    // phones: fewer pixels to fill (1.5x is still sharp on a small screen)
    const phone = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, phone ? 1.5 : 2));
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x121212);
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 8000);
    this.camera.up.set(0, 0, 1);
    this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => this.render());
    // zoom limits: the printer can get small, but never disappears
    this.controls.minDistance = 40;
    this.controls.maxDistance = 2200;
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x202020, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-300, -500, 900);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(600, 400, 300);
    this.scene.add(fill);
    // chamber LED bars (light from the top of the frame, down on the bed)
    const led = new THREE.DirectionalLight(0xfff6ea, 1.1);
    led.position.set(175, 120, 900);
    led.target.position.set(175, 175, 0);
    this.scene.add(led, led.target);

    this.showTravel = true;
    this.filamentColor = 0xd2232a;
    this.cams = []; // chamber camera views (see attachCamera)
    this.camOpts = loadCamOpts();
    // the camera place can change in another page (camera.html in an iframe, other tab)
    window.addEventListener('storage', (e) => { if (e.key === CAM_KEY) this.setCamOpts(loadCamOpts()); });
    this.colorMode = 'layer';
    this.size = [350, 350, 310];
    this.model = new PrinterModel(this.size, () => this.render());
    this.scene.add(this.model.root);
    this.buildGrid();
    this.n = 0;
    this.playing = false;
    this.speed = 10;
    this.time = 0;
    this.onTick = null;
    this.endstopsAt = [350, 350, -0.5];
    this.zPinXY = [233, 350];
    this.resetCamera();
    new ResizeObserver(() => this.resize()).observe(container);
    this.onScreen = true;
    try { new IntersectionObserver((es) => { this.onScreen = es[es.length - 1].isIntersecting; if (this.onScreen) this.render(); }).observe(container); } catch { /* old browser */ }
    this.resize();
  }

  buildGrid() {
    if (this.grid) this.scene.remove(this.grid);
    const [X, Y] = this.size;
    const pts = [];
    for (let v = 0; v <= X; v += 50) pts.push(v, 0, 0.02, v, Y - 8, 0.02);
    for (let v = 0; v <= Y - 8; v += 50) pts.push(0, v, 0.02, X, v, 0.02);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.grid = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x6b5530, transparent: true, opacity: 0.5 }));
    this.scene.add(this.grid);
  }

  // Use the values from printer.cfg (size, endstop places, brush)
  configure(s) {
    const size = [s.max[0], s.max[1], s.max[2]];
    if (size.join() !== this.size.join()) {
      this.size = size;
      this.scene.remove(this.model.root);
      this.model = new PrinterModel(size, () => this.render());
      this.scene.add(this.model.root);
      this.buildGrid();
      if (this.fans) this.model.setFans(this.fans);
    }
    this.endstopsAt = s.endstop.slice();
    if (s.safeZHome) { this.zPinXY = s.safeZHome.slice(); this.model.setZEndstopXY(...s.safeZHome); }
    this.model.setZEndstopTop(s.endstop[2]);
    const cn = s.macros && s.macros.get('CLEAN_NOZZLE');
    if (cn) {
      const v = (k, d) => (cn.vars[k] !== undefined && !Number.isNaN(Number(cn.vars[k])) ? Number(cn.vars[k]) : d);
      this.model.setCleanArea(v('bucket_x', 45), v('brush_start', 80), v('brush_end', 120), v('brush_y', size[1]), v('brush_z', 1));
    }
    this.render();
  }

  // ---- chamber camera: fixed, wide angle, like a real camera on the frame. The place is a
  // setting (see CAM_PLACES and camera.html): a top or bottom corner at the front, or the old
  // front-middle place, plus fine adjust. Renders the same scene into another canvas.
  setCamOpts(o) {
    this.camOpts = normCamOpts(o);
    for (const cv of this.cams) this.chamberPose(cv.camera);
    this.render();
  }

  chamberPose(cam) {
    const [X, Y, Z] = this.size;
    const o = this.camOpts || (this.camOpts = loadCamOpts());
    const pl = CAM_PLACES[o.place] || CAM_PLACES[CAM_DEFAULT.place];
    const [pos, tgt] = pl.pose(X, Y, Z);
    const p = new THREE.Vector3(...pos), t = new THREE.Vector3(...tgt);
    p.z += o.height;
    // closer / farther: move along the line of sight (never past the look point)
    const dir = t.clone().sub(p);
    const len = dir.length();
    p.addScaledVector(dir.normalize(), Math.min(o.dist, len - 40));
    // turn and tilt: move the look point around the camera
    const v = t.clone().sub(p);
    const horiz = Math.hypot(v.x, v.y);
    const yaw = Math.atan2(v.y, v.x) - o.pan * Math.PI / 180;
    const pitch = Math.atan2(v.z, horiz) + o.tilt * Math.PI / 180;
    const r = v.length();
    t.set(p.x + r * Math.cos(pitch) * Math.cos(yaw), p.y + r * Math.cos(pitch) * Math.sin(yaw), p.z + r * Math.sin(pitch));
    cam.fov = o.fov; cam.near = 2; cam.far = 5000;
    cam.position.copy(p);
    cam.up.set(0, 0, 1);
    cam.lookAt(t);
    cam.updateProjectionMatrix();
    return t;
  }

  attachCamera(canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(1);
    const camera = new THREE.PerspectiveCamera(64, 16 / 9, 2, 5000);
    this.chamberPose(camera);
    const cv = { renderer, camera, canvas, onScreen: true };
    // draw the webcam only while it is on the screen
    try {
      const IO = canvas.ownerDocument.defaultView.IntersectionObserver;
      cv.io = new IO((es) => { cv.onScreen = es[es.length - 1].isIntersecting; if (cv.onScreen) this.render(); });
      cv.io.observe(canvas);
    } catch { /* old browser: always draw */ }
    this.cams.push(cv);
    this.render();
    return () => { cv.io?.disconnect(); this.cams = this.cams.filter((c) => c !== cv); renderer.dispose(); };
  }

  // The webcam draws the full scene again in its own WebGL context. Like a real webcam, it runs at
  // about 5 frames a second, so it does not take GPU time from the main 3D view.
  renderCams() {
    const cams = this.cams.filter((c) => c.onScreen);
    if (!cams.length) return;
    const now = performance.now(), wait = 200 - (now - (this._camT || 0));
    if (wait > 0) {
      if (!this._camTimer) this._camTimer = setTimeout(() => { this._camTimer = 0; this.renderCams(); }, wait);
      return;
    }
    this._camT = now;
    const hide = [this.grid, this.otherLines, ...this.model.glassMeshes].filter(Boolean);
    const was = hide.map((o) => o.visible);
    for (const o of hide) o.visible = false;
    for (const cv of cams) {
      const w = cv.canvas.clientWidth || 640, h = cv.canvas.clientHeight || 360;
      if (cv.canvas.width !== w || cv.canvas.height !== h) {
        cv.renderer.setSize(w, h, false);
        cv.camera.aspect = w / h; this.chamberPose(cv.camera);
      }
      cv.renderer.render(this.scene, cv.camera);
    }
    hide.forEach((o, i) => { o.visible = was[i]; });
  }

  // Main 3D view from the chamber camera place (Reset view goes back).
  cameraView() {
    const t = this.chamberPose(this.camera);
    this.controls.target.copy(t);
    this.controls.update();
    this.render();
  }

  setModelVisible(v) { this.model.root.visible = v; this.render(); }

  resetCamera() {
    const [X, Y, Z] = this.size;
    this.camera.fov = 40; this.camera.near = 1; this.camera.updateProjectionMatrix();
    this.camera.position.set(X * 0.5 + 300, -Y * 1.9, Z * 2.1);
    this.controls.target.set(X / 2, Y / 2 + 30, Z * 0.4);
    this.controls.update();
    this.render();
  }

  focus(minV, maxV) {
    const c = minV.map((v, i) => (v + maxV[i]) / 2);
    const r = Math.max(40, ...maxV.map((v, i) => v - minV[i]));
    this.controls.target.set(c[0], c[1], c[2]);
    this.camera.position.set(c[0] + r * 1.2, c[1] - r * 2.4, c[2] + r * 1.8);
    this.controls.update();
    this.render();
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  clearPath() {
    for (const o of [this.extrudeObj, this.otherLines]) {
      if (o) { this.scene.remove(o); o.geometry.dispose(); }
    }
    this.extrudeObj = null; this.otherLines = null;
  }

  // segments: flat [x0,y0,z0,x1,y1,z1,...]; info: [{type, t0, dt, speed}]
  setPath(segments, info, opts = {}) {
    this.clearPath();
    const n = info.length;
    this.n = n;
    this.segments = segments;
    this.info = info;
    this.tEnd = new Float64Array(n);
    for (let i = 0; i < n; i++) this.tEnd[i] = info[i].t0 + info[i].dt;
    this.totalTime = n ? this.tEnd[n - 1] : 0;
    let ne = 0;
    for (let i = 0; i < n; i++) if (info[i].type === 'extrude') ne++;
    this.extrudeAt = new Uint32Array(n + 1);
    this.otherAt = new Uint32Array(n + 1);
    let zMin = Infinity, zMax = -Infinity, vMax = 1;
    for (let i = 0; i < n; i++) {
      if (info[i].type === 'extrude') {
        zMin = Math.min(zMin, segments[i * 6 + 5]); zMax = Math.max(zMax, segments[i * 6 + 5]);
        vMax = Math.max(vMax, info[i].speed || 0);
      }
    }
    this.zRange = [zMin, zMax];
    const solid = ne <= MAX_SOLID;
    const width = opts.width || 0.45;
    const op = new Float32Array((n - ne) * 6), oc = new Float32Array((n - ne) * 6);
    let mesh = null, ep = null, ec = null;
    if (solid && ne) {
      mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5),
        new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 }), ne);
    } else if (ne) {
      ep = new Float32Array(ne * 6); ec = new Float32Array(ne * 6);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    const dir = new THREE.Vector3(), xAxis = new THREE.Vector3(1, 0, 0);
    const col = new THREE.Color();
    const feats = opts.features || null;
    const hidden = opts.hidden || null;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.layers = [];
    let ie = 0, io = 0, lastZ = 0, layerH = 0.2;
    for (let i = 0; i < n; i++) {
      this.extrudeAt[i] = ie; this.otherAt[i] = io;
      const t = info[i].type, b = i * 6;
      if (t === 'extrude') {
        const z = segments[b + 5];
        if (Math.abs(z - lastZ) > 1e-4) { // new layer
          if (z > lastZ) layerH = Math.min(0.6, Math.max(0.06, z - lastZ));
          if (z > lastZ || !this.layers.length) this.layers.push({ z, tEnd: 0, first: i });
          else this.layers[this.layers.length - 1].z = z;
          lastZ = z;
        }
        if (this.layers.length) this.layers[this.layers.length - 1].tEnd = this.tEnd[i];
        const fc = feats ? feats[i] : -1;
        if (opts.colorOf) {
          col.setHex(opts.colorOf(i));
        } else if (this.colorMode === 'type' && feats) {
          col.copy(FEATURE_COLORS[fc] || FEATURE_COLORS[0]);
        } else if (this.colorMode === 'speed') {
          const f = Math.min(1, (info[i].speed || 0) / vMax);
          col.setHSL(0.66 - 0.66 * f, 0.85, 0.5);
        } else if (this.colorMode === 'filament') {
          col.setHex(this.filamentColor);
        } else {
          const f = zMax > zMin ? (z - zMin) / (zMax - zMin) : 0;
          col.setHSL(0.55 - 0.5 * f, 0.8, 0.52);
        }
        if (mesh) {
          dir.set(segments[b + 3] - segments[b], segments[b + 4] - segments[b + 1], segments[b + 5] - segments[b + 2]);
          const len = dir.length();
          dir.normalize();
          q.setFromUnitVectors(xAxis, dir);
          pos.set((segments[b] + segments[b + 3]) / 2, (segments[b + 1] + segments[b + 4]) / 2, (segments[b + 2] + segments[b + 5]) / 2);
          scl.set(len + width * 0.8, width, Math.min(layerH, z > 0 ? z : layerH));
          m4.compose(pos, q, scl);
          mesh.setMatrixAt(ie, hidden && hidden.has(fc) ? zero : m4);
          mesh.setColorAt(ie, col);
        } else {
          for (let k = 0; k < 6; k++) ep[ie * 6 + k] = hidden && hidden.has(fc) ? 0 : segments[b + k];
          for (let k = 0; k < 2; k++) { ec[ie * 6 + k * 3] = col.r; ec[ie * 6 + k * 3 + 1] = col.g; ec[ie * 6 + k * 3 + 2] = col.b; }
        }
        ie++;
      } else {
        for (let k = 0; k < 6; k++) op[io * 6 + k] = segments[b + k];
        const c = OTHER_COLORS[t] || OTHER_COLORS.travel;
        for (let k = 0; k < 2; k++) { oc[io * 6 + k * 3] = c.r; oc[io * 6 + k * 3 + 1] = c.g; oc[io * 6 + k * 3 + 2] = c.b; }
        io++;
      }
    }
    this.extrudeAt[n] = ie; this.otherAt[n] = io;
    const lines = (p, c, opacity) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: opacity < 1, opacity }));
    };
    if (mesh) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.extrudeObj = mesh;
      this.solid = true;
    } else if (ep) {
      this.extrudeObj = lines(ep, ec, 1);
      this.solid = false;
    }
    if (this.extrudeObj) this.scene.add(this.extrudeObj);
    this.otherLines = lines(op, oc, 0.35);
    this.otherLines.visible = this.showTravel;
    this.scene.add(this.otherLines);
    this.time = this.totalTime;
    this.applyClip();
    this.showTime(this.totalTime);
  }

  // Hide everything below height z (Preview: bottom handle of the layer slider). null = show all.
  setZClip(z) {
    this.zClip = z;
    this.applyClip();
    this.render();
  }
  applyClip() {
    const on = this.zClip !== null && this.zClip !== undefined;
    if (on) {
      this.renderer.localClippingEnabled = true;
      this.clipPlane ||= new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
      this.clipPlane.constant = -this.zClip;
    }
    for (const o of [this.extrudeObj, this.otherLines]) if (o) o.material.clippingPlanes = on ? [this.clipPlane] : null;
  }

  // index of the first segment that is not finished at time t
  indexAt(t) {
    let lo = 0, hi = this.n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.tEnd[mid] <= t) lo = mid + 1; else hi = mid; }
    return lo;
  }

  showTime(t) {
    t = Math.max(0, Math.min(this.totalTime, t));
    this.time = t;
    if (!this.n) { this.render(); return; }
    const k = this.indexAt(t);
    if (this.extrudeObj) {
      if (this.solid) this.extrudeObj.count = this.extrudeAt[k];
      else this.extrudeObj.geometry.setDrawRange(0, this.extrudeAt[k] * 2);
    }
    this.otherLines.geometry.setDrawRange(0, this.otherAt[k] * 2);
    // toolhead position inside the current segment
    let p, type = 'idle';
    const s = this.segments;
    if (k >= this.n) { const b = (this.n - 1) * 6; p = [s[b + 3], s[b + 4], s[b + 5]]; }
    else {
      const inf = this.info[k], b = k * 6;
      if (t < inf.t0) { // waiting between moves (heating, dwell)
        if (k > 0) { const pb = (k - 1) * 6; p = [s[pb + 3], s[pb + 4], s[pb + 5]]; } else p = [s[b], s[b + 1], s[b + 2]];
        type = inf.t0 - t > 0.5 ? 'wait' : inf.type;
      } else {
        const f = inf.dt > 0 ? (t - inf.t0) / inf.dt : 1;
        p = [s[b] + (s[b + 3] - s[b]) * f, s[b + 1] + (s[b + 4] - s[b + 1]) * f, s[b + 2] + (s[b + 5] - s[b + 2]) * f];
        type = inf.type;
      }
    }
    this.k = k;
    this.setToolhead(p[0], p[1], p[2], type);
  }

  setToolhead(x, y, z, type = 'idle') {
    this.model.setPosition(x, y, z);
    const e = this.endstopsAt;
    this.model.setEndstops(Math.abs(x - e[0]) < 0.05, Math.abs(y - e[1]) < 0.05,
      Math.abs(z - e[2]) < 0.05 && Math.hypot(x - this.zPinXY[0], y - this.zPinXY[1]) < 2);
    this.model.setLed(LED[type] || LED.idle);
    this.toolPos = [x, y, z];
    this.render();
  }

  // ---- playback
  play(fromStart) {
    if (!(this.totalTime > 0)) return;
    if (fromStart || this.time >= this.totalTime) this.time = 0;
    this.playing = true;
    let last = performance.now();
    const tick = (now) => {
      if (!this.playing) return;
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      this.time = Math.min(this.totalTime, this.time + dt * this.speed);
      this.showTime(this.time);
      if (this.onTick) this.onTick(this.time);
      if (this.time >= this.totalTime) { this.playing = false; if (this.onTick) this.onTick(this.time, true); return; }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  pause() { this.playing = false; cancelAnimationFrame(this.raf); }

  // play only the new moves (after a console command), from time t0
  playFrom(t0) {
    this.pause();
    this.time = t0;
    this.play(false);
  }

  // Fan speeds 0..1 { part, hotend, ctrl }: the fan rotors turn and the part fan shows its air.
  // While a fan is on, the view is drawn about 24 times a second (12 on phones); all off: no extra drawing.
  setFans(f) {
    this.fans = { ...(this.fans || {}), ...f };
    this.model.setFans(this.fans);
    if (!this.model.fansOn() || this._fanRaf) { this.render(); return; }
    const step = matchMedia && matchMedia('(pointer: coarse)').matches ? 1000 / 12 : 1000 / 24;
    let last = performance.now();
    const tick = (now) => {
      if (!this.model.fansOn()) { this._fanRaf = 0; this.render(); return; }
      this._fanRaf = requestAnimationFrame(tick);
      if (now - last < step) return;
      const dt = Math.min(0.2, (now - last) / 1000);
      last = now;
      const seen = this.onScreen && this.container.offsetParent !== null || this.cams.some((c) => c.onScreen);
      if (!seen) return;
      this.model.animateFans(dt);
      if (this.stillRotors) spinRotors(this.stillRotors, this.model.fanSpeed, dt); // Cosmetics: Trident / V0
      this.render();
    };
    this._fanRaf = requestAnimationFrame(tick);
  }

  setTravelVisible(v) { this.showTravel = v; if (this.otherLines) this.otherLines.visible = v; this.render(); }

  render() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      // skip the main view when it is not on the screen (other page, or hidden)
      if (this.onScreen && this.container.offsetParent !== null && this.container.clientHeight > 0) this.renderer.render(this.scene, this.camera);
      this.renderCams();
    });
  }
}
