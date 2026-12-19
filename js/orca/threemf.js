// 3MF files (OrcaSlicer projects): write and read in the browser, no libraries.
// A 3MF file is a ZIP file with XML inside. Write: ZIP "stored" (no compression). Read: stored or deflate.
// Write follows OrcaSlicer's project layout (src/libslic3r/Format/bbs_3mf.cpp): 3D/3dmodel.model,
// Metadata/project_settings.config (all settings, JSON) and Metadata/model_settings.config (object names).

// ---------------------------------------------------------------- ZIP
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// deflate when the browser can (CompressionStream), else store
async function deflate(data) {
  if (typeof CompressionStream === 'undefined' || data.length < 256) return null;
  try {
    const s = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const out = new Uint8Array(await new Response(s).arrayBuffer());
    return out.length < data.length ? out : null;
  } catch { return null; }
}

export async function zip(files) { // files: [{ name, data: Uint8Array | string }]
  const enc = new TextEncoder();
  const parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const raw = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const name = enc.encode(f.name);
    const crc = crc32(raw);
    const packed = await deflate(raw);
    const data = packed || raw;
    const method = packed ? 8 : 0;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, method, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, name.length, true);
    c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  const csize = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

export async function unzip(buffer) { // -> Map(name -> Uint8Array)
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(buffer instanceof ArrayBuffer ? buffer : u8.buffer);
  let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('This is not a ZIP / 3MF file.');
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const out = new Map();
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const loc = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    const start = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true);
    const raw = u8.subarray(start, start + csize);
    if (method === 0) out.set(name, raw);
    else if (method === 8) {
      const s = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out.set(name, new Uint8Array(await new Response(s).arrayBuffer()));
    }
  }
  return out;
}

// ---------------------------------------------------------------- write
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f6 = (v) => String(Math.round(v * 1e6) / 1e6);

// objects: [{ name, tris: Float32Array (local, 9 numbers per triangle), tx, ty, tz, printable }]
// config: flat Orca config (strings / arrays) or null for a "generic" 3MF
export async function write3mf(objects, { config = null, title = 'Untitled', app = 'Voron Sim (OrcaSlicer look)' } = {}) {
  const res = [], build = [];
  objects.forEach((o, i) => {
    const id = i + 1;
    const map = new Map();
    const verts = [];
    const tri = [];
    const t = o.tris;
    for (let k = 0; k < t.length; k += 3) {
      const key = `${f6(t[k])} ${f6(t[k + 1])} ${f6(t[k + 2])}`;
      let vi = map.get(key);
      if (vi === undefined) { vi = verts.length; map.set(key, vi); verts.push(key); }
      tri.push(vi);
    }
    const v = verts.map(s => { const [x, y, z] = s.split(' '); return `<vertex x="${x}" y="${y}" z="${z}"/>`; }).join('\n');
    const tr = [];
    for (let k = 0; k < tri.length; k += 3) if (tri[k] !== tri[k + 1] && tri[k + 1] !== tri[k + 2] && tri[k] !== tri[k + 2]) tr.push(`<triangle v1="${tri[k]}" v2="${tri[k + 1]}" v3="${tri[k + 2]}"/>`);
    res.push(`<object id="${id}" name="${esc(o.name)}" type="model"><mesh><vertices>\n${v}\n</vertices><triangles>\n${tr.join('\n')}\n</triangles></mesh></object>`);
    build.push(`<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f6(o.tx)} ${f6(o.ty)} ${f6(o.tz)}" printable="${o.printable === false ? 0 : 1}"/>`);
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Application">${esc(app)}</metadata>
<metadata name="Title">${esc(title)}</metadata>
<metadata name="CreationDate">${new Date().toISOString().slice(0, 10)}</metadata>
<resources>
${res.join('\n')}
</resources>
<build>
${build.join('\n')}
</build>
</model>
`;
  const files = [
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="gcode" ContentType="text/x.gcode"/></Types>\n' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n' },
    { name: '3D/3dmodel.model', data: model },
  ];
  if (config) {
    files.push({ name: 'Metadata/project_settings.config', data: JSON.stringify(config, null, 4) + '\n' });
    const objs = objects.map((o, i) => `  <object id="${i + 1}">\n    <metadata key="name" value="${esc(o.name)}"/>\n    <metadata key="extruder" value="1"/>\n    <part id="1" subtype="normal_part">\n      <metadata key="name" value="${esc(o.name)}"/>\n    </part>\n  </object>`).join('\n');
    files.push({ name: 'Metadata/model_settings.config', data: `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${objs}\n  <plate>\n    <metadata key="plater_id" value="1"/>\n    <metadata key="plater_name" value=""/>\n    <metadata key="locked" value="false"/>\n${objects.map((o, i) => `    <model_instance>\n      <metadata key="object_id" value="${i + 1}"/>\n      <metadata key="instance_id" value="0"/>\n    </model_instance>`).join('\n')}\n  </plate>\n</config>\n` });
  }
  return await zip(files);
}

// ---------------------------------------------------------------- read
// -> { objects: [{ name, tris (world, Float32Array), printable }], config: object | null }
export async function read3mf(buffer) {
  const files = await unzip(buffer);
  const dec = new TextDecoder();
  const docs = new Map(); // path -> XML document
  for (const [name, data] of files) {
    if (/\.model$/i.test(name)) docs.set('/' + name.replace(/^\//, ''), new DOMParser().parseFromString(dec.decode(data), 'application/xml'));
  }
  const main = docs.get('/3D/3dmodel.model') || [...docs.values()][0];
  if (!main) throw new Error('No 3D model inside this 3MF file.');
  const mainPath = [...docs.entries()].find(([, d]) => d === main)[0];
  const byTag = (node, tag) => [...node.getElementsByTagName('*')].filter(e => e.localName === tag);
  const objIndex = new Map(); // path|id -> element
  for (const [path, d] of docs) for (const o of byTag(d, 'object')) objIndex.set(path + '|' + o.getAttribute('id'), o);

  const parseT = (s) => { if (!s) return null; const m = s.trim().split(/\s+/).map(Number); return m.length === 12 ? m : null; };
  const mul = (a, b) => { // apply a, then b (3MF row-vector matrices)
    if (!a) return b; if (!b) return a;
    const r = new Array(12);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j] + (i === 3 ? b[9 + j] : 0);
    }
    return r;
  };
  const collect = (path, id, T, out, depth = 0) => {
    const o = objIndex.get(path + '|' + id);
    if (!o || depth > 8) return;
    const mesh = [...o.children].find(c => c.localName === 'mesh');
    if (mesh) {
      const vs = byTag(mesh, 'vertex').map(v => [+v.getAttribute('x'), +v.getAttribute('y'), +v.getAttribute('z')]);
      for (const t of byTag(mesh, 'triangle')) {
        for (const a of ['v1', 'v2', 'v3']) {
          const p = vs[+t.getAttribute(a)];
          if (!p) continue;
          if (T) out.push(p[0] * T[0] + p[1] * T[3] + p[2] * T[6] + T[9], p[0] * T[1] + p[1] * T[4] + p[2] * T[7] + T[10], p[0] * T[2] + p[1] * T[5] + p[2] * T[8] + T[11]);
          else out.push(p[0], p[1], p[2]);
        }
      }
    }
    for (const c of byTag(o, 'component')) {
      let p = path;
      for (const a of c.attributes) if (a.localName === 'path') p = '/' + a.value.replace(/^\//, '');
      collect(p, c.getAttribute('objectid'), mul(parseT(c.getAttribute('transform')), T), out, depth + 1);
    }
  };

  // names from Orca's model_settings.config
  const names = new Map();
  const ms = files.get('Metadata/model_settings.config');
  if (ms) {
    const d = new DOMParser().parseFromString(dec.decode(ms), 'application/xml');
    for (const o of d.getElementsByTagName('object')) {
      const m = [...o.children].find(c => c.tagName === 'metadata' && c.getAttribute('key') === 'name');
      if (m) names.set(o.getAttribute('id'), m.getAttribute('value'));
    }
  }
  const objects = [];
  for (const it of byTag(main, 'item')) {
    const id = it.getAttribute('objectid');
    const out = [];
    collect(mainPath, id, parseT(it.getAttribute('transform')), out);
    if (!out.length) continue;
    const el = objIndex.get(mainPath + '|' + id);
    objects.push({ name: names.get(id) || el?.getAttribute('name') || `Object ${objects.length + 1}`, tris: new Float32Array(out), printable: it.getAttribute('printable') !== '0' });
  }
  let config = null;
  const ps = files.get('Metadata/project_settings.config');
  if (ps) { try { config = JSON.parse(dec.decode(ps)); } catch { config = null; } }
  return { objects, config };
}
