"""Builds the hero and the undead from CC0 MakeHuman data and drapes their hoods and rags.

usage: python3 figures.py <MakeHuman assets folder> <output folder>
Needs numpy, scipy and pillow. Bodies are bent into the game's own rest pose (arms hanging,
joints where src/render/figure.ts expects them), so the game's animations fit without change.
"""
import base64, json, sys
import numpy as np
from PIL import Image, ImageFilter
from scipy.spatial import cKDTree
from mh import Human, faces

SRC, OUT = sys.argv[1:3]
human = Human(SRC)
BONES = ['hips', 'spine', 'chest', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']
IX = {b: i for i, b in enumerate(BONES)}
# The same measures as BODY and JOINT in the game.
JOINT = {'hips': (0, .8, 0), 'spine': (0, .93, 0), 'chest': (0, 1.09, 0), 'head': (0, 1.331, 0)}
for s, k in ((1, 'L'), (-1, 'R')):
    JOINT.update({'arm' + k: (s * .185, 1.245, 0), 'fore' + k: (s * .185, .975, 0), 'hand' + k: (s * .185, .705, 0),
                  'thigh' + k: (s * .088, .8, 0), 'shin' + k: (s * .088, .415, 0), 'foot' + k: (s * .088, .04, 0)})
JOINT = {k: np.array(v, float) for k, v in JOINT.items()}


def mine(name):
    """Which of the game's bones a MakeHuman bone belongs to."""
    side = name[-1] if name[-2:] in ('.L', '.R') else ''
    n = name[:-2] if side else name
    if n.startswith(('upperleg',)): return 'thigh' + side
    if n.startswith('lowerleg'): return 'shin' + side
    if n.startswith(('foot', 'toe')): return 'foot' + side
    if n.startswith('upperarm'): return 'arm' + side
    if n.startswith('lowerarm'): return 'fore' + side
    if n.startswith(('wrist', 'metacarpal', 'finger')): return 'hand' + side
    if n in ('root', 'spine05') or n.startswith('pelvis'): return 'hips'
    if n in ('spine04', 'spine03'): return 'spine'
    if n in ('spine02', 'spine01', 'neck01') or n.startswith(('breast', 'clavicle', 'shoulder')): return 'chest'
    return 'head'


GROUP = np.zeros((len(human.bones), 16))
for i, b in enumerate(human.bones): GROUP[i, IX[mine(b['name'])]] = 1
NAMES = [b['name'] for b in human.bones]


def rot(axis, a):
    x, y, z = axis / np.linalg.norm(axis)
    c, s = np.cos(a), np.sin(a)
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s], [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s], [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])


def between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    return rot(np.cross(a, b), np.arccos(np.clip(a @ b, -1, 1)))


class Body:
    def __init__(self, mix, curl=0.5, jaw=0.0, bulk=1.0):
        self.raw = human.shape(mix)
        self.J = {b['name']: (human.joint(self.raw, b['head']), human.joint(self.raw, b['tail'])) for b in human.bones}
        self.curl, self.jaw, self.bulk = curl, jaw, bulk
        J = self.J
        self.maps = {}
        s = 0.0945
        hip = np.array([0, (J['upperleg01.L'][0][1]), 0.05])
        shoulder = J['upperarm01.L'][0]
        sy = (JOINT['armL'][1] - .8) / (shoulder[1] - hip[1])
        for b in ('hips', 'spine', 'chest'):
            wide = {'hips': .97, 'spine': 1.0, 'chest': 1.1}[b] * bulk
            self.maps[b] = (np.diag([s * wide, sy, s * (1.0 if bulk == 1 else (bulk + 1) / 2)]), hip, np.array([0, .8, 0]))
        neck = J['neck02'][0]
        ny = .8 + (neck[1] - hip[1]) * sy
        self.maps['head'] = (np.eye(3) * s * 0.97, neck, np.array([0, ny, (neck[2] - hip[2]) * s]))
        for sgn, k in ((1, 'L'), (-1, 'R')):
            pts = [J[f'{n}.{k}'][0] for n in ('upperarm01', 'lowerarm01', 'wrist')]
            for b, a, e, ga, ge in (('arm', pts[0], pts[1], 'arm', 'fore'), ('fore', pts[1], pts[2], 'fore', 'hand')):
                d = e - a
                R = between(d, np.array([0, -1., 0]))
                length = np.linalg.norm(JOINT[ga + k] - JOINT[ge + k]) / np.linalg.norm(d)
                self.maps[b + k] = (np.diag([s * 1.02 * bulk, length, s * 1.02 * bulk]) @ R, a, JOINT[ga + k])
            self.maps['hand' + k] = (s * 1.04 * between(pts[2] - pts[1], np.array([0, -1., 0])), pts[2], JOINT['hand' + k])
            legs = [J[f'{n}.{k}'][0] for n in ('upperleg01', 'lowerleg01', 'foot')]
            for b, a, e, ga, ge in (('thigh', legs[0], legs[1], 'thigh', 'shin'), ('shin', legs[1], legs[2], 'shin', 'foot')):
                R = between(e - a, np.array([0, -1., 0]))
                length = np.linalg.norm(JOINT[ga + k] - JOINT[ge + k]) / np.linalg.norm(e - a)
                self.maps[b + k] = (np.diag([s * bulk, length, s * bulk]) @ R, a, JOINT[ga + k])
            turn = rot(np.array([0, 1., 0]), -sgn * 0.12)
            sole = self.raw[human.base.regions == 9][:, 1].min()
            self.maps['foot' + k] = (np.diag([s, .075 / (legs[2][1] - sole), s]) @ turn, legs[2], JOINT['foot' + k])

    def bend(self, p, w):
        """From MakeHuman space to the game's rest pose. Returns points and weights for 16 bones."""
        p = p.copy()
        # Fingers close and the jaw drops first, in the original pose.
        for sgn, k in ((1, 'L'), (-1, 'R')):
            W, I, P = self.J[f'wrist.{k}'][0], self.J[f'finger2-1.{k}'][0], self.J[f'finger5-1.{k}'][0]
            palm = np.cross(I - W, P - W) * sgn
            palm /= np.linalg.norm(palm)
            for f in range(1, 6):
                M = np.eye(4)
                amounts = (.25, .3, .3) if f == 1 else (.9, 1.1, .7)
                for q in range(1, 4):
                    head, tail = self.J[f'finger{f}-{q}.{k}']
                    axis = np.cross(tail - head, palm if f > 1 else (P - I))
                    R = rot(axis, -self.curl * amounts[q - 1])
                    L = np.eye(4); L[:3, :3] = R; L[:3, 3] = head - R @ head
                    M = M @ L
                    c = w[:, NAMES.index(f'finger{f}-{q}.{k}')][:, None]
                    p = p * (1 - c) + (self_h(p, M)) * c
        if self.jaw:
            head = self.J['jaw'][0]
            R = rot(np.array([1., 0, 0]), self.jaw)
            jaws = [i for i, n in enumerate(NAMES) if n.startswith(('jaw', 'tongue', 'oris06', 'oris07', 'oris05', 'special04', 'oris04'))]
            c = np.clip(w[:, jaws].sum(1), 0, 1)[:, None]
            p = p * (1 - c) + ((p - head) @ R.T + head) * c
        g = w @ GROUP
        out = np.zeros_like(p)
        for b, (A, a, o) in self.maps.items():
            out += g[:, IX[b]][:, None] * ((p - a) @ A.T + o)
        return out, g


def self_h(p, M):
    return p @ M[:3, :3].T + M[:3, 3]


def normals(p, t):
    n = np.zeros_like(p)
    f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    for i in range(3): np.add.at(n, t[:, i], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def smooth(p, t, times, keep=None, k=.5):
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    e = np.unique(np.sort(e, 1), axis=0)
    deg = np.bincount(e.ravel(), minlength=len(p))[:, None]
    for _ in range(times):
        s = np.zeros_like(p)
        np.add.at(s, e[:, 0], p[e[:, 1]]); np.add.at(s, e[:, 1], p[e[:, 0]])
        q = p + (s / np.maximum(deg, 1) - p) * k * (deg > 0)
        p = q if keep is None else np.where(keep[:, None], p, q)
    return p


# --- Output -------------------------------------------------------------------------

b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
def pack(a):
    lo, hi = float(a.min()), float(a.max())
    return {'lo': lo, 'hi': hi, 'data': b64(np.round((a - lo) / ((hi - lo) or 1) * 65535).astype('<u2'))}


records = []
def emit(figure, material, p, t, w, uv=None, tuv=None, shade=None):
    """One skinned piece. Corners that share a point but not a place in the picture are split."""
    n = normals(p, t)
    if uv is None: uv, tuv = np.zeros((len(p), 2)), t
    pairs, inv = np.unique(np.stack([t.ravel(), tuv.ravel()], 1), axis=0, return_inverse=True)
    v, u = pairs.T
    order = np.argsort(-w, axis=1)[:, :4]
    ww = np.take_along_axis(w, order, 1); ww = ww / ww.sum(1, keepdims=True)
    q = np.round(ww * 255).astype(int); q[:, 0] += 255 - q.sum(1)
    assert len(v) < 65536
    # Pictures start at the top in the game.
    rec = dict(figure=figure, material=material, pos=pack(p[v]), nor=b64(np.round(n[v] * 127).astype('i1')),
               uv=pack(np.stack([uv[u, 0], 1 - uv[u, 1]], 1)), idx=b64(inv.reshape(-1).astype('<u2')), bones=b64(order[v].astype('u1')), weights=b64(q[v].astype('u1')))
    if shade is not None: rec['shade'] = b64(np.clip(shade[v] * 255, 0, 255).astype('u1'))
    records.append(rec)
    print(f'{figure:6} {material:10} {len(t):6} triangles {len(v):6} points')


def cut(t, tuv, keep):
    ok = keep[t].all(1)
    return t[ok], tuv[ok]


# --- Cloth --------------------------------------------------------------------------

class Solid:
    """The body as an obstacle for cloth."""
    def __init__(self, p, t):
        mids = p[t].mean(1)
        n = normals(p, t)
        fn = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
        used = np.unique(t)
        self.p, self.n = np.concatenate([p[used], mids]), np.concatenate([n[used], fn])
        self.tree = cKDTree(self.p)

    def push(self, q, gap, reach=.06):
        d, i = self.tree.query(q, distance_upper_bound=reach)
        hit = np.isfinite(d)
        k = i[hit]
        depth = ((q[hit] - self.p[k]) * self.n[k]).sum(1)
        out = q.copy()
        m = depth < gap
        idx = np.nonzero(hit)[0][m]
        out[idx] += self.n[k[m]] * (gap - depth[m])[:, None]
        return out, idx


def drape(p, t, solid, pinned, steps=500, gap=.008, stretch=1.0, bend=.25, gravity=9.8, seed=1, rest=None, pull=None):
    """Lets a sheet fall on the body until it hangs. Threads never stretch; folds come from spare cloth."""
    e = np.unique(np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1), axis=0)
    src = p if rest is None else rest
    L = np.linalg.norm(src[e[:, 0]] - src[e[:, 1]], axis=1) * stretch
    # Second neighbours keep it from crumpling.
    near = {}
    for a, b in e: near.setdefault(a, set()).add(b); near.setdefault(b, set()).add(a)
    far = np.array(sorted({(min(a, c), max(a, c)) for a in near for b in near[a] for c in near[b] if c != a and c not in near[a]}))
    LF = np.linalg.norm(src[far[:, 0]] - src[far[:, 1]], axis=1) * stretch
    rng = np.random.default_rng(seed)
    q, old = p.copy(), p.copy() + rng.normal(0, .0004, p.shape)
    deg = np.maximum(np.bincount(e.ravel(), minlength=len(p)), 1)[:, None]
    degF = np.maximum(np.bincount(far.ravel(), minlength=len(p)), 1)[:, None]
    dt = 1 / 120
    for step in range(steps):
        v = (q - old) * .97
        old = q.copy()
        q = q + np.clip(v, -.01, .01) + np.array([0, -gravity * dt * dt, 0])
        if pull is not None: q += pull * dt * dt
        for it in range(14):
            for edges, rest_l, d2, k in ((e, L, deg, 1.0), (far, LF, degF, bend)):
                d = q[edges[:, 1]] - q[edges[:, 0]]
                l = np.maximum(np.linalg.norm(d, axis=1), 1e-9)
                if edges is far: f = np.where(l < rest_l, (l - rest_l) / l, 0)
                else: f = (l - rest_l) / l
                c = d * (f * .5 * k)[:, None]
                s = np.stack([np.bincount(edges[:, 0], c[:, j], len(q)) - np.bincount(edges[:, 1], c[:, j], len(q)) for j in range(3)], 1)
                q += s / d2 * 2.2
            q[pinned] = p[pinned]
        q, idx = solid.push(q, gap)
        old[idx] = old[idx] * .3 + q[idx] * .7
        q[pinned] = p[pinned]
    return q


def sheet(rows, cols, closed):
    """Triangles of a grid; rings when closed."""
    c2 = cols if closed else cols - 1
    r, c = np.meshgrid(np.arange(rows - 1), np.arange(c2), indexing='ij')
    a, b = (r * cols + c).ravel(), (r * cols + (c + 1) % cols).ravel()
    odd = ((r + c) % 2 == 1).ravel()[:, None]
    A, B = np.where(odd, np.stack([a, a + cols, b], 1), np.stack([a, a + cols, b + cols], 1)), np.where(odd, np.stack([b, a + cols, b + cols], 1), np.stack([a, b + cols, b], 1))
    return np.concatenate([A, B])


def refine(p, t, w=None):
    """Each triangle becomes four, with rounded edges."""
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    u, inv = np.unique(e, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    n = normals(p, t)
    a, b = u.T
    m = (p[a] + p[b]) / 2
    d = p[b] - p[a]
    m += ((n[a] * (d * n[a]).sum(1)[:, None]) - (n[b] * (d * n[b]).sum(1)[:, None])) / 8
    k = len(t)
    x, y, z = inv[:k] + len(p), inv[k:2 * k] + len(p), inv[2 * k:] + len(p)
    T = np.concatenate([np.stack([t[:, 0], x, z], 1), np.stack([x, t[:, 1], y], 1), np.stack([z, y, t[:, 2]], 1), np.stack([x, y, z], 1)])
    q = np.concatenate([p, m])
    return (q, T) if w is None else (q, T, np.concatenate([w, (w[a] + w[b]) / 2]))


def borrow(q, p, w, k=12):
    """Bone weights from the nearest points of the body."""
    d, i = cKDTree(p).query(q, k=k)
    f = 1 / (d + .01) ** 2
    o = (w[i] * f[..., None]).sum(1)
    return o / o.sum(1, keepdims=True)


def occlusion(p, t, solids, rays=40, far=.35):
    """How open each point is to the light: folds, armpits and the inside of the hood go dark."""
    n = normals(p, t)
    pts = np.concatenate(solids); tree = cKDTree(pts)
    rng = np.random.default_rng(3)
    d = rng.normal(size=(rays, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True)
    open_ = np.zeros(len(p)); total = np.zeros(len(p))
    for v in d:
        c = np.maximum(n @ v, 0)
        blocked = np.zeros(len(p), bool)
        for s in np.geomspace(.03, far, 6):
            dist, _ = tree.query(p + n * .012 + v * s, distance_upper_bound=s * .22 + .004)
            blocked |= np.isfinite(dist)
        open_ += c * ~blocked; total += c
    return .25 + .75 * open_ / np.maximum(total, 1e-6)


REG = human.base.regions
T, TUV = faces(human.base.faceVerts, human.base.faceUVs)
UV = human.base.uvs.reshape(-1, 2)
SKIN = REG != 255
T, TUV = cut(T, TUV, SKIN)

# Dressing them is a file of its own.
exec(open(__file__.replace('figures.py', 'figures_make.py')).read())
