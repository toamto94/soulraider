"""Reads the CC0 MakeHuman data (base mesh, body shapes, clothes) as packed for the web."""
import gzip, json, struct
import numpy as np


class Pack:
    def __init__(self, path):
        raw = gzip.decompress(open(path, 'rb').read())
        n = struct.unpack('<I', raw[4:8])[0]
        head = json.loads(raw[8:8 + n])
        self.meta = head['meta']
        start = 8 + n
        kinds = {'Uint32Array': '<u4', 'Uint16Array': '<u2', 'Uint8Array': 'u1', 'Float32Array': '<f4'}
        for a in head['arrays']:
            t = np.dtype(kinds[a['type']])
            setattr(self, a['name'], np.frombuffer(raw, t, a['length'], start + a['offset']).copy())


class Human:
    def __init__(self, root):
        self.root = root
        self.base = Pack(f'{root}/base.pack')
        self.targets = Pack(f'{root}/targets.pack')
        b = self.base
        self.rest = b.positions.reshape(-1, 3).astype(np.float64)
        self.bones = b.meta['bones']
        n = len(self.rest)
        self.weights = np.zeros((n, len(self.bones)))
        for v in range(n):
            s, e = b.wOff[v], b.wOff[v + 1]
            self.weights[v, b.wBone[s:e]] = b.wVal[s:e]
        self.weights /= np.maximum(self.weights.sum(1, keepdims=True), 1e-9)

    def shape(self, mix):
        """Body with targets applied: mix is {target name: amount}."""
        p = self.rest.copy()
        t = self.targets
        for name, k in mix.items():
            o, c, unit = t.meta['targets'][name]
            s = slice(o, o + c)
            d = np.stack([(t.__dict__[a + 'hi'][s].astype(np.uint16) << 8 | t.__dict__[a + 'lo'][s]).astype(np.int16) for a in 'xyz'], 1)
            d = np.cumsum(d, 0, dtype=np.int16)
            np.add.at(p, np.cumsum(t.idx[s].astype(np.int64)), d * unit * k)
        return p

    def joint(self, p, name):
        return p[self.base.meta['joints'][name]].mean(0)

    def wear(self, p, item):
        """Points and bone weights of a piece of clothing on body p."""
        c = Pack(f'{self.root}/proxies/{item}.pack')
        refs, w, off = (getattr(c, k).reshape(-1, 3) for k in ('refs', 'weights', 'offsets'))
        k = np.array([abs(p[a, i] - p[b, i]) / d for i, (a, b, d) in enumerate(c.meta['scale'])])
        pos = (p[refs] * w[..., None]).sum(1) + off * k
        bw = (self.weights[refs] * np.clip(w, 0, None)[..., None]).sum(1)
        bw /= np.maximum(bw.sum(1, keepdims=True), 1e-9)
        return c, pos, bw


def faces(sizes_or_quads, uvs):
    """Quads (or triangles stored as quads) to triangles, vertex and uv index per corner."""
    q, u = sizes_or_quads.reshape(-1, 4), uvs.reshape(-1, 4)
    tri = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    tuv = np.concatenate([u[:, [0, 1, 2]], u[:, [0, 2, 3]]])
    ok = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    return tri[ok], tuv[ok]
