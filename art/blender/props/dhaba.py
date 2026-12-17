"""Highway dhaba / tea stall: a small brick kitchen at the back, a sit-out under one
sloping corrugated tin roof on wooden posts, a painted counter with the chai kettle,
stove, glass jars and a red LPG cylinder, two rope charpais, a water matka, a blue
tarpaulin hung on one side and a signboard on the roof edge (slot_sign, UV 0..1)."""

import math

import numpy as np

from lib import cylinder, join, mesh_object, box_uv, rotate, move
from lib.prop_buildings import mbox, set_paint
from lib.prop_shapes import planar_uv

NAME = "dhaba"
BUDGET = 5000

W = 7.0             # along the road
Y_BACK, Y_FRONT = -2.6, 3.7
H_BACK, H_FRONT = 3.05, 2.3
KITCHEN_FRONT = 0.1


def roof_z(y):
    t = (y - Y_BACK) / (Y_FRONT - Y_BACK)
    return H_BACK + (H_FRONT - H_BACK) * t


def tin_sheet(name, x0, x1, mat, y0=Y_BACK - 0.3, y1=Y_FRONT + 0.35, waves_per_m=6):
    """Corrugated sheet sloping with the roof: top surface plus a flipped underside."""
    n = max(2, int((x1 - x0) * waves_per_m * 2))
    verts, faces = [], []
    for k in range(n + 1):
        x = x0 + (x1 - x0) * k / n
        dz = 0.018 if k % 2 else 0.0
        verts += [(x, y0, roof_z(y0) + dz + 0.06), (x, y1, roof_z(y1) + dz + 0.06)]
    for k in range(n):
        a = 2 * k
        faces.append((a, a + 2, a + 3, a + 1))
    top = mesh_object(name, verts, faces, mat, smooth_angle=None)
    if top.data.polygons[0].normal.z < 0:
        top.data.flip_normals()
    bottom = mesh_object(name + "_u", [(x, y, z - 0.004) for x, y, z in verts], faces, mat, smooth_angle=None)
    if bottom.data.polygons[0].normal.z > 0:
        bottom.data.flip_normals()
    out = join([top, bottom], name)
    box_uv(out, 1.0)
    return out


def charpai(tag, cx, cy, deg):
    """Rope cot built at the origin, then turned and moved into place."""
    L, Wd, h = 1.9, 0.9, 0.45
    parts = []
    for sy in (-1, 1):
        parts.append(mbox(f"rail{tag}{sy}", (L, 0.06, 0.07), (0, sy * (Wd / 2 - 0.03), h), "wood_weathered"))
    for sx in (-1, 1):
        parts.append(mbox(f"end{tag}{sx}", (0.06, Wd, 0.07), (sx * (L / 2 - 0.03), 0, h), "wood_weathered"))
        for sy in (-1, 1):
            parts.append(cylinder(f"leg{tag}{sx}{sy}", 0.04, h + 0.05, center=(sx * (L / 2 - 0.03), sy * (Wd / 2 - 0.03), (h + 0.05) / 2),
                                  segments=6, mat="wood_weathered", radius2=0.03))
    parts.append(mbox(f"weave{tag}", (L - 0.1, Wd - 0.1, 0.02), (0, 0, h + 0.02), "jute"))
    cot = join(parts, f"charpai{tag}")
    rotate(cot, deg, "Z")
    move(cot, cx, cy, 0.15)
    return cot


def build(p):
    rng = np.random.default_rng(4)
    set_paint("#2f7fb8")
    shell, detail, fine = [], [], []

    # floor and plinth
    shell.append(mbox("floor", (W + 0.3, Y_FRONT - Y_BACK + 0.3, 0.15), (0, (Y_FRONT + Y_BACK) / 2, 0.075), "concrete"))

    # kitchen: brick side and back walls, plastered front with a door and a serving hatch
    kd = KITCHEN_FRONT - Y_BACK
    kw = 4.2
    kx = -W / 2 + kw / 2 + 0.1
    t = 0.23
    zt = roof_z(KITCHEN_FRONT) + 0.02      # wall tops sit just under the sheets
    for s in (-1, 1):
        shell.append(mbox(f"kside{s}", (t, kd, zt - 0.15), (kx + s * (kw / 2 - t / 2), (Y_BACK + KITCHEN_FRONT) / 2, (zt + 0.15) / 2),
                          "brick", {"+x" if s < 0 else "-x": "plaster"}))
    zb = roof_z(Y_BACK) + 0.02
    shell.append(mbox("kback", (kw, t, zb - 0.15), (kx, Y_BACK + t / 2, (zb + 0.15) / 2), "brick", {"+y": "plaster"}))
    # front wall pieces around a door (left) and hatch (right)
    yf = KITCHEN_FRONT - t / 2
    x0, x1 = kx - kw / 2 + t, kx + kw / 2 - t
    door = (x0 + 0.3, x0 + 1.2)
    hatch = (x0 + 1.7, x1 - 0.3, 1.0, 2.0)
    pieces = [(x0, door[0], 0.15, zt), (door[1], hatch[0], 0.15, zt), (hatch[1], x1, 0.15, zt),
              (door[0], door[1], 2.25, zt), (hatch[0], hatch[1], 0.15, hatch[2]), (hatch[0], hatch[1], hatch[3], zt)]
    for j, (a, b, za, zb) in enumerate(pieces):
        shell.append(mbox(f"kfront{j}", (b - a, t, zb - za), ((a + b) / 2, yf, (za + zb) / 2), "plaster",
                          {"+y": "slot_paint", "-y": "interior"}))
    shell.append(mbox("kinside", (x1 - x0, 0.02, zt - 0.15), ((x0 + x1) / 2, Y_BACK + t + 0.6, zt / 2), "interior"))
    detail.append(mbox("hatchsill", (hatch[1] - hatch[0] + 0.1, 0.35, 0.05), ((hatch[0] + hatch[1]) / 2, yf + 0.12, hatch[2]),
                       "steel_bare"))

    # roof: three sheets, one rusted, on purlins and wooden posts
    xs = [-W / 2 - 0.2, -1.2, 1.3, W / 2 + 0.2]
    for k in range(3):
        shell.append(tin_sheet(f"tin{k}", xs[k], xs[k + 1] + (0.06 if k < 2 else 0), "tin_rust" if k == 1 else "tin_roof"))
    purl = []
    for y in (Y_BACK + 0.2, 0.6, 2.2, Y_FRONT - 0.05):
        purl.append(mbox(f"purlin{y}", (W + 0.3, 0.08, 0.1), (0, y, roof_z(y) + 0.0), "wood_weathered"))
    detail += purl
    for x in (-W / 2 + 0.15, -0.6, W / 2 - 0.15):
        for y in (Y_FRONT - 0.05, 2.2 if x > 0 else None):
            if y is None:
                continue
            h = roof_z(y)
            detail.append(cylinder(f"post{x}{y}", 0.06, h - 0.15, center=(x, y, 0.15 + (h - 0.15) / 2), segments=6,
                                   mat="wood_weathered", radius2=0.05))
    for y in (0.6, Y_BACK + 0.2):
        x = W / 2 - 0.15
        h = roof_z(y)
        detail.append(cylinder(f"postb{y}", 0.06, h - 0.15, center=(x, y, 0.15 + (h - 0.15) / 2), segments=6,
                               mat="wood_weathered", radius2=0.05))

    # signboard on the roof edge
    bw, bh = 2.6, 0.55
    z0 = roof_z(Y_FRONT) + 0.04
    board = mbox("sign", (bw, 0.05, bh), (0.4, Y_FRONT + 0.1, z0 + bh / 2), "sign_back", {"+y": "slot_sign"})
    planar_uv(board, "slot_sign", (0.4 + bw / 2, 0, z0), (-1, 0, 0), (0, 0, 1), bw, bh)
    for x in (0.4 - bw / 2 + 0.3, 0.4 + bw / 2 - 0.3):
        detail.append(mbox(f"signpost{x}", (0.05, 0.05, bh + 0.12), (x, Y_FRONT + 0.05, z0 + bh / 2 - 0.06), "steel_dark"))

    # counter with the chai set-up
    cx, cy = -W / 2 + 1.2, Y_FRONT - 0.9
    shell.append(mbox("counter", (1.9, 0.65, 0.95), (cx, cy, 0.15 + 0.475), "slot_paint", {"+z": "steel_bare"}))
    ct = 0.15 + 0.95
    fine.append(mbox("stove", (0.55, 0.35, 0.1), (cx - 0.45, cy, ct + 0.05), "steel_dark"))
    fine.append(cylinder("kettle", 0.19, 0.24, center=(cx - 0.45, cy, ct + 0.22), segments=12, mat="steel_bare", radius2=0.16))
    fine.append(cylinder("kettlelid", 0.15, 0.03, center=(cx - 0.45, cy, ct + 0.355), segments=12, mat="steel_bare"))
    for k in range(5):
        fine.append(cylinder(f"jar{k}", 0.08, 0.24, center=(cx + 0.05 + k * 0.17, cy + 0.1, ct + 0.12), segments=8,
                             mat="plastic_white"))
        fine.append(cylinder(f"jarlid{k}", 0.065, 0.04, center=(cx + 0.05 + k * 0.17, cy + 0.1, ct + 0.26), segments=8,
                             mat=["plastic_red", "sign_yellow", "tarp"][k % 3]))
    detail.append(cylinder("lpg", 0.16, 0.6, center=(cx + 1.15, cy - 0.1, 0.15 + 0.3), segments=10, mat="plastic_red"))
    fine.append(cylinder("lpgcap", 0.06, 0.08, center=(cx + 1.15, cy - 0.1, 0.15 + 0.64), segments=8, mat="steel_bare"))

    # matka on its stand
    mx, my = W / 2 - 0.6, 0.9
    detail.append(mbox("stand", (0.4, 0.4, 0.7), (mx, my, 0.15 + 0.35), "wood_weathered"))
    detail.append(cylinder("matka", 0.22, 0.32, center=(mx, my, 0.85 + 0.16), segments=10, mat="clay", radius2=0.13))
    detail.append(cylinder("matkab", 0.15, 0.12, center=(mx, my, 0.85 - 0.03), segments=10, mat="clay", radius2=0.22))

    # charpais and a bench
    detail.append(charpai("a", 0.9, 2.4, 4))
    detail.append(charpai("b", 2.5, 0.95, 86))
    detail.append(mbox("bench", (1.6, 0.35, 0.05), (-0.8, 2.9, 0.6), "wood_weathered"))
    for x in (-1.4, -0.2):
        fine.append(mbox(f"benchleg{x}", (0.05, 0.3, 0.45), (x, 2.9, 0.375), "wood_weathered"))

    # blue tarpaulin on the right side of the sit-out, sagging between the posts
    verts, faces = [], []
    nx_, nz_ = 6, 3
    xr = W / 2 - 0.1
    for i in range(nx_ + 1):
        y = 0.4 + (Y_FRONT - 0.25 - 0.4) * i / nx_
        for j in range(nz_ + 1):
            ztop = roof_z(y) - 0.05
            z = ztop - (ztop - 0.8) * j / nz_
            sag = 0.08 * math.sin(math.pi * i / nx_) * math.sin(math.pi * j / nz_)
            verts.append((xr + sag, y, z))
    for i in range(nx_):
        for j in range(nz_):
            a = i * (nz_ + 1) + j
            faces.append((a, a + 1, a + nz_ + 2, a + nz_ + 1))
    tarp = mesh_object("tarp", verts, faces, "tarp", smooth_angle=60)
    tarp2 = mesh_object("tarp_in", [(x - 0.005, y, z) for x, y, z in verts], [tuple(reversed(f)) for f in faces], "tarp",
                        smooth_angle=60)
    detail.append(join([tarp, tarp2], "tarpaulin"))

    p.solid(join(shell, "shell"), lod1="keep")
    p.solid(board, lod1="keep")
    p.solid(join(detail, "detail"), lod1="drop")
    p.solid(join(fine, "fine"), lod1="drop")
    p.extras["sign"] = {"material": "slot_sign", "width": bw, "height": bh}
    p.preview_paint = "#2f7fb8"
    p.lod1_ratio = 0.3
    p.ao_distance = 1.0
    p.preview_angles = ("front3q", "rear3q", "front")
    p.preview_zoom = 0.8
