# Build models/sb_faces.vsm.gz: other Stealthburner faces (main body + 2-tone inlay) from Printables.
# Each face mesh is moved onto the stock main body ("p:body" in models/stealthburner.vsm.gz) with ICP,
# so it sits on the toolhead exactly like the stock part. The inlay uses the same move as its body.
# Groups: "<face>:body" and "<face>:inlay". Sources and licenses: models/README.md.
# Usage: build_sb_faces.py <dir with the STL files> <models dir>
import sys, gzip, struct, itertools
import numpy as np
import trimesh
from trimesh.registration import icp

src, mdir = sys.argv[1], sys.argv[2]
FACES = [  # id, body STL, inlay STL, triangle budget body / inlay
    ('claw', 'claw_body.stl', 'claw_inlay.stl', 16000, 3000),
    ('hex', 'hex_body.stl', 'hex_inlay.stl', 30000, 1500),  # honeycomb: stops near 55k to stay correct,
    ('stripes', 'stripes_body.stl', 'stripes_inlay.stl', 16000, 1500),
]


def read_vsm(path):
    b = gzip.decompress(open(path, 'rb').read()); assert b[:4] == b'VSM1'
    n = struct.unpack_from('<I', b, 4)[0]; o = 8; out = {}
    for _ in range(n):
        ln = b[o]; o += 1; name = b[o:o + ln].decode(); o += ln
        nv, nf = struct.unpack_from('<II', b, o); o += 8
        mn = np.array(struct.unpack_from('<3f', b, o)); o += 12
        sc = np.array(struct.unpack_from('<3f', b, o)); o += 12
        q = np.frombuffer(b, np.uint16, nv * 3, o).reshape(-1, 3); o += nv * 6
        dt = np.uint16 if nv < 65536 else np.uint32
        f = np.frombuffer(b, dt, nf * 3, o).reshape(-1, 3); o += nf * 3 * dt().itemsize
        while o % 4: o += 1
        out[name] = trimesh.Trimesh(q * sc + mn, f.astype(np.int64), process=False)
    return out


def write_vsm(groups, path):
    buf = bytearray(b'VSM1') + struct.pack('<I', len(groups))
    for g, mesh in groups.items():
        V = np.asarray(mesh.vertices); F = np.asarray(mesh.faces)
        mn = V.min(0); mx = V.max(0); sc = np.maximum(mx - mn, 1e-6) / 65535.0
        q = np.round((V - mn) / sc).astype(np.uint16); nb = g.encode()
        buf += struct.pack('<B', len(nb)) + nb + struct.pack('<II', len(V), len(F))
        buf += struct.pack('<3f', *mn) + struct.pack('<3f', *sc) + q.tobytes()
        buf += F.astype(np.uint16 if len(V) < 65536 else np.uint32).tobytes()
        while len(buf) % 4: buf += b'\0'
        print(g, 'tris', len(F))
    open(path, 'wb').write(gzip.compress(bytes(buf), 9))


def rotations():  # the 24 axis-aligned rotations
    for p in itertools.permutations(range(3)):
        for s in itertools.product([1, -1], repeat=3):
            R = np.zeros((3, 3))
            for i in range(3): R[i, p[i]] = s[i]
            if np.isclose(np.linalg.det(R), 1): yield R


def fit(mesh, target):
    """4x4 matrix that moves mesh onto target (best of 24 start rotations, then ICP)."""
    tp = target.sample(6000); mp = mesh.sample(4000)
    best = None
    for R in rotations():
        M0 = np.eye(4); M0[:3, :3] = R
        M0[:3, 3] = target.bounds.mean(0) - R @ mesh.bounds.mean(0)
        M, _, cost = icp(mp, tp, initial=M0, threshold=1e-6, max_iterations=60, reflection=False, scale=False)
        if best is None or cost < best[1]: best = (M, cost)
    M = best[0].copy()
    # The STL files are exported square to the axes: snap the turn to the nearest 90 degrees.
    # The body is symmetric left / right: no side shift. Front/back and up/down shift come from ICP.
    M[:3, :3] = np.round(M[:3, :3]); M[0, 3] = 0
    print('  icp cost (mean mm)', round(best[1], 3), 'shift', M[:3, 3].round(2))
    return M


def decimate(m, t):
    """Fewer triangles, more each pass. A closed (watertight) mesh keeps only the passes that keep it
    closed and keep its volume (strong passes make holes in the hex honeycomb)."""
    m.merge_vertices()
    closed = m.is_watertight; v0 = abs(m.volume) if closed else 0
    for agg in (3, 4, 5, 7):
        if len(m.faces) <= t * 1.1: break
        d = m.simplify_quadric_decimation(face_count=t, aggression=agg)
        if closed and (not d.is_watertight or abs(abs(d.volume) / v0 - 1) > 0.01): break
        m = d
    m.merge_vertices()
    return m


stock = read_vsm(mdir + '/stealthburner.vsm.gz')['p:body']
out = {}
for fid, bf, inf, tb, ti in FACES:
    print(fid)
    body = trimesh.load(src + '/' + bf); inlay = trimesh.load(src + '/' + inf)
    M = fit(body, stock)
    body.apply_transform(M); inlay.apply_transform(M)
    out[fid + ':body'] = decimate(body, tb); out[fid + ':inlay'] = decimate(inlay, ti)
write_vsm(out, mdir + '/sb_faces.vsm.gz')
