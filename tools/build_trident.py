# Build the Voron Trident (250 size) Cosmetics model from the Trident STEP meshes
# (mesh.npz + mesh.json from ocp_mesh.py). Still model, one VSM1 file, one sub mesh per
# material. Printed parts: the Trident CAD names its accent parts "[a]_" like the print files.
# Usage: build_trident.py <dir with mesh.npz/json> <out .vsm.gz>
import sys, json, re, struct, gzip
import numpy as np
import trimesh

src, out = sys.argv[1], sys.argv[2]
data = np.load(src + '/mesh.npz')
info = {x['tag']: x for x in json.load(open(src + '/mesh.json'))}

SKIP = [r'/Tools:', r'_(300|350)(_x2)?:\d+$', r'/skirt_corner_[ab](_x2)?:', r'/z_carriage_(left|right|rear):',
        r'Foam Tape', r'Mini12864 Assembly:\d+$', r'/Panel:\d+$']


def leaf_of(n):
    p = n.split('/')
    return re.sub(r'( \(\d+\))?:\d+$', '', p[-1] if not p[-1].startswith('=>') else p[-2])


def material(n):
    leaf = leaf_of(n)
    th = '/Toolhead_Assembly:' in n
    if re.search(r'Door Panel|Side Panel|Top Panel', leaf): return 'glass'
    if re.search(r'Rear Panel|Deck_Panel', leaf): return 'panel'
    if re.search(r'HFSB|Extrusion', leaf): return 'frame'
    if re.search(r'Belt$', leaf): return 'belt'
    if re.search(r'MGN|Shaft', leaf): return 'steel'
    if re.search(r'NEMA|LDO-36STH|17HS', leaf): return 'motor'
    if re.search(r'10x11', leaf): return 'chain'
    if re.search(r'MIC6 Bed', leaf): return 'alu'
    if re.search(r'Flex Sheet', leaf): return 'pei'
    if re.search(r'GT2|F695|MR825|Pulley|Drive_Gear|Idler_Gear|50T|Bearing|Meanwell|Heatsink|Revo|V7_', leaf): return 'alu'
    if re.search(r'PTFE(?!_Holder)', leaf): return 'ptfe'
    if re.search(r'Octopus$|Raspberry Pi|PCB$|pcb$|Mini12864 Screen|adxl345', leaf): return 'pcb'
    if re.search(r'Fan$|4010|5015|6020', leaf): return 'fan'
    if re.search(r'^(221-41|8008:|8009:|c-3-|Fuse|Switch|JR Mains|Main Relay|Kill Button|Jog|Contacts|Plunger|Spring|'
                 r'Omron|Panasonic|GE5C|Rubber Foot|Bed heater|Thermal Fuse|Ring Terminal|JST|M\d|circlip|Needle|'
                 r'LED_Diffuser$|SOLID|Lever|PRODUCT_NAME|Din_Mount Foam|Heat)', leaf): return 'hw'
    if leaf.startswith('[a]'): return 'thaccent' if th else 'accent'
    return 'thmain' if th else 'primary'


buckets = {}
for key in data.files:
    if key[0] != 'v': continue
    tag = int(key[1:]); n = info[tag]['name']
    if any(re.search(s, n) for s in SKIP): continue
    buckets.setdefault(material(n), []).append((data[key].astype(np.float64), data['f%d' % tag]))

# place: bed centre at x/y 175 (like the 2.4 view), frame bottom near z -130
allv = np.concatenate([v for parts in buckets.values() for v, _ in parts])
lo, hi = allv.min(0), allv.max(0)
shift = np.array([175 - (lo[0] + hi[0]) / 2, 175 - (lo[1] + hi[1]) / 2, -130 - lo[2]])
print('bbox', np.round(lo), np.round(hi), 'shift', np.round(shift))

TARGET = {'glass': 2000, 'panel': 3000, 'frame': 60000, 'belt': 6000, 'steel': 15000, 'motor': 20000, 'chain': 15000,
          'alu': 30000, 'pei': 2000, 'ptfe': 6000, 'pcb': 12000, 'fan': 8000, 'hw': 20000,
          'accent': 50000, 'primary': 90000, 'thmain': 25000, 'thaccent': 10000}
buf = bytearray(b'VSM1'); buf += struct.pack('<I', len(buckets)); total = 0
for mname, parts in buckets.items():
    vs, fs, base = [], [], 0
    for v, f in parts: vs.append(v + shift); fs.append(f + base); base += len(v)
    mesh = trimesh.Trimesh(np.concatenate(vs), np.concatenate(fs), process=True)
    t = TARGET.get(mname, 10000)
    if len(mesh.faces) > t:
        try: mesh = mesh.simplify_quadric_decimation(face_count=t, aggression=7)
        except Exception as e: print('decimate failed', mname, e)
    mesh.merge_vertices()
    V = np.asarray(mesh.vertices); F = np.asarray(mesh.faces)
    mn = V.min(0); mx = V.max(0); sc = np.maximum(mx - mn, 1e-6) / 65535.0
    q = np.round((V - mn) / sc).astype(np.uint16)
    nb = mname.encode()
    buf += struct.pack('<B', len(nb)) + nb + struct.pack('<II', len(V), len(F))
    buf += struct.pack('<3f', *mn) + struct.pack('<3f', *sc) + q.tobytes()
    buf += F.astype(np.uint16 if len(V) < 65536 else np.uint32).tobytes()
    while len(buf) % 4: buf += b'\0'
    total += len(F)
    print(mname, 'parts', len(parts), 'tris', len(F))
open(out, 'wb').write(gzip.compress(bytes(buf), 9))
print('total tris', total, 'raw', len(buf))
