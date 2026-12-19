# Make the fan rotors of an existing .vsm.gz turnable: the part of the 'fan' sub mesh inside the
# round opening of each named fan becomes its own sub mesh "rotor:<kind>:<n>" (see tools/fan_rotor.py).
# Used for the Voron 2.4 frame files (the electronics bay fans in the right skirt), so they need no
# new meshing of the big STEP file. Run it again after tools/build_frame350.py.
# Usage: split_fan_rotors.py <in.vsm.gz> <out.vsm.gz> <kind>:<x>,<y>,<z> [...]
#   x,y,z = a point near the fan centre (the nearest fan-sized part of the 'fan' mesh is used).
import sys, os
import numpy as np
import trimesh
sys.path.insert(0, os.path.dirname(__file__))
import vsm_io
from fan_rotor import split_rotor, fan_axis

src, out, specs = sys.argv[1], sys.argv[2], sys.argv[3:]
m = vsm_io.read(src)
assert not any(k.startswith('rotor:') for k in m), 'rotors already split'
V, F = m['fan']
parts = trimesh.Trimesh(V, F, process=False).split(only_watertight=False)
count = {}
for s in specs:
    kind, xyz = s.split(':'); p = np.array([float(x) for x in xyz.split(',')])
    big = [c for c in parts if len(c.faces) > 200]
    c = min(big, key=lambda c: np.linalg.norm(c.bounds.mean(0) - p))
    ax, cen, side = fan_axis(np.asarray(c.vertices))
    assert np.linalg.norm(cen - p) < 20, ('no fan near', p, cen)
    (rv, rf), (fv, ff) = split_rotor(V, F, cen, ax, 0.45 * side, 0.45 * side)
    n = count.get(kind, 0); count[kind] = n + 1
    m['rotor:%s:%d' % (kind, n)] = (rv, rf)
    V, F = fv, ff
    print(kind, n, 'centre', np.round(cen, 1), 'axis', 'xyz'[ax], 'side', round(side), 'rotor tris', len(rf))
m['fan'] = (V, F)
vsm_io.write(out, m)
