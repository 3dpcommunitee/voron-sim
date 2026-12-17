// 3D view of the printer volume and the toolhead path (three.js).
import * as THREE from '../vendor/three.bundle.min.js';

const COLORS = {
  travel: new THREE.Color(0x7a8597),
  home: new THREE.Color(0xff9f1c),
  probe: new THREE.Color(0xe040fb),
};

export class Viewer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x14171c);
    this.camera = new THREE.PerspectiveCamera(45, 1, 1, 5000);
    this.camera.up.set(0, 0, 1);
    this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => this.render());
    this.showTravel = true;
    this.colorMode = 'layer';
    this.size = [350, 350, 310];
    this.buildVolume();
    this.extrudeLines = null;
    this.otherLines = null;
    this.toolhead = new THREE.Mesh(
      new THREE.ConeGeometry(4, 12, 16),
      new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
    );
    this.toolhead.rotation.x = -Math.PI / 2; // point down (-Z)
    this.toolhead.geometry.translate(0, 6, 0);
    this.scene.add(this.toolhead);
    this.resetCamera();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  buildVolume() {
    if (this.volume) this.scene.remove(this.volume);
    const [X, Y, Z] = this.size;
    const g = new THREE.Group();
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(X, Y), new THREE.MeshBasicMaterial({ color: 0x23272f }));
    bed.position.set(X / 2, Y / 2, -0.05);
    g.add(bed);
    const grid = [];
    for (let v = 0; v <= X; v += 50) grid.push(v, 0, 0, v, Y, 0);
    for (let v = 0; v <= Y; v += 50) grid.push(0, v, 0, X, v, 0);
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
    g.add(new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: 0x39404c })));
    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(X, Y, Z)),
      new THREE.LineBasicMaterial({ color: 0x4a5568 }),
    );
    box.position.set(X / 2, Y / 2, Z / 2);
    g.add(box);
    // axis marks at the origin: red X, green Y, blue Z
    const ax = new THREE.BufferGeometry();
    ax.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 40, 0, 0, 0, 0, 0, 0, 40, 0, 0, 0, 0, 0, 0, 40], 3));
    ax.setAttribute('color', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0.3, 0.5, 1, 0.3, 0.5, 1], 3));
    g.add(new THREE.LineSegments(ax, new THREE.LineBasicMaterial({ vertexColors: true })));
    this.volume = g;
    this.scene.add(g);
  }

  setVolume(x, y, z) {
    if (x === this.size[0] && y === this.size[1] && z === this.size[2]) return;
    this.size = [x, y, z];
    this.buildVolume();
    this.render();
  }

  resetCamera() {
    const [X, Y, Z] = this.size;
    this.camera.position.set(X * 0.5, -Y * 1.25, Z * 1.6);
    this.controls.target.set(X / 2, Y / 2, Z * 0.15);
    this.controls.update();
    this.render();
  }

  focus(minV, maxV) {
    const c = minV.map((v, i) => (v + maxV[i]) / 2);
    const r = Math.max(30, ...maxV.map((v, i) => v - minV[i]));
    this.controls.target.set(c[0], c[1], c[2]);
    this.camera.position.set(c[0] + r * 0.8, c[1] - r * 1.6, c[2] + r * 1.4);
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

  // segments: flat [x0,y0,z0,x1,y1,z1,...]; info: [{type, speed}]
  setPath(segments, info) {
    for (const l of [this.extrudeLines, this.otherLines]) {
      if (l) { this.scene.remove(l); l.geometry.dispose(); }
    }
    const n = info.length;
    let ne = 0;
    for (let i = 0; i < n; i++) if (info[i].type === 'extrude') ne++;
    const ep = new Float32Array(ne * 6), ec = new Float32Array(ne * 6);
    const op = new Float32Array((n - ne) * 6), oc = new Float32Array((n - ne) * 6);
    this.extrudeAt = new Uint32Array(n + 1); // extrude segments before global index i
    this.otherAt = new Uint32Array(n + 1);
    let zMin = Infinity, zMax = -Infinity, vMax = 1;
    for (let i = 0; i < n; i++) {
      if (info[i].type === 'extrude') {
        zMin = Math.min(zMin, segments[i * 6 + 2]); zMax = Math.max(zMax, segments[i * 6 + 5]);
        vMax = Math.max(vMax, info[i].speed || 0);
      }
    }
    const tmp = new THREE.Color();
    let ie = 0, io = 0;
    for (let i = 0; i < n; i++) {
      this.extrudeAt[i] = ie; this.otherAt[i] = io;
      const t = info[i].type;
      if (t === 'extrude') {
        for (let k = 0; k < 6; k++) ep[ie * 6 + k] = segments[i * 6 + k];
        if (this.colorMode === 'speed') {
          const f = Math.min(1, (info[i].speed || 0) / vMax);
          tmp.setHSL(0.66 - 0.66 * f, 0.9, 0.55);
        } else {
          const f = zMax > zMin ? (segments[i * 6 + 5] - zMin) / (zMax - zMin) : 0;
          tmp.setHSL(0.55 - 0.45 * f, 0.85, 0.55);
        }
        for (let k = 0; k < 2; k++) { ec[ie * 6 + k * 3] = tmp.r; ec[ie * 6 + k * 3 + 1] = tmp.g; ec[ie * 6 + k * 3 + 2] = tmp.b; }
        ie++;
      } else {
        for (let k = 0; k < 6; k++) op[io * 6 + k] = segments[i * 6 + k];
        const c = COLORS[t] || COLORS.travel;
        for (let k = 0; k < 2; k++) { oc[io * 6 + k * 3] = c.r; oc[io * 6 + k * 3 + 1] = c.g; oc[io * 6 + k * 3 + 2] = c.b; }
        io++;
      }
    }
    this.extrudeAt[n] = ie; this.otherAt[n] = io;
    const mk = (pos, col, opacity) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: opacity < 1, opacity }));
    };
    this.extrudeLines = mk(ep, ec, 1);
    this.otherLines = mk(op, oc, 0.45);
    this.otherLines.visible = this.showTravel;
    this.scene.add(this.extrudeLines, this.otherLines);
    this.count = n;
    this.segments = segments;
    this.showUpTo(n);
  }

  // show the first k segments (global order)
  showUpTo(k) {
    if (!this.extrudeLines) return;
    k = Math.max(0, Math.min(this.count, k));
    this.extrudeLines.geometry.setDrawRange(0, this.extrudeAt[k] * 2);
    this.otherLines.geometry.setDrawRange(0, this.otherAt[k] * 2);
    if (k > 0) {
      const i = (k - 1) * 6;
      this.toolhead.position.set(this.segments[i + 3], this.segments[i + 4], this.segments[i + 5]);
    }
    this.render();
  }

  setToolhead(x, y, z) { this.toolhead.position.set(x, y, z); this.render(); }

  setTravelVisible(v) { this.showTravel = v; if (this.otherLines) this.otherLines.visible = v; this.render(); }

  render() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }
}
