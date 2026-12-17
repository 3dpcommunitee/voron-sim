// Loads the small ".vsm.gz" mesh files in models/ (made from the official Voron CAD).
// Format: "VSM1", u32 groups, then per group: u8 nameLen, name, u32 verts, u32 tris,
// f32 min[3], f32 scale[3], u16 positions (quantized), u16/u32 indices, pad to 4 bytes.
import * as THREE from '../vendor/three.bundle.min.js';

const cache = new Map();

async function fetchBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ': ' + res.status);
  let body = res.body;
  if (url.endsWith('.gz') && typeof DecompressionStream !== 'undefined') {
    body = body.pipeThrough(new DecompressionStream('gzip'));
  }
  return new Uint8Array(await new Response(body).arrayBuffer());
}

export function parseVsm(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== 'VSM1') throw new Error('not a VSM1 file');
  let p = 4;
  const n = dv.getUint32(p, true); p += 4;
  const out = {};
  for (let g = 0; g < n; g++) {
    const len = bytes[p]; p += 1;
    const name = new TextDecoder().decode(bytes.subarray(p, p + len)); p += len;
    const nv = dv.getUint32(p, true), nt = dv.getUint32(p + 4, true); p += 8;
    const mn = [0, 1, 2].map(i => dv.getFloat32(p + i * 4, true)); p += 12;
    const sc = [0, 1, 2].map(i => dv.getFloat32(p + i * 4, true)); p += 12;
    const pos = new Float32Array(nv * 3);
    for (let i = 0; i < nv * 3; i++) pos[i] = mn[i % 3] + dv.getUint16(p + i * 2, true) * sc[i % 3];
    p += nv * 6;
    const big = nv >= 65536;
    const idx = big ? new Uint32Array(nt * 3) : new Uint16Array(nt * 3);
    for (let i = 0; i < nt * 3; i++) idx[i] = big ? dv.getUint32(p + i * 4, true) : dv.getUint16(p + i * 2, true);
    p += nt * 3 * (big ? 4 : 2);
    while (p % 4) p++;
    out[name] = creased(pos, idx, 35);
  }
  return out;
}

// Build a non-indexed geometry with "creased" normals: smooth on curved faces,
// sharp on edges where the angle between faces is more than creaseDeg.
function creased(pos, idx, creaseDeg) {
  const nt = idx.length / 3, nv = pos.length / 3;
  const fn = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z) || 1;
    fn[t * 3] = x / l; fn[t * 3 + 1] = y / l; fn[t * 3 + 2] = z / l;
  }
  // faces around each vertex
  const count = new Uint32Array(nv + 1);
  for (let i = 0; i < idx.length; i++) count[idx[i] + 1]++;
  for (let i = 0; i < nv; i++) count[i + 1] += count[i];
  const fill = count.slice(0, nv), around = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) around[fill[idx[i]]++] = (i / 3) | 0;
  const cos = Math.cos(creaseDeg * Math.PI / 180);
  const P = new Float32Array(nt * 9), N = new Float32Array(nt * 9);
  for (let t = 0; t < nt; t++) {
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k], o = t * 9 + k * 3;
      P[o] = pos[v * 3]; P[o + 1] = pos[v * 3 + 1]; P[o + 2] = pos[v * 3 + 2];
      let x = 0, y = 0, z = 0;
      for (let j = count[v]; j < count[v + 1]; j++) {
        const f = around[j];
        if (fn[f * 3] * fn[t * 3] + fn[f * 3 + 1] * fn[t * 3 + 1] + fn[f * 3 + 2] * fn[t * 3 + 2] >= cos) {
          x += fn[f * 3]; y += fn[f * 3 + 1]; z += fn[f * 3 + 2];
        }
      }
      const l = Math.hypot(x, y, z) || 1;
      N[o] = x / l; N[o + 1] = y / l; N[o + 2] = z / l;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return geo;
}

// Returns a promise of { groupName: BufferGeometry }. Loaded once, shared by all models.
export function loadVsm(url) {
  if (!cache.has(url)) cache.set(url, fetchBytes(url).then(parseVsm));
  return cache.get(url);
}
