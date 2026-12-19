// Basic FDM slicer (OrcaSlicer principles, written for this simulator).
// Input: triangles in printer coordinates (Float32Array, 9 numbers per triangle, mm).
// Steps per layer: cut the mesh at the layer middle -> closed outlines -> walls (offsets)
// -> top / bottom solid areas (compare with the layers above and below) -> infill lines
// -> G-code for Klipper (relative E, comments like OrcaSlicer: ;LAYER_CHANGE, ;TYPE:).
// Polygon math uses Clipper (vendor/clipper.bundle.min.js, Boost license), in integer
// micrometres (SCALE = 1000 per mm).
import ClipperLib from '../../vendor/clipper.bundle.min.js';
import { DEFAULTS } from './settings.js';

const SCALE = 1000;
const C = ClipperLib;
const PT = C.PolyType, CT = C.ClipType, PFT = C.PolyFillType, JT = C.JoinType, ET = C.EndType;

// ------------------------------------------------------------------ polygon helpers
function clip(type, subj, clipPaths, fill = PFT.pftNonZero) {
  const c = new C.Clipper();
  if (subj.length) c.AddPaths(subj, PT.ptSubject, true);
  if (clipPaths && clipPaths.length) c.AddPaths(clipPaths, PT.ptClip, true);
  const out = [];
  c.Execute(type, out, fill, fill);
  return out;
}
const union = (a, b = []) => clip(CT.ctUnion, a, b);
const diff = (a, b) => (b.length && a.length ? clip(CT.ctDifference, a, b) : a.slice());
const inter = (a, b) => (a.length && b.length ? clip(CT.ctIntersection, a, b) : []);

function offset(paths, deltaMm, join = JT.jtMiter) {
  if (!paths.length) return [];
  const co = new C.ClipperOffset(3, 0.02 * SCALE);
  co.AddPaths(paths, join, ET.etClosedPolygon);
  const out = [];
  co.Execute(out, deltaMm * SCALE);
  return out;
}
const area = (paths) => paths.reduce((s, p) => s + C.Clipper.Area(p), 0) / (SCALE * SCALE);

// Split a set of paths into islands: [outer, ...holes]
function islands(paths) {
  const c = new C.Clipper();
  c.AddPaths(paths, PT.ptSubject, true);
  const tree = new C.PolyTree();
  c.Execute(CT.ctUnion, tree, PFT.pftNonZero, PFT.pftNonZero);
  const out = [];
  const walk = (node) => {
    for (const outer of node.Childs()) {
      const isl = [outer.Contour()];
      for (const hole of outer.Childs()) {
        isl.push(hole.Contour());
        walk(hole);
      }
      out.push(isl);
    }
  };
  walk(tree);
  return out;
}

// ------------------------------------------------------------------ mesh -> outlines
function sliceMesh(tris, zs) {
  const n = tris.length / 9;
  const zmin = new Float32Array(n), zmax = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    const a = tris[t * 9 + 2], b = tris[t * 9 + 5], c = tris[t * 9 + 8];
    zmin[t] = Math.min(a, b, c); zmax[t] = Math.max(a, b, c);
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => zmin[a] - zmin[b]);
  let next = 0;
  let active = [];
  const layers = [];
  for (const z0 of zs) {
    const z = z0 + 1e-5; // keep the plane off exact vertex heights
    while (next < n && zmin[order[next]] <= z) active.push(order[next++]);
    active = active.filter((t) => zmax[t] >= z);
    const segs = [];
    for (const t of active) {
      const o = t * 9;
      const pts = [];
      for (let e = 0; e < 3; e++) {
        let a = o + e * 3, b = o + ((e + 1) % 3) * 3;
        const za = tris[a + 2], zb = tris[b + 2];
        if ((za > z) === (zb > z)) continue;
        // same edge in the next triangle gives the same point: order the two ends
        if (tris[a] > tris[b] || (tris[a] === tris[b] && (tris[a + 1] > tris[b + 1] || (tris[a + 1] === tris[b + 1] && za > zb)))) { const s = a; a = b; b = s; }
        const f = (z - tris[a + 2]) / (tris[b + 2] - tris[a + 2]);
        pts.push(tris[a] + (tris[b] - tris[a]) * f, tris[a + 1] + (tris[b + 1] - tris[a + 1]) * f);
      }
      if (pts.length === 4) segs.push(pts);
    }
    layers.push(chain(segs));
  }
  return layers;
}

// Join segments that share end points into closed loops (Clipper integer paths).
function chain(segs) {
  const key = (x, y) => Math.round(x * 2e4) + ',' + Math.round(y * 2e4);
  const map = new Map();
  const add = (k, i) => { const l = map.get(k); if (l) l.push(i); else map.set(k, [i]); };
  segs.forEach((s, i) => { add(key(s[0], s[1]), i); add(key(s[2], s[3]), i); });
  const used = new Uint8Array(segs.length);
  const loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s = segs[i];
    const path = [{ X: Math.round(s[0] * SCALE), Y: Math.round(s[1] * SCALE) }];
    let cx = s[2], cy = s[3];
    const startKey = key(s[0], s[1]);
    for (let guard = 0; guard < segs.length; guard++) {
      path.push({ X: Math.round(cx * SCALE), Y: Math.round(cy * SCALE) });
      const k = key(cx, cy);
      if (k === startKey) break;
      const cand = (map.get(k) || []).find((j) => !used[j]);
      if (cand === undefined) break;
      used[cand] = 1;
      const t = segs[cand];
      if (key(t[0], t[1]) === k) { cx = t[2]; cy = t[3]; } else { cx = t[0]; cy = t[1]; }
    }
    if (path.length >= 3) loops.push(path);
  }
  // even-odd: holes come out as holes whatever the triangle order was
  const simple = C.Clipper.SimplifyPolygons(loops, PFT.pftEvenOdd);
  return C.Clipper.CleanPolygons(simple, 0.0125 * SCALE).filter((p) => p.length >= 3);
}

// ------------------------------------------------------------------ infill lines
// Lines at `angle` (degrees), `spacing` mm apart, on a fixed grid, clipped to `region`.
function fillLines(region, angleDeg, spacing, phase = 0) {
  if (!region.length || spacing <= 0) return [];
  const a = angleDeg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  // rotate the region by -angle so the lines are horizontal
  const rot = region.map((p) => p.map((q) => ({ X: Math.round(q.X * ca + q.Y * sa), Y: Math.round(-q.X * sa + q.Y * ca) })));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of rot) for (const q of p) {
    if (q.X < minX) minX = q.X; if (q.X > maxX) maxX = q.X;
    if (q.Y < minY) minY = q.Y; if (q.Y > maxY) maxY = q.Y;
  }
  const sp = spacing * SCALE, ph = phase * SCALE;
  const lines = [];
  for (let y = Math.ceil((minY - ph) / sp) * sp + ph; y <= maxY; y += sp) {
    lines.push([{ X: minX - 10, Y: Math.round(y) }, { X: maxX + 10, Y: Math.round(y) }]);
  }
  if (!lines.length) return [];
  const c = new C.Clipper();
  c.AddPaths(lines, PT.ptSubject, false);
  c.AddPaths(rot, PT.ptClip, true);
  const tree = new C.PolyTree();
  c.Execute(CT.ctIntersection, tree, PFT.pftNonZero, PFT.pftNonZero);
  const open = C.Clipper.OpenPathsFromPolyTree(tree);
  const out = [];
  for (const p of open) {
    if (p.length < 2) continue;
    const s = p[0], e = p[p.length - 1];
    const x1 = (s.X * ca - s.Y * sa) / SCALE, y1 = (s.X * sa + s.Y * ca) / SCALE;
    const x2 = (e.X * ca - e.Y * sa) / SCALE, y2 = (e.X * sa + e.Y * ca) / SCALE;
    if (Math.hypot(x2 - x1, y2 - y1) < 0.2) continue;
    out.push([x1, y1, x2, y2]);
  }
  return out;
}

// Gyroid infill: the curves where sin x cos y + sin y cos z + sin z cos x = 0 at this z,
// as polylines, clipped to `region`. `period` = mm for one full wave.
function gyroidLines(region, z, period) {
  if (!region.length) return [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of region) for (const q of p) {
    if (q.X < minX) minX = q.X; if (q.X > maxX) maxX = q.X;
    if (q.Y < minY) minY = q.Y; if (q.Y > maxY) maxY = q.Y;
  }
  const k = 2 * Math.PI / period;
  const zz = z * k;
  const x0 = minX / SCALE - 1, x1 = maxX / SCALE + 1, y0 = minY / SCALE - 1, y1 = maxY / SCALE + 1;
  const step = period / 24;
  const paths = [];
  // solve a cos(y) + b sin(y) = c for y, along x
  const b = Math.cos(zz), sz = Math.sin(zz);
  const kMin = Math.floor(y0 * k / (2 * Math.PI)) - 1, kMax = Math.ceil(y1 * k / (2 * Math.PI)) + 1;
  for (const sign of [1, -1]) {
    for (let kk = kMin; kk <= kMax; kk++) {
      let cur = [];
      for (let x = x0; x <= x1 + step; x += step) {
        const xx = x * k, a = Math.sin(xx), c = -sz * Math.cos(xx);
        const R = Math.hypot(a, b);
        const r = R > 1e-9 ? c / R : 2;
        if (Math.abs(r) > 1) { if (cur.length > 1) paths.push(cur); cur = []; continue; }
        const yy = Math.atan2(b, a) + sign * Math.acos(r) + 2 * Math.PI * kk;
        const y = yy / k;
        if (y < y0 - period || y > y1 + period) { if (cur.length > 1) paths.push(cur); cur = []; continue; }
        cur.push({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) });
      }
      if (cur.length > 1) paths.push(cur);
    }
  }
  return clipOpen(paths, region);
}

// Clip open polylines to a region. Result: arrays [x0,y0,x1,y1,...] in mm.
function clipOpen(paths, region) {
  if (!paths.length) return [];
  const c = new C.Clipper();
  c.AddPaths(paths, PT.ptSubject, false);
  c.AddPaths(region, PT.ptClip, true);
  const tree = new C.PolyTree();
  c.Execute(CT.ctIntersection, tree, PFT.pftNonZero, PFT.pftNonZero);
  const out = [];
  for (const p of C.Clipper.OpenPathsFromPolyTree(tree)) {
    if (p.length < 2) continue;
    const a = [];
    for (const q of p) a.push(q.X / SCALE, q.Y / SCALE);
    let len = 0;
    for (let i = 2; i < a.length; i += 2) len += Math.hypot(a[i] - a[i - 2], a[i + 1] - a[i - 1]);
    if (len >= 0.3) out.push(a);
  }
  return out;
}

// Order lines / polylines ([x0,y0,x1,y1,...]): always take the nearest free end next
// (zig-zag), from `pos`. A polyline may be turned around.
function orderLines(lines, pos) {
  const out = [];
  const used = new Uint8Array(lines.length);
  let [px, py] = pos;
  for (let k = 0; k < lines.length; k++) {
    let best = -1, bestD = Infinity, flip = false;
    for (let i = 0; i < lines.length; i++) {
      if (used[i]) continue;
      const l = lines[i], n = l.length;
      const d1 = (l[0] - px) ** 2 + (l[1] - py) ** 2, d2 = (l[n - 2] - px) ** 2 + (l[n - 1] - py) ** 2;
      if (d1 < bestD) { bestD = d1; best = i; flip = false; }
      if (d2 < bestD) { bestD = d2; best = i; flip = true; }
    }
    used[best] = 1;
    let l = lines[best];
    if (flip) {
      const r = [];
      for (let i = l.length - 2; i >= 0; i -= 2) r.push(l[i], l[i + 1]);
      l = r;
    }
    out.push(l);
    px = l[l.length - 2]; py = l[l.length - 1];
  }
  return out;
}

// ------------------------------------------------------------------ G-code writer
class Writer {
  constructor(s) {
    this.s = s;
    this.out = [];
    this.x = 0; this.y = 0; this.z = 0; this.f = 0;
    this.retracted = false;
    this.e = 0; // total filament (mm)
    this.time = 0;
    this.type = '';
    this.filArea = Math.PI * (s.filamentDiameter / 2) ** 2;
  }
  line(t) { this.out.push(t); }
  setType(t) { if (t !== this.type) { this.type = t; this.line(';TYPE:' + t); } }
  feed(speed) { const f = Math.round(speed * 60); if (f !== this.f) { this.f = f; return ' F' + f; } return ''; }
  retract() {
    const s = this.s;
    if (this.retracted || !s.retractLength) return;
    this.line(`G1 E-${s.retractLength.toFixed(3)} F${Math.round(s.retractSpeed * 60)}`);
    this.f = 0; this.retracted = true; this.time += s.retractLength / s.retractSpeed;
  }
  unretract() {
    const s = this.s;
    if (!this.retracted) return;
    this.line(`G1 E${s.retractLength.toFixed(3)} F${Math.round(s.retractSpeed * 60)}`);
    this.f = 0; this.retracted = false; this.time += s.retractLength / s.retractSpeed;
  }
  travel(x, y) {
    const d = Math.hypot(x - this.x, y - this.y);
    if (d < 0.01) return;
    let hop = 0;
    if (d > this.s.retractMinTravel) {
      this.retract();
      hop = this.s.zHop > 0 ? this.s.zHop : 0;
    }
    if (hop) { this.line(`G1 Z${(this.z + hop).toFixed(3)}${this.feed(this.s.zSpeed)}`); this.time += hop / this.s.zSpeed; }
    this.line(`G1 X${x.toFixed(3)} Y${y.toFixed(3)}${this.feed(this.s.travelSpeed)}`);
    this.time += d / this.s.travelSpeed;
    if (hop) { this.line(`G1 Z${this.z.toFixed(3)}${this.feed(this.s.zSpeed)}`); this.time += hop / this.s.zSpeed; }
    this.x = x; this.y = y;
  }
  moveZ(z) {
    this.line(`G1 Z${z.toFixed(3)}${this.feed(this.s.zSpeed)}`);
    this.time += Math.abs(z - this.z) / this.s.zSpeed;
    this.z = z;
  }
  extrude(x, y, width, height, speed, flow = 1) {
    const d = Math.hypot(x - this.x, y - this.y);
    if (d < 0.005) return;
    this.unretract();
    // Slic3r/Orca line shape: rectangle with round sides
    const areaMm2 = (width - height) * height + Math.PI * (height / 2) ** 2;
    const e = d * areaMm2 / this.filArea * flow;
    this.e += e;
    this.line(`G1 X${x.toFixed(3)} Y${y.toFixed(3)} E${e.toFixed(5)}${this.feed(speed)}`);
    this.time += d / speed;
    this.x = x; this.y = y;
  }
  // open line or polyline [x0,y0,x1,y1,...]
  polyline(l, width, height, speed, flow = 1) {
    if (Math.hypot(l[0] - this.x, l[1] - this.y) > 0.01) this.travel(l[0], l[1]);
    for (let i = 2; i < l.length; i += 2) this.extrude(l[i], l[i + 1], width, height, speed, flow);
  }
  // closed loop, starts at index `start`
  loop(path, start, width, height, speed) {
    const n = path.length;
    const p0 = path[start];
    this.travel(p0.X / SCALE, p0.Y / SCALE);
    for (let k = 1; k <= n; k++) {
      const p = path[(start + k) % n];
      this.extrude(p.X / SCALE, p.Y / SCALE, width, height, speed);
    }
  }
}

// seam (where each wall loop starts): 'back' = largest Y (like Orca "back"),
// 'nearest' = closest to the nozzle, 'random' = a different place each layer.
let seamMode = 'back', seamPos = [0, 0], seamSeed = 1;
function seamIndex(path) {
  let best = 0;
  if (seamMode === 'random') {
    seamSeed = (seamSeed * 16807) % 2147483647;
    return seamSeed % path.length;
  }
  if (seamMode === 'nearest') {
    let bd = Infinity;
    for (let i = 0; i < path.length; i++) {
      const d = (path[i].X / SCALE - seamPos[0]) ** 2 + (path[i].Y / SCALE - seamPos[1]) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  for (let i = 1; i < path.length; i++) {
    if (path[i].Y > path[best].Y || (path[i].Y === path[best].Y && path[i].X < path[best].X)) best = i;
  }
  return best;
}

// ------------------------------------------------------------------ main
export function slice(tris, userSettings = {}, progress = () => {}) {
  const s = { ...DEFAULTS, ...userSettings };
  const t0 = Date.now();
  if (!tris.length) throw new Error('The plate is empty.');
  let maxZ = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < tris.length; i += 3) {
    if (tris[i + 2] > maxZ) maxZ = tris[i + 2];
    if (tris[i] < minX) minX = tris[i]; if (tris[i] > maxX) maxX = tris[i];
    if (tris[i + 1] < minY) minY = tris[i + 1]; if (tris[i + 1] > maxY) maxY = tris[i + 1];
  }
  const [BX, BY, BZ] = s.bedSize;
  if (minX < -0.01 || minY < -0.01 || maxX > BX + 0.01 || maxY > BY + 0.01 || maxZ > BZ + 0.01) {
    throw new Error('An object is outside the build volume. Move or scale it first.');
  }

  // layer heights: the first layer is thicker, the rest are layerHeight
  const tops = [], heights = [];
  let z = s.firstLayerHeight;
  tops.push(z); heights.push(s.firstLayerHeight);
  while (z + s.layerHeight / 2 < maxZ - 1e-4) { z += s.layerHeight; tops.push(Math.round(z * 1000) / 1000); heights.push(s.layerHeight); }
  const mids = tops.map((t, i) => t - heights[i] / 2);
  progress(0.02, 'Cutting the model into layers');
  const outlines = sliceMesh(tris, mids);
  const L = outlines.length;

  // per layer: islands, walls, fill areas
  progress(0.15, 'Making walls');
  const spacingOf = (w, h) => w - h * (1 - Math.PI / 4);
  const layers = [];
  for (let i = 0; i < L; i++) {
    const h = heights[i];
    const w = i === 0 ? s.firstLayerLineWidth : s.lineWidth;
    const sp = spacingOf(w, h);
    const isl = islands(outlines[i]).map((poly) => {
      const walls = [];
      for (let k = 0; k < s.wallLoops; k++) {
        const loopPaths = offset(poly, -(w / 2 + k * sp));
        if (!loopPaths.length) break;
        walls.push(loopPaths);
      }
      const inner = walls.length === s.wallLoops ? offset(poly, -(w / 2 + (s.wallLoops - 1) * sp + sp / 2)) : [];
      return { poly, walls, fill: inner };
    });
    layers.push({ z: tops[i], h, w, sp, islands: isl, region: outlines[i] });
    if (i % 20 === 0) progress(0.15 + 0.25 * i / L, 'Making walls');
  }

  // top and bottom solid areas: fill area that is not covered by all of the
  // next `topLayers` layers (top) or all of the previous `bottomLayers` layers (bottom)
  progress(0.4, 'Finding top and bottom surfaces');
  const coverUp = (i, n) => {
    let c = null;
    for (let j = i + 1; j <= i + n; j++) {
      if (j >= L) return [];
      c = c === null ? layers[j].region : inter(c, layers[j].region);
      if (!c.length) return [];
    }
    return c || [];
  };
  const coverDown = (i, n) => {
    let c = null;
    for (let j = i - 1; j >= i - n; j--) {
      if (j < 0) return [];
      c = c === null ? layers[j].region : inter(c, layers[j].region);
      if (!c.length) return [];
    }
    return c || [];
  };
  for (let i = 0; i < L; i++) {
    const ly = layers[i];
    const up = s.topLayers > 0 ? coverUp(i, s.topLayers) : null;
    const down = s.bottomLayers > 0 ? coverDown(i, s.bottomLayers) : null;
    const nextRegion = i + 1 < L ? layers[i + 1].region : [];
    for (const is of ly.islands) {
      if (!is.fill.length) { is.top = []; is.solid = []; is.sparse = []; continue; }
      let solid = [];
      if (up) solid = union(solid, diff(is.fill, up));
      if (down) solid = union(solid, diff(is.fill, down));
      // drop thin slivers of solid infill (thinner than about 2 lines)
      solid = inter(offset(offset(solid, -ly.sp), ly.sp * 1.5), is.fill);
      if (area(solid) < ly.w * ly.w * 4) solid = [];
      const top = s.topLayers > 0 ? inter(solid, diff(is.fill, nextRegion)) : [];
      is.top = area(top) > ly.w * ly.w * 2 ? top : [];
      is.solid = is.top.length ? diff(solid, is.top) : solid;
      is.sparse = s.infillDensity > 0 ? diff(is.fill, solid) : [];
    }
    if (i % 20 === 0) progress(0.4 + 0.2 * i / L, 'Finding top and bottom surfaces');
  }

  // ---------------------------------------------------------------- supports
  // Overhang = the part of a layer that sticks out more than the angle allows over the
  // layer below. Support goes down from there (with a gap of 1 layer under the model and
  // an XY gap beside it) until it reaches the bed, or the model (if "everywhere").
  const support = new Array(L).fill(null).map(() => ({ body: [], iface: [] }));
  if (s.supportEnable === 'on' && L > 2) {
    progress(0.6, 'Making supports');
    const allow = s.layerHeight / Math.tan(Math.max(5, Math.min(85, s.supportAngle)) * Math.PI / 180);
    const over = new Array(L).fill(null).map(() => []);
    for (let i = 1; i < L; i++) {
      // thin rings from round surfaces add up as the support goes down, so keep them
      const o = diff(layers[i].region, offset(layers[i - 1].region, allow));
      if (area(o) > 0.02) over[i] = o;
    }
    const gap = 1; // layers between support top and the model
    const xyGap = s.supportXYGap;
    let shadow = [];
    const shadows = [];
    if (s.supportBuildPlateOnly === 'on') {
      for (let i = 0; i < L; i++) { shadows.push(shadow); shadow = union(shadow, layers[i].region); }
    }
    const S = new Array(L + 2).fill(null).map(() => []);
    for (let i = L - 1; i >= 0; i--) {
      const above = i + 1 + gap < L ? over[i + 1 + gap] : [];
      let a = union(S[i + 1], above);
      if (!a.length) continue;
      a = diff(a, offset(layers[i].region, xyGap));
      if (s.supportBuildPlateOnly === 'on' && shadows[i] && shadows[i].length) a = diff(a, offset(shadows[i], xyGap));
      // close small gaps between the rings, drop crumbs
      a = offset(offset(a, 0.3), -0.3);
      S[i] = area(a) > 0.5 ? a : [];
      if (i % 20 === 0) progress(0.6 + 0.05 * (L - i) / L, 'Making supports');
    }
    for (let i = 0; i < L; i++) {
      if (!S[i].length) continue;
      const iface = s.supportInterfaceLayers > 0
        ? diff(S[i], S.slice(i + 1, i + 1 + s.supportInterfaceLayers).reduce((acc, x, k) => (k === 0 ? x : inter(acc, x)), []))
        : [];
      support[i].iface = area(iface) > 0.3 ? iface : [];
      support[i].body = support[i].iface.length ? diff(S[i], support[i].iface) : S[i];
    }
  }

  // ---------------------------------------------------------------- G-code
  progress(0.65, 'Writing G-code');
  seamMode = s.seamPosition || 'back';
  seamSeed = 12345;
  const W = new Writer(s);
  const firstTemp = s.firstLayerNozzleTemp || s.nozzleTemp, firstBed = s.firstLayerBedTemp || s.bedTemp;
  W.line('; generated by Voron Sim slicer (runs in your browser, OrcaSlicer-style principles)');
  W.line(`; objects: ${s.objectNames || 'plate'}`);
  W.line(`; layer_height = ${s.layerHeight}, first_layer_height = ${s.firstLayerHeight}, line_width = ${s.lineWidth}`);
  W.line(`; wall_loops = ${s.wallLoops}, top_shell_layers = ${s.topLayers}, bottom_shell_layers = ${s.bottomLayers}`);
  W.line(`; sparse_infill_density = ${s.infillDensity}%, sparse_infill_pattern = ${s.infillPattern}`);
  W.line(`; filament_type = ${s.material}, nozzle_temperature = ${s.nozzleTemp}, bed_temperature = ${s.bedTemp}`);
  W.line(`; enable_support = ${s.supportEnable}, support_on_build_plate_only = ${s.supportBuildPlateOnly}, support_threshold_angle = ${s.supportAngle}`);
  W.line(`; brim_width = ${s.brimWidth}, ironing = ${s.ironing}, seam_position = ${s.seamPosition}, wall_sequence = ${s.wallOrder}, z_hop = ${s.zHop}`);
  W.line('; HEADER_STATS');
  if (s.startGcode && s.startGcode.trim()) {
    // the printer preset's "Machine start G-code" (OrcaSlicer placeholders already filled in)
    W.line('; MACHINE_START_GCODE_BEGIN');
    for (const l of s.startGcode.split('\n')) W.line(l);
    W.line('; MACHINE_START_GCODE_END');
  } else {
    W.line(`M140 S${firstBed} ; start bed heating`);
    W.line('M104 S150 ; preheat nozzle (no ooze)');
    W.line('PRINT_START');
    W.line(`M190 S${firstBed} ; wait for bed`);
    W.line(`M109 S${firstTemp} ; wait for hotend`);
  }
  W.line('G90');
  W.line('M83 ; relative extrusion');
  W.line('M107');
  W.line('G1 Z5 F900');
  W.z = 5;
  // purge line along the front edge
  W.setType('Custom');
  W.travel(Math.max(5, Math.min(BX - 105, 20)), 5);
  W.moveZ(0.3);
  W.extrude(W.x + 100, 5, 0.6, 0.3, 25);
  W.retract();
  W.moveZ(1);

  let pos = [W.x, W.y];
  for (let i = 0; i < L; i++) {
    const ly = layers[i];
    const first = i === 0;
    W.line(';LAYER_CHANGE');
    W.line(`;Z:${ly.z.toFixed(3)}`);
    W.line(`;HEIGHT:${ly.h.toFixed(3)}`);
    if (i === 1 && s.nozzleTemp !== firstTemp) W.line(`M104 S${s.nozzleTemp}`);
    if (i === 1 && s.bedTemp !== firstBed) W.line(`M140 S${s.bedTemp}`);
    if (i === s.noFanFirstLayers && s.fanPercent > 0) {
      W.line(`M106 S${Math.round(s.fanPercent * 2.55)}`);
    }
    W.retract();
    W.moveZ(ly.z);
    const sp = (v) => (first ? Math.min(v, s.firstLayerSpeed) : v);

    // skirt around the first layer
    if (first && s.skirtLoops > 0) {
      W.setType('Skirt');
      const hull = union(ly.region);
      for (let k = 0; k < s.skirtLoops; k++) {
        const sk = offset(hull, s.skirtDistance + ly.w / 2 + k * ly.sp, JT.jtRound);
        for (const p of sk) if (C.Clipper.Area(p) > 0) W.loop(p, seamIndex(p), ly.w, ly.h, sp(s.outerWallSpeed));
      }
      pos = [W.x, W.y];
    }

    // brim: loops around the outside of each part on the first layer
    if (first && s.brimWidth > 0) {
      W.setType('Brim');
      const outers = ly.islands.map((is) => is.poly[0]);
      const n = Math.max(1, Math.round(s.brimWidth / ly.sp));
      for (let k = n - 1; k >= 0; k--) {
        const b = offset(union(outers), ly.w / 2 + k * ly.sp, JT.jtRound);
        for (const p of b) if (C.Clipper.Area(p) > 0) W.loop(p, seamIndex(p), ly.w, ly.h, sp(s.outerWallSpeed));
      }
      pos = [W.x, W.y];
    }

    // support for this layer (printed before the model, like Orca)
    const sup = support[i];
    if (sup.body.length || sup.iface.length) {
      const body = offset(sup.body, -ly.w / 2);
      if (body.length) {
        W.setType('Support');
        for (const l of orderLines(fillLines(body, s.supportAngleLines || 0, s.supportSpacing), pos)) W.polyline(l, ly.w, ly.h, sp(s.supportSpeed));
      }
      const iface = offset(sup.iface, -ly.w / 2);
      if (iface.length) {
        W.setType('Support interface');
        for (const l of orderLines(fillLines(iface, 90, ly.sp * 1.4), [W.x, W.y])) W.polyline(l, ly.w, ly.h, sp(s.supportInterfaceSpeed));
      }
      pos = [W.x, W.y];
    }

    // islands, nearest first
    const todo = ly.islands.slice();
    while (todo.length) {
      let bi = 0, bd = Infinity;
      todo.forEach((is, k) => {
        const p = is.poly[0][seamIndex(is.poly[0])];
        const d = (p.X / SCALE - pos[0]) ** 2 + (p.Y / SCALE - pos[1]) ** 2;
        if (d < bd) { bd = d; bi = k; }
      });
      const is = todo.splice(bi, 1)[0];
      // walls: inner walls first, outer wall last (Orca default "inner/outer"),
      // or the outer wall first ("outer/inner", better size accuracy)
      seamPos = [W.x, W.y];
      const order = is.walls.map((_, k) => k);
      if (s.wallOrder !== 'outer-inner') order.reverse();
      for (const k of order) {
        W.setType(k === 0 ? 'Outer wall' : 'Inner wall');
        const speed = sp(k === 0 ? s.outerWallSpeed : s.innerWallSpeed);
        for (const p of is.walls[k]) W.loop(p, seamIndex(p), ly.w, ly.h, speed);
      }
      // a short wipe move inwards after the outer wall is not needed for the simulator
      pos = [W.x, W.y];
      const shrink = -(ly.sp / 2) + s.infillOverlap * ly.sp; // line centres inside the fill area
      const angle = (i % 2 ? -1 : 1) * 45;
      const doLines = (region, type, lines, speed, flow = 1) => {
        if (!lines.length) return;
        W.setType(type);
        for (const l of orderLines(lines, pos)) W.polyline(l, ly.w, ly.h, speed, flow);
        pos = [W.x, W.y];
      };
      if (first) {
        const all = offset(union(is.solid.concat(is.top, is.sparse)), shrink);
        doLines(all, 'Bottom surface', fillLines(all, angle, ly.sp), sp(s.solidInfillSpeed));
      } else {
        const sparseArea = offset(is.sparse, shrink);
        const d = Math.max(1, Math.min(100, s.infillDensity)) / 100;
        let lines = [];
        if (s.infillDensity > 0 && sparseArea.length) {
          if (s.infillPattern === 'grid') {
            lines = fillLines(sparseArea, 45, 2 * ly.sp / d).concat(fillLines(sparseArea, -45, 2 * ly.sp / d));
          } else if (s.infillPattern === 'triangles') {
            const g = 3 * ly.sp / d;
            lines = fillLines(sparseArea, 0, g).concat(fillLines(sparseArea, 60, g), fillLines(sparseArea, -60, g));
          } else if (s.infillPattern === 'gyroid') {
            lines = gyroidLines(sparseArea, ly.z, 2 * ly.sp / d * 1.6);
          } else {
            lines = fillLines(sparseArea, angle, ly.sp / d);
          }
        }
        doLines(sparseArea, 'Sparse infill', lines, s.sparseInfillSpeed);
        const solidArea = offset(is.solid, shrink);
        doLines(solidArea, 'Internal solid infill', fillLines(solidArea, angle, ly.sp), s.solidInfillSpeed);
        const topArea = offset(is.top, shrink);
        doLines(topArea, 'Top surface', fillLines(topArea, angle, ly.sp), s.topSurfaceSpeed);
        // ironing: go over the top surface again with very little plastic to make it smooth
        if (s.ironing === 'on' && is.top.length) {
          const ironArea = offset(is.top, -ly.w);
          doLines(ironArea, 'Ironing', fillLines(ironArea, angle + 90, s.ironingSpacing), s.ironingSpeed, s.ironingFlow / 100);
        }
      }
    }
    if (i % 10 === 0) progress(0.6 + 0.38 * i / L, `Writing G-code (layer ${i + 1} of ${L})`);
  }
  W.retract();
  W.setType('Custom');
  W.line('M107');
  if (s.endGcode && s.endGcode.trim()) { W.line('; MACHINE_END_GCODE_BEGIN'); for (const l of s.endGcode.split('\n')) W.line(l); W.line('; MACHINE_END_GCODE_END'); }
  else W.line('PRINT_END');

  const grams = W.e * W.filArea / 1000 * s.filamentDensity;
  const stats = {
    layers: L, height: tops[L - 1] || 0, filamentMm: W.e, grams, estSeconds: W.time,
    lines: W.out.length, sliceMs: Date.now() - t0,
  };
  const hi = W.out.indexOf('; HEADER_STATS');
  W.out[hi] = `; total layers = ${L}\n; filament used [mm] = ${W.e.toFixed(1)}\n; filament used [g] = ${grams.toFixed(2)}\n; estimated printing time (moves only) = ${fmtTime(W.time)}`;
  progress(1, 'Done');
  return { gcode: W.out.join('\n') + '\n', stats };
}

export function fmtTime(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}

export const _internal = { sliceMesh, fillLines, offset, islands, area, SCALE };
