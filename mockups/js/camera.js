// Simulated chamber camera for the community printer mockup.
// It looks like a small, wide angle webcam inside a Voron 2.4 350 chamber
// (front, low, looking to the back), like the real camera picture from Crash.
// The printer model is the same as the simulator (Voron CAD toolhead and bed).
// A real sample G-code file plays on it: the toolhead moves and the print grows.
import * as THREE from '../vendor/three.mock.min.js';
import { PrinterModel, MATERIALS } from './printer-model.js';

const SIZE = [350, 350, 310];

// ---------- G-code ----------
async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ': ' + res.status);
  let body = res.body;
  if (url.endsWith('.gz')) body = body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(body).text();
}

// Parse moves. Returns typed arrays: end x,y,z, extruded e, time (s) of each move,
// plus the list of extrusion moves (index into moves) for the print mesh.
export function parseGcode(text) {
  const xs = [], ys = [], zs = [], es = [], ts = [], vs = [];
  let x = 175, y = 175, z = 30, f = 6000, absE = false, absXYZ = true, lastE = 0;
  const lines = text.split('\n');
  for (let raw of lines) {
    const sc = raw.indexOf(';');
    const line = (sc >= 0 ? raw.slice(0, sc) : raw).trim();
    if (!line) continue;
    const up = line.toUpperCase();
    if (up === 'G90') { absXYZ = true; continue; }
    if (up === 'G91') { absXYZ = false; continue; }
    if (up === 'M82') { absE = true; continue; }
    if (up === 'M83') { absE = false; continue; }
    if (up.startsWith('G92')) { const m = /E(-?[\d.]+)/.exec(up); if (m) lastE = +m[1]; continue; }
    if (!(up.startsWith('G1 ') || up.startsWith('G0 ') || up === 'G1' || up === 'G0')) continue;
    let nx = x, ny = y, nz = z, de = 0;
    for (const w of up.split(/\s+/).slice(1)) {
      const v = parseFloat(w.slice(1));
      if (Number.isNaN(v)) continue;
      switch (w[0]) {
        case 'X': nx = absXYZ ? v : x + v; break;
        case 'Y': ny = absXYZ ? v : y + v; break;
        case 'Z': nz = absXYZ ? v : z + v; break;
        case 'E': if (absE) { de = v - lastE; lastE = v; } else de = v; break;
        case 'F': f = v; break;
      }
    }
    const d = Math.hypot(nx - x, ny - y, nz - z);
    const dt = d > 0 ? d / (f / 60) : Math.abs(de) / 40;
    if (dt <= 0) continue;
    xs.push(nx); ys.push(ny); zs.push(nz); es.push(de); ts.push(dt); vs.push(d > 0 ? f / 60 : 0);
    x = nx; y = ny; z = nz;
  }
  const n = xs.length;
  const out = {
    n, x: Float32Array.from(xs), y: Float32Array.from(ys), z: Float32Array.from(zs),
    e: Float32Array.from(es), dt: Float32Array.from(ts), v: Float32Array.from(vs), t: new Float64Array(n + 1),
    eSum: new Float32Array(n + 1), layerOf: new Uint16Array(n), layerZ: [],
  };
  for (let i = 0; i < n; i++) { out.t[i + 1] = out.t[i] + out.dt[i]; out.eSum[i + 1] = out.eSum[i] + Math.max(0, out.e[i]); }
  // layers = Z heights where there is extrusion with XY travel
  let layer = -1, lz = -1;
  for (let i = 0; i < n; i++) {
    const moved = i > 0 && (out.x[i] !== out.x[i - 1] || out.y[i] !== out.y[i - 1]);
    if (out.e[i] > 0 && moved && out.z[i] > lz + 0.01) { layer++; lz = out.z[i]; out.layerZ.push(lz); }
    out.layerOf[i] = Math.max(0, layer);
  }
  out.total = out.t[n];
  return out;
}

// ---------- textures ----------
function peiTexture() {
  // textured (powder coated) PEI sheet: grey with many small light and dark grains
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#7d7f82';
  g.fillRect(0, 0, 1024, 1024);
  const img = g.getImageData(0, 0, 1024, 1024), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = Math.random();
    const v = r < 0.06 ? 70 : r < 0.12 ? -45 : (Math.random() - 0.5) * 34;
    d[i] = Math.max(0, Math.min(255, d[i] + v));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + v));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + v + 3));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.anisotropy = 8;
  return t;
}

// ---------- post effect: wide angle lens (barrel), vignette, grain ----------
const LENS = {
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float k; uniform float time; uniform float aspect;
    varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; c.x *= aspect;
      float r2 = dot(c, c);
      vec2 d = c * (1.0 + k * r2 + 0.6 * k * r2 * r2) / (1.0 + k * 0.32);
      d.x /= aspect;
      vec2 uv = d + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.02,0.02,0.02,1.0); return; }
      vec3 col;
      col.r = texture2D(tDiffuse, uv + d * 0.0025).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - d * 0.0025).b;
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(lum), col, 0.86);                 // cheap webcam: less color
      col = col * 1.06 + 0.015;
      col *= 1.0 - 0.55 * smoothstep(0.18, 0.62, r2);  // vignette
      col += (rnd(vUv * 731.0) - 0.5) * 0.05;          // sensor noise
      gl_FragColor = vec4(col, 1.0);
    }`,
};

// ---------- camera positions ----------
export const VIEWS = {
  front: { name: 'Chamber (front)', pos: [292, -42, 50], look: [140, 230, 12], fov: 70, lens: 0.38 },
  top: { name: 'Top (overview)', pos: [175, -30, 420], look: [175, 185, 0], fov: 62, lens: 0.18 },
  nozzle: { name: 'Nozzle cam', follow: true, fov: 60, lens: 0.3 },
};

export class CameraSim {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.opts = opts;
    this.speed = 1;
    this.view = 'front';
    this.filamentColor = opts.filamentColor || 0xff7a1a;
    this.ready = false;
    this.paused = false;
    this.simTime = 0;
    this.moveIdx = 0;
    this.built = 0;
    this.lastFrame = 0;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0c0e);
    this.cam = new THREE.PerspectiveCamera(74, 16 / 9, 2, 4000);
    this.buildScene();
    this.buildPost();
    this.setView('front');
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  buildScene() {
    const s = this.scene;
    this.model = new PrinterModel(SIZE, () => this.onCad());
    s.add(this.model.root);
    // textured PEI sheet
    const pei = MATERIALS.pei;
    pei.map = peiTexture();
    pei.color.setHex(0xffffff);
    pei.roughness = 0.62; pei.metalness = 0.25;
    pei.needsUpdate = true;
    this.model.setLed(0x7dffe6);

    // chamber panels (dark), like a closed enclosure
    const panel = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(560, 640), panel);
    back.rotation.x = Math.PI / 2; back.position.set(175, 452, 150);
    const left = new THREE.Mesh(new THREE.PlaneGeometry(520, 640), panel);
    left.rotation.set(Math.PI / 2, Math.PI / 2, 0); left.position.set(-92, 210, 150);
    const right = left.clone(); right.position.x = 442;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(560, 520), panel);
    top.position.set(175, 210, 452); top.rotation.x = Math.PI;
    s.add(back, left, right, top);
    // electronics LEDs seen through the back (small red/orange dots, like on the real camera)
    const ledRed = new THREE.MeshBasicMaterial({ color: 0xff3b1f });
    for (const [x, z] of [[300, 40], [318, 40], [360, 60], [30, 70]]) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(2.2, 8, 8), ledRed);
      l.position.set(x, 440, z);
      s.add(l);
    }
    // PTFE tube to the toolhead (blue tube like in the picture)
    // light: LED bar under the top front extrusion, soft fill, and nozzle LED glow
    s.add(new THREE.AmbientLight(0xffffff, 0.7));
    s.add(new THREE.HemisphereLight(0xeef2ff, 0x303030, 1.0));
    const bar = new THREE.DirectionalLight(0xfff6ea, 2.6);
    bar.position.set(175, -40, 520); bar.target.position.set(175, 220, 0);
    s.add(bar, bar.target);
    const rim = new THREE.DirectionalLight(0xbfd4ff, 0.5);
    rim.position.set(-200, 500, 300);
    s.add(rim);
    this.nozzleLight = new THREE.PointLight(0x55ffd8, 4000, 140, 2);
    s.add(this.nozzleLight);

    // print (one small box for each extrusion move)
    this.printMat = new THREE.MeshStandardMaterial({ color: this.filamentColor, roughness: 0.5, metalness: 0.0 });
  }

  onCad() { this.cadLoaded = true; }

  buildPost() {
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
    this.post = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.rt.texture }, k: { value: 0.38 }, time: { value: 0 }, aspect: { value: 16 / 9 } },
      vertexShader: LENS.vertexShader, fragmentShader: LENS.fragmentShader, depthTest: false,
    });
    this.postScene = new THREE.Scene();
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post));
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setView(name) {
    const v = VIEWS[name] || VIEWS.front;
    this.view = name;
    this.cam.fov = v.fov;
    this.post.uniforms.k.value = v.lens;
    if (!v.follow) {
      this.cam.position.set(...v.pos);
      this.cam.up.set(0, 0, 1);
      this.cam.lookAt(...v.look);
    }
    this.cam.updateProjectionMatrix();
  }

  setFilamentColor(hex) { this.filamentColor = hex; this.printMat.color.setHex(hex); }

  async load(url, startFraction = 0.4) {
    this.ready = false;
    const g = parseGcode(await fetchText(url));
    this.g = g;
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.dispose(); }
    let count = 0;
    for (let i = 1; i < g.n; i++) if (g.e[i] > 0) count++;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.printMat, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.built = 0;
    this.moveIdx = 0;
    this.simTime = g.total * startFraction;
    this.doneSent = false;
    this.advance(true);
    this.ready = true;
    return g;
  }

  // add print boxes for all extrusion moves that are done
  advance(all = false) {
    const g = this.g;
    if (!g) return;
    while (this.moveIdx < g.n && g.t[this.moveIdx + 1] <= this.simTime) this.moveIdx++;
    if (this.moveIdx >= g.n) {
      this.moveIdx = g.n - 1; this.simTime = g.total;
      if (!this.doneSent) { this.doneSent = true; this.paused = true; if (this.opts.onDone) this.opts.onDone(); else { this.simTime = 0; this.moveIdx = 0; this.mesh.count = 0; this.built = 0; this.paused = false; this.doneSent = false; } }
      return;
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const Z = new THREE.Vector3(0, 0, 1);
    const start = this.mesh.count;
    while (this.built < this.moveIdx) {
      const i = this.built++;
      if (i === 0 || g.e[i] <= 0) continue;
      const x0 = g.x[i - 1], y0 = g.y[i - 1], x1 = g.x[i], y1 = g.y[i];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 1e-3) continue;
      const li = g.layerOf[i];
      const h = li > 0 ? Math.min(0.4, g.layerZ[li] - g.layerZ[li - 1]) : Math.min(0.4, g.z[i]);
      p.set((x0 + x1) / 2, (y0 + y1) / 2, g.z[i] - h / 2);
      q.setFromAxisAngle(Z, Math.atan2(y1 - y0, x1 - x0));
      sc.set(len + 0.4, 0.46, Math.max(0.12, h));
      m.compose(p, q, sc);
      this.mesh.setMatrixAt(this.mesh.count++, m);
    }
    if (this.mesh.count > start) {
      const a = this.mesh.instanceMatrix;
      if (all || !a.addUpdateRange) a.needsUpdate = true;
      else { a.clearUpdateRanges(); a.addUpdateRange(start * 16, (this.mesh.count - start) * 16); a.needsUpdate = true; }
    }
  }

  // toolhead position at the current time
  headPos() {
    const g = this.g;
    if (!g) return [175, 175, 30];
    const i = Math.min(this.moveIdx, g.n - 1);
    const t0 = g.t[i], dt = g.dt[i];
    const f = dt > 0 ? Math.min(1, Math.max(0, (this.simTime - t0) / dt)) : 1;
    const px = i > 0 ? g.x[i - 1] : g.x[0], py = i > 0 ? g.y[i - 1] : g.y[0], pz = i > 0 ? g.z[i - 1] : g.z[0];
    return [px + (g.x[i] - px) * f, py + (g.y[i] - py) * f, pz + (g.z[i] - pz) * f];
  }

  // data for the status panel
  status() {
    const g = this.g;
    if (!g) return null;
    const i = Math.min(this.moveIdx, g.n - 1);
    const [x, y, z] = this.headPos();
    return {
      progress: this.simTime / g.total, elapsed: this.simTime, total: g.total,
      layer: g.layerOf[i] + 1, layers: g.layerZ.length, x, y, z,
      filament: g.eSum[i] / 1000, filamentTotal: g.eSum[g.n] / 1000,
      speed: (() => { let v = 0; for (let j = i; j > i - 8 && j >= 0; j--) if (g.e[j] > 0) { v = g.v[j]; break; } return v; })(),
    };
  }

  resize() {
    const c = this.canvas;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (this._w === w && this._h === h && this._d === dpr) return;
    this._w = w; this._h = h; this._d = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.rt.setSize(Math.floor(w * dpr), Math.floor(h * dpr));
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.post.uniforms.aspect.value = w / h;
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    if (document.hidden) { this.lastFrame = now; return; }
    const dt = Math.min(0.1, (now - (this.lastFrame || now)) / 1000);
    this.lastFrame = now;
    if (this.ready && !this.paused) { this.simTime += dt * this.speed; this.advance(); }
    const [x, y, z] = this.headPos();
    this.model.setPosition(x, y, z);
    this.nozzleLight.position.set(x, y - 22, z + 18);
    if (this.view === 'nozzle') {
      this.cam.position.set(x + 70, y - 90, z + 40);
      this.cam.up.set(0, 0, 1);
      this.cam.lookAt(x, y, z + 2);
    }
    this.resize();
    this.post.uniforms.time.value = (now / 1000) % 100;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(this.scene, this.cam);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
    if (this.opts.onFrame) this.opts.onFrame();
  }
}
