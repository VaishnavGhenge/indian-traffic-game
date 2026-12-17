"""Indian roadside low-rise shophouse: shops with rolling shutters on the ground floor,
painted plaster upper floors with grilled windows and sunshades (chhajja), a roof
parapet, a black plastic water tank and the rebar stubs left for a future floor.
Front faces +Y; the building spans x in [-W/2, W/2], y in [-D/2, D/2]."""

import math

import bpy
import numpy as np
from mathutils import Vector

from .core import join, mesh_object, set_materials, box_uv
from .shapes import box, cylinder
from .prop_shapes import planar_uv

GROUND_H = 3.3      # shop floor to first-floor slab top
FLOOR_H = 3.0
SLAB = 0.15
WALL = 0.23
PLINTH = 0.3
SHOP_DEPTH = 2.6


def mbox(name, size, center, default, faces=None, bevel=0.0):
    """Box with per-side materials. faces: {'+x', '-x', '+y', '-y', '+z', '-z': material}."""
    o = box(name, size, center=center, mat=default, bevel=bevel, segments=1, smooth_angle=30)
    if faces:
        mats = []
        for poly in o.data.polygons:
            n = poly.normal
            ax = max(range(3), key=lambda i: abs(n[i]))
            key = ("+" if n[ax] > 0 else "-") + "xyz"[ax]
            mats.append(faces.get(key, default))
        set_materials(o, mats)
    box_uv(o, 1.0)
    return o


def hex_linear(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


def set_paint(hex_color):
    """Default colour of slot_paint in this file (the runtime may override it)."""
    from .materials import get_material
    mat = get_material("slot_paint")
    c = hex_linear(hex_color)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*c, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.85
    mat.diffuse_color = (*c, 1.0)


class Shophouse:
    def __init__(self, p, width, depth, shops, uppers, seed=1, side_mat="plaster", paint="#e3cf8a",
                 roof="parapet", tank=True, mumty=False, rebar=True, open_top=False):
        """shops: per ground bay 'closed' | 'half' | 'open'.
        uppers: per upper floor, a list per bay of 'window' | 'balcony' | 'wall'.
        open_top: the last upper floor is an unfinished frame (columns, partial brick)."""
        self.p = p
        self.W, self.D = width, depth
        self.shops = shops
        self.uppers = uppers
        self.rng = np.random.default_rng(seed)
        self.side_mat = side_mat
        self.paint = paint
        self.roof = roof
        self.tank = tank
        self.mumty = mumty
        self.rebar = rebar
        self.open_top = open_top
        self.shell, self.detail, self.fine = [], [], []
        self.signs = []
        self.sign_widths = []

    # z of the top of floor k (k = 0 ground)
    def z_top(self, k):
        return GROUND_H + k * FLOOR_H

    def bays(self):
        n = len(self.shops)
        bw = self.W / n
        return [(-self.W / 2 + i * bw, -self.W / 2 + (i + 1) * bw) for i in range(n)]

    # ------------------------------------------------------------------ ground floor

    def ground(self):
        W, D = self.W, self.D
        yf = D / 2
        zt = GROUND_H - SLAB
        self.shell.append(mbox("plinth", (W + 0.2, 1.0, PLINTH), (0, yf - 0.3, PLINTH / 2), "concrete"))
        # ground floor core behind the shops
        yb = yf - SHOP_DEPTH
        self.shell.append(mbox("gcore", (W, yb + D / 2, zt), (0, (yb - D / 2) / 2, zt / 2), self.side_mat,
                               {"+y": "interior", "-y": "plaster"}))
        # shop floors, side walls, piers
        self.shell.append(mbox("gfloor", (W, SHOP_DEPTH, 0.05), (0, yf - SHOP_DEPTH / 2, PLINTH + 0.025), "concrete_dark"))
        bays = self.bays()
        xs = [b[0] for b in bays] + [bays[-1][1]]
        last = len(xs) - 1
        for j, x in enumerate(xs):
            t = WALL if j in (0, last) else 0.3
            cx = x + t / 2 if j == 0 else (x - t / 2 if j == last else x)
            faces = {"+y": "slot_paint", "+x": "interior", "-x": "interior"}
            if j == 0:
                faces["-x"] = self.side_mat
            if j == last:
                faces["+x"] = self.side_mat
            self.shell.append(mbox(f"pier{j}", (t, SHOP_DEPTH, zt), (cx, yf - SHOP_DEPTH / 2, zt / 2), "slot_paint", faces))
        for i, (x0, x1) in enumerate(bays):
            self.shop(i, x0, x1)

    def shop(self, i, x0, x1):
        yf = self.D / 2
        state = self.shops[i]
        inner0 = x0 + (WALL if i == 0 else 0.15)
        inner1 = x1 - (WALL if i == len(self.shops) - 1 else 0.15)
        w = inner1 - inner0
        cx = (inner0 + inner1) / 2
        z_open = GROUND_H - SLAB - 0.75        # signboard band sits above the opening
        # lintel band (wall above the opening, behind the signboard)
        self.shell.append(mbox(f"lintel{i}", (w, WALL, GROUND_H - SLAB - z_open), (cx, yf - WALL / 2, (z_open + GROUND_H - SLAB) / 2),
                               "slot_paint", {"-y": "interior", "-z": "slot_paint"}))
        # rolling shutter: drum box, guides, corrugated curtain
        self.detail.append(mbox(f"drum{i}", (w, 0.3, 0.32), (cx, yf - 0.2, z_open - 0.16), "shutter"))
        for gx in (inner0 + 0.03, inner1 - 0.03):
            self.fine.append(mbox(f"guide{i}{gx}", (0.06, 0.08, z_open - PLINTH), (gx, yf - 0.2, (z_open + PLINTH) / 2), "shutter"))
        bottom = {"closed": PLINTH + 0.05, "half": PLINTH + 1.35, "open": z_open - 0.32}[state]
        if bottom < z_open - 0.33:
            self.detail.append(self.curtain(f"curtain{i}", inner0 + 0.03, inner1 - 0.03, bottom, z_open - 0.32, yf - 0.2))
            self.fine.append(mbox(f"bar{i}", (w - 0.06, 0.05, 0.06), (cx, yf - 0.18, bottom + 0.03), "shutter"))
            if state == "closed":
                self.fine.append(mbox(f"lock{i}", (0.08, 0.04, 0.1), (cx, yf - 0.15, bottom + 0.12), "steel_bare"))
        if state != "closed":
            self.goods(i, inner0, inner1)
        # signboard over the opening
        board = mbox(f"sign{i}", (w + 0.1, 0.08, 0.7), (cx, yf + 0.1, z_open + 0.38), "sign_back", {"+y": "slot_sign"})
        self.sign_widths.append(round(w + 0.1, 3))
        planar_uv(board, "slot_sign", (inner0 - 0.05, 0, z_open + 0.03), (1, 0, 0), (0, 0, 1), w + 0.1, 0.7)
        # u runs left to right as seen from the road (viewer faces -Y, so left is +X)
        layer = board.data.uv_layers["UVMap"]
        idx = [k for k, m in enumerate(board.data.materials) if m.name == "slot_sign"]
        for poly in board.data.polygons:
            if poly.material_index in idx:
                for li in poly.loop_indices:
                    u, v = layer.data[li].uv
                    layer.data[li].uv = (1 - u, v)
        self.signs.append(board)

    def curtain(self, name, x0, x1, z0, z1, y):
        """Corrugated shutter curtain: an open surface with horizontal ribs every 9 cm."""
        verts, faces = [], []
        n = max(2, int((z1 - z0) / 0.045))
        for k in range(n + 1):
            z = z0 + (z1 - z0) * k / n
            off = 0.012 if k % 2 else 0.0
            verts += [(x0, y + off, z), (x1, y + off, z)]
        for k in range(n):
            a = 2 * k
            faces.append((a, a + 1, a + 3, a + 2))
        o = mesh_object(name, verts, faces, "shutter", smooth_angle=None)
        if o.data.polygons[0].normal.y < 0:
            o.data.flip_normals()
        box_uv(o, 1.0)
        return o

    def goods(self, i, x0, x1):
        """Shelves with stock along the back of an open shop."""
        yb = self.D / 2 - SHOP_DEPTH
        rng = self.rng
        for s, z in enumerate((PLINTH + 0.6, PLINTH + 1.2, PLINTH + 1.8)):
            self.fine.append(mbox(f"shelf{i}{s}", (x1 - x0 - 0.2, 0.4, 0.04), ((x0 + x1) / 2, yb + 0.2, z), "wood_weathered"))
            x = x0 + 0.15
            while x < x1 - 0.35:
                w = rng.uniform(0.15, 0.35)
                h = rng.uniform(0.18, 0.42)
                mat = ["plastic_red", "plastic_white", "sign_yellow", "tarp", "clay"][int(rng.integers(5))]
                self.fine.append(mbox(f"good{i}{s}{x:.2f}", (w, 0.3, h), (x + w / 2, yb + 0.2, z + 0.02 + h / 2), mat))
                x += w + rng.uniform(0.02, 0.1)
        self.fine.append(mbox(f"counter{i}", (min(1.6, x1 - x0 - 0.4), 0.55, 0.9), ((x0 + x1) / 2, self.D / 2 - 1.0, PLINTH + 0.45),
                              "wood_weathered", {"+y": "slot_paint"}))

    # ------------------------------------------------------------------ upper floors

    def upper(self, k, layout):
        W, D = self.W, self.D
        yf = D / 2
        z0 = self.z_top(k - 1)
        z1 = z0 + FLOOR_H - SLAB
        unfinished = self.open_top and k == len(self.uppers)
        # floor slab with a projecting band on the front
        self.shell.append(mbox(f"slab{k}", (W + 0.1, D + 0.05, SLAB), (0, 0.025, z0 - SLAB / 2), "concrete",
                               {"+y": "slot_paint", "+x": self.side_mat, "-x": self.side_mat}))
        self.detail.append(mbox(f"band{k}", (W + 0.2, 0.14, 0.16), (0, yf + 0.07, z0 - SLAB / 2), "slot_paint"))
        if unfinished:
            self.frame_only(k, z0, z1)
            return
        self.shell.append(mbox(f"core{k}", (W, D - WALL, z1 - z0), (0, -WALL / 2, (z0 + z1) / 2), self.side_mat,
                               {"+y": "interior", "-y": "plaster"}))
        n = len(layout)
        bw = W / n
        sill, head = z0 + 0.9, z0 + 2.2
        pieces = []
        for i, kind in enumerate(layout):
            x0, x1 = -W / 2 + i * bw, -W / 2 + (i + 1) * bw
            cx = (x0 + x1) / 2
            ww = {"window": min(1.5, bw - 0.9), "balcony": min(1.2, bw - 0.9), "wall": 0.0}[kind]
            zb = sill if kind == "window" else z0
            if ww <= 0:
                pieces.append((x0, x1, z0, z1))
                continue
            pieces += [(x0, cx - ww / 2, z0, z1), (cx + ww / 2, x1, z0, z1), (cx - ww / 2, cx + ww / 2, head, z1)]
            if zb > z0:
                pieces.append((cx - ww / 2, cx + ww / 2, z0, zb))
            self.opening(f"{k}{i}", cx, ww, zb, head, kind)
        for j, (a, b, za, zb) in enumerate(pieces):
            if b - a < 1e-3 or zb - za < 1e-3:
                continue
            self.shell.append(mbox(f"wall{k}_{j}", (b - a, WALL, zb - za), ((a + b) / 2, yf - WALL / 2, (za + zb) / 2),
                                   "slot_paint", {"-y": "interior", "+x": "slot_paint", "-x": "slot_paint"}))
        # side and back walls are the core's faces; a corner pilaster on each front corner
        for s in (-1, 1):
            self.detail.append(mbox(f"pil{k}{s}", (0.3, 0.06, z1 - z0), (s * (W / 2 - 0.15), yf + 0.03, (z0 + z1) / 2), "slot_paint"))
        if k == len(self.uppers) and not self.open_top:
            self.ac_unit(k, z0)

    def opening(self, tag, cx, ww, zb, zt, kind):
        yf = self.D / 2
        glass_y = yf - 0.12
        self.detail.append(mbox(f"glass{tag}", (ww, 0.04, zt - zb), (cx, glass_y, (zb + zt) / 2),
                                "glass_dark" if kind == "window" else "wood_weathered"))
        # frame
        f = 0.06
        for (sx, sz, x, z) in ((ww, f, cx, zt - f / 2), (ww, f, cx, zb + f / 2), (f, zt - zb, cx - ww / 2 + f / 2, (zb + zt) / 2),
                               (f, zt - zb, cx + ww / 2 - f / 2, (zb + zt) / 2), (f, zt - zb, cx, (zb + zt) / 2)):
            self.fine.append(mbox(f"frame{tag}{x:.2f}{z:.2f}", (sx, 0.08, sz), (x, glass_y + 0.04, z), "plastic_white"))
        # sunshade
        self.detail.append(mbox(f"chhajja{tag}", (ww + 0.5, 0.55, 0.08), (cx, yf + 0.27, zt + 0.12), "slot_paint",
                                {"-z": "plaster"}))
        if kind == "window":
            bars = [mbox(f"grill{tag}{j}", (0.025, 0.025, zt - zb), (cx - ww / 2 + ww * (j + 1) / 6, yf + 0.03, (zb + zt) / 2), "grill")
                    for j in range(5)]
            bars += [mbox(f"grillh{tag}{j}", (ww, 0.025, 0.025), (cx, yf + 0.03, zb + (zt - zb) * j / 2), "grill") for j in (0.6, 1.4)]
            self.fine += bars
        else:
            self.balcony(tag, cx, ww + 1.4, zb)

    def balcony(self, tag, cx, bw, z0):
        yf = self.D / 2
        depth = 1.0
        self.detail.append(mbox(f"bslab{tag}", (bw, depth, 0.12), (cx, yf + depth / 2, z0 - 0.06), "concrete",
                                {"+y": "slot_paint", "+x": "slot_paint", "-x": "slot_paint"}))
        self.detail.append(mbox(f"bwall{tag}", (bw, 0.1, 0.55), (cx, yf + depth - 0.05, z0 + 0.275), "slot_paint"))
        for s in (-1, 1):
            self.detail.append(mbox(f"bside{tag}{s}", (0.1, depth - 0.1, 0.55), (cx + s * (bw / 2 - 0.05), yf + depth / 2, z0 + 0.275), "slot_paint"))
        rail = [mbox(f"brail{tag}", (bw, 0.05, 0.05), (cx, yf + depth - 0.05, z0 + 1.0), "grill")]
        for j in range(9):
            x = cx - bw / 2 + 0.1 + (bw - 0.2) * j / 8
            rail.append(mbox(f"bbal{tag}{j}", (0.025, 0.025, 0.45), (x, yf + depth - 0.05, z0 + 0.775), "grill"))
        self.fine += rail

    def ac_unit(self, k, z0):
        yf = self.D / 2
        x = self.W / 2 - 0.9
        self.fine.append(mbox(f"ac{k}", (0.8, 0.3, 0.55), (x, yf + 0.2, z0 + 0.6), "plastic_white", {"+y": "plastic_grey"}))

    def frame_only(self, k, z0, z1):
        """Unfinished top floor: RCC columns with rebar sticking out and a part brick wall."""
        W, D = self.W, self.D
        xs = (-W / 2 + 0.15, 0.0, W / 2 - 0.15)
        ys = (D / 2 - 0.15, -D / 2 + 0.15)
        for x in xs:
            for y in ys:
                self.shell.append(mbox(f"col{k}{x}{y}", (0.3, 0.3, z1 - z0), (x, y, (z0 + z1) / 2), "concrete"))
                self.rebars(x, y, z1)
        self.shell.append(mbox(f"brickL{k}", (WALL, D - 0.3, (z1 - z0) * 0.6), (-W / 2 + WALL / 2, 0, z0 + (z1 - z0) * 0.3), "brick"))
        self.shell.append(mbox(f"brickB{k}", (W - 0.3, WALL, (z1 - z0) * 0.35), (0, -D / 2 + WALL / 2, z0 + (z1 - z0) * 0.175), "brick"))

    # ------------------------------------------------------------------ roof

    def rebars(self, x, y, z):
        for dx in (-0.08, 0.08):
            for dy in (-0.08, 0.08):
                self.fine.append(mbox(f"reb{x:.2f}{y:.2f}{dx}{dy}", (0.02, 0.02, 0.75), (x + dx, y + dy, z + 0.375), "tin_rust"))

    def roof_top(self):
        W, D = self.W, self.D
        n = len(self.uppers)
        z = self.z_top(n - 1) + FLOOR_H - SLAB if n else GROUND_H - SLAB
        if self.open_top:
            return
        self.shell.append(mbox("roof", (W + 0.1, D + 0.05, SLAB), (0, 0.025, z + SLAB / 2), "concrete",
                               {"+y": "slot_paint", "+x": self.side_mat, "-x": self.side_mat}))
        zr = z + SLAB
        ph = 0.9
        if self.roof == "parapet":
            self.shell.append(mbox("parF", (W, 0.15, ph), (0, D / 2 - 0.075, zr + ph / 2), "slot_paint", {"-y": "plaster"}))
            self.shell.append(mbox("parB", (W, 0.15, ph), (0, -D / 2 + 0.075, zr + ph / 2), "plaster"))
            for s in (-1, 1):
                self.shell.append(mbox(f"parS{s}", (0.15, D - 0.3, ph), (s * (W / 2 - 0.075), 0, zr + ph / 2), self.side_mat,
                                       {"-x" if s > 0 else "+x": "plaster"}))
            self.detail.append(mbox("coping", (W + 0.1, 0.25, 0.06), (0, D / 2 - 0.075, zr + ph + 0.03), "slot_paint"))
        tz = zr
        tx, ty = -W / 2 + 1.3, -D / 2 + 1.5
        if self.mumty:
            mw, md, mh = 2.4, 3.0, 2.5
            mx, my = W / 2 - mw / 2 - 0.2, -D / 2 + md / 2 + 0.2
            self.shell.append(mbox("mumty", (mw, md, mh), (mx, my, zr + mh / 2), "plaster", {"+y": "slot_paint"}))
            self.shell.append(mbox("mroof", (mw + 0.3, md + 0.3, 0.12), (mx, my, zr + mh + 0.06), "concrete"))
            self.detail.append(mbox("mdoor", (0.9, 0.05, 2.0), (mx - 0.4, my + md / 2 + 0.02, zr + 1.0), "shutter"))
            tx, ty, tz = mx, my, zr + mh + 0.12
        if self.tank:
            self.water_tank(tx, ty, tz, stand=not self.mumty)
        if self.rebar:
            for x in (-W / 2 + 0.15, W / 2 - 0.15):
                for y in (D / 2 - 0.15, -D / 2 + 0.15):
                    self.rebars(x, y, zr + (ph if self.roof == "parapet" else 0))

    def water_tank(self, x, y, z, stand=True):
        """Black 1000 litre plastic tank, optionally on a steel stand."""
        if stand:
            legs = []
            for dx in (-0.55, 0.55):
                for dy in (-0.55, 0.55):
                    legs.append(mbox(f"leg{dx}{dy}", (0.05, 0.05, 1.0), (x + dx, y + dy, z + 0.5), "steel_dark"))
            legs.append(mbox("tankbed", (1.3, 1.3, 0.06), (x, y, z + 1.03), "steel_dark"))
            self.detail += legs
            z += 1.06
        body = cylinder("tank", 0.6, 1.15, center=(x, y, z + 0.575), segments=14, mat="tank_black", radius2=0.56,
                        smooth_angle=50)
        lid = cylinder("tanklid", 0.24, 0.1, center=(x, y, z + 1.2), segments=10, mat="tank_black")
        ribs = [cylinder(f"rib{k}", 0.615, 0.05, center=(x, y, z + h), segments=14, mat="tank_black", caps=False)
                for k, h in enumerate((0.3, 0.7))]
        self.shell.append(body)
        self.detail.append(lid)
        self.fine += ribs
        self.fine.append(cylinder("pipe", 0.03, 1.8, center=(x + 0.65, y, z + 0.1), segments=5, mat="plastic_white"))

    # ------------------------------------------------------------------ assemble

    def build(self):
        set_paint(self.paint)
        self.ground()
        for k, layout in enumerate(self.uppers, start=1):
            self.upper(k, layout)
        self.roof_top()
        p = self.p
        p.solid(join(self.shell, "shell"), lod1="keep")
        p.solid(join(self.detail, "detail"), lod1="drop")
        p.solid(join(self.fine, "fine"), lod1="drop")
        p.solid(join(self.signs, "signs"), lod1="keep")
        p.extras["sign"] = {"material": "slot_sign", "width": max(self.sign_widths), "height": 0.7,
                            "count": len(self.sign_widths), "widths": self.sign_widths}
        p.preview_paint = self.paint
        p.lod1_ratio = 0.3
        p.ao_distance = 1.2
        p.preview_angles = ("front3q", "rear3q", "front")
        p.preview_zoom = 0.85
