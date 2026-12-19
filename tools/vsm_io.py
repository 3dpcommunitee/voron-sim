# Read / write the VSM1 mesh files of models/ (see js/model-loader.js for the format).
import struct, gzip, numpy as np
def read(path):
    b = gzip.decompress(open(path,'rb').read()); assert b[:4]==b'VSM1'
    n = struct.unpack_from('<I', b, 4)[0]; o = 8; out = {}
    for _ in range(n):
        L = b[o]; o += 1; name = b[o:o+L].decode(); o += L
        nv, nf = struct.unpack_from('<II', b, o); o += 8
        mn = np.array(struct.unpack_from('<3f', b, o)); o += 12
        sc = np.array(struct.unpack_from('<3f', b, o)); o += 12
        q = np.frombuffer(b, np.uint16, nv*3, o).reshape(-1,3); o += nv*6
        dt = np.uint16 if nv < 65536 else np.uint32
        F = np.frombuffer(b, dt, nf*3, o).reshape(-1,3).astype(np.int64); o += nf*3*np.dtype(dt).itemsize
        while o % 4: o += 1
        out[name] = (q*sc+mn, F)
    return out
def write(path, meshes):
    buf = bytearray(b'VSM1') + struct.pack('<I', len(meshes))
    for name,(V,F) in meshes.items():
        V = np.asarray(V, float); F = np.asarray(F)
        mn = V.min(0); mx = V.max(0); sc = np.maximum(mx-mn, 1e-6)/65535.0
        q = np.round((V-mn)/sc).astype(np.uint16); nb = name.encode()
        buf += struct.pack('<B', len(nb)) + nb + struct.pack('<II', len(V), len(F))
        buf += struct.pack('<3f', *mn) + struct.pack('<3f', *sc) + q.tobytes()
        buf += F.astype(np.uint16 if len(V) < 65536 else np.uint32).tobytes()
        while len(buf) % 4: buf += b'\0'
    open(path,'wb').write(gzip.compress(bytes(buf), 9))
