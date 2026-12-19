# Build models/stealthburner.vsm.gz from Stealthburner_CW2.5_Assembly.step (VoronDesign/Voron-Stealthburner,
# CAD/), via ocp_mesh.py (mesh.npz + mesh.json). Non-printed parts: one sub mesh per material.
# Printed parts: one sub mesh per piece, named "p:<id>", so Cosmetics can color each piece.
# The piece list (id, label, default main/accent) is in PIECES, the same list as js/printer-model.js SB_PIECES.
# Usage: build_stealthburner.py <dir with mesh.npz/json> <out .vsm.gz>
import sys, json, re, struct, gzip
import numpy as np
import trimesh
sys.path.insert(0, __import__('os').path.dirname(__file__))
from fan_rotor import split_rotor, fan_axis

src, out = sys.argv[1], sys.argv[2]
data = np.load(src + '/mesh.npz')
info = {x['tag']: x for x in json.load(open(src + '/mesh.json'))}

PIECES = [  # id, leaf name regex, triangle budget
    ('body', r'^stealthburner_body$', 16000),
    ('front', r'^RevoVoron_Front$', 12000),
    ('rear', r'^RevoVoron_Rear$', 4000),
    ('ledcarrier', r'^(LED_Carrier|LED_Diffuser_Mask)$', 1500),
    ('xcarriage', r'^(SW_Carriage_(Left|Right)|x_carriage_frame_(left|right)|Part38)$', 10000),
    ('cwbody', r'^CW2\.5_Main_Body_ECAS04$', 9000),
    ('motorplate', r'^CW2\.5_motor_plate$', 4000),
    ('cover', r'^(Cover|Thermistor_Mount)$', 6000),
    ('anchor', r'^cable_anchor_umbilical$', 3000),
    ('guidler', r'^CW2\.5_\[a\]_guidler_[ab]$', 3000),
    ('latch', r'^CW2\.5_\[a\]_latch$', 2000),
    ('shuttle', r'^CW2\.5_\[a\]_shuttle$', 1500),
    ('small', r'^CW2\.5_\[a\]_(pcb_spacer|hall_effect_bracket|hall_effect_retained_bracket)$', 1500),
]
MATS = [  # material, leaf regex (non-printed); budget
    ('led', r'^(rgbw_led_pcb|LED_Diffuser)$', 3000),
    # fans: the turning parts are own sub meshes "rotor:<fan>:<n>" (the simulator spins them):
    # rotor:part = 5015 blower impeller (part cooling fan), rotor:hotend = 4010 hotend fan rotor
    ('rotor:part:0', r'^turbine \(1\)$', 2500),
    ('rotor:hotend:0', r'^4010 Axial Fan$', 2500),
    ('fan', r'^(bottom \(1\)|4010 Axial Fan)$', 4000),
    ('ptfe', r'^PTFE Tube', 400),
    ('metal', r'^(Heatsink|V7_wo_fan.*|Revo Spring|Shaft-assembly.*|Direct_Drivegear.*|Part36|MR825.*)$', 6000),
    ('steel', r'^PRODUCT_NAME_\d+$', 5000),
    ('motor', r'^NEMA14 Pancake Stepper Body$', 2600),
]


def leaf_of(n):
    p = n.split('/')
    return re.sub(r':\d+$', '', p[-1] if not p[-1].startswith('=>') else p[-2])


buckets = {}
for key in data.files:
    if key[0] != 'v': continue
    tag = int(key[1:]); n = info[tag]['name']; leaf = leaf_of(n)
    if 'ADXL' in n or 'HFSB5' in n: continue
    if 'MGN12 rail:1/=>' in n: continue  # the rail itself is part of the X beam
    grp = None
    for pid, rx, _ in PIECES:
        if re.search(rx, leaf): grp = 'p:' + pid; break
    if not grp:
        for m, rx, _ in MATS:
            if re.search(rx, leaf): grp = m; break
    if not grp: continue
    v, f = data[key].astype(np.float64), data['f%d' % tag]
    if leaf == '4010 Axial Fan':   # one solid: rotor (inside the round opening) + frame
        ax, c, side = fan_axis(v)
        (rv, rf), (v, f) = split_rotor(v, f, c, ax, 0.46 * side)
        buckets.setdefault('rotor:hotend:0', []).append((rv, rf))
        grp = 'fan'
    buckets.setdefault(grp, []).append((v, f))

budget = {'p:' + p: t for p, _, t in PIECES} | {m: t for m, _, t in MATS}
missing = [g for g in budget if g not in buckets]
assert not missing, missing
buf = bytearray(b'VSM1'); buf += struct.pack('<I', len(buckets)); total = 0
for g, parts in buckets.items():
    vs, fs, base = [], [], 0
    for v, f in parts: vs.append(v); fs.append(f + base); base += len(v)
    mesh = trimesh.Trimesh(np.concatenate(vs), np.concatenate(fs), process=True)
    t = budget[g]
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
print('total tris', total, 'raw', len(buf))
