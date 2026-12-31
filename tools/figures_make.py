# Runs inside figures.py: dresses the hero and the undead.
rng = np.random.default_rng(12)


def wobble(p, scale, seed):
    """Smooth random numbers between -1 and 1 for points in space."""
    r = np.random.default_rng(seed)
    o = np.zeros(len(p))
    for i in range(5):
        f = r.normal(size=(6, 3)) * scale * 1.8 ** i
        o += np.sin(p @ f.T + r.uniform(0, 6.3, 6)).sum(1) / 6 * .6 ** i
    return o


def shell(p, w, keep, gap, rounds, extra=0):
    """A stiff layer over part of the body."""
    t = T[keep[T].all(1)]
    used, inv = np.unique(t, return_inverse=True)
    t = inv.reshape(t.shape)
    q = p[used] + normals(p, T)[used] * gap
    if rounds: q = smooth(q, t, rounds)
    return q, t, w[used]


EDGES = []
def border(q, t, w, drop=.007, wide=0.0):
    """Gives a layer a visible thickness: its open edges turn inwards."""
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    key = np.sort(e, 1)
    _, i, c = np.unique(key, axis=0, return_index=True, return_counts=True)
    e = e[i[c == 1]]
    v = np.unique(e)
    m = {a: k + len(q) for k, a in enumerate(v)}
    n = normals(q, t)
    q2 = q[v] - n[v] * drop
    EDGES.append(q2)
    a, b = e.T
    A, B = np.array([m[x] for x in a]), np.array([m[x] for x in b])
    return np.concatenate([q, q2]), np.concatenate([t, np.stack([b, a, A], 1), np.stack([b, A, B], 1)]), np.concatenate([w, w[v]])


def strap(centre, normal, cloud, cw, wide, thick, start=0, end=2 * np.pi, lift=.004, n=64):
    """A belt that lies on the clothes, in the plane through `centre`."""
    normal = np.array(normal, float); normal /= np.linalg.norm(normal)
    side = np.cross(normal, [0, 0, 1.]); side /= np.linalg.norm(side)
    front = np.cross(side, normal)
    a = np.linspace(start, end, n)
    d = np.sin(a)[:, None] * side + np.cos(a)[:, None] * front
    rel = cloud - centre
    r = []
    for v in d:
        along = rel @ v
        off = rel - along[:, None] * v
        near = (np.linalg.norm(off, axis=1) < wide * .75) & (along > 0)
        r.append(along[near].max() if near.any() else np.nan)
    r = np.array(r)
    ok = np.isfinite(r); r = np.interp(np.arange(n), np.nonzero(ok)[0], r[ok])
    loop = abs(end - start - 2 * np.pi) < 1e-6
    k = np.array([.25, .5, .25])
    for _ in range(3): r = np.convolve(np.r_[r[-2] if loop else r[0], r, r[1] if loop else r[-1]], k, 'valid')
    if loop: r[-1] = r[0]
    prof = [(-.5, 0), (-.5, 1), (-.32, 1.25), (.32, 1.25), (.5, 1), (.5, 0)]
    pts = np.concatenate([centre + d * (r + lift + h * thick)[:, None] + normal * x * wide for x, h in prof])
    t = sheet(len(prof), n, False)
    q = pts
    # Outside must look outwards.
    if (normals(q, t)[n * 2 + n // 3] @ d[n // 3]) < 0: t = t[:, ::-1]
    return q, t, borrow(q, cloud, cw, 6), d, r


def box(centre, x, y, z, size, w, r=.25):
    """A rounded pouch or buckle with its back at `centre`."""
    g = np.linspace(-1, 1, 7)
    pts, tris = [], []
    for ax in range(3):
        for s in (-1, 1):
            u, v = np.meshgrid(g, g, indexing='ij')
            c = np.zeros((49, 3)); c[:, ax] = s; c[:, (ax + 1) % 3] = u.ravel(); c[:, (ax + 2) % 3] = v.ravel()
            t = sheet(7, 7, False)
            if s < 0: t = t[:, ::-1]
            tris.append(t + len(pts) * 49); pts.append(c)
    c = np.concatenate(pts)
    ball = c / np.linalg.norm(c, axis=1, keepdims=True) * 1.35
    c = c * (1 - r) + np.clip(ball, -1, 1) * r
    c = c * np.array(size) / 2
    q = centre + c[:, :1] * x + c[:, 1:2] * y + (c[:, 2:] + size[2] / 2) * z
    t = np.concatenate(tris)
    f = np.cross(q[t[0, 1]] - q[t[0, 0]], q[t[0, 2]] - q[t[0, 0]])
    if f @ (q[t[0]].mean(0) - (centre + z * size[2] / 2)) < 0: t = t[:, ::-1]
    return q, t, np.repeat(w[None], len(q), 0)


def join(parts):
    o, P, Q, W = 0, [], [], []
    for q, t, w in parts:
        P.append(q); Q.append(t + o); W.append(w); o += len(q)
    return np.concatenate(P), np.concatenate(Q), np.concatenate(W)


def disc(centre, inner, outer, rows, cols, start=0.0, end=2 * np.pi, tilt=0.0, slope=.0, seed=0):
    """A ring of cloth lying flat around the body, ready to fall."""
    closed = abs(end - start - 2 * np.pi) < 1e-6
    a = np.linspace(start, end, cols, endpoint=not closed)
    out = []
    for i in range(rows):
        k = i / (rows - 1)
        rx, rz = inner[0] + (outer[0] - inner[0]) * k, inner[1] + (outer[1] - inner[1]) * k
        x, z = np.sin(a) * rx, np.cos(a) * rz
        out.append(np.stack([centre[0] + x, np.full(cols, centre[1] + slope * -k) + z * tilt * (1 - k), centre[2] + z], 1))
    return np.concatenate(out), sheet(rows, cols, closed), np.arange(cols)


def face_out(q, t, centre):
    m = q[t].mean(1) - centre
    n = np.cross(q[t[:, 1]] - q[t[:, 0]], q[t[:, 2]] - q[t[:, 0]])
    return t if (n * m).sum() > 0 else t[:, ::-1]


# --- The hero ------------------------------------------------------------------------

young = {'macrodetails/caucasian-male-young': 1, 'macrodetails/universal-male-young-averagemuscle-averageweight': .5, 'macrodetails/universal-male-young-maxmuscle-averageweight': .5,
         'macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions': .7}
hero = Body(young, curl=.8)
hp, hw = hero.bend(hero.raw, human.weights)
HN = normals(hp, T)
head_top = hp[REG == 0][:, 1].max()
eye_y = human.joint(hp, 'eye.L____head')[1]
print('head top', head_top, 'eyes', eye_y, 'sole', hp[REG == 9][:, 1].min())

suit, sp, sw = human.wear(hero.raw, 'outfit_male_casualsuit03')
sp, sw = hero.bend(sp, sw)
st, stu = faces(suit.faceVerts, suit.faceUVs)
suv = suit.uvs.reshape(-1, 2)
shoe, bp, bw = human.wear(hero.raw, 'shoes_shoes01')
bp, bw = hero.bend(bp, bw)
bt, btu = faces(shoe.faceVerts, shoe.faceUVs)

y = hp[:, 1]
arm = hw[:, [IX['armL'], IX['armR'], IX['foreL'], IX['foreR'], IX['handL'], IX['handR']]].sum(1)
fore = hw[:, [IX['foreL'], IX['foreR']]].sum(1)
hand = hw[:, [IX['handL'], IX['handR']]].sum(1)
trunk = np.isin(REG, [2, 3])
jerkin = shell(hp, hw, trunk & (y > .8) & (arm < .45), .021, 14)
bracer = shell(hp, hw, (fore > .5) & (y < .93) & (y > .735), .016, 4)
bracer = (bracer[0], bracer[1], bracer[2])
shaft = shell(hp, hw, np.isin(REG, [8, 9]) & (y < .385) & (y > .045), .016, 5)
q = shaft[0]
crease = np.sin(q[:, 1] * 150 + wobble(q, 9, 5) * 2.5) * .0022 * np.clip((.2 - q[:, 1]) / .1, 0, 1)
shaft = (q + normals(q, shaft[1]) * crease[:, None], shaft[1], shaft[2])
glove = shell(hp, hw, (hand > .02) & (y < .77), .0035, 0)
mask_zone = (np.isin(REG, [0, 1])) & (y < eye_y - .022) & (y > 1.24)
mask = shell(hp, hw, mask_zone, .007, 10)

dressed = [sp, jerkin[0], hp[(REG != 255)]]
solid_p, solid_t, solid_w = join([(sp, st, sw), jerkin, (hp, T, hw), bracer, shaft])
body = Solid(solid_p, solid_t)

# A round cowl over the shoulders.
q, t, pins = disc((0, 1.315, -.012), (.088, .09), (.345, .27), 22, 110, slope=-.01)
q += (rng.normal(0, .002, q.shape))
m = drape(q, t, body, pins, steps=420, gap=.009, bend=.12)
t = face_out(m, t, np.array([0, 1.15, 0]))
m, t = refine(m, t)
mw = borrow(m, hp[(REG != 255) & (y < 1.33) & (hand + fore < .2)], hw[(REG != 255) & (y < 1.33) & (hand + fore < .2)], 40)
hem = m[:, 1] < 1.0
cowl = (m, t, mw)

# The hood: a deep bag with its opening at the face, resting on the crown of the head.
rows, cols = 26, 72
u = np.linspace(0, 2 * np.pi, cols, endpoint=False)
c = np.array([0, head_top - .10, 0])
pts = []
for i in range(rows):
    k = i / (rows - 1)
    fat = np.sqrt(max(0, 1 - max(0, (k - .35) / .65) ** 2.2))
    z = .128 - k * .30
    up, down, wide = .128 * fat + .003, (.19 + .05 * k) * fat + .003, .108 * fat * (1 + .10 * np.sin(k * 3.1)) + .003
    s_, co = np.sin(u), np.cos(u)
    yy = np.where(co > 0, co * up, co * down)
    # The brim leans forward over the brow and falls back towards the throat.
    pts.append(np.stack([c[0] + s_ * wide * (1 - .18 * np.maximum(co, 0) ** 3), c[1] + yy - k * k * .05, z + (co * .028 - .012) * (1 - k)], 1))
q = np.concatenate(pts); t = sheet(rows, cols, True)
row = np.repeat(np.arange(rows), cols)
pins = np.nonzero((row == 0) | ((np.cos(np.tile(u, rows)) < -.62) & (row < rows * .62)))[0]
both = Solid(*join([(solid_p, solid_t, solid_w), cowl])[:2])
h = drape(q, t, both, pins, steps=150, gap=.010, stretch=1.0, bend=.6, gravity=5)
h = smooth(h, t, 5, k=.4)
t = face_out(h, t, c)
h, t = refine(h, t)
hood_w = np.zeros((len(h), 16))
k = np.clip((h[:, 1] - (head_top - .30)) / .14, 0, 1)
hood_w[:, IX['head']] = k; hood_w[:, IX['chest']] = 1 - k
hood = (h, t, hood_w)

# The skirts of the coat, open in front.
belt_y = .865
q, t, pins = disc((0, belt_y, .004), (.142, .113), (.255, .235), 24, 96, start=.2, end=2 * np.pi - .2, slope=.36)
s = drape(q, t, body, pins, steps=420, gap=.012, bend=.15)
t = face_out(s, t, np.array([0, .8, 0]))
s, t = refine(s, t)
mid = s[t].mean(1)
t = t[wobble(mid, 16, 51) * .035 + mid[:, 1] > s[:, 1].min() + .05]
legs = np.isin(REG, [3, 7]) & (hand + fore + arm < .01)
skw = borrow(s, hp[legs], hw[legs], 60)
low = np.clip((belt_y - s[:, 1]) / .3, 0, 1)[:, None] ** .7
side = np.clip(s[:, :1] / .12, -1, 1)
lean = np.zeros_like(skw); lean[:, IX['hips']] = 1
want = np.zeros_like(skw)
want[:, IX['thighL']] = np.clip(.5 + side[:, 0] * .5, 0, 1); want[:, IX['thighR']] = 1 - want[:, IX['thighL']]
back = np.clip(-s[:, 2:] / .08, 0, 1)
low = low * (1 - .35 * back)
skirt = (s, t, lean * (1 - low * .85) + want * low * .85)

# Belts, straps, buckles and pouches lie on top of everything worn below them.
cloud, cloud_w = np.concatenate([sp, jerkin[0]]), np.concatenate([sw, jerkin[2]])
trunk_only = cloud_w[:, [IX[b] for b in ('armL', 'armR', 'foreL', 'foreR', 'handL', 'handR')]].sum(1) < .3
tc, tw = cloud[trunk_only], cloud_w[trunk_only]
leather, steel = [], []
def belt(centre, normal, wide, thick, c=tc, w=tw, buckle=None, **k):
    q, t, ww, d, r = strap(np.array(centre, float), normal, c, w, wide, thick, **k)
    leather.append((q, t, ww))
    if buckle is not None:
        i = int(np.argmin(np.abs((np.linspace(k.get('start', 0), k.get('end', 2 * np.pi), len(d)) - buckle))))
        n = np.array(normal, float); n /= np.linalg.norm(n)
        steel.append(box(np.array(centre) + d[i] * (r[i] + thick * 1.2), np.cross(n, d[i]), n, d[i], (wide * .95, wide * 1.35, .006), ww[i], .1))
    return d, r, ww
d1 = belt((0, belt_y + .012, 0), (0, 1, 0), .05, .006, buckle=0)
belt((0, belt_y - .028, 0), (.16, 1, 0), .03, .005, c=np.concatenate([tc, s]), w=np.concatenate([tw, skirt[2]]), buckle=.35)
belt((0, 1.09, 0), (.72, .7, .05), .045, .005, buckle=.4)
for i in (9, 14, 50, 55):
    d, r, ww = d1
    leather.append(box(np.array([0, belt_y - .035, 0]) + d[i] * (r[i] + .012), np.cross([0, 1, 0], d[i]), np.array([0, 1., 0]), d[i], (.055, .065, .03), ww[i], .45))
for sgn, k in ((1, 'L'), (-1, 'R')):
    near = (solid_w[:, IX['fore' + k]] + solid_w[:, IX['arm' + k]] + solid_w[:, IX['hand' + k]] > .6)
    for yy in (.90, .84, .775): belt((sgn * .185, yy, .0), (0, 1, 0), .014, .003, c=solid_p[near], w=solid_w[near], n=32)
    leg = solid_w[:, IX['thigh' + k]] + solid_w[:, IX['shin' + k]] > .7
    for yy, b in ((.60, None), (.355, 1.2 * sgn), (.13, 1.2 * sgn)): belt((sgn * .088, yy, 0), (.06 * sgn, 1, 0), .022, .004, c=solid_p[leg], w=solid_w[leg], buckle=b, n=40)

layers = [solid_p, cowl[0], hood[0], skirt[0]]
def put(fig, mat, piece, uv=None, tuv=None, others=layers):
    light = occlusion(piece[0], piece[1], others)
    # Cut edges stay dark, or they sparkle.
    if EDGES: light[cKDTree(np.concatenate(EDGES)).query(piece[0])[0] < 1e-6] *= .1
    if mat == 'cloak': light[(piece[0][:, 1] < 1.36) & (np.hypot(piece[0][:, 0], piece[0][:, 2]) < .1)] *= .15
    emit(fig, mat, *piece, uv, tuv, shade=light)
face_t, face_u = cut(T, TUV, (np.isin(REG, [0, 1])) & (y > 1.36) & (hp[:, 2] > -.02))
put('hero', 'skin', (hp, face_t, hw), UV, face_u)
eyes, ep, ew = human.wear(hero.raw, 'eyes_low-poly'); ep, ew = hero.bend(ep, ew); et, etu = faces(eyes.faceVerts, eyes.faceUVs)
put('hero', 'eyes', (ep, et, ew), eyes.uvs.reshape(-1, 2), etu)
seen = (sp[:, 1] > 0)
put('hero', 'garment', (sp, st, sw), suv, stu)
put('hero', 'jerkin', border(*jerkin))
put('hero', 'gloves', join([glove, border(*bracer)]))
put('hero', 'boots', (bp, bt, bw), shoe.uvs.reshape(-1, 2), btu)
put('hero', 'jerkin', border(*shaft))
put('hero', 'mask', mask)
put('hero', 'cloak', join([border(*cowl, drop=.004), border(*hood, drop=.006)]))
put('hero', 'coat', border(*skirt, drop=.004))
put('hero', 'straps', join(leather))
put('hero', 'steel', join(steel))

# --- The undead -----------------------------------------------------------------------

def dead(name, mix, bulk, curl, jaw):
    b = Body(mix, curl=curl, jaw=jaw, bulk=bulk)
    p, w = b.bend(b.raw, human.weights)
    trousers, tp, tw = human.wear(b.raw, 'outfit_male_casualsuit03'); tp, tw = b.bend(tp, tw)
    tt, ttu = faces(trousers.faceVerts, trousers.faceUVs)
    uv = trousers.uvs.reshape(-1, 2)
    legs = (uv[ttu][:, :, 1] > .39).all(1) & (tw[tt][:, :, [IX[k] for k in ('armL', 'armR', 'chest', 'foreL', 'foreR')]].sum(2).max(1) < .4)
    tt, ttu = tt[legs], ttu[legs]
    mid = tp[tt].mean(1)
    waist = mid[:, 1] < .885
    tt, ttu, mid = tt[waist], ttu[waist], mid[waist]
    ragged = mid[:, 1] > .27 + wobble(mid, 14, 7) * .13
    holes = wobble(mid, 22, 9) < .72
    tt, ttu = tt[ragged & holes], ttu[ragged & holes]
    obstacle = Solid(*join([(p, T, w), (tp, tt, tw)])[:2])
    yy = p[:, 1]
    # Rags: what is left of a shroud over one shoulder, and a torn skirt.
    q, t, pins = disc((0, 1.30 if bulk <= 1 else 1.32, -.01), (.085 * bulk, .085 * bulk), (.40 * bulk, .36 * bulk), 24, 90)
    r = drape(q + rng.normal(0, .002, q.shape), t, obstacle, pins, steps=380, gap=.007, bend=.1)
    t = face_out(r, t, np.array([0, 1.1, 0]))
    r, t = refine(r, t)
    mid = r[t].mean(1)
    t = t[(wobble(mid, 7, 21) * .6 + wobble(mid, 26, 22) * .5 + (mid[:, 1] - 1.12) * 2.6 > -.05)]
    ok = (REG != 255) & (yy < 1.33)
    wr = borrow(r, p[ok], w[ok], 24)
    q, tk, pins = disc((0, .87, .0), (.135 * bulk, .11 * bulk), (.25 * bulk, .235 * bulk), 20, 80, slope=.34)
    k = drape(q, tk, obstacle, pins, steps=380, gap=.008, bend=.12)
    tk = face_out(k, tk, np.array([0, .75, 0]))
    k, tk = refine(k, tk)
    mid = k[tk].mean(1)
    tk = tk[(wobble(mid, 9, 31) * .7 + wobble(mid, 30, 32) * .5 + (mid[:, 1] - .68) * 3.2 > -.1)]
    ok = np.isin(REG, [3, 7])
    wk = borrow(k, p[ok], w[ok], 50)
    ropes = []
    c, cw = np.concatenate([p[np.isin(REG, [2, 3])], k]), np.concatenate([w[np.isin(REG, [2, 3])], wk])
    q, ts, ws, _, _ = strap(np.array([0, .85, 0]), (.1, 1, 0), c, cw, .028, .009); ropes.append((q, ts, ws))
    if bulk > 1:
        q, ts, ws, _, _ = strap(np.array([0, 1.09, 0]), (.7, .7, 0), p[np.isin(REG, [2, 3])], w[np.isin(REG, [2, 3])], .06, .007); ropes.append((q, ts, ws))
        q, ts, ws, _, _ = strap(np.array([0, 1.09, 0]), (-.7, .7, 0), p[np.isin(REG, [2, 3])], w[np.isin(REG, [2, 3])], .06, .009); ropes.append((q, ts, ws))
    around = [p[SKIN], r, k]
    hidden = np.isin(REG, [3, 7]) & (yy > .55) & (yy < .8)
    bt2, btu2 = cut(T, TUV, ~hidden)
    emit(name, 'skin', p, bt2, w, UV, btu2, shade=occlusion(p, T, [p[SKIN], r[np.unique(t)], tp[np.unique(tt)]]))
    e, ep, ew = human.wear(b.raw, 'eyes_low-poly'); ep, ew = b.bend(ep, ew); et, etu = faces(e.faceVerts, e.faceUVs)
    emit(name, 'eyes', ep, et, ew, e.uvs.reshape(-1, 2), etu)
    e, ep, ew = human.wear(b.raw, 'teeth_teeth_base'); ep, ew = b.bend(ep, ew); et, etu = faces(e.faceVerts, e.faceUVs)
    front = ep[et][:, :, 2].min(1) > np.percentile(ep[:, 2], 45); et, etu = et[front], etu[front]
    emit(name, 'teeth', ep, et, ew, e.uvs.reshape(-1, 2), etu)
    emit(name, 'garment', tp, tt, tw, uv, ttu, shade=occlusion(tp, tt, around))
    emit(name, 'rags', *join([(r, t, wr), (k, tk, wk)]), shade=occlusion(*join([(r, t, wr), (k, tk, wk)])[:2], around))
    emit(name, 'straps', *join(ropes))
    return b, p


gaunt = {'macrodetails/caucasian-male-old': 1, 'macrodetails/universal-male-old-minmuscle-minweight': .75, 'macrodetails/universal-male-old-averagemuscle-minweight': .35,
         'macrodetails/height/male-old-minmuscle-minweight-maxheight': .0, 'cheek/l-cheek-volume-decr': 1, 'cheek/r-cheek-volume-decr': 1, 'cheek/l-cheek-bones-incr': .8, 'cheek/r-cheek-bones-incr': .8,
         'eyes/l-eye-bag-incr': 1, 'eyes/r-eye-bag-incr': 1}
b1, p1 = dead('husk', gaunt, 1.0, .55, .5)
massive = {'macrodetails/caucasian-male-old': 1, 'macrodetails/universal-male-old-maxmuscle-maxweight': .55, 'macrodetails/universal-male-old-maxmuscle-averageweight': .5,
           'cheek/l-cheek-volume-decr': .6, 'cheek/r-cheek-volume-decr': .6}
b2, p2 = dead('brute', massive, 1.2, .8, .4)

open(f'{OUT}/figures.json', 'w').write('[\n' + ',\n'.join(json.dumps(r) for r in records) + '\n]\n')

# --- Pictures ---------------------------------------------------------------------------

def noise2(n, cells, seed):
    r = np.random.default_rng(seed)
    o = np.zeros((n, n)); a = 1
    while cells < n:
        g = Image.fromarray((r.random((cells, cells)) * 255).astype('u1')).resize((n, n), Image.BICUBIC)
        o += np.asarray(g, float) / 255 * a; a *= .55; cells *= 2
    o -= o.min(); return o / o.max()


def skin(src, name, old, size=1024):
    im = Image.open(f'{SRC}/textures/{src}').convert('RGB').resize((size, size), Image.LANCZOS)
    c = np.asarray(im, float) / 255
    c = c ** 2.2
    g = c @ [.2126, .7152, .0722]
    fine = np.asarray(Image.fromarray((np.clip(g, 0, 1) * 255).astype('u1')).filter(ImageFilter.GaussianBlur(6)), float) / 255
    height = (g - fine) * 5
    if old:
        a, b, d = noise2(size, 6, 1), noise2(size, 18, 2), noise2(size, 70, 3)
        grey = g[..., None] * np.array([.62, .60, .50])
        c = grey * .75 + c * .25 * np.array([.8, .8, .7])
        rot = np.clip((a * .6 + b * .3 + d * .2 - .38) * 2.2, 0, 1)[..., None]
        c = c * (1 - rot) + c * np.array([.42, .33, .27]) * rot
        sores = np.clip((b * .5 + d * .6 - .72) * 7, 0, 1)[..., None]
        c = c * (1 - sores) + np.array([.055, .014, .010]) * sores
        veins = np.clip(1 - np.abs(noise2(size, 9, 5) - .5) * 38, 0, 1)[..., None]
        c *= 1 - veins * np.array([.42, .34, .25])
        c *= .75 + .5 * d[..., None]
        # Dirt lies in every wrinkle.
        c *= np.clip(1 + height * 1.6, .35, 1.3)[..., None]
        height = height * 1.5 + (d - .5) * .9 - sores[..., 0] * .5 + veins[..., 0] * .12
        # Sunken eyes: dark where the lids are.
        for k in 'LR':
            e = human.joint(b1.raw, f'eye.{k}____tail')
            d2 = np.linalg.norm(b1.raw[T].mean(1) - e, axis=1)
            m = np.zeros((size, size)); yy, xx = np.mgrid[0:size, 0:size]
            for u0, v0 in UV[TUV[d2 < .30]].mean(1)[::2]:
                m = np.maximum(m, np.exp(-(((xx - u0 * size) / 13) ** 2 + ((yy - (1 - v0) * size) / 13) ** 2)))
            c *= (1 - .85 * m)[..., None]
    rough = np.clip(.58 - height * .25 + (.12 if old else 0), .3, .95)
    gx, gy = np.gradient(height, axis=1), np.gradient(height, axis=0)
    n = np.dstack([-gx * (3.2 if old else 5), gy * (3.2 if old else 5), np.ones_like(gx)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    Image.fromarray((np.clip(c, 0, 1) ** (1 / 2.2) * 255).astype('u1')).save(f'{OUT}/{name}_color.webp', quality=82)
    Image.fromarray(((n * .5 + .5) * 255).astype('u1')).save(f'{OUT}/{name}_normal.webp', quality=82)


skin('skin_old_caucasian_male_bare.jpg', 'dead', True)
skin('skin_young_caucasian_male.jpg', 'face', False, 1024)
def copy(src, name, size, mode='RGB', flat=False):
    im = Image.open(f'{SRC}/textures/{src}').convert('RGBA' if mode == 'RGBA' else 'RGB').resize((size, size), Image.LANCZOS)
    if flat:
        a = np.asarray(im).copy(); a[a.sum(2) < 220] = (128, 128, 255); im = Image.fromarray(a)
    im.save(f'{OUT}/{name}.webp', quality=80)
copy('outfit_male_casualsuit03_normal.jpg', 'garment_normal', 1024, flat=True)
copy('outfit_shoes01.jpg', 'boots_color', 1024); copy('outfit_shoes01_normal.jpg', 'boots_normal', 1024)
copy('eyes_lightblue.png', 'eyes_color', 256); copy('teeth_teeth_base.png', 'teeth_color', 512)
