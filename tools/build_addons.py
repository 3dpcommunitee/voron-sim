# Build the add-on models for Cosmetics and the simulator, from the official open source CAD
# (all GPL-3.0, see models/README.md). Input: mesh.npz + mesh.json from tools/ocp_mesh.py.
#
#   boxturtle      ArmoredTurtle/BoxTurtle CAD/Cad.zip (BT_V1.1_release.step) + STLs/Voron_Hard_Mounts
#   sc_shuttle     DraftShift/StealthChanger "CAD/SC V1.1 Shuttle + extras.step"
#   sc_backplate   DraftShift/StealthChanger CAD/Backplates/StealthBurner.step
#   sc_dock        DraftShift/ModularDock CAD/Dock.step (SB dock, cup blocker)
#   filamatrix     thunderkeys/FilamATrix CAD/Stealthburner_FilamATrix.step.zip (Clockwork 2 parts)
#   fx_depressor   thunderkeys/FilamATrix CAD/beefy_depressor_mount_assembly.step
#   knomi          bigtreetech/KNOMI "KNOMI1/Customized Printed Parts/StealthBurner Main Body for KNOMI.STL"
#                  (src = the STL file; a changed Voron Stealthburner main body, GPL-3.0 like the original)
#
# One VSM1 file per add-on, one sub mesh per material (same format as build_stealthburner.py).
# Material names follow the official print file prefixes: "[a]_" accent, "[f]_" flex (TPU),
# "[c]_" / "[o]_" / "[w]_" clear or white diffusers (here: LED light), the rest primary.
# Usage: build_addons.py <name> <mesh prefix> <out .vsm.gz> [extra]
#   boxturtle extra = folder with turtle_leg_{250,300,350}_x4.stl
import sys, json, re, struct, gzip
import numpy as np
import trimesh

name, src, out = sys.argv[1], sys.argv[2], sys.argv[3]
extra = sys.argv[4] if len(sys.argv) > 4 else None
if name == 'knomi':
    data, info = None, []
else:
    data = np.load(src + '.npz')
    info = [x for x in json.load(open(src + '.json')) if x.get('keep', True) and 'v%d' % x['tag'] in data.files]


def clean(n):
    n = re.sub(r':\d+', '', n)
    return re.sub(r'^\(Unsaved\)/', '', n)


def leaf_of(n):
    p = clean(n).split('/')
    return p[-1] if not p[-1].startswith('=>') else p[-2]


# ---------------------------------------------------------------------------- material rules
def mat_boxturtle(n):
    c, leaf = clean(n), leaf_of(n)
    if 'Extrusions' in c: return 'frame'
    if re.search(r'Bowden 50mm', leaf): return 'ptfe'
    if re.search(r'^Lane(\d)/.*\[c\]_led_diffuser', c): return 'led' + re.match(r'Lane(\d)', c).group(1)
    if re.search(r'diffuser_multi-body|Corner_Diffuser', c): return 'ledbar'
    if re.search(r'foot_tpu|Smol Spacer|new_wheel', c): return 'flex'
    if re.search(r'^Logo', leaf): return 'primary'
    # [a]_ print files (the CAD does not name all of them [a]): skirts, side skirts, buttons,
    # option plate, hub / buffer parts, desiccant lid, idler roller, spooler cover, feeder, guidler, foot
    if re.search(r'\[a\]|skirt_rear_mono|side_skirt/=>|skirt_front|button_blank|Option Plate|Desiccant Case v1/Lid|'
                 r'Idler/idler/Roller|spooler_cover|Guidler|Foot/=>|load_sense', c): return 'accent'
    return 'primary'


def skip_boxturtle(n):
    c = clean(n)
    # alternatives drawn on top of each other in the CAD: keep one
    return bool(re.search(r'lid blank\?|wheel_hub|/Foot/|foot_tpu|unified_tray/support', c))


def mat_shuttle(n):
    return 'metal' if 'Bushing' in n else 'primary'


def mat_backplate(n):
    return 'pcb' if re.search(r'Tap_Sensor/(Board|Sensor)', clean(n)) else 'primary'


def mat_dock(n):
    c = clean(n)
    if re.search(r'Knomi/(Board|M1)', c): return 'pcb'
    if 'Silicone' in c: return 'silicone'
    if re.search(r'Container/', c): return 'accent'   # DraftShift container STLs are "[a]_"
    return 'primary'


def mat_filamatrix(n):
    c = clean(n)
    if re.search(r'Blade_Holder_Olaf|Olfa', c): return None   # the Olfa blade option (LDO full blade kept)
    if re.search(r'Cutting_Arm|Blade_Holder', c): return 'accent'       # [a]_cutting_arm, [a]_knife_holder
    if re.search(r'Blade|Spring', c): return 'steel'
    if re.search(r'Main_Body', c): return 'primary'
    return None


def mat_depressor(n):
    c = clean(n)
    if 'Hardware' in c: return 'hw'
    return 'primary'


RULES = {
    'boxturtle': (mat_boxturtle, skip_boxturtle),
    'sc_shuttle': (mat_shuttle, None),
    'sc_backplate': (mat_backplate, None),
    'sc_dock': (mat_dock, None),
    'filamatrix': (mat_filamatrix, None),
    'fx_depressor': (mat_depressor, None),
    'knomi': (lambda n: None, None),
}
BUDGET = {'boxturtle': {'primary': 60000, 'accent': 40000, 'flex': 8000, 'frame': 3000, 'ptfe': 400,
                        'led1': 600, 'led2': 600, 'led3': 600, 'led4': 600, 'ledbar': 2000},
          'sc_dock': {'pcb': 2500}, 'filamatrix': {'steel': 1500}, 'knomi': {'body': 16000}}

# ---------------------------------------------------------------------------- moves
# StealthChanger: its CAD and our Stealthburner mesh (nozzle tip = 0,0,0) both have the MGN12H
# block; the block in the SC CAD is at (-22.5..22.9, 9.4..19.4, -7.9..19.1), ours at
# (-22.9..22.5, 29.1..39.1, 37.4..64.4): move the SC parts by the difference.
SC_MOVE = np.array([-0.4, 19.7, 45.3])
# Dock: origin = nozzle tip of a docked tool, in the middle of the cup blocker (silicone top).
DOCK_MOVE = -np.array([0.0, 37.9, 22.0])
# Beefy depressor: CAD +Y (the pin) turns to printer +X; origin = the end of the M3 screw that
# pushes the cutting arm.
DEP_TIP = np.array([97.0, -317.0, 72.0])


def move(v):
    if name in ('sc_shuttle', 'sc_backplate'): return v + SC_MOVE
    if name == 'sc_dock': return v + DOCK_MOVE
    if name == 'fx_depressor':
        w = v - DEP_TIP
        return np.stack([w[:, 1], -w[:, 0], w[:, 2]], 1)
    return v


mat_of, skip_of = RULES[name]
buckets, seen = {}, set()
for x in info:
    n = x['name']
    if skip_of and skip_of(n): continue
    m = mat_of(n)
    if not m: continue
    # the same part twice at the same place (CAD options): keep one
    key = (re.sub(r' \(\d+\)', '', leaf_of(n)), tuple(round(b) for b in x['bb']))
    if key in seen: continue
    seen.add(key)
    v = move(data['v%d' % x['tag']].astype(np.float64))
    f = data['f%d' % x['tag']]
    buckets.setdefault(m, []).append((v, f))

if name == 'boxturtle' and extra:
    # the Voron hard mounts ("turtle legs"), one leg for each printer size, as made (JS places 4)
    for s in (250, 300, 350):
        leg = trimesh.load(f'{extra}/turtle_leg_{s}_x4.stl')
        buckets['leg%d' % s] = [(np.asarray(leg.vertices, dtype=np.float64), np.asarray(leg.faces))]

if name == 'knomi':
    # The STL is in print position (front face down). To the Stealthburner mesh (nozzle tip 0,0,0):
    # X - 125, STL Z (depth) -> Y with the front at -39.6, STL -Y (height) -> Z with the bottom at 2.3.
    # Checked against our stock main body: mean distance 0.46 mm.
    m = trimesh.load(src)
    v = np.asarray(m.vertices, dtype=np.float64)
    x = v[:, 0] - 125.0
    y = v[:, 2] - v[:, 2].min() - 39.6
    z = -v[:, 1]; z = z - z.min() + 2.3
    buckets['body'] = [(np.stack([x, y, z], 1), np.asarray(m.faces))]

budget = BUDGET.get(name, {})
buf = bytearray(b'VSM1'); buf += struct.pack('<I', len(buckets)); total = 0
for g, parts in buckets.items():
    vs, fs, base = [], [], 0
    for v, f in parts: vs.append(v); fs.append(f + base); base += len(v)
    mesh = trimesh.Trimesh(np.concatenate(vs), np.concatenate(fs), process=True)
    t = budget.get(g, 12000)
    if len(mesh.faces) > t:
        try: mesh = mesh.simplify_quadric_decimation(face_count=t, aggression=5)
        except Exception as e: print('decimate failed', g, e)
    mesh.merge_vertices()
    V = np.asarray(mesh.vertices); F = np.asarray(mesh.faces)
    mn = V.min(0); mx = V.max(0); sc = np.maximum(mx - mn, 1e-6) / 65535.0
    q = np.round((V - mn) / sc).astype(np.uint16)
    nb = g.encode()
    buf += struct.pack('<B', len(nb)) + nb + struct.pack('<II', len(V), len(F))
    buf += struct.pack('<3f', *mn) + struct.pack('<3f', *sc) + q.tobytes()
    buf += F.astype(np.uint16 if len(V) < 65536 else np.uint32).tobytes()
    while len(buf) % 4: buf += b'\0'
    total += len(F)
    print(g, 'parts', len(parts), 'tris', len(F), np.round(V.min(0)), np.round(V.max(0)))
open(out, 'wb').write(gzip.compress(bytes(buf), 9))
print(name, 'total tris', total, 'bytes', len(buf))
