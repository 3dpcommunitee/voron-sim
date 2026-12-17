// Read 3D model files (STL binary, STL ASCII, OBJ) into a flat triangle list.
// Result: Float32Array with 9 numbers per triangle (x,y,z of 3 corners), units mm.

export function parseMesh(name, buffer) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.obj')) return parseOBJ(new TextDecoder().decode(buffer));
  if (lower.endsWith('.stl')) return parseSTL(buffer);
  throw new Error('Unsupported file type. Use .stl or .obj');
}

export function parseSTL(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 84) {
    const dv = new DataView(buffer);
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === bytes.length) return parseBinarySTL(dv, n);
  }
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 1000)));
  if (/^\s*solid/.test(head) && /facet|endsolid/.test(new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4000))))) {
    return parseAsciiSTL(new TextDecoder().decode(bytes));
  }
  if (bytes.length >= 84) {
    // Some programs write a wrong length; read what is there.
    const dv = new DataView(buffer);
    const n = Math.min(dv.getUint32(80, true), Math.floor((bytes.length - 84) / 50));
    if (n > 0) return parseBinarySTL(dv, n);
  }
  throw new Error('This STL file is empty or damaged');
}

function parseBinarySTL(dv, n) {
  const out = new Float32Array(n * 9);
  let o = 84;
  for (let i = 0; i < n; i++) {
    o += 12; // skip the normal, we compute our own
    for (let k = 0; k < 9; k++) { out[i * 9 + k] = dv.getFloat32(o, true); o += 4; }
    o += 2;
  }
  return out;
}

function parseAsciiSTL(text) {
  const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
  const v = [];
  let m;
  while ((m = re.exec(text))) v.push(+m[1], +m[2], +m[3]);
  const n = Math.floor(v.length / 9);
  if (!n) throw new Error('No triangles found in this STL file');
  return new Float32Array(v.slice(0, n * 9));
}

export function parseOBJ(text) {
  const verts = [];
  const tris = [];
  for (const line of text.split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') verts.push(+p[1], +p[2], +p[3]);
    else if (p[0] === 'f') {
      const idx = p.slice(1).map(s => {
        const i = parseInt(s.split('/')[0], 10);
        return i < 0 ? verts.length / 3 + i : i - 1;
      });
      for (let k = 1; k + 1 < idx.length; k++) tris.push(idx[0], idx[k], idx[k + 1]);
    }
  }
  if (!tris.length) throw new Error('No faces found in this OBJ file');
  const out = new Float32Array(tris.length * 3);
  for (let i = 0; i < tris.length; i++) {
    out[i * 3] = verts[tris[i] * 3]; out[i * 3 + 1] = verts[tris[i] * 3 + 1]; out[i * 3 + 2] = verts[tris[i] * 3 + 2];
  }
  return out;
}

// Write a binary STL (used to download the plate).
export function writeSTL(tris) {
  const n = tris.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const head = 'Voron Sim plate';
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, n, true);
  let o = 84;
  for (let i = 0; i < n; i++) {
    const t = i * 9;
    const ux = tris[t + 3] - tris[t], uy = tris[t + 4] - tris[t + 1], uz = tris[t + 5] - tris[t + 2];
    const vx = tris[t + 6] - tris[t], vy = tris[t + 7] - tris[t + 1], vz = tris[t + 8] - tris[t + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true); o += 12;
    for (let k = 0; k < 9; k++) { dv.setFloat32(o, tris[t + k], true); o += 4; }
    o += 2;
  }
  return buf;
}

// Small 3x3 matrix helpers (row-major) for rotate/scale.
export function rotationMatrix(rx, ry, rz) {
  const [a, b, c] = [rx, ry, rz].map(d => d * Math.PI / 180);
  const cx = Math.cos(a), sx = Math.sin(a), cy = Math.cos(b), sy = Math.sin(b), cz = Math.cos(c), sz = Math.sin(c);
  // R = Rz * Ry * Rx
  return [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ];
}

// Apply scale (s = [sx,sy,sz]) then rotation, return new triangle array and its bounds.
export function transformTris(src, s, R) {
  const out = new Float32Array(src.length);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i] * s[0], y = src[i + 1] * s[1], z = src[i + 2] * s[2];
    const X = R[0] * x + R[1] * y + R[2] * z, Y = R[3] * x + R[4] * y + R[5] * z, Z = R[6] * x + R[7] * y + R[8] * z;
    out[i] = X; out[i + 1] = Y; out[i + 2] = Z;
    if (X < min[0]) min[0] = X; if (X > max[0]) max[0] = X;
    if (Y < min[1]) min[1] = Y; if (Y > max[1]) max[1] = Y;
    if (Z < min[2]) min[2] = Z; if (Z > max[2]) max[2] = Z;
  }
  return { tris: out, min, max };
}

// Move the triangles so the bounding box center is at x=y=0 and the bottom is z=0.
export function centerTris(t) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i += 3) {
    for (let k = 0; k < 3; k++) { const v = t[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  }
  const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  for (let i = 0; i < t.length; i += 3) { t[i] -= c[0]; t[i + 1] -= c[1]; t[i + 2] -= c[2]; }
  return t;
}
