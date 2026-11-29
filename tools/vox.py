"""Build sprite-stacking slice sheets (bottom slice first, left to right) from
front-view images (per-run circular inflation) and from voxel box recipes."""
import json, math, sys, os
import numpy as np
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'
os.makedirs(OUT, exist_ok=True)
REF = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ref')  # front-view concept PNGs, see AGENTS.md
meta = {}


def load_grid(path, W, crop=None):
    im = Image.open(path).convert('RGBA')
    bbox = crop or im.getbbox()
    im = im.crop(bbox)
    w, h = im.size
    H = max(1, round(W * h / w))
    a = np.asarray(im).astype(np.float32) / 255.0
    # premultiply, box downsample, unpremultiply
    rgb = a[..., :3] * a[..., 3:4]
    pm = np.concatenate([rgb, a[..., 3:4]], -1)
    small = Image.fromarray((pm * 255).astype(np.uint8), 'RGBA').resize((W, H), Image.BOX)
    s = np.asarray(small).astype(np.float32) / 255.0
    al = s[..., 3]
    col = np.where(al[..., None] > 0.01, s[..., :3] / np.maximum(al[..., None], 1e-3), 0)
    occ = al > 0.45
    return np.clip(col, 0, 1)[::-1], occ[::-1]  # flip so row 0 = bottom


def inflate(col, occ, depth_scale=1.0, max_depth=99, plain_back=False, min_depth=1.0):
    H, W = occ.shape
    D = W
    vox = np.zeros((W, D, H, 4), np.float32)  # x, y(depth: 0 back .. D-1 front), z
    cy = (D - 1) / 2
    for z in range(H):
        x = 0
        while x < W:
            if not occ[z, x]:
                x += 1
                continue
            x0 = x
            while x < W and occ[z, x]:
                x += 1
            x1 = x - 1
            c = (x0 + x1) / 2
            h = (x1 - x0 + 1) / 2
            # colour of the run's edges for the back side
            edge = [col[z, i] for i in range(x0, x1 + 1) if abs(i - c) > 0.55 * h] or [col[z, round(c)]]
            back = np.median(np.array(edge), 0)
            for xi in range(x0, x1 + 1):
                dx = (xi - c) / max(h, 0.5)
                d = math.sqrt(max(0.0, 1 - min(1.0, dx * dx))) * h * depth_scale
                d = max(min_depth, min(d, max_depth))
                for yi in range(D):
                    yy = yi - cy
                    if abs(yy) <= d:
                        c3 = col[z, xi] if (yy >= -0.5 or not plain_back) else back
                        vox[xi, yi, z, :3] = c3
                        vox[xi, yi, z, 3] = 1
    return vox


def shade(vox, top_light=0.12, ao=0.22):
    W, D, H, _ = vox.shape
    occ = vox[..., 3] > 0
    out = vox.copy()
    for z in range(H):
        f = 1.0 - ao * (1 - z / max(1, H - 1)) ** 2
        above = occ[:, :, z + 1] if z + 1 < H else np.zeros((W, D), bool)
        top = occ[:, :, z] & ~above
        m = np.where(top, 1 + top_light, 1.0) * f
        out[:, :, z, :3] = np.clip(vox[:, :, z, :3] * m[..., None], 0, 1)
    return out


def export(name, vox, scale=1.0):
    W, D, H, _ = vox.shape
    sheet = np.zeros((D, W * H, 4), np.uint8)
    for z in range(H):
        sl = vox[:, :, z]  # (W, D, 4) -> image rows = depth
        sheet[:, z * W:(z + 1) * W] = (np.transpose(sl, (1, 0, 2)) * 255).astype(np.uint8)
    Image.fromarray(sheet, 'RGBA').save(os.path.join(OUT, name + '.png'))
    meta[name] = {'w': W, 'd': D, 'n': H, 'scale': scale}
    print(name, W, D, H)


# ---------------- box recipes ----------------
def hexc(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)


class Box:
    def __init__(self, W, D, H):
        self.v = np.zeros((W, D, H, 4), np.float32)
        self.W, self.D, self.H = W, D, H
        self.rng = np.random.default_rng(len(meta) + W * 7 + H)

    def box(self, x0, y0, z0, x1, y1, z1, color, jitter=0.05):
        c = hexc(color) if isinstance(color, str) else color
        for x in range(max(0, x0), min(self.W, x1)):
            for y in range(max(0, y0), min(self.D, y1)):
                for z in range(max(0, z0), min(self.H, z1)):
                    j = 1 + (self.rng.random() - 0.5) * 2 * jitter
                    self.v[x, y, z, :3] = np.clip(c * j, 0, 1)
                    self.v[x, y, z, 3] = 1

    def cyl(self, cx, cy, z0, z1, r, color, jitter=0.04):
        c = hexc(color)
        for x in range(self.W):
            for y in range(self.D):
                if (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r:
                    for z in range(max(0, z0), min(self.H, z1)):
                        j = 1 + (self.rng.random() - 0.5) * 2 * jitter
                        self.v[x, y, z, :3] = np.clip(c * j, 0, 1)
                        self.v[x, y, z, 3] = 1


def torii():
    b = Box(44, 10, 40)
    R, K, S = '#d8432f', '#2a2230', '#4a4450'
    for px in (8, 33):
        b.box(px - 1, 2, 0, px + 4, 8, 4, S)
        b.box(px, 3, 4, px + 3, 7, 32, R)
    b.box(3, 3, 26, 41, 7, 29, R)           # nuki
    b.box(1, 2, 32, 43, 8, 35, R)           # shimaki
    b.box(0, 1, 35, 44, 9, 38, K)           # kasagi
    b.box(0, 1, 38, 3, 9, 40, K); b.box(41, 1, 38, 44, 9, 40, K)
    b.box(20, 3, 28, 24, 7, 32, K)          # gakuzuka plaque
    b.box(19, 2, 29, 25, 8, 32, '#c9a24a')
    return b.v


def toro():
    b = Box(14, 14, 26)
    S1, S2, L = '#8d8794', '#6f6a78', '#ffcf6b'
    b.box(1, 1, 0, 13, 13, 3, S2)
    b.box(3, 3, 3, 11, 11, 5, S1)
    b.box(5, 5, 5, 9, 9, 13, S1)
    b.box(3, 3, 13, 11, 11, 15, S2)
    b.box(4, 4, 15, 10, 10, 20, S1)
    b.box(5, 3, 16, 9, 11, 19, L, 0.02); b.box(3, 5, 16, 11, 9, 19, L, 0.02)
    b.box(1, 1, 20, 13, 13, 22, S2)
    b.box(3, 3, 22, 11, 11, 24, S2)
    b.box(6, 6, 24, 8, 8, 26, S1)
    return b.v


def stall(stripe='#e84a5f'):
    b = Box(34, 22, 30)
    Wd, Wd2, Wh = '#9a6a43', '#7a4f30', '#f5efe6'
    for px, py in ((1, 1), (31, 1), (1, 19), (31, 19)):
        b.box(px, py, 0, px + 2, py + 2, 24, Wd)
    b.box(1, 14, 0, 33, 21, 10, Wd2)        # counter body (front)
    for i in range(1, 33, 4):
        b.box(i, 20, 1, i + 2, 21, 9, stripe)
    b.box(1, 13, 10, 33, 21, 12, Wd)        # counter top
    b.box(4, 14, 12, 16, 19, 13, '#2b2b33')  # griddle
    for gx in range(5, 15, 3):
        for gy in (15, 17):
            b.box(gx, gy, 13, gx + 2, gy + 2, 14, '#d99044')
    b.box(19, 14, 12, 23, 18, 14, '#f0d9a8'); b.box(25, 15, 12, 30, 19, 13, '#f0d9a8')
    # awning stripes along x, sloped down to the front
    for y in range(0, 22):
        z = 26 - (y // 5)
        for x in range(0, 34):
            c = stripe if (x // 4) % 2 == 0 else Wh
            b.box(x, y, z, x + 1, y + 1, z + 2, c, 0.03)
    for lx in (6, 16, 26):
        b.cyl(lx + 0.5, 20.5, 16, 21, 2.2, '#ff6f4e')
        b.box(lx - 1, 19, 21, lx + 2, 22, 22, '#2a2230')
    return b.v


def nobori(color='#4b3f8f'):
    b = Box(10, 4, 40)
    b.box(1, 1, 0, 3, 3, 40, '#c8b28a')
    b.box(3, 1, 10, 9, 2, 38, color)
    b.box(3, 1, 36, 9, 2, 38, '#f5efe6')
    b.box(4, 1, 22, 8, 2, 27, '#f5efe6')
    return b.v


def barrel():
    b = Box(10, 10, 9)
    b.cyl(5, 5, 0, 9, 4.6, '#a06b3c')
    b.cyl(5, 5, 2, 3, 4.8, '#3d3340'); b.cyl(5, 5, 6, 7, 4.8, '#3d3340')
    b.cyl(5, 5, 8, 9, 3.6, '#c08d5a')
    return b.v


def tree():
    b = Box(26, 26, 34)
    b.box(11, 11, 0, 15, 15, 14, '#5a3d33')
    rng = np.random.default_rng(4)
    for (cx, cy, cz, r) in [(13, 13, 20, 10), (8, 10, 16, 6), (18, 16, 17, 6), (13, 13, 27, 7), (16, 8, 22, 5)]:
        for x in range(26):
            for y in range(26):
                for z in range(34):
                    if (x - cx) ** 2 + (y - cy) ** 2 + ((z - cz) * 1.2) ** 2 <= r * r:
                        c = hexc(['#f3a6c8', '#e98ab5', '#f7c4da', '#d978a6'][rng.integers(4)])
                        b.v[x, y, z, :3] = c; b.v[x, y, z, 3] = 1
    return b.v


if __name__ == '__main__':
    col, occ = load_grid(os.path.join(REF, 'lanternF.png'), 20)
    export('lantern', shade(inflate(col, occ, plain_back=True)), 1.0)
    col, occ = load_grid(os.path.join(REF, 'kasaF.png'), 26)
    export('kasa', shade(inflate(col, occ, plain_back=True)), 1.0)
    col, occ = load_grid(os.path.join(REF, 'bossF.png'), 40)
    export('boss', shade(inflate(col, occ, plain_back=True, depth_scale=0.9)), 1.0)
    col, occ = load_grid(os.path.join(REF, 'playerF.png'), 30)
    export('player', shade(inflate(col, occ, depth_scale=0.62, max_depth=5, min_depth=1.0)), 1.0)
    export('torii', shade(torii()))
    export('toro', shade(toro()))
    export('stall_red', shade(stall('#e84a5f')))
    export('stall_blue', shade(stall('#3f6fd8')))
    export('nobori', shade(nobori()))
    export('barrel', shade(barrel()))
    export('tree', shade(tree()))
    with open(os.path.join(OUT, 'stacks.json'), 'w') as f:
        json.dump(meta, f)
