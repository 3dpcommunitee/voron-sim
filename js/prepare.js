// "Prepare" page: an OrcaSlicer-style build plate. Load STL/OBJ models, move, rotate and
// scale them on the bed. The slicer (next update) reads plate.worldTriangles().
import * as THREE from '../vendor/three.bundle.min.js';
import { parseMesh, writeSTL, rotationMatrix, transformTris, centerTris } from './mesh-io.js';
import { loadVsm } from './model-loader.js';
import { buildSidebar } from './orca/sidebar.js';
import { toEngine, configBlock, TABS, OPTS } from './orca/orca-ui.js';
import { write3mf, read3mf, zip, unzip } from './orca/threemf.js';
import { orcaDialog, SHORTCUTS } from './orca/topbar.js';
import { shared } from './orca/state.js';
import { fmtTime } from './slicer/slicer.js';

const $ = (id) => document.getElementById(id);
const DB_NAME = 'voronsim-plate';

// models show in the filament color, like OrcaSlicer
export function setModelColor(hex) {
  const c = new THREE.Color(hex);
  MAT.normal.color.copy(c);
  MAT.selected.color.copy(c).offsetHSL(0, 0, 0.12);
}
const MAT = {
  normal: new THREE.MeshStandardMaterial({ color: 0x3fa96b, roughness: 0.55, metalness: 0.05 }),
  selected: new THREE.MeshStandardMaterial({ color: 0x5fe08f, roughness: 0.5, metalness: 0.05, emissive: 0x0b3b1c }),
  outside: new THREE.MeshStandardMaterial({ color: 0xe0a030, roughness: 0.55, metalness: 0.05 }),
  // Orca shows a non-printable object gray and see-through
  unprintable: new THREE.MeshStandardMaterial({ color: 0x8a8a90, roughness: 0.6, metalness: 0, transparent: true, opacity: 0.45 }),
};

let nextId = 1;

export class Plate {
  constructor(canvas, size = [350, 350, 310]) {
    this.canvas = canvas;
    this.objects = [];
    this.selected = null;
    this.multi = new Set(); // more selected objects (Ctrl+A, Ctrl+click in the list)
    this.listeners = [];
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1b1d21);
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 6000);
    this.camera.up.set(0, 0, 1);
    this.controls = new THREE.OrbitControls(this.camera, canvas);
    this.controls.addEventListener('change', () => this.render());
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-300, -500, 900);
    this.scene.add(sun);
    const back = new THREE.DirectionalLight(0xffffff, 0.6);
    back.position.set(500, 800, 300);
    this.scene.add(back);
    this.bedGroup = new THREE.Group();
    this.scene.add(this.bedGroup);
    this.objGroup = new THREE.Group();
    this.scene.add(this.objGroup);
    this.setBedSize(size);
    this.ray = new THREE.Raycaster();
    this.bindPointer();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }

  onChange(fn) { this.listeners.push(fn); }
  changed(save = true) {
    for (const f of this.listeners) f(save);
    if (save) this.scheduleSave();
    this.render();
  }

  // ------------------------------------------------------------ bed
  setBedSize(size) {
    this.size = size.slice();
    const [X, Y, Z] = size;
    const g = this.bedGroup;
    while (g.children.length) g.remove(g.children[0]);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(X, Y), new THREE.MeshStandardMaterial({ color: 0x2b2e34, roughness: 0.9 }));
    top.position.set(X / 2, Y / 2, -0.05);
    g.add(top);
    const minor = [], major = [];
    for (let x = 0; x <= X + 0.01; x += 10) (x % 50 === 0 ? major : minor).push(x, 0, 0, x, Y, 0);
    for (let y = 0; y <= Y + 0.01; y += 10) (y % 50 === 0 ? major : minor).push(0, y, 0, X, y, 0);
    const lines = (arr, color) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color }));
    };
    this.gridLines = [lines(minor, 0x3a3e46), lines(major, 0x575c66)];
    for (const l of this.gridLines) l.visible = this.showGrid !== false;
    g.add(...this.gridLines);
    // build volume outline
    const v = [];
    const c = [[0, 0], [X, 0], [X, Y], [0, Y]];
    for (let i = 0; i < 4; i++) {
      const [a, b] = [c[i], c[(i + 1) % 4]];
      v.push(a[0], a[1], Z, b[0], b[1], Z, a[0], a[1], 0, a[0], a[1], Z);
    }
    g.add(lines(v, 0x30343b));
    // axes at the origin (X red, Y green)
    g.add(lines([0, 0, 0.2, 40, 0, 0.2], 0xe53935), lines([0, 0, 0.2, 0, 40, 0.2], 0x43a047));
    // the real 350 bed plate under the grid, when it loads
    loadVsm(new URL('../models/bed350.vsm.gz', import.meta.url).href).then((m) => {
      if (this.size[0] !== X || this.size[1] !== Y) return;
      const plate = new THREE.Mesh(m.bed, new THREE.MeshStandardMaterial({ color: 0x8d96a3, metalness: 0.7, roughness: 0.4 }));
      plate.scale.set((X + 6) / 355, (Y + 6) / 355, 1);
      plate.position.set(X / 2, Y / 2 - 2, -0.6);
      g.add(plate);
      this.render();
    }).catch(() => {});
    this.resetCamera();
    for (const o of this.objects) this.updateObject(o);
  }

  setGrid(on) { this.showGrid = on; for (const l of this.gridLines || []) l.visible = on; this.render(); }

  // OrcaSlicer camera views (View menu, Ctrl+0..6)
  view(name) {
    const [X, Y, Z] = this.size;
    const c = new THREE.Vector3(X / 2, Y / 2, 0);
    const d = Math.max(X, Y) * 1.6;
    const pos = {
      iso: [X / 2, -Y * 0.95, Y * 0.95], top: [X / 2, Y / 2 - 0.01, d], bottom: [X / 2, Y / 2 + 0.01, -d],
      front: [X / 2, Y / 2 - d, Z / 3], rear: [X / 2, Y / 2 + d, Z / 3], left: [X / 2 - d, Y / 2, Z / 3], right: [X / 2 + d, Y / 2, Z / 3],
    }[name];
    if (!pos) return;
    if (name === 'iso') { this.resetCamera(); return; }
    this.camera.position.set(...pos);
    this.controls.target.copy(c);
    this.controls.update();
    this.render();
  }

  resetCamera() {
    const [X, Y] = this.size;
    this.camera.position.set(X / 2, -Y * 0.95, Y * 0.95);
    this.controls.target.set(X / 2, Y / 2, 0);
    this.controls.update();
    this.render();
  }

  resize() {
    const p = this.canvas.parentElement;
    const w = p.clientWidth, h = p.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  render() {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => { this.pending = false; this.renderer.render(this.scene, this.camera); });
  }

  // ------------------------------------------------------------ objects
  // Add a model. tris = Float32Array (9 numbers per triangle), already parsed.
  add(name, tris, opts = {}) {
    const src = opts.centered ? tris : centerTris(tris);
    const o = {
      id: opts.id || nextId++, name, src,
      x: opts.x ?? this.size[0] / 2, y: opts.y ?? this.size[1] / 2,
      rot: opts.rot ? opts.rot.slice() : [0, 0, 0], scale: opts.scale ?? 1, printable: opts.printable !== false,
      mesh: new THREE.Mesh(new THREE.BufferGeometry(), MAT.normal),
    };
    nextId = Math.max(nextId, o.id + 1);
    o.mesh.userData.obj = o;
    this.objGroup.add(o.mesh);
    this.objects.push(o);
    this.updateObject(o, true);
    if (opts.x === undefined) this.placeFree(o);
    this.select(o);
    this.scheduleSave();
    return o;
  }

  async addFile(name, buffer) {
    let buf = buffer;
    if (name.toLowerCase().endsWith('.gz')) {
      const s = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
      buf = await new Response(s).arrayBuffer();
      name = name.slice(0, -3);
    }
    const tris = parseMesh(name, buf);
    return this.add(name.replace(/\.(stl|obj)$/i, ''), tris);
  }

  // Recompute rotated/scaled triangles and bounds. geometry = true rebuilds the GPU mesh.
  updateObject(o, geometry = true) {
    if (geometry) {
      const w = transformTris(o.src, [o.scale, o.scale, o.scale], rotationMatrix(...o.rot));
      o.local = w.tris; o.min = w.min; o.max = w.max;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(o.local, 3));
      geo.computeVertexNormals();
      o.mesh.geometry.dispose();
      o.mesh.geometry = geo;
    }
    o.mesh.position.set(o.x, o.y, -o.min[2]);
    const [X, Y, Z] = this.size;
    const e = 0.01;
    o.outside = o.x + o.min[0] < -e || o.x + o.max[0] > X + e || o.y + o.min[1] < -e || o.y + o.max[1] > Y + e
      || o.max[2] - o.min[2] > Z + e;
    o.mesh.material = !o.printable ? MAT.unprintable : o.outside ? MAT.outside : (this.isSelected(o) ? MAT.selected : MAT.normal);
  }

  sizeOf(o) { return [0, 1, 2].map(k => o.max[k] - o.min[k]); }

  isSelected(o) { return o === this.selected || this.multi.has(o); }
  selection() { const s = new Set(this.multi); if (this.selected) s.add(this.selected); return this.objects.filter(o => s.has(o)); }
  // add = true: Ctrl+click (add to / remove from the selection)
  select(o, add = false) {
    if (add && o) {
      if (this.isSelected(o)) { this.multi.delete(o); if (this.selected === o) this.selected = [...this.multi].pop() || null; }
      else { if (this.selected) this.multi.add(this.selected); this.multi.add(o); this.selected = o; }
      for (const p of this.objects) this.updateObject(p, false);
      this.changed(false);
      return;
    }
    this.multi.clear();
    this.selected = o;
    for (const p of this.objects) this.updateObject(p, false);
    this.changed(false);
  }

  remove(o) {
    this.objGroup.remove(o.mesh);
    o.mesh.geometry.dispose();
    this.objects = this.objects.filter(p => p !== o);
    this.multi.delete(o);
    if (this.selected === o) this.selected = null;
    this.changed();
  }

  clear() { for (const o of this.objects.slice()) this.remove(o); }

  duplicate(o) {
    return this.add(o.name, o.src, { centered: true, rot: o.rot, scale: o.scale, printable: o.printable });
  }

  selectAll() {
    this.multi = new Set(this.objects);
    this.selected = this.objects[this.objects.length - 1] || null;
    for (const p of this.objects) this.updateObject(p, false);
    this.changed(false);
  }

  // Undo / redo: a snapshot is the list of objects (the triangle arrays are shared, not copied).
  snapshot() {
    return { objs: this.objects.map(o => ({ id: o.id, name: o.name, src: o.src, x: o.x, y: o.y, rot: o.rot.slice(), scale: o.scale, printable: o.printable })), sel: this.selected?.id };
  }
  restoreSnapshot(s) {
    this.restoring = true;
    const byId = new Map(this.objects.map(o => [o.id, o]));
    const keep = new Set(s.objs.map(r => r.id));
    for (const o of this.objects.slice()) if (!keep.has(o.id)) { this.objGroup.remove(o.mesh); o.mesh.geometry.dispose(); }
    this.objects = [];
    this.multi.clear();
    this.selected = null;
    for (const r of s.objs) {
      const o = byId.get(r.id);
      if (o && o.src === r.src) {
        const geo = o.scale !== r.scale || o.rot.some((v, i) => v !== r.rot[i]);
        Object.assign(o, { name: r.name, x: r.x, y: r.y, rot: r.rot.slice(), scale: r.scale, printable: r.printable });
        this.objects.push(o);
        this.updateObject(o, geo);
      } else {
        if (o) { this.objGroup.remove(o.mesh); o.mesh.geometry.dispose(); }
        this.add(r.name, r.src, { id: r.id, centered: true, x: r.x, y: r.y, rot: r.rot, scale: r.scale, printable: r.printable });
      }
    }
    this.selected = this.objects.find(o => o.id === s.sel) || null;
    for (const p of this.objects) this.updateObject(p, false);
    this.changed();
    this.restoring = false;
  }

  // Split to objects: one object for each part of the mesh that does not touch the other parts.
  split(o) {
    const t = o.src;
    const n = t.length / 9;
    const key = (i) => `${Math.round(t[i] * 1000)},${Math.round(t[i + 1] * 1000)},${Math.round(t[i + 2] * 1000)}`;
    const parent = new Int32Array(n).map((_, i) => i);
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    const owner = new Map();
    for (let f = 0; f < n; f++) {
      for (let v = 0; v < 3; v++) {
        const k = key(f * 9 + v * 3);
        const g = owner.get(k);
        if (g === undefined) owner.set(k, f);
        else { const a = find(f), b = find(g); if (a !== b) parent[a] = b; }
      }
    }
    const groups = new Map();
    for (let f = 0; f < n; f++) { const r = find(f); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(f); }
    if (groups.size < 2) return 0;
    const cx = o.x, cy = o.y;
    const made = [];
    let i = 0;
    for (const faces of groups.values()) {
      if (faces.length < 4) continue; // dust
      const out = new Float32Array(faces.length * 9);
      faces.forEach((f, j) => out.set(t.subarray(f * 9, f * 9 + 9), j * 9));
      // keep where the part is: add() moves the part's center c to 0, so the object moves by R·s·c
      const mn = [Infinity, Infinity, Infinity], mxv = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < out.length; k += 3) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], out[k + a]); mxv[a] = Math.max(mxv[a], out[k + a]); }
      const c = [0, 1, 2].map(a => (mn[a] + mxv[a]) / 2);
      const rc = transformTris(new Float32Array([...c, ...c, ...c]), [o.scale, o.scale, o.scale], rotationMatrix(...o.rot)).tris;
      const p = this.add(`${o.name}_${++i}`, out, { rot: o.rot, scale: o.scale, x: cx + rc[0], y: cy + rc[1], printable: o.printable });
      made.push(p);
    }
    this.remove(o);
    return made.length;
  }

  setTransform(o, t) {
    let geo = false;
    if (t.x !== undefined) o.x = t.x;
    if (t.y !== undefined) o.y = t.y;
    if (t.rot) { o.rot = t.rot.map(v => ((v % 360) + 360) % 360); geo = true; }
    if (t.scale !== undefined && t.scale > 0) { o.scale = t.scale; geo = true; }
    this.updateObject(o, geo);
    this.changed();
  }

  center(o) { this.setTransform(o, { x: this.size[0] / 2 - (o.min[0] + o.max[0]) / 2, y: this.size[1] / 2 - (o.min[1] + o.max[1]) / 2 }); }

  // Turn the object so its biggest flat face is on the bed. If the face that is on the bed
  // now is almost as big (80 %), the object does not turn.
  layFlat(o) {
    const t = o.local;
    const buckets = new Map();
    for (let i = 0; i < t.length; i += 9) {
      const ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], uz = t[i + 5] - t[i + 2];
      const vx = t[i + 6] - t[i], vy = t[i + 7] - t[i + 1], vz = t[i + 8] - t[i + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      if (!l) continue;
      nx /= l; ny /= l; nz /= l;
      const key = `${Math.round(nx * 50)},${Math.round(ny * 50)},${Math.round(nz * 50)}`;
      const b = buckets.get(key) || { a: 0, n: [0, 0, 0] };
      b.a += l / 2; b.n[0] += nx * l; b.n[1] += ny * l; b.n[2] += nz * l;
      buckets.set(key, b);
    }
    let best = null;
    for (const b of buckets.values()) if (!best || b.a > best.a) best = b;
    if (!best) return;
    const down = buckets.get('0,0,-50');
    if (down && down.a >= 0.8 * best.a) best = down;
    const n = new THREE.Vector3(...best.n).normalize();
    // rotation that turns n into (0,0,-1), added to the rotation the object has now
    const q = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 0, -1));
    const R = rotationMatrix(...o.rot);
    const cur = new THREE.Matrix4().set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1);
    const m = new THREE.Matrix4().makeRotationFromQuaternion(q).multiply(cur);
    const e = new THREE.Euler().setFromRotationMatrix(m, 'ZYX');
    this.setTransform(o, { rot: [e.x, e.y, e.z].map(r => Math.round(r * 180 / Math.PI * 100) / 100) });
  }

  // Find a free spot for a new object (simple grid search from the center outwards).
  placeFree(o) {
    const [X, Y] = this.size;
    const [w, d] = this.sizeOf(o);
    const others = this.objects.filter(p => p !== o);
    const free = (x, y) => others.every(p => {
      const ax0 = x + o.min[0] - 5, ax1 = x + o.max[0] + 5, ay0 = y + o.min[1] - 5, ay1 = y + o.max[1] + 5;
      return ax1 < p.x + p.min[0] || ax0 > p.x + p.max[0] || ay1 < p.y + p.min[1] || ay0 > p.y + p.max[1];
    });
    const cx = X / 2 - (o.min[0] + o.max[0]) / 2, cy = Y / 2 - (o.min[1] + o.max[1]) / 2;
    for (let r = 0; r < Math.max(X, Y); r += 10) {
      for (let a = 0; a < 360; a += r ? Math.max(5, 600 / r) : 360) {
        const x = cx + r * Math.cos(a * Math.PI / 180), y = cy + 0.6 * r * Math.sin(a * Math.PI / 180);
        if (x + o.min[0] >= 0 && x + o.max[0] <= X && y + o.min[1] >= 0 && y + o.max[1] <= Y && free(x, y)) {
          o.x = x; o.y = y; this.updateObject(o, false); return;
        }
      }
    }
    o.x = cx; o.y = cy; this.updateObject(o, false);
    void w; void d;
  }

  // Put all objects in rows, biggest first, centered on the bed.
  arrange() {
    const [X, Y] = this.size;
    const gap = 8;
    const list = this.objects.slice().sort((a, b) => (this.sizeOf(b)[1] - this.sizeOf(a)[1]));
    const rows = [];
    let row = { items: [], w: 0, d: 0 };
    for (const o of list) {
      const [w, d] = this.sizeOf(o);
      if (row.items.length && row.w + gap + w > X) { rows.push(row); row = { items: [], w: 0, d: 0 }; }
      row.items.push(o); row.w += (row.items.length > 1 ? gap : 0) + w; row.d = Math.max(row.d, d);
    }
    if (row.items.length) rows.push(row);
    const total = rows.reduce((s, r) => s + r.d, 0) + gap * (rows.length - 1);
    let y = Y / 2 + total / 2;
    for (const r of rows) {
      let x = X / 2 - r.w / 2;
      for (const o of r.items) {
        const [w] = this.sizeOf(o);
        o.x = x - o.min[0]; o.y = y - r.d / 2 - (o.min[1] + o.max[1]) / 2;
        this.updateObject(o, false);
        x += w + gap;
      }
      y -= r.d + gap;
    }
    this.changed();
  }

  // All triangles of all objects in printer coordinates (for the slicer and the STL download).
  worldTriangles(printableOnly = false, only = null) {
    const list = this.objects.filter(o => (!printableOnly || o.printable) && (!only || only.includes(o)));
    let n = 0;
    for (const o of list) n += o.local.length;
    const out = new Float32Array(n);
    let k = 0;
    for (const o of list) {
      const dz = -o.min[2];
      const t = o.local;
      for (let i = 0; i < t.length; i += 3) { out[k++] = t[i] + o.x; out[k++] = t[i + 1] + o.y; out[k++] = t[i + 2] + dz; }
    }
    return out;
  }

  downloadSTL() {
    const blob = new Blob([writeSTL(this.worldTriangles())], { type: 'model/stl' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'plate.stl';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ------------------------------------------------------------ mouse / touch
  bindPointer() {
    const c = this.canvas;
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    let drag = null, down = null;
    const ndc = (e) => {
      const r = c.getBoundingClientRect();
      return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    const onPlane = (e) => {
      this.ray.setFromCamera(ndc(e), this.camera);
      const p = new THREE.Vector3();
      return this.ray.ray.intersectPlane(plane, p) ? p : null;
    };
    c.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY };
      this.ray.setFromCamera(ndc(e), this.camera);
      const hit = this.ray.intersectObjects(this.objGroup.children, false)[0];
      if (hit && e.button === 0) {
        const o = hit.object.userData.obj;
        if (e.ctrlKey || e.metaKey || e.shiftKey) { this.select(o, true); return; }
        if (!this.isSelected(o)) this.select(o);
        const p = onPlane(e);
        if (p) {
          drag = { o, dx: o.x - p.x, dy: o.y - p.y, id: e.pointerId };
          this.controls.enabled = false;
          c.setPointerCapture(e.pointerId);
        }
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const p = onPlane(e);
      if (!p) return;
      const nx = Math.round((p.x + drag.dx) * 10) / 10, ny = Math.round((p.y + drag.dy) * 10) / 10;
      const ddx = nx - drag.o.x, ddy = ny - drag.o.y;
      // the whole selection moves together, like Orca
      for (const q of this.isSelected(drag.o) ? this.selection() : [drag.o]) { q.x += ddx; q.y += ddy; this.updateObject(q, false); }
      this.changed(false);
    });
    const up = (e) => {
      if (drag) {
        this.controls.enabled = true;
        drag = null;
        this.changed();
      } else if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4 && e.type === 'pointerup') {
        this.ray.setFromCamera(ndc(e), this.camera);
        if (!this.ray.intersectObjects(this.objGroup.children, false).length && this.selected) this.select(null);
      }
      down = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }

  // ------------------------------------------------------------ keep the plate in this browser
  db() {
    if (!this.dbp) {
      this.dbp = new Promise((res, rej) => {
        if (!('indexedDB' in window)) { rej(new Error('no IndexedDB')); return; }
        const r = indexedDB.open(DB_NAME, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('objects', { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    return this.dbp;
  }

  scheduleSave() {
    if (!this.restoring && this.onCommit && !this.commitPending) {
      this.commitPending = true;
      setTimeout(() => { this.commitPending = false; this.onCommit?.(); }, 0);
    }
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save().catch(() => {}), 400);
  }

  async save() {
    const db = await this.db();
    const tx = db.transaction('objects', 'readwrite');
    const st = tx.objectStore('objects');
    st.clear();
    for (const o of this.objects) {
      st.put({ id: o.id, name: o.name, src: o.src, x: o.x, y: o.y, rot: o.rot, scale: o.scale, printable: o.printable });
    }
    return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }

  async restore() {
    try {
      const db = await this.db();
      const rows = await new Promise((res, rej) => {
        const r = db.transaction('objects').objectStore('objects').getAll();
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
      for (const r of rows) this.add(r.name, r.src, { id: r.id, centered: true, x: r.x, y: r.y, rot: r.rot, scale: r.scale, printable: r.printable });
      this.select(null);
    } catch { /* no storage: start empty */ }
  }
}

// ---------------------------------------------------------------- page UI
export function initPrepare({ size, log, onSliced, onUpload, openFiles }) {
  let cfgSize = size.slice(); // the size printer.cfg gives (the simulated printer)
  const side = buildSidebar($('orca-side'), {
    bedSize: () => cfgSize, objectsBox: $('prep-objects-box'),
    onBed: (s) => { plate.setBedSize(s); plate.changed(false); },
  });
  const conf = side.conf;
  shared.conf = conf;
  setModelColor(conf.color);
  const plate = new Plate($('plate-view'), conf.bedSize());
  plate.scene.background.setHex(0x2b2b2f);
  conf.onChange((w) => { if (w.color) { setModelColor(conf.color); plate.render(); } });
  let slicing = false;
  let lastResult = null;
  let tool = null;
  const list = $('prep-objects');
  const num = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d);

  // Orca's object list (GUI_ObjectList): Plate 1 > objects (name, printable check box, filament), then "Outside"
  let plateRowOn = false;
  let treeOpen = true;
  function renderList() {
    list.textContent = '';
    const q = ($('prep-osearch')?.value || '').trim().toLowerCase();
    const row = (cls, depth) => { const li = document.createElement('li'); li.className = cls; li.style.paddingLeft = (6 + depth * 16) + 'px'; return li; };
    const span = (cls, text) => { const e = document.createElement('span'); e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const objRow = (o) => {
      const li = row('ot-obj' + (plate.isSelected(o) && !plateRowOn ? ' on' : '') + (o.outside ? ' outside' : '') + (o.printable ? '' : ' np'), 1);
      const s = plate.sizeOf(o);
      const name = span('n', o.name);
      name.title = `${o.name}\n${num(s[0])} × ${num(s[1])} × ${num(s[2])} mm` + (o.outside ? '\nOutside the build volume' : '');
      const pr = document.createElement('input'); pr.type = 'checkbox'; pr.checked = o.printable; pr.className = 'ot-pr';
      pr.title = 'Printable (V): a non-printable object stays on the plate but is not sliced';
      pr.addEventListener('click', (e) => e.stopPropagation());
      pr.addEventListener('change', () => { o.printable = pr.checked; plate.updateObject(o, false); plate.changed(); });
      const fil = span('obj-fil', '1'); fil.title = 'Filament 1'; fil.style.background = conf.color;
      li.append(name, pr, fil);
      li.addEventListener('click', (e) => { plateRowOn = false; side.showPlate(false); plate.select(o, e.ctrlKey || e.metaKey || e.shiftKey); });
      li.addEventListener('dblclick', () => renameObject(o));
      return li;
    };
    const inside = plate.objects.filter(o => !o.outside && (!q || o.name.toLowerCase().includes(q)));
    const outside = plate.objects.filter(o => o.outside && (!q || o.name.toLowerCase().includes(q)));
    const pl = row('ot-plate' + (plateRowOn ? ' on' : ''), 0);
    const tw = span('ot-tw', treeOpen ? '▾' : '▸');
    tw.addEventListener('click', (e) => { e.stopPropagation(); treeOpen = !treeOpen; renderList(); });
    pl.append(tw, span('n', plateName));
    pl.addEventListener('click', () => { plateRowOn = true; plate.select(null); side.showPlate(true); renderList(); });
    list.appendChild(pl);
    if (treeOpen) for (const o of inside) list.appendChild(objRow(o));
    const out = row('ot-plate', 0);
    out.append(span('ot-tw', outside.length ? '▾' : '▸'), span('n', 'Outside'));
    list.appendChild(out);
    for (const o of outside) list.appendChild(objRow(o));
    $('prep-empty').hidden = plate.objects.length > 0;
  }
  function renameObject(o) {
    const n = prompt('Object name', o.name);
    if (n && n.trim()) { o.name = n.trim(); plate.changed(); }
  }

  // Orca's gizmo panel: Move / Rotate / Scale for the selected object
  function renderForm() {
    const o = plate.selected;
    for (const b of document.querySelectorAll('#prep-toolbar [data-tool]')) b.classList.toggle('on', b.dataset.tool === tool && !!o);
    $('prep-obj-card').hidden = !o || !tool;
    if (!o || !tool) return;
    $('tf-tool').textContent = tool[0].toUpperCase() + tool.slice(1);
    for (const r of document.querySelectorAll('#prep-obj-card [data-for]')) r.hidden = r.dataset.for !== tool;
    $('tf-name').textContent = o.name;
    const set = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v; };
    set('tf-x', num(o.x + (o.min[0] + o.max[0]) / 2));
    set('tf-y', num(o.y + (o.min[1] + o.max[1]) / 2));
    set('tf-rx', num(o.rot[0], 2)); set('tf-ry', num(o.rot[1], 2)); set('tf-rz', num(o.rot[2], 2));
    set('tf-scale', num(o.scale * 100));
    const s = plate.sizeOf(o);
    set('tf-sx', num(s[0])); set('tf-sy', num(s[1])); set('tf-sz', num(s[2]));
    $('tf-size').textContent = '';
  }
  function setTool(t) {
    tool = tool === t ? null : t;
    if (tool && !plate.selected && plate.objects.length === 1) plate.select(plate.objects[0]);
    renderForm();
  }
  for (const b of document.querySelectorAll('#prep-toolbar [data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));

  function renderStatus() {
    let tris = 0, out = 0;
    for (const o of plate.objects) { tris += o.src.length / 9; if (o.outside && o.printable) out++; }
    const st = $('prep-status');
    st.textContent = plate.objects.length
      ? `${plate.objects.length} object(s), ${tris.toLocaleString()} triangles.` + (out ? ` ${out} object(s) outside the build volume (orange). Move or scale them.` : '')
      : '';
    st.classList.toggle('warn', out > 0);
    $('prep-bedsize').textContent = `${plate.size[0]} × ${plate.size[1]} × ${plate.size[2]} mm`;
    const none = !plate.objects.length;
    for (const id of ['prep-arrange', 'prep-dl', 'prep-clear', 'prep-orient', 'prep-plate-close', 'prep-plate-arrange', 'prep-plate-orient']) $(id).disabled = none;
    if (locked) for (const id of ['prep-arrange', 'prep-orient', 'prep-plate-arrange', 'prep-plate-orient']) $(id).disabled = true;
    $('tf-flat').disabled = !plate.selected;
    $('prep-more').disabled = $('prep-fewer').disabled = !plate.selected;
    $('prep-split').disabled = plate.selection().length !== 1;
    const printable = plate.objects.filter(o => o.printable).length;
    $('prep-slice').disabled = !printable || out > 0 || slicing;
    $('prep-slice').title = out ? 'Some objects are outside the build volume' : (!printable && !none ? 'No printable object on the plate' : '');
    $('prep-plate-name').textContent = plateName;
    topbar?.refresh();
  }

  plate.onChange(() => { if (!plate.selected) tool = tool && plate.objects.length ? tool : null; renderList(); renderForm(); renderStatus(); });

  // centre-based move: the inputs show the centre of the object
  const val = (id) => parseFloat($(id).value);
  const apply = (fn) => () => { const o = plate.selected; if (o) fn(o); };
  $('tf-x').addEventListener('change', apply(o => { if (!isNaN(val('tf-x'))) plate.setTransform(o, { x: val('tf-x') - (o.min[0] + o.max[0]) / 2 }); }));
  $('tf-y').addEventListener('change', apply(o => { if (!isNaN(val('tf-y'))) plate.setTransform(o, { y: val('tf-y') - (o.min[1] + o.max[1]) / 2 }); }));
  for (const id of ['tf-rx', 'tf-ry', 'tf-rz']) {
    $(id).addEventListener('change', apply(o => {
      const cx = o.x + (o.min[0] + o.max[0]) / 2, cy = o.y + (o.min[1] + o.max[1]) / 2;
      plate.setTransform(o, { rot: [val('tf-rx') || 0, val('tf-ry') || 0, val('tf-rz') || 0] });
      plate.setTransform(o, { x: cx - (o.min[0] + o.max[0]) / 2, y: cy - (o.min[1] + o.max[1]) / 2 });
    }));
  }
  const scaleTo = (o, s) => {
    if (!(s > 0)) return;
    const cx = o.x + (o.min[0] + o.max[0]) / 2, cy = o.y + (o.min[1] + o.max[1]) / 2;
    plate.setTransform(o, { scale: s });
    plate.setTransform(o, { x: cx - (o.min[0] + o.max[0]) / 2, y: cy - (o.min[1] + o.max[1]) / 2 });
  };
  $('tf-scale').addEventListener('change', apply(o => scaleTo(o, val('tf-scale') / 100)));
  ['tf-sx', 'tf-sy', 'tf-sz'].forEach((id, k) => $(id).addEventListener('change', apply(o => {
    const cur = plate.sizeOf(o)[k];
    if (cur > 0 && val(id) > 0) scaleTo(o, o.scale * val(id) / cur);
  })));
  $('tf-center').addEventListener('click', apply(o => plate.center(o)));
  $('tf-flat').addEventListener('click', apply(o => plate.layFlat(o)));
  const orient = (all) => { for (const o of !all && plate.selection().length ? plate.selection() : plate.objects.slice()) plate.layFlat(o); };
  $('prep-orient').addEventListener('click', () => orient(false));
  $('tf-dup').addEventListener('click', apply(o => plate.duplicate(o)));
  $('tf-del').addEventListener('click', () => api.deleteSelected());
  $('prep-arrange').addEventListener('click', () => plate.arrange());
  $('prep-clear').addEventListener('click', () => plate.clear());
  $('prep-dl').addEventListener('click', () => plate.downloadSTL());
  // OrcaSlicer plate keys (Shortcuts.cpp, PLATER): Delete, M, R, S, F, A / Shift+A, Q / Shift+Q, + / -, V, Esc, Tab, Shift+Tab
  document.addEventListener('keydown', (e) => {
    if (!$('page-prepare').classList.contains('active')) return;
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('.odlg-back, .omenu')) return;
    const k = e.key.toLowerCase();
    if ((e.key === 'Delete' || e.key === 'Backspace') && plate.selection().length) api.deleteSelected();
    else if (k === 'm') setTool('move');
    else if (k === 'r') setTool('rotate');
    else if (k === 's') setTool('scale');
    else if (k === 'f' && plate.selected) plate.layFlat(plate.selected);
    else if (k === 'a' && plate.objects.length && !locked) plate.arrange();
    else if (k === 'q' && plate.objects.length && !locked) orient(e.shiftKey);
    else if ((e.key === '+' || e.key === '=') && plate.selected) addInstance();
    else if (e.key === '-' && plate.selected) removeInstance();
    else if (k === 'v' && plate.selection().length) { const on = !plate.selection().every(o => o.printable); for (const o of plate.selection()) { o.printable = on; plate.updateObject(o, false); } plate.changed(); }
    else if (e.key === 'Escape') { tool = null; plate.select(null); }
    else if (e.key === 'Tab' && e.shiftKey) document.body.classList.toggle('oside-hidden');
    else if (e.key === 'Tab') { location.hash = '#preview'; }
    else return;
    e.preventDefault();
  });

  async function addFiles(files) {
    for (const f of files) {
      try {
        if (/\.3mf$/i.test(f.name)) { await open3mf(f, { project: !plate.objects.length }); continue; }
        const o = await plate.addFile(f.name, await f.arrayBuffer());
        log?.(`Prepare: added ${o.name} (${(o.src.length / 9).toLocaleString()} triangles)`);
      } catch (e) {
        $('prep-status').textContent = `${f.name}: ${e.message}`;
        $('prep-status').classList.add('warn');
      }
    }
  }
  $('prep-open').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });

  // sample models (same list as the sample prints)
  fetch('prints/index.json').then(r => r.json()).then((items) => {
    const sel = $('prep-sample');
    for (const it of items) {
      if (!it.stl) continue;
      const op = document.createElement('option');
      op.value = it.stl;
      op.textContent = `${it.name} (${it.license})`;
      sel.appendChild(op);
    }
  }).catch(() => {});
  $('prep-sample').addEventListener('change', async (e) => {
    const sel = e.target;
    const url = sel.value;
    if (!url) return;
    const label = sel.selectedOptions[0].textContent.replace(/ \(.*\)$/, '');
    sel.disabled = true;
    $('prep-status').textContent = `Loading ${label}…`;
    try {
      const res = await fetch('prints/' + url);
      if (!res.ok) throw new Error('download failed (' + res.status + ')');
      const o = await plate.addFile(url.split('/').pop(), await res.arrayBuffer());
      o.name = label;
      plate.changed();
    } catch (err) {
      $('prep-status').textContent = `${label}: ${err.message}`;
    }
    sel.disabled = false;
    sel.value = '';
  });

  // ---------------------------------------------------------------- slicing
  function runSlice(tris, opts) {
    return new Promise((resolve, reject) => {
      let worker;
      try { worker = new Worker(new URL('./slicer/worker.js', import.meta.url), { type: 'module' }); } catch { worker = null; }
      const onMsg = (d) => {
        if (d.progress !== undefined) { $('slice-bar').style.width = (d.progress * 100).toFixed(0) + '%'; $('slice-msg').textContent = d.msg; }
        if (d.error) { worker?.terminate(); reject(new Error(d.error)); }
        if (d.done) { worker?.terminate(); resolve(d); }
      };
      if (worker) {
        worker.onmessage = (e) => onMsg(e.data);
        worker.onerror = async (e) => {
          // module workers not supported: slice on the page instead
          e.preventDefault?.();
          worker.terminate();
          try {
            const { slice } = await import('./slicer/slicer.js');
            const r = slice(tris, opts, (p, msg) => onMsg({ progress: p, msg }));
            resolve({ done: true, ...r });
          } catch (err) { reject(err); }
        };
        worker.postMessage({ tris, settings: opts });
      } else {
        import('./slicer/slicer.js').then(({ slice }) => resolve({ done: true, ...slice(tris, opts, () => {}) })).catch(reject);
      }
    });
  }
  // Slice (MainFrame "Slice plate" / "Slice all": one plate in the browser, so both slice the plate)
  async function doSlice() {
    if (slicing || $('prep-slice').disabled) return null;
    const objs = plate.objects.filter(o => o.printable);
    if (!objs.length) return null;
    slicing = true;
    renderStatus();
    $('slice-box').hidden = false;
    $('slice-actions').hidden = true;
    $('slice-stats').textContent = '';
    $('slice-bar').style.width = '0%';
    $('slice-msg').textContent = 'Starting…';
    $('slice-msg').classList.remove('warn');
    const names = objs.map(o => o.name);
    const full = conf.full();
    const settings = toEngine(full);
    const opts = { ...settings, bedSize: plate.size, objectNames: names.join(', ') };
    try {
      const r = await runSlice(plate.worldTriangles(true), opts);
      // Orca's default file name format: {input_filename_base}_{filament_type[0]}_{print_time}.gcode
      const base = (projectName !== 'Untitled' ? projectName : names.length === 1 ? names[0] : `plate_${names.length}_objects`).replace(/[^\w.-]+/g, '_');
      const name = `${base}_${settings.material}_${fmtTime(r.stats.estSeconds).replace(/\s+/g, '')}.gcode`;
      const gcode = r.gcode + configBlock(full);
      lastResult = { name, gcode, stats: r.stats };
      const st = r.stats;
      $('slice-msg').textContent = `Sliced in ${(st.sliceMs / 1000).toFixed(1)} s. Use Print (send to the simulated printer) or Export G-code file.`;
      const dl = $('slice-stats');
      for (const [k, v] of [['Layers', st.layers], ['Height', st.height.toFixed(2) + ' mm'],
        ['Filament', `${(st.filamentMm / 1000).toFixed(2)} m · ${st.grams.toFixed(1)} g`],
        ['Move time', fmtTime(st.estSeconds) + ' (no heating, homing, or acceleration)'], ['G-code lines', st.lines.toLocaleString()]]) {
        const dt = document.createElement('dt'); dt.textContent = k;
        const dd = document.createElement('dd'); dd.textContent = v;
        dl.append(dt, dd);
      }
      $('slice-actions').hidden = false;
      onSliced?.(name, gcode);
      log?.(`Prepare: sliced ${names.join(', ')} with ${conf.sel.process} / ${conf.sel.filament}: ${st.layers} layers, ${(st.filamentMm / 1000).toFixed(2)} m filament`);
    } catch (e) {
      $('slice-msg').textContent = 'Slicing failed: ' + e.message;
      $('slice-msg').classList.add('warn');
    }
    slicing = false;
    renderStatus();
    return lastResult;
  }
  $('prep-slice').addEventListener('click', () => doSlice());
  $('slice-files').addEventListener('click', () => api.print());
  $('slice-files').textContent = 'Print';
  $('slice-dl').textContent = 'Export G-code file';
  $('slice-dl').addEventListener('click', () => api.exportGcode());
  // the plate or the settings changed: the old slice result is out of date
  plate.onChange((saved) => { if (saved && lastResult && !slicing) { lastResult = null; $('slice-box').hidden = true; topbar?.refresh(); } });
  conf.onChange((w) => { if ((w.key || w.preset || w.bed) && lastResult && !slicing) { lastResult = null; $('slice-box').hidden = true; topbar?.refresh(); } });

  // ---------------------------------------------------------------- files
  const save = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const pick = (accept, multiple = false) => new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple;
    i.addEventListener('change', () => res([...i.files]));
    i.click();
  });
  const fileBase = () => projectName.replace(/[^\w.-]+/g, '_') || 'Untitled';
  const toast = (msg, warn) => { const st = $('prep-status'); st.textContent = msg; st.classList.toggle('warn', !!warn); clearTimeout(toast.t); toast.t = setTimeout(renderStatus, 6000); };
  const objsFor3mf = () => plate.objects.map(o => ({ name: o.name, tris: o.local, tx: o.x, ty: o.y, tz: -o.min[2], printable: o.printable }));
  async function saveProject(as = false) {
    if (!plate.objects.length) return;
    if (as || projectName === 'Untitled') {
      const n = await askText('Save Project as', 'Project name', projectName === 'Untitled' ? (plate.objects[0]?.name || 'Untitled') : projectName);
      if (!n) return;
      projectName = n;
    }
    save(await write3mf(objsFor3mf(), { config: conf.full(), title: projectName }), fileBase() + '.3mf');
    dirty = false;
    storeProject();
    addRecent(projectName);
    renderStatus();
    toast(`Saved "${fileBase()}.3mf" to your downloads. Open it here (File > Open Project) or in desktop OrcaSlicer.`);
  }
  // Open a 3MF: objects, and the settings inside (Metadata/project_settings.config), like Orca's "Open Project"
  async function open3mf(file, { project = true } = {}) {
    let r;
    try { r = await read3mf(await file.arrayBuffer()); } catch (e) { toast(`${file.name}: ${e.message}`, true); return; }
    if (project) { plate.clear(); projectName = file.name.replace(/(\.gcode)?\.3mf$/i, ''); }
    for (const o of r.objects) {
      let mn = [Infinity, Infinity], mx = [-Infinity, -Infinity];
      for (let k = 0; k < o.tris.length; k += 3) { mn = [Math.min(mn[0], o.tris[k]), Math.min(mn[1], o.tris[k + 1])]; mx = [Math.max(mx[0], o.tris[k]), Math.max(mx[1], o.tris[k + 1])]; }
      const p = plate.add(o.name, o.tris, { x: (mn[0] + mx[0]) / 2, y: (mn[1] + mx[1]) / 2, printable: o.printable });
      void p;
    }
    let note = '';
    if (project && r.config) note = applyProjectConfig(r.config);
    plate.select(null);
    plate.changed();
    storeProject();
    if (project) addRecent(projectName);
    setTimeout(() => { dirty = false; renderStatus(); }, 0);
    renderStatus();
    toast(`Opened ${file.name}: ${r.objects.length} object(s).${note}`);
  }
  function applyProjectConfig(cfg) {
    const kindOf = {};
    for (const kind of ['printer', 'filament', 'process']) for (const pg of TABS[kind]) for (const g of pg.groups) for (const ln of g.lines) for (const k of ln.keys) kindOf[k] = kind;
    const first = (v) => Array.isArray(v) ? v[0] : v;
    const sel = { printer: first(cfg.printer_settings_id), filament: first(cfg.filament_settings_id), process: first(cfg.print_settings_id) };
    const found = [];
    for (const kind of ['printer', 'filament', 'process']) if (conf.exists(kind, sel[kind])) { conf.sel[kind] = sel[kind]; found.push(sel[kind]); }
    let n = 0;
    for (const [k, v] of Object.entries(cfg)) {
      const kind = kindOf[k];
      if (!kind || !(k in OPTS) || /^(compatible_|inherits|.*_settings_id$)/.test(k)) continue;
      const val = Array.isArray(v) && v.length === 1 && !/s$/.test(OPTS[k].type) ? v[0] : v;
      if (JSON.stringify(val) === JSON.stringify(conf.get(kind, k)) || String(val) === String(conf.get(kind, k))) continue;
      conf.editsOf(kind)[k] = val; n++;
    }
    if (cfg.curr_bed_type) conf.bed = first(cfg.curr_bed_type);
    if (cfg.filament_colour) conf.color = String(first(cfg.filament_colour)).slice(0, 7);
    conf.changed({ preset: true, kind: 'printer' });
    return ` Settings: ${found.length ? found.join(' / ') : 'presets not known here, kept yours'}; ${n} changed value(s) loaded.`;
  }
  function exportStls() {
    for (const o of plate.objects) save(new Blob([writeSTL(plate.worldTriangles(false, [o]))], { type: 'model/stl' }), o.name.replace(/[^\w.-]+/g, '_') + '.stl');
  }
  async function exportPresetBundle() {
    const files = [];
    for (const kind of ['printer', 'filament', 'process']) {
      const j = conf.exportJson(kind);
      const dir = kind === 'printer' ? 'printer' : kind;
      files.push({ name: `${dir}/${j.name}.json`, data: JSON.stringify(j, null, 4) });
    }
    files.push({ name: 'bundle_structure.json', data: JSON.stringify({ bundle_id: 'voron_sim_' + Date.now(), bundle_type: 'printer config bundle', printer_config: [files[0].name], filament_config: [files[1].name], process_config: [files[2].name], version: '02.05.04.00' }, null, 4) });
    save(await zip(files), 'Voron_Sim_presets.orca_printer');
  }
  async function importConfigs() {
    const list = await pick('.json,.orca_printer,.orca_filament,.zip,.ini', true);
    let msg = [];
    for (const f of list) {
      try {
        if (/\.json$/i.test(f.name)) { const r = conf.importJson(JSON.parse(await f.text())); msg.push(`${r.name} (${r.count} values)`); }
        else {
          const z = await unzip(await f.arrayBuffer());
          for (const [n, d] of z) if (/\.json$/i.test(n) && !/bundle_structure/.test(n)) { try { const r = conf.importJson(JSON.parse(new TextDecoder().decode(d))); msg.push(r.name); } catch { /* not a preset */ } }
        }
      } catch (e) { msg.push(`${f.name}: ${e.message}`); }
    }
    if (msg.length) toast('Imported: ' + msg.join(', '));
  }
  async function importZip() {
    const [f] = await pick('.zip');
    if (!f) return;
    try {
      const z = await unzip(await f.arrayBuffer());
      const files = [...z].filter(([n]) => /\.(stl|obj|3mf)$/i.test(n)).map(([n, d]) => new File([d], n.split('/').pop()));
      if (!files.length) { toast('No STL / OBJ / 3MF inside this ZIP file.', true); return; }
      await addFiles(files);
    } catch (e) { toast(`${f.name}: ${e.message}`, true); }
  }

  // ---------------------------------------------------------------- "Print": Send G-code to printer host (PrintHostSendDialog)
  function printDialog() {
    if (!lastResult) return;
    const d = orcaDialog('Send G-code to printer host', { width: 520 });
    const p = document.createElement('p'); p.textContent = 'Upload to Printer Host with the following filename:';
    const inp = document.createElement('input'); inp.type = 'text'; inp.value = lastResult.name; inp.className = 'osmall-in';
    const hint = document.createElement('p'); hint.className = 'muted'; hint.textContent = 'Use forward slashes ( / ) as a directory separator if needed.';
    const host = document.createElement('p'); host.className = 'muted';
    host.textContent = 'Printer host: the simulated Voron (Klipper + Moonraker in this browser). The file goes to its G-code files.';
    const lab = document.createElement('label'); lab.className = 'osmall-chk';
    const chk = document.createElement('input'); chk.type = 'checkbox'; chk.checked = localStorage.getItem('voronsim.switchDevice') !== '0';
    lab.append(chk, document.createTextNode(' Switch to Device tab after upload.'));
    d.box.append(p, inp, hint, host, lab);
    const go = (print) => (close) => {
      let name = inp.value.trim() || lastResult.name;
      if (!/\.gcode$/i.test(name) && !confirm(`Upload filename doesn't end with ".gcode". Do you wish to continue?`)) return;
      name = name.replace(/^\/+/, '');
      localStorage.setItem('voronsim.switchDevice', chk.checked ? '1' : '0');
      close();
      onUpload?.(name, lastResult.gcode, { print, switchTab: chk.checked });
      log?.(`Prepare: uploaded ${name} to the simulated printer` + (print ? ' and started the print' : ''));
    };
    d.button('Upload', go(false), true);
    d.button('Upload and Print', go(true));
    d.button('Cancel', (close) => close());
    inp.focus(); inp.select();
  }

  // ---------------------------------------------------------------- instances, plate icons
  function addInstance() { const o = plate.selected; if (o) plate.duplicate(o); }
  function removeInstance() {
    const o = plate.selected;
    if (!o) return;
    const twin = plate.objects.filter(p => p !== o && p.src === o.src).pop();
    if (twin) plate.remove(twin); else toast('This object has only one instance.', true);
  }
  $('prep-more').addEventListener('click', addInstance);
  $('prep-fewer').addEventListener('click', removeInstance);
  $('prep-split').addEventListener('click', () => {
    const o = plate.selection()[0];
    if (!o) return;
    const n = plate.split(o);
    toast(n ? `Split "${o.name}" into ${n} objects.` : 'This object has only one part. Nothing to split.', !n);
  });
  $('prep-plate-close').addEventListener('click', () => plate.clear());
  $('prep-plate-arrange').addEventListener('click', () => plate.arrange());
  $('prep-plate-orient').addEventListener('click', () => orient(true));
  $('prep-plate-lock').addEventListener('click', () => { locked = !locked; $('prep-plate-lock').firstChild.src = `img/orca/plate_${locked ? 'locked' : 'unlocked'}.svg`; storeProject(); renderStatus(); });
  $('prep-plate-settings').addEventListener('click', () => { plateRowOn = true; plate.select(null); side.showPlate(true); renderList(); });
  $('prep-plate-rename').addEventListener('click', async () => { const n = await askText('Edit plate name', 'Plate name', plateName); if (n) { plateName = n; storeProject(); renderList(); renderStatus(); } });
  $('prep-osearch').addEventListener('input', renderList);
  $('prep-addplate').title = 'Add plate: the browser version has one plate';

  // ---------------------------------------------------------------- undo / redo (Orca: Ctrl+Z / Ctrl+Y, top bar arrows)
  let hist = [], at = -1, histOn = false;
  plate.onCommit = () => {
    if (!histOn) return;
    hist = hist.slice(0, at + 1);
    hist.push(plate.snapshot());
    if (hist.length > 60) hist.shift();
    at = hist.length - 1;
    dirty = true;
    storeProject();
    topbar?.refresh();
  };
  const goHist = (d) => {
    const n = at + d;
    if (n < 0 || n >= hist.length) return;
    at = n;
    histOn = false;
    plate.restoreSnapshot(hist[at]);
    histOn = true;
    dirty = true;
    topbar?.refresh();
  };

  // ---------------------------------------------------------------- project name, recent files (kept in this browser)
  const PKEY = 'voronsim.prepare';
  let projectName = 'Untitled', plateName = 'Plate 1', locked = false, dirty = false, recent = [];
  try { const j = JSON.parse(localStorage.getItem(PKEY) || '{}'); projectName = j.name || projectName; plateName = j.plate || plateName; locked = !!j.locked; recent = j.recent || []; } catch { /* ignore */ }
  $('prep-plate-lock').firstChild.src = `img/orca/plate_${locked ? 'locked' : 'unlocked'}.svg`;
  function storeProject() { try { localStorage.setItem(PKEY, JSON.stringify({ name: projectName, plate: plateName, locked, recent })); } catch { /* private mode */ } }
  function addRecent(n) { recent = [{ name: n, at: Date.now() }, ...recent.filter(r => r.name !== n)].slice(0, 10); storeProject(); }
  let clipboard = [];

  // everything the top bar (File / Edit / View menus, buttons, keys) can do on this page
  const api = {
    active: () => document.body.classList.contains('mode-orca'),
    hasObjects: () => plate.objects.length > 0,
    hasSelection: () => plate.selection().length > 0,
    hasClipboard: () => clipboard.length > 0,
    hasGcode: () => !!lastResult,
    canSlice: () => !$('prep-slice').disabled,
    sliceTip: () => $('prep-slice').title,
    canUndo: () => at > 0, canRedo: () => at < hist.length - 1,
    undo: () => goHist(-1), redo: () => goHist(1),
    projectName: () => projectName, dirty: () => dirty && plate.objects.length > 0,
    recent: () => recent,
    newProject: () => { if (plate.objects.length && dirty && !confirm('Start a new project? Objects on the plate that you did not save are removed.')) return; plate.clear(); projectName = 'Untitled'; plateName = 'Plate 1'; dirty = false; storeProject(); renderList(); renderStatus(); },
    openProject: async () => { const [f] = await pick('.3mf'); if (f) open3mf(f); },
    openRecent: () => toast('A browser cannot open a file again by its name. Use File > Open Project and pick the file.', true),
    saveProject: () => saveProject(false), saveProjectAs: () => saveProject(true),
    publish3mf: () => saveProject(true),
    importModel: async () => { const l = await pick('.stl,.obj,.3mf,.gz', true); if (l.length) addFiles(l); },
    importZip, importConfigs,
    exportStl: () => plate.downloadSTL(), exportStls,
    exportGeneric3mf: async () => save(await write3mf(objsFor3mf(), { title: projectName }), fileBase() + '_generic.3mf'),
    exportGcode: () => { if (lastResult) { save(new Blob([lastResult.gcode], { type: 'text/plain' }), lastResult.name); log?.(`Prepare: exported ${lastResult.name}`); } },
    exportPresetBundle,
    cut: () => { api.copy(); api.deleteSelected(); },
    copy: () => { clipboard = plate.selection().map(o => ({ name: o.name, src: o.src, rot: o.rot.slice(), scale: o.scale, printable: o.printable })); topbar?.refresh(); },
    paste: () => { for (const c of clipboard) plate.add(c.name, c.src, { centered: true, rot: c.rot, scale: c.scale, printable: c.printable }); },
    deleteSelected: () => { const l = plate.selection(); for (const o of l) plate.remove(o); },
    deleteAll: () => plate.clear(),
    cloneSelected: async () => {
      const l = plate.selection();
      if (!l.length) return;
      const n = parseInt(await askText('Clone', 'Number of copies', '1'), 10);
      if (!(n > 0)) return;
      for (let i = 0; i < Math.min(n, 50); i++) for (const o of l) plate.duplicate(o);
    },
    selectAll: () => plate.selectAll(),
    deselectAll: () => plate.select(null),
    view: (n) => plate.view(n),
    toggle: (name, flip, value) => {
      if (name === 'grid') { if (flip) plate.setGrid(plate.showGrid === false); return plate.showGrid !== false; }
      return undefined;
    },
    shortcuts: () => shortcutsDialog(),
    about: () => aboutDialog(),
    updates: () => window.open('https://github.com/3dpcommunitee/voron-sim', '_blank', 'noopener'),
    calibGuide: () => window.open('https://www.orcaslicer.com/wiki/calibration_guide', '_blank', 'noopener'),
    slice: () => doSlice(),
    print: () => { if (lastResult) printDialog(); },
  };
  let topbar = null;
  plate.restore().then(() => { plate.changed(false); hist = [plate.snapshot()]; at = 0; histOn = true; topbar?.refresh(); });
  renderStatus();
  const sideEl = $('orca-side');
  return {
    plate, addFiles, conf, api,
    setTopbar: (t) => { topbar = t; renderStatus(); },
    show: () => {
      // the Orca sidebar is shared by Prepare and Preview
      const ws = $('page-prepare').querySelector('.orca-ws');
      if (sideEl.parentElement !== ws) ws.prepend(sideEl);
      plate.resize();
    },
    // printer.cfg changed: the plate keeps the size of the printer preset (like Orca); the sidebar warns if they differ
    // When the simulated printer changes size (Machine page: 250 / 300 / 350), pick the matching Orca printer preset.
    setBedSize: (s) => {
      const changed = Math.round(s[0]) !== Math.round(cfgSize[0]) || Math.round(s[1]) !== Math.round(cfgSize[1]);
      cfgSize = s.slice();
      if (changed) {
        const nozzle = conf.get('printer', 'nozzle_diameter');
        const name = `Voron 2.4 ${Math.round(s[0])} ${nozzle} nozzle`;
        if (conf.exists('printer', name) && conf.sel.printer !== name) { conf.select('printer', name); return; }
      }
      side.refresh();
    },
  };
}

// ---------------------------------------------------------------- small Orca-style windows
function askText(title, label, value) {
  return new Promise((res) => {
    let done = false;
    const d = orcaDialog(title, { width: 400, onClose: () => { if (!done) res(null); } });
    const l = document.createElement('label'); l.className = 'osmall-lab'; l.textContent = label;
    const i = document.createElement('input'); i.type = 'text'; i.value = value ?? ''; i.className = 'osmall-in';
    d.box.append(l, i);
    const ok = (close) => { done = true; const v = i.value.trim(); close(); res(v || null); };
    d.button('OK', ok, true);
    d.button('Cancel', (close) => close());
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(d.close); });
    setTimeout(() => { i.focus(); i.select(); }, 0);
  });
}
function shortcutsDialog() {
  const d = orcaDialog('Keyboard Shortcuts', { width: 620 });
  for (const [group, rows] of SHORTCUTS) {
    const h = document.createElement('div'); h.className = 'ocmp-h'; h.textContent = group;
    const t = document.createElement('table'); t.className = 'ocmp';
    for (const [what, key] of rows) {
      const tr = document.createElement('tr');
      const a = document.createElement('td'); a.className = 'mono'; a.textContent = key;
      const b = document.createElement('td'); b.textContent = what;
      tr.append(a, b); t.append(tr);
    }
    d.box.append(h, t);
  }
  d.button('Close', (close) => close(), true);
}
function aboutDialog() {
  const d = orcaDialog('About', { width: 460 });
  const p = document.createElement('div');
  p.innerHTML = '<p><b>Voron Sim</b>: a free browser simulator of a Voron 2.4 with an OrcaSlicer look.</p>'
    + '<p>Screens, menus, option names, presets and icons are from <a href="https://github.com/OrcaSlicer/OrcaSlicer" target="_blank" rel="noopener">OrcaSlicer</a> v2.5.4 (AGPL-3.0). The slicer engine here is a small JavaScript slicer, not libslic3r.</p>'
    + '<p><a href="https://github.com/3dpcommunitee/voron-sim" target="_blank" rel="noopener">Source code on GitHub</a></p>';
  d.box.append(p);
  d.button('OK', (close) => close(), true);
}
