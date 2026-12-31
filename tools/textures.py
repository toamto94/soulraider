"""Turns CC0 scans from polyhaven.com into the two textures per surface that the game uses.

usage: python3 textures.py <folder with the 2k jpgs> <folder with the 1k jpgs> <output folder>
Colour file: square root of the linear colour, height in alpha. Relief file: normal x and y, roughness, cavity in alpha.
"""
import json, os, sys
import numpy as np
from PIL import Image

SRC2, SRC1, OUT = sys.argv[1:4]
# name: (scan, size, wanted mean brightness (linear), how much colour is kept, tint, contrast)
LIST = {
    'rock': ('rock_face_03', 2048, 0.105, 0.22, (0.97, 1.0, 1.04), 1.25),
    'brick': ('castle_wall_slates', 2048, 0.10, 0.45, (1.0, 1.0, 1.0), 1.15),
    'path': ('cobblestone_floor_04', 2048, 0.105, 0.4, (1.0, 0.99, 0.96), 1.15),
    'ground': ('mud_forest', 2048, 0.042, 0.6, (1.0, 0.98, 0.95), 1.0),
    'wood': ('weathered_planks', 1024, 0.09, 0.6, (1, 1, 1), 1.1),
    'bark': ('bark_brown_02', 1024, 0.09, 0.3, (1, 1, 1), 1.2),
    'iron': ('rusty_metal_02', 1024, 0.10, 0.65, (1, 1, 1), 1.0),
    'leather': ('fabric_leather_02', 1024, 0.09, 0.5, (1, 1, 1), 1.3),
    'cloth': ('hessian_230', 1024, 0.09, 0.4, (1, 1, 1), 1.1),
}
lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
info = {}
for name, (scan, size, mean, keep, tint, contrast) in LIST.items():
    folder = SRC2 if size == 2048 else SRC1
    def read(kind, mode):
        im = Image.open(f'{folder}/{scan}_{kind}.jpg')
        a = np.asarray(im.convert('I') if im.mode.startswith('I') else im.convert(mode), dtype=np.float32)
        return a / (65535 if im.mode.startswith('I') else 255)
    c = lin(read('Diffuse', 'RGB'))
    grey = c @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    c = grey[..., None] + (c - grey[..., None]) * keep
    c = c * np.array(tint, dtype=np.float32)
    g = (c @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))[..., None]
    c = np.clip(c / g.mean() * np.power(np.maximum(g, 1e-4) / g.mean(), contrast - 1) * mean, 0, 1)
    c *= mean / c.mean()
    h = read('Displacement', 'L')
    lo, hi = np.percentile(h, [1, 99])
    h = np.clip((h - lo) / (hi - lo + 1e-6), 0, 1)
    n, arm = read('nor_gl', 'RGB'), read('arm', 'RGB')
    color = np.dstack([np.sqrt(np.clip(c, 0, 1)), h])
    relief = np.dstack([n[..., 0], n[..., 1], arm[..., 1], np.clip(arm[..., 0], 0.1, 1)])
    for kind, a, q in (('color', color, 82), ('relief', relief, 74)):
        Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(f'{OUT}/{name}_{kind}.webp', quality=q, alpha_quality=70, method=4, exact=True)
    info[name] = round(float(mean), 4)
    print(name, [os.path.getsize(f'{OUT}/{name}_{k}.webp') // 1024 for k in ('color', 'relief')])
