# Usage: build_frame350.py <dir with mesh.npz/json> <out dir> [250|300|350]
# Build the Voron 2.4 350 (or 250 / 300) frame / gantry / X beam meshes from the Voron 2.4 (250 size) STEP
# meshes (mesh.npz + mesh.json from ocp_mesh.py). The 250 model is stretched to 350:
# +100 mm on X and Y (split at the bed centre 127) and +100 mm on Z for the static frame
# (split at z 120). Long parts (extrusions, rails, belts, panels) are stretched vertex by
# vertex; small rigid parts move with the side their centre is on.
# Output: VSM1 files (see pack_model.py) with one sub mesh per material.
import sys, json, re, struct, gzip
import numpy as np
import trimesh

src = sys.argv[1]; outdir = sys.argv[2]
SIZE = int(sys.argv[3]) if len(sys.argv) > 3 else 350   # 250, 300 or 350
data = np.load(src + '/mesh.npz')
info = {x['tag']: x for x in json.load(open(src + '/mesh.json'))}

SPLIT_XY = 127.0; SPLIT_Z = 120.0; GROW = float(SIZE - 250)
BEAM_Y = 183.0; BEAM_Z = 77.9      # X beam centre in the CAD
OFF = -2.0                          # CAD bed (0..254) -> printer coordinates

SKIP = [r'/Controllers \(1\):1/(Spider|S6|SKR|GTR|Duet)', r'/Skirt:.*/(' + '|'.join(str(x) for x in (250, 300, 350) if x != SIZE) + r')( \(\d+\))?:1$',
        r'IGUS Z Chain', r'/Bottom Panel:', r'Mini12864 Assembly', r'PTFE Guide Tube', r'/X Carriage:',
        r'/X_Cable_Chain:', r'/Y Cable Chain:']   # cable chains: made at run time so they move (makeChains)

def material(n):
    leaf = n.split('/')[-1] if not n.split('/')[-1].startswith('=>') else n.split('/')[-2]
    if '/Transparent Panels:' in n and re.search(r'Panel|Door Left|Door Right', leaf) and 'Handle' not in leaf and 'clip' not in leaf.lower():
        return 'glass'
    if '/Opaque Panels:' in n and re.search(r'Panel', leaf) and 'clip' not in leaf.lower():
        return 'panel'
    if re.search(r'HFSB|Extrusion', n) and ('=>' in n.split('/')[-1] or 'Extrusions' in n and 'T-nut' not in n):
        return 'frame'
    if re.search(r'Belt(?! Cover| Clamp| Drive| Tensioner|_Cover|_Guard)|Belt Loop', leaf): return 'belt'
    if re.search(r'MGN|DIN3 Rail|Shaft', leaf): return 'steel'
    if re.search(r'NEMA|Stepper', leaf): return 'motor'
    if re.search(r'GT2|625 2RS|F695|Pulley|Idler(?! [AB] (Top|Bottom))|Meanwell|Fuse', leaf) and 'Idler A' not in leaf and 'Idler B' not in leaf: return 'alu'
    if re.search(r'PTFE|PFTE|Bowden Tube', leaf): return 'ptfe'
    if re.search(r'Octopus$|Octopus/|Raspberry Pi|raspberry_pi|PCB|Mini12864 Screen', leaf + '/'): return 'pcb'
    if re.search(r'6020|Impeller|Filter Element', leaf): return 'fan'
    if 'Front_Skirt_Logo' in leaf: return 'logo'   # own mesh, not simplified (sharp letters)
    # Printed parts follow the Voron-2 STL names: files with "[a]_" are accent color, the rest primary.
    # CAD name -> print file (VoronDesign/Voron-2 STLs/):
    #   Tensioner A/B -> Gantry/Front_Idlers/[a]_tensioner_left/right; Belt Tensioner -> Z_Drive/[a]_belt_tensioner_a/b;
    #   Base Plate -> Z_Drive/[a]_z_drive_baseplate_a/b; Z Belt Clamp -> Gantry/[a]_z_belt_clip_lower/upper;
    #   Z Tensioner -> Z_Idlers/[a]_z_tensioner_9mm (6mm: superseded, also [a]); Belt_Guard, Fan Grill (+ Retainer) -> Skirts/[a]_*;
    #   Cable Cover -> AB_Drive_Units/[a]_cable_cover; Chain Retainer Bracket -> [a]_z_chain_retainer_bracket;
    #   endstop pods, XY cable bridges -> XY_Joints/[a]_*; Exhaust Filter Assembly: 60mm_exhaust_fan_grill ->
    #   [a]_exhaust_fan_grill, Exhaust Mount -> [a]_exhaust_filter_mount, Rear Cover -> [a]_filter_access_cover,
    #   but Exhaust Grill -> exhaust_filter_grill and Exhaust Housing -> exhaust_filter_housing are primary (no [a]).
    if re.search(r'^(Belt_Guard|Tensioner [AB]|Belt Tensioner|Cable Cover|D2F_Endstop_Pod|Hall Effect Endstop Pod|'
                 r'60mm_exhaust_fan_grill|Exhaust Mount|Rear Cover|Fan Grill|Chain Retainer Bracket|chain_retainer_bracket|'
                 r'XY Cable Chain Bridge|Z Belt Clamp|Base Plate|Z Tensioner|Keystone Blank)', leaf):
        return 'accent'
    # bought parts (not printed): connectors, switches, inlet, relay, SD card, corner brackets, PCBs
    if re.search(r'^(221-415|800[89]:|BSP Bowden|IEC GS|KW10|Main Relay|SD$|SOLID$|Switch$|c-3-|90deg Corner|'
                 r'Octopus$|VORONDESIGN_XY-Endstop|Kill Button)', leaf):
        return 'hw'
    return 'primary'

def group(n):
    if '/Gantry:1/X Axis:' in n: return 'xbeam'
    if '/Gantry:1/' in n: return 'gantry'
    return 'static'

def stretch(v, axis, split):
    v = v.copy(); v[v[:, axis] > split, axis] += GROW; return v

# Small sub assemblies (for example the exhaust fan) move as one block, so their parts stay
# together: bounding box of each assembly at path depth 3.
ASM = {}
for _x in info.values():
    if not _x.get('keep', True) or any(re.search(_s, _x['name']) for _s in SKIP): continue
    _b = np.array(_x['bb'], dtype=float)
    for _d in (2, 3):
        _k = '/'.join(_x['name'].split('/')[:_d])
        if _k in ASM: ASM[_k] = np.concatenate([np.minimum(ASM[_k][:3], _b[:3]), np.maximum(ASM[_k][3:], _b[3:])])
        else: ASM[_k] = _b

def asm_box(n):
    for _d in (2, 3):
        ab = ASM.get('/'.join(n.split('/')[:_d]))
        if ab is not None and np.all(ab[3:] - ab[:3] < 250):
            return ab
    return None

def grow_half(v, a, lo, hi, right, grow):
    # a wide panel on one side of the cut (front door): it gets wider by grow/2 to the middle,
    # so the two doors meet again (no gap in the middle)
    k = (hi[a] - lo[a] + grow / 2) / (hi[a] - lo[a])
    if right: v[:, a] = hi[a] + grow - (hi[a] - v[:, a]) * k
    else: v[:, a] = lo[a] + (v[:, a] - lo[a]) * k

def place(n, v):
    lo, hi = v.min(0), v.max(0); c = (lo + hi) / 2; ext = hi - lo
    ab = asm_box(n)
    if ab is not None and material(n) not in ('frame', 'belt', 'steel', 'glass', 'panel'):
        lo, hi = ab[:3], ab[3:]; c = (lo + hi) / 2; ext = hi - lo
    g = group(n)
    v = v.copy()
    long_part = material(n) in ('frame', 'belt', 'steel', 'glass', 'panel', 'ptfe') or 'Bed Supports' in n
    axes = [0] if g == 'xbeam' else [0, 1] if g == 'gantry' else [0, 1, 2]
    for a in axes:
        split = SPLIT_Z if a == 2 else SPLIT_XY
        if 'Cable Chain' in n and '/Y Cable Chain:' in n and a == 1:
            # whole chain is scaled along its length (it is longer on a 350)
            v[:, 1] = 94 + (v[:, 1] - 94) * (307 + GROW - 94) / (307 - 94); continue
        if lo[a] + 30 < split < hi[a] - 30:
            if long_part or ext[a] > 200: v = stretch(v, a, split)
            else: v[:, a] += GROW / 2
        elif material(n) in ('glass', 'panel') and ext[a] > 100 and GROW: grow_half(v, a, lo, hi, c[a] > split, GROW)
        elif c[a] > split: v[:, a] += GROW
    # to printer / group coordinates
    v[:, 0] += OFF
    if g == 'static': v[:, 1] += OFF
    elif g == 'gantry': v[:, 1] += OFF; v[:, 2] -= BEAM_Z
    else: v[:, 1] -= BEAM_Y; v[:, 2] -= BEAM_Z
    return g, v

buckets = {}
for key in data.files:
    if key[0] != 'v': continue
    tag = int(key[1:]); n = info[tag]['name']
    if any(re.search(s, n) for s in SKIP): continue
    g, v = place(n, data[key].astype(np.float64))
    m = material(n)
    f = data['f%d' % tag]
    if m == 'logo':
        # faces to the front red, the side walls of letters and hexagons dark, so the name reads well
        t = v[f]
        nrm = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1)[:, None], 1e-9)
        front = nrm[:, 1] < -0.7          # faces looking to the front; edges of letters stay dark
        buckets.setdefault(g, {}).setdefault('logo', []).append((v, f[front]))
        buckets.setdefault(g, {}).setdefault('logodark', []).append((v, f[~front]))
        continue
    buckets.setdefault(g, {}).setdefault(m, []).append((v, f))

TARGET = {'glass': 2000, 'panel': 3000, 'frame': 60000, 'belt': 6000, 'steel': 15000, 'motor': 12000,
          'alu': 20000, 'ptfe': 100000, 'pcb': 12000, 'fan': 6000, 'accent': 40000, 'logo': 100000, 'logodark': 100000, 'primary': 70000, 'hw': 8000}
SHARE = {'static': 1.0, 'gantry': 0.6, 'xbeam': 0.4}

for g, mats in buckets.items():
    buf = bytearray(b'VSM1'); buf += struct.pack('<I', len(mats)); total = 0
    for mname, parts in mats.items():
        vs, fs, base = [], [], 0
        for v, f in parts: vs.append(v); fs.append(f + base); base += len(v)
        mesh = trimesh.Trimesh(np.concatenate(vs), np.concatenate(fs), process=True)
        t = int(TARGET[mname] * SHARE[g])
        if len(mesh.faces) > t:
            try: mesh = mesh.simplify_quadric_decimation(face_count=t, aggression=7)
            except Exception as e: print('decimate failed', g, mname, e)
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
        print(g, mname, 'parts', len(parts), 'tris', len(F), 'bbox', np.round(mn), np.round(mx))
    out = f'{outdir}/printer_{g}.vsm.gz' if SIZE == 350 else f'{outdir}/printer{SIZE}_{g}.vsm.gz'
    open(out, 'wb').write(gzip.compress(bytes(buf), 9))
    print(g, 'total tris', total, 'raw', len(buf))
