# Build the Voron Trident (250 size) Cosmetics model from the Trident STEP meshes
# (mesh.npz + mesh.json from ocp_mesh.py). Still model, one VSM1 file, one sub mesh per
# material. Printed parts: the Trident CAD names its accent parts "[a]_" like the print files.
# Usage: build_trident.py <dir with mesh.npz/json> <out .vsm.gz> [250|300|350]
# The CAD is the 250 size with skirts for all three sizes. 300 / 350: the model is made bigger
# like tools/build_frame350.py: +50 / +100 mm on X and Y, cut at the bed centre. Long parts
# (extrusions, rails, belts, panels, bed) are stretched; small parts and small assemblies move
# with the side their centre is on; parts across the cut move half. Z is the same for all sizes.
import sys, json, re, struct, gzip
import numpy as np
import trimesh
sys.path.insert(0, __import__('os').path.dirname(__file__))
from fan_rotor import split_fan

src, out = sys.argv[1], sys.argv[2]
SIZE = int(sys.argv[3]) if len(sys.argv) > 3 else 250
GROW = float(SIZE - 250)
data = np.load(src + '/mesh.npz')
info = {x['tag']: x for x in json.load(open(src + '/mesh.json'))}

OTHER = '|'.join(str(x) for x in (250, 300, 350) if x != SIZE)
SKIP = [r'/Tools:', r'_(' + OTHER + r')(_x2)?:\d+$', r'/skirt_corner_[ab](_x2)?:', r'/z_carriage_(left|right|rear):',
        r'Foam Tape', r'Mini12864 Assembly:\d+$', r'/Panel:\d+$', r'/Rubber Foot:\d+$']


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
    # Stealthburner LEDs: [c]_ diffuser is clear, [o]_ carrier and mask are opaque (black)
    if re.search(r'(?i)^led_diffuser$', leaf): return 'ptfe'
    if re.search(r'(?i)^(led_carrier|led_diffuser_mask)$', leaf): return 'hw'
    if re.search(r'^(221-41|8008:|8009:|c-3-|Fuse|Switch|JR Mains|Main Relay|Kill Button|Jog|Contacts|Plunger|Spring|'
                 r'Omron|Panasonic|GE5C|Rubber Foot|Bed heater|Thermal Fuse|Ring Terminal|JST|M\d|circlip|Needle|'
                 r'LED_Diffuser$|SOLID|Lever|PRODUCT_NAME|Din_Mount Foam|Heat)', leaf): return 'hw'
    # Accent parts the CAD does not name "[a]_" (print files: Voron-Trident Panels/ptfe_rear_plate/[a]_exhaust_grill,
    # Skirt/[a]_keystone_blank_insert; Voron-Stealthburner Clockwork2.5 [a]_guidler_a/b, [a]_latch, [a]_latch_shuttle, [a]_pcb_spacer)
    if re.search(r'(?i)^(Exhaust Grill|Keystone Blank(_\d+)?|Guilder_[AB]|Latch|Shuttle|PCB_Spacer)$', leaf) or leaf.startswith('[a]'):
        return 'thaccent' if th else 'accent'
    return 'thmain' if th else 'primary'


# bed centre in the CAD: the cut for the bigger sizes
_bed = [x['bb'] for x in info.values() if 'MIC6 Bed' in x['name'] and '=>' in x['name']]
SPLIT = np.array([(_bed[0][0] + _bed[0][3]) / 2, (_bed[0][1] + _bed[0][4]) / 2]) if _bed else np.array([-195.0, 156.0])
print('size', SIZE, 'split', np.round(SPLIT))
# boxes of small assemblies (they move as one block) and of the cable chains (links spread out)
ASM = {}
for _x in info.values():
    if not _x.get('keep', True) or any(re.search(_s, _x['name']) for _s in SKIP): continue
    _b = np.array(_x['bb'], dtype=float); _p = _x['name'].split('/')
    for _d in range(2, len(_p)):
        _k = '/'.join(_p[:_d])
        ASM[_k] = np.concatenate([np.minimum(ASM[_k][:3], _b[:3]), np.maximum(ASM[_k][3:], _b[3:])]) if _k in ASM else _b


def grow_half(v, a, lo, hi, right, grow):
    # a wide panel on one side of the cut (front door): it gets wider by grow/2 to the middle,
    # so the two doors meet again (no gap in the middle)
    k = (hi[a] - lo[a] + grow / 2) / (hi[a] - lo[a])
    if right: v[:, a] = hi[a] + grow - (hi[a] - v[:, a]) * k
    else: v[:, a] = lo[a] + (v[:, a] - lo[a]) * k

def place(n, v):
    if GROW == 0: return v
    m = material(n)
    lo, hi = v.min(0), v.max(0)
    p = n.split('/')
    chain = next(('/'.join(p[:d]) for d in range(2, len(p)) if '10x11 Chain' in p[d - 1]), None)
    if m not in ('frame', 'belt', 'steel', 'glass', 'panel', 'ptfe', 'pei') and 'MIC6 Bed' not in n:
        for d in range(len(p) - 1, 1, -1):   # biggest small assembly that holds this part
            ab = ASM.get('/'.join(p[:d]))
            if ab is not None and np.all(ab[3:] - ab[:3] < 200): lo, hi = ab[:3], ab[3:]
    v = v.copy(); c = (lo + hi) / 2; ext = hi - lo
    long_part = m in ('frame', 'belt', 'steel', 'glass', 'panel', 'ptfe', 'pei') or 'MIC6 Bed' in n
    for a in (0, 1):
        sp = SPLIT[a]
        if chain is not None:
            cb = ASM[chain]
            if cb[a] + 30 < sp < cb[3 + a] - 30:   # links spread along the longer chain
                v[:, a] += (c[a] - cb[a]) * GROW / (cb[3 + a] - cb[a]); continue
        if lo[a] + 30 < sp < hi[a] - 30:
            if long_part or ext[a] > 200: v[v[:, a] > sp, a] += GROW
            else: v[:, a] += GROW / 2
        elif m in ('glass', 'panel') and ext[a] > 100: grow_half(v, a, lo, hi, c[a] > sp, GROW)
        elif c[a] > sp: v[:, a] += GROW
    return v


buckets = {}
for key in data.files:
    if key[0] != 'v': continue
    tag = int(key[1:]); n = info[tag]['name']
    if any(re.search(s, n) for s in SKIP): continue
    m = material(n); v = place(n, data[key].astype(np.float64)); f = data['f%d' % tag]
    if m == 'fan':
        # fans: the turning part is its own sub mesh "rotor:<kind>:<n>" (the simulator / Cosmetics spin it).
        # 5015 blower = part cooling fan, 4010 = hotend fan, 6020 = electronics bay fans (skirt)
        kind = 'part' if '5015' in n else 'hotend' if '4010' in n else 'ctrl' if '6020' in n else 'other'
        (rv, rf), (v, f) = split_fan(v, f)
        nr = sum(1 for k in buckets if k.startswith('rotor:%s:' % kind))
        buckets['rotor:%s:%d' % (kind, nr)] = [(rv, rf)]
    buckets.setdefault(m, []).append((v, f))

# place: bed centre at x/y 175 (like the 2.4 view), frame bottom near z -130
allv = np.concatenate([v for parts in buckets.values() for v, _ in parts])
lo, hi = allv.min(0), allv.max(0)
shift = np.array([175 - (lo[0] + hi[0]) / 2, 175 - (lo[1] + hi[1]) / 2, -130 - lo[2]])
print('bbox', np.round(lo), np.round(hi), 'shift', np.round(shift))

TARGET = {'glass': 2000, 'panel': 3000, 'frame': 60000, 'belt': 6000, 'steel': 15000, 'motor': 20000, 'chain': 15000,
          'alu': 30000, 'pei': 2000, 'ptfe': 6000, 'pcb': 12000, 'fan': 14000, 'hw': 20000,
          'accent': 50000, 'primary': 90000, 'thmain': 35000, 'thaccent': 30000}
buf = bytearray(b'VSM1'); buf += struct.pack('<I', len(buckets)); total = 0
for mname, parts in buckets.items():
    vs, fs, base = [], [], 0
    for v, f in parts: vs.append(v + shift); fs.append(f + base); base += len(v)
    mesh = trimesh.Trimesh(np.concatenate(vs), np.concatenate(fs), process=True)
    t = TARGET.get(mname, 2500 if mname.startswith('rotor:') else 10000)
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
