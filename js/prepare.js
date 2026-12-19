// "Prepare" page: an OrcaSlicer-style build plate. Load STL/OBJ models, move, rotate and
// scale them on the bed. The slicer (next update) reads plate.worldTriangles().
import * as THREE from '../vendor/three.bundle.min.js';
import { parseMesh, writeSTL, rotationMatrix, transformTris, centerTris } from './mesh-io.js';
import { loadVsm } from './model-loader.js';
import { buildSidebar } from './orca/sidebar.js';
import { toEngine, configBlock } from './orca/orca-ui.js';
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
};

let nextId = 1;

export class Plate {
  constructor(canvas, size = [350, 350, 310]) {
    this.canvas = canvas;
    this.objects = [];
    this.selected = null;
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
    g.add(lines(minor, 0x3a3e46), lines(major, 0x575c66));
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
      rot: opts.rot ? opts.rot.slice() : [0, 0, 0], scale: opts.scale ?? 1,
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
    o.mesh.material = o.outside ? MAT.outside : (o === this.selected ? MAT.selected : MAT.normal);
  }

  sizeOf(o) { return [0, 1, 2].map(k => o.max[k] - o.min[k]); }

  select(o) {
    this.selected = o;
    for (const p of this.objects) this.updateObject(p, false);
    this.changed(false);
  }

  remove(o) {
    this.objGroup.remove(o.mesh);
    o.mesh.geometry.dispose();
    this.objects = this.objects.filter(p => p !== o);
    if (this.selected === o) this.selected = null;
    this.changed();
  }

  clear() { for (const o of this.objects.slice()) this.remove(o); }

  duplicate(o) {
    return this.add(o.name, o.src, { centered: true, rot: o.rot, scale: o.scale });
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
  worldTriangles() {
    let n = 0;
    for (const o of this.objects) n += o.local.length;
    const out = new Float32Array(n);
    let k = 0;
    for (const o of this.objects) {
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
        if (this.selected !== o) this.select(o);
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
      drag.o.x = Math.round((p.x + drag.dx) * 10) / 10;
      drag.o.y = Math.round((p.y + drag.dy) * 10) / 10;
      this.updateObject(drag.o, false);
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
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save().catch(() => {}), 400);
  }

  async save() {
    const db = await this.db();
    const tx = db.transaction('objects', 'readwrite');
    const st = tx.objectStore('objects');
    st.clear();
    for (const o of this.objects) {
      st.put({ id: o.id, name: o.name, src: o.src, x: o.x, y: o.y, rot: o.rot, scale: o.scale });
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
      for (const r of rows) this.add(r.name, r.src, { id: r.id, centered: true, x: r.x, y: r.y, rot: r.rot, scale: r.scale });
      this.select(null);
    } catch { /* no storage: start empty */ }
  }
}

// ---------------------------------------------------------------- page UI
export function initPrepare({ size, log, onSliced, openFiles }) {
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

  function renderList() {
    list.textContent = '';
    for (const o of plate.objects) {
      const li = document.createElement('li');
      li.className = (o === plate.selected ? 'on ' : '') + (o.outside ? 'outside' : '');
      const s = plate.sizeOf(o);
      const name = document.createElement('span');
      name.className = 'n';
      name.textContent = o.name;
      const info = document.createElement('span');
      info.className = 'muted';
      info.textContent = `${num(s[0])} × ${num(s[1])} × ${num(s[2])} mm` + (o.outside ? ' · outside the bed' : '');
      const fil = document.createElement('span');
      fil.className = 'obj-fil';
      fil.textContent = '1';
      fil.title = 'Filament 1';
      li.append(name, info, fil);
      li.addEventListener('click', () => plate.select(o));
      list.appendChild(li);
    }
    $('prep-empty').hidden = plate.objects.length > 0;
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
    for (const o of plate.objects) { tris += o.src.length / 9; if (o.outside) out++; }
    const st = $('prep-status');
    st.textContent = plate.objects.length
      ? `${plate.objects.length} object(s), ${tris.toLocaleString()} triangles.` + (out ? ` ${out} object(s) outside the build volume (orange). Move or scale them.` : '')
      : '';
    st.classList.toggle('warn', out > 0);
    $('prep-bedsize').textContent = `${plate.size[0]} × ${plate.size[1]} × ${plate.size[2]} mm`;
    for (const id of ['prep-arrange', 'prep-dl', 'prep-clear', 'prep-orient']) $(id).disabled = !plate.objects.length;
    $('tf-flat').disabled = !plate.selected;
    $('prep-slice').disabled = !plate.objects.length || out > 0 || slicing;
    $('prep-slice').title = out ? 'Some objects are outside the build volume' : '';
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
  $('prep-orient').addEventListener('click', () => { for (const o of plate.selected ? [plate.selected] : plate.objects.slice()) plate.layFlat(o); });
  $('tf-dup').addEventListener('click', apply(o => plate.duplicate(o)));
  $('tf-del').addEventListener('click', apply(o => plate.remove(o)));
  $('prep-arrange').addEventListener('click', () => plate.arrange());
  $('prep-clear').addEventListener('click', () => plate.clear());
  $('prep-dl').addEventListener('click', () => plate.downloadSTL());
  // OrcaSlicer keys: Delete, M move, R rotate, S scale, F lay on face, A arrange, Esc
  document.addEventListener('keydown', (e) => {
    if (!$('page-prepare').classList.contains('active')) return;
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if ((e.key === 'Delete' || e.key === 'Backspace') && plate.selected) plate.remove(plate.selected);
    else if (k === 'm') setTool('move');
    else if (k === 'r') setTool('rotate');
    else if (k === 's') setTool('scale');
    else if (k === 'f' && plate.selected) plate.layFlat(plate.selected);
    else if (k === 'a' && plate.objects.length) plate.arrange();
    else if (e.key === 'Escape') { tool = null; plate.select(null); }
    else return;
    e.preventDefault();
  });

  async function addFiles(files) {
    for (const f of files) {
      try {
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
  $('prep-slice').addEventListener('click', async () => {
    if (slicing || !plate.objects.length) return;
    slicing = true;
    renderStatus();
    $('slice-box').hidden = false;
    $('slice-actions').hidden = true;
    $('slice-stats').textContent = '';
    $('slice-bar').style.width = '0%';
    $('slice-msg').textContent = 'Starting…';
    $('slice-msg').classList.remove('warn');
    const names = plate.objects.map(o => o.name);
    const full = conf.full();
    const settings = toEngine(full);
    const opts = { ...settings, bedSize: plate.size, objectNames: names.join(', ') };
    try {
      const r = await runSlice(plate.worldTriangles(), opts);
      const base = (names.length === 1 ? names[0] : `plate_${names.length}_objects`).replace(/[^\w.-]+/g, '_');
      // Orca's default file name: {input_filename_base}_{filament_type[0]}_{print_time}.gcode
      const name = `${base}_${settings.material}_${settings.layerHeight}mm.gcode`;
      const gcode = r.gcode + configBlock(full);
      lastResult = { name, gcode, stats: r.stats };
      const st = r.stats;
      $('slice-msg').textContent = `Sliced in ${(st.sliceMs / 1000).toFixed(1)} s. Saved as "${name}" in G-code Files.`;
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
  });
  $('slice-files').addEventListener('click', () => openFiles?.());
  $('slice-dl').addEventListener('click', () => {
    if (!lastResult) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lastResult.gcode], { type: 'text/plain' }));
    a.download = lastResult.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  // the plate or the settings changed: the old slice result is out of date
  plate.onChange((saved) => { if (saved && lastResult && !slicing) { lastResult = null; $('slice-box').hidden = true; } });
  conf.onChange((w) => { if ((w.key || w.preset || w.bed) && lastResult && !slicing) { lastResult = null; $('slice-box').hidden = true; } });

  plate.restore().then(() => plate.changed(false));
  renderStatus();
  const sideEl = $('orca-side');
  return {
    plate, addFiles, conf,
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
