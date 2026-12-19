# Split the turning part (rotor: hub and blades) out of a fan mesh, so the simulator can spin it.
# A fan in the CAD is often one solid (frame + rotor). The rotor is the part inside the round
# opening of the frame: faces with all 3 corners nearer to the fan axis than `radius`.
import numpy as np


def split_rotor(v, f, center, axis, radius, depth=None):
    """v (n,3) float, f (m,3) int. axis 0/1/2. Returns (rotor_v, rotor_f), (rest_v, rest_f)."""
    c = np.asarray(center, float)
    o = [i for i in range(3) if i != axis]
    r = np.sqrt((v[:, o[0]] - c[o[0]]) ** 2 + (v[:, o[1]] - c[o[1]]) ** 2)
    inside = r[f].max(1) < radius
    if depth is not None: inside &= np.abs(v[f][:, :, axis] - c[axis]).max(1) < depth
    return _sub(v, f[inside]), _sub(v, f[~inside])


def _sub(v, f):
    idx = np.unique(f)
    remap = -np.ones(len(v), np.int64); remap[idx] = np.arange(len(idx))
    return v[idx], remap[f]


def fan_axis(v):
    """Axis (0/1/2) of a square fan: its thinnest side. Centre: middle of its box."""
    lo, hi = v.min(0), v.max(0)
    return int(np.argmin(hi - lo)), (lo + hi) / 2, float(np.sort(hi - lo)[1])


def split_fan(v, f):
    """Rotor and the rest of one fan part (frame or blower housing). If the rotor is its own shell
    in the CAD (blowers, some axial fans), it is the smallest big shell; else split_rotor is used."""
    import trimesh
    m = trimesh.Trimesh(v, f, process=True)
    shells = [c for c in m.split(only_watertight=False) if len(c.faces) > 0.12 * len(m.faces)]
    if len(shells) >= 2:
        def plane_size(c):
            e = c.bounds[1] - c.bounds[0]
            return np.sort(e)[1:].max()
        rot = min(shells, key=plane_size)
        rest = [c for c in m.split(only_watertight=False) if c is not rot]
        rv, rf = np.asarray(rot.vertices), np.asarray(rot.faces)
        parts = [(np.asarray(c.vertices), np.asarray(c.faces)) for c in rest]
        vs, fs, base = [], [], 0
        for pv, pf in parts: vs.append(pv); fs.append(pf + base); base += len(pv)
        return (rv, rf), (np.concatenate(vs), np.concatenate(fs))
    v2, f2 = np.asarray(m.vertices), np.asarray(m.faces)
    ax, c, side = fan_axis(v2)
    return split_rotor(v2, f2, c, ax, 0.46 * side)
