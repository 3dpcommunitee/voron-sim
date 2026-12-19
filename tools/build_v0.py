# Build the Voron 0.2 Cosmetics model from the V0 STEP meshes (mesh.npz + mesh.json from
# ocp_mesh.py). Still model, one VSM1 file, one sub mesh per material. Printed parts are under a
# "Printed Parts" assembly in the CAD. Accent parts: the V0 print files named "[a]_".
# Usage: build_v0.py <dir with mesh.npz/json> <out .vsm.gz>
import sys, json, re, struct, gzip
import numpy as np
import trimesh
sys.path.insert(0, __import__('os').path.dirname(__file__))
from fan_rotor import split_fan

src, out = sys.argv[1], sys.argv[2]
data = np.load(src + '/mesh.npz')
info = {x['tag']: x for x in json.load(open(src + '/mesh.json'))}

SKIP = [r'/Pulley Jig:', r'/Filament Spool:', r'/Banana:',
        r'(?i)/[^/]*(QFN|R0603|R0805|C_1206|SOT|SOD-|LOGO|Extruded|HDR2|XH2\.54|KF301|SMA:|SMB:|FU_|RCA-|TSSOP|ESOP|SOP4|User_Library|LF01|SL-E|0603|Òý|ºñ|Compound|Strip|Terminal|Pin:|Body:|Button|USB_Type|SMD-0630)[^/]*$']

ACCENT = re.compile(r'^(A Drive Tensioner|B Drive Tensioner|Cable Tie|Display Faceplate|Revo Voron Mount|Hotend Mount|'
                    r'Foot Accent|Guidler|Idler Cam Lock|Latch|Logo Insert|Front Cowling|Extriuder Midbody|Motor Plate|'
                    r'Rail Stop|Shuttle|Tensioner Knob|Thumb Nut|Z Endstop Mount|Z Motor Mount|Spacers?)$')


def leaf_of(n):
    p = n.split('/')
    return re.sub(r'( \(\d+\))?:\d+$', '', p[-1] if not p[-1].startswith('=>') else p[-2])


def material(n):
    leaf = leaf_of(n)
    th = '/Mini Stealthburner:' in n
    if '/Printed Parts' in n or re.search(r'^(Display Diffuser|Logo Insert)$', leaf):
        if leaf == 'Display Diffuser': return 'ptfe'
        # the logo in the [a]_ Mini Stealthburner cowling: main color, so it shows on the accent cowling
        if th and leaf == 'Logo Insert': return 'thmain'
        if ACCENT.match(leaf) and leaf != 'Door Latch': return 'thaccent' if th else 'accent'
        return 'thmain' if th else 'primary'
    if re.search(r'Door Panel|Side Panel|Tophat Side Panel|Tophat Top Panel|Motor Panel', leaf): return 'glass'
    if re.search(r'Panel', leaf): return 'panel'
    if re.search(r'^1515', leaf): return 'frame'
    if re.search(r'Belt$', leaf): return 'belt'
    if re.search(r'MGN|Shaft', leaf): return 'steel'
    if re.search(r'Nema|Stepper Motor', leaf): return 'motor'
    if re.search(r'^E04-07|^040-07', leaf): return 'chain'
    if re.search(r'MIC6', leaf): return 'alu'
    if re.search(r'Flex Plate', leaf): return 'pei'
    if re.search(r'Pulley|Gear|F623|f623|MR85|Bearing|LRS-150|Revo Voron$|heat sink', leaf): return 'alu'
    if re.search(r'PTFE|Bowden', leaf): return 'ptfe'
    if re.search(r'PCB|Raspberry Pi|Processor', leaf): return 'pcb'
    if re.search(r'Fan$', leaf): return 'fan'
    return 'hw'


buckets = {}
for key in data.files:
    if key[0] != 'v': continue
    tag = int(key[1:]); n = info[tag]['name']
    # the last SKIP pattern (small electronic parts: LOGO, Body:, ...) must not drop printed parts
    # such as the skirt "Logo Insert" or the Mini Stealthburner "Extriuder Midbody" (both [a]_ print files)
    if any(re.search(s, n) for s in SKIP[:-1]) or ('/Printed Parts' not in n and re.search(SKIP[-1], n)): continue
    m = material(n); v = data[key].astype(np.float64); f = data['f%d' % tag]
    if m == 'fan':
        # fans: the turning part is its own sub mesh "rotor:<kind>:<n>" (the simulator / Cosmetics spin it).
        # Mini Stealthburner: 2x 3010 blower = part cooling fans, 3010 axial = hotend fan; electronics fan = ctrl
        kind = 'ctrl' if '/Electronics' in n else 'part' if 'Blower' in n else 'hotend' if '/Mini Stealthburner' in n else 'other'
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
          'alu': 30000, 'pei': 2000, 'ptfe': 6000, 'pcb': 12000, 'fan': 8000, 'hw': 20000,
          'accent': 40000, 'primary': 80000, 'thmain': 20000, 'thaccent': 15000}
buf = bytearray(b'VSM1'); buf += struct.pack('<I', len(buckets)); total = 0
for mname, parts in buckets.items():
    vs, fs, base = [], [], 0
    for v, f in parts: vs.append(v + shift); fs.append(f + base); base += len(v)
    mesh = trimesh.Trimesh(np.concatenate(vs), np.concatenate(fs), process=True)
    t = TARGET.get(mname, 2000 if mname.startswith('rotor:') else 10000)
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
