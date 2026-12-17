"""Materials and procedural textures for roadside props (see lib/props.py for the contract).

Prop materials are created in bpy.data before any geometry asks for them, so the shared
lib.materials.get_material() finds them by name and vehicle materials stay untouched.
Prop scripts may also use the vehicle materials (slot_paint, slot_head, tarp,
reflector_amber, trim_black, ...).

Textures are drawn with numpy, so no third-party image licence applies. They are packed
into the .blend, embedded by the glTF exporter and converted to WebP by build-props.mjs."""

import math

import bpy
import numpy as np

# Tintable slots. The runtime multiplies its tint into baseColorFactor (foliage, bloom)
# or replaces the base colour / maps a label texture over UV 0..1 (sign).
PROP_SLOTS = {
    "slot_foliage": dict(color=(1.0, 1.0, 1.0), metallic=0.0, roughness=0.72, alpha_clip=True),
    "slot_bloom": dict(color=(1.0, 1.0, 1.0), metallic=0.0, roughness=0.6, alpha_clip=True),
    "slot_sign": dict(color=(0.86, 0.86, 0.84), metallic=0.0, roughness=0.45),
}

# Fixed prop materials keep these glTF PBR values (linear base colours).
PROP_FIXED = {
    "bark": dict(color=(1.0, 1.0, 1.0), metallic=0.0, roughness=0.92, texture="bark"),
    "bark_palm": dict(color=(1.0, 1.0, 1.0), metallic=0.0, roughness=0.88, texture="bark_palm"),
    "concrete": dict(color=(0.32, 0.31, 0.29), metallic=0.0, roughness=0.9),
    "concrete_dark": dict(color=(0.15, 0.145, 0.135), metallic=0.0, roughness=0.92),
    "plaster": dict(color=(0.56, 0.53, 0.46), metallic=0.0, roughness=0.9),
    "brick": dict(color=(0.28, 0.085, 0.05), metallic=0.0, roughness=0.9),
    "steel_galv": dict(color=(0.64, 0.65, 0.64), metallic=0.85, roughness=0.42),
    "steel_dark": dict(color=(0.07, 0.075, 0.08), metallic=0.35, roughness=0.6),
    "sign_white": dict(color=(0.88, 0.88, 0.86), metallic=0.0, roughness=0.35),
    "sign_yellow": dict(color=(0.93, 0.66, 0.03), metallic=0.0, roughness=0.35),
    "sign_red": dict(color=(0.70, 0.04, 0.035), metallic=0.0, roughness=0.35),
    "sign_black": dict(color=(0.018, 0.018, 0.02), metallic=0.0, roughness=0.5),
    "sign_back": dict(color=(0.52, 0.53, 0.54), metallic=0.6, roughness=0.5),
    "tin_roof": dict(color=(0.46, 0.44, 0.40), metallic=0.6, roughness=0.55),
    "tin_rust": dict(color=(0.20, 0.07, 0.03), metallic=0.2, roughness=0.82),
    "shutter": dict(color=(0.40, 0.42, 0.42), metallic=0.55, roughness=0.5),
    "glass_dark": dict(color=(0.03, 0.045, 0.055), metallic=0.0, roughness=0.08),
    "grill": dict(color=(0.045, 0.05, 0.055), metallic=0.4, roughness=0.5),
    "tank_black": dict(color=(0.025, 0.025, 0.028), metallic=0.0, roughness=0.55),
    "wood_weathered": dict(color=(0.16, 0.11, 0.07), metallic=0.0, roughness=0.85),
    "jute": dict(color=(0.42, 0.30, 0.15), metallic=0.0, roughness=0.95),
    "clay": dict(color=(0.38, 0.14, 0.06), metallic=0.0, roughness=0.9),
    "lamp_housing": dict(color=(0.30, 0.31, 0.32), metallic=0.5, roughness=0.45),
    "plastic_white": dict(color=(0.70, 0.70, 0.68), metallic=0.0, roughness=0.5),
    "plastic_red": dict(color=(0.62, 0.05, 0.04), metallic=0.0, roughness=0.45),
    "coconut": dict(color=(0.13, 0.20, 0.04), metallic=0.0, roughness=0.45),
    "frond_base": dict(color=(0.17, 0.12, 0.07), metallic=0.0, roughness=0.85),
}

ALL = {**PROP_SLOTS, **PROP_FIXED}
ALPHA_CLIP = 0.5

_overrides = {}


def define(name, **params):
    """Per-prop override of a material's defaults (e.g. a green slot_sign for the gantry,
    or the leaf atlas used by slot_foliage). Call before the material is first used."""
    assert name in ALL, name
    assert bpy.data.materials.get(name) is None, f"{name} already created"
    _overrides[name] = params


def install():
    """Create every prop material in bpy.data, so lib.get_material() returns them."""
    for name in ALL:
        if bpy.data.materials.get(name) is None:
            _create(name, {**ALL[name], **_overrides.get(name, {})})


def _create(name, p):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    c = p["color"]
    bsdf.inputs["Base Color"].default_value = (c[0], c[1], c[2], 1.0)
    bsdf.inputs["Metallic"].default_value = p["metallic"]
    bsdf.inputs["Roughness"].default_value = p["roughness"]
    mat.diffuse_color = (c[0], c[1], c[2], 1.0)
    mat.use_backface_culling = not p.get("alpha_clip", False)
    tex_name = p.get("texture")
    if tex_name:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = get_texture(tex_name)
        tex.interpolation = "Linear"
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "UVMap"
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        if c != (1.0, 1.0, 1.0):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            a = next(x for x in mix.inputs if x.name == "A" and x.type == "RGBA")
            b = next(x for x in mix.inputs if x.name == "B" and x.type == "RGBA")
            nt.links.new(tex.outputs["Color"], a)
            b.default_value = (c[0], c[1], c[2], 1.0)
            nt.links.new(next(x for x in mix.outputs if x.type == "RGBA"), bsdf.inputs["Base Color"])
        else:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if p.get("alpha_clip"):
            # Round(alpha) is the node pattern the glTF exporter writes as alphaMode MASK.
            rnd = nt.nodes.new("ShaderNodeMath")
            rnd.operation = "ROUND"
            nt.links.new(tex.outputs["Alpha"], rnd.inputs[0])
            nt.links.new(rnd.outputs[0], bsdf.inputs["Alpha"])
            mat.surface_render_method = "DITHERED"
    return mat


# ---------------------------------------------------------------- textures

_GEN = {}


def texture(name, size, alpha=False):
    def deco(fn):
        _GEN[name] = (fn, size, alpha)
        return fn
    return deco


def get_texture(name):
    img = bpy.data.images.get(name)
    if img is not None:
        return img
    fn, (w, h), alpha = _GEN[name]
    px = np.clip(fn(w, h), 0.0, 1.0).astype(np.float32)  # (h, w, 3|4) sRGB, row 0 = bottom
    img = bpy.data.images.new(name, w, h, alpha=alpha)
    out = np.ones((h, w, 4), dtype=np.float32)
    out[..., :px.shape[2]] = px
    img.pixels.foreach_set(out.ravel())
    img.pack()
    img.filepath_raw = f"//{name}.png"
    img.file_format = "PNG"
    if alpha:
        img.alpha_mode = "STRAIGHT"
    return img


def tile_noise(w, h, cx, cy, seed):
    """Smooth value noise in [0, 1] that tiles in both directions. cx, cy: grid cells."""
    rng = np.random.default_rng(seed)
    g = rng.random((cy, cx))
    ys = np.arange(h) / h * cy
    xs = np.arange(w) / w * cx
    y0, x0 = ys.astype(int), xs.astype(int)
    fy, fx = (ys - y0)[:, None], (xs - x0)[None, :]
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    y1, x1 = (y0 + 1) % cy, (x0 + 1) % cx
    a, b = g[y0][:, x0], g[y0][:, x1]
    c, d = g[y1][:, x0], g[y1][:, x1]
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy


def fbm(w, h, cx, cy, seed, octaves=4):
    out = np.zeros((h, w))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += amp * tile_noise(w, h, cx * 2 ** o, cy * 2 ** o, seed + o)
        tot += amp
        amp *= 0.5
    return out / tot


@texture("bark", (256, 512))
def bark(w, h):
    """Grey-brown bark with vertical plates and dark furrows (neem, gulmohar, banyan).
    1 texture = 0.6 m around x 1.2 m up."""
    n = fbm(w, h, 6, 3, 11)
    x = np.arange(w)[None, :] / w
    plates = np.abs(np.sin((x * 7 + n * 1.6) * math.pi))
    furrow = np.clip((0.45 - plates) / 0.45, 0, 1) ** 1.2
    breaks = np.clip((fbm(w, h, 14, 10, 13) - 0.6) * 5, 0, 1)
    furrow = np.maximum(furrow, breaks * 0.6)
    streak = fbm(w, h, 48, 6, 21, 3)
    base = np.array([0.34, 0.30, 0.25])
    light = np.array([0.52, 0.48, 0.42])
    dark = np.array([0.12, 0.10, 0.08])
    t = np.clip(0.3 + (streak - 0.5) * 1.6 + plates * 0.35, 0, 1)[..., None]
    col = base * (1 - t) + light * t
    col = col * (1 - furrow[..., None] * 0.85) + dark * furrow[..., None] * 0.85
    lich = np.clip((fbm(w, h, 4, 4, 31) - 0.62) * 6, 0, 1)[..., None] * 0.3
    col = col * (1 - lich) + np.array([0.56, 0.57, 0.50]) * lich
    return col


@texture("bark_palm", (256, 256))
def bark_palm(w, h):
    """Coconut trunk: grey with leaf-scar rings. 1 texture = 0.9 m around x 0.6 m up (6 rings)."""
    v = np.arange(h)[:, None] / h
    n = fbm(w, h, 8, 8, 41)
    ring_pos = (v * 6 + (n - 0.5) * 0.25) % 1.0
    ring = np.exp(-((ring_pos - 0.5) / 0.035) ** 2)
    band = 0.5 + 0.5 * np.cos(ring_pos * 2 * math.pi)
    fine = fbm(w, h, 48, 12, 51, 3)
    base = np.array([0.44, 0.41, 0.37])
    col = base * (0.82 + 0.25 * fine[..., None]) * (0.9 + 0.12 * band[..., None])
    col = col * (1 - 0.62 * ring[..., None])
    return col


# ---------------------------------------------------------------- leaf drawing

class Canvas:
    """RGBA drawing surface (row 0 = bottom). Leaves are composited front to back
    in drawing order (later on top)."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.rgb = np.zeros((h, w, 3), np.float32)
        self.a = np.zeros((h, w), np.float32)

    def _window(self, x0, y0, x1, y1):
        xa, xb = max(0, int(math.floor(x0))), min(self.w, int(math.ceil(x1)) + 1)
        ya, yb = max(0, int(math.floor(y0))), min(self.h, int(math.ceil(y1)) + 1)
        if xa >= xb or ya >= yb:
            return None
        yy, xx = np.mgrid[ya:yb, xa:xb].astype(np.float32)
        return xa, xb, ya, yb, xx + 0.5, yy + 0.5

    def _over(self, win, a, col):
        xa, xb, ya, yb = win[:4]
        r = self.rgb[ya:yb, xa:xb]
        al = self.a[ya:yb, xa:xb]
        r[...] = r * (1 - a[..., None]) + col * a[..., None]
        al[...] = al + a * (1 - al)

    def leaf(self, x, y, ang, L, W, col, peak=0.42, tip=1.0, curve=0.0, vein=0.85, side=0.12):
        """Simple leaf from its base (x, y) pointing at ang (radians), length L, width W px.
        peak: where the widest point sits (0..1); tip: >1 sharpens the tip; curve bends it."""
        ca, sa = math.cos(ang), math.sin(ang)
        r = max(L, W) + 2
        win = self._window(x - r, y - r, x + r, y + r)
        if win is None:
            return
        xx, yy = win[4], win[5]
        dx, dy = xx - x, yy - y
        u = (dx * ca + dy * sa) / L
        v = -dx * sa + dy * ca
        v = v - curve * L * u * u
        uc = np.clip(u, 0, 1)
        rise = np.clip(np.sin(np.minimum(uc / peak, 1.0) * math.pi / 2), 0, 1) ** 0.8
        fall = np.clip(np.cos(np.clip((uc - peak) / (1 - peak), 0, 1) * math.pi / 2), 0, 1) ** tip
        prof = np.where(uc < peak, rise, fall)
        hw = 0.5 * W * prof
        a = np.clip(hw - np.abs(v) + 0.5, 0, 1) * ((u >= 0) & (u <= 1))
        if not a.any():
            return
        c = np.array(col, np.float32)
        lit = 1.0 + side * np.sign(v)
        edge = 1.0 - 0.18 * np.clip(np.abs(v) / np.maximum(hw, 1e-3), 0, 1) ** 2
        mid = np.clip(1.2 - np.abs(v), 0, 1) * (1 - uc) * 0.6
        shade = (lit * edge)[..., None]
        out = c * shade
        out = out * (1 - mid[..., None]) + np.minimum(c * 1.45 + 0.04, 1) * vein * mid[..., None]
        self._over(win, a, out)

    def line(self, p0, p1, width, col, width1=None):
        """Tapered stalk from p0 (width) to p1 (width1)."""
        width1 = width if width1 is None else width1
        (x0, y0), (x1, y1) = p0, p1
        r = max(width, width1) + 2
        win = self._window(min(x0, x1) - r, min(y0, y1) - r, max(x0, x1) + r, max(y0, y1) + r)
        if win is None:
            return
        xx, yy = win[4], win[5]
        dx, dy = x1 - x0, y1 - y0
        ll = dx * dx + dy * dy + 1e-9
        t = np.clip(((xx - x0) * dx + (yy - y0) * dy) / ll, 0, 1)
        d = np.hypot(xx - (x0 + t * dx), yy - (y0 + t * dy))
        hw = 0.5 * (width + (width1 - width) * t)
        a = np.clip(hw - d + 0.5, 0, 1)
        if a.any():
            self._over(win, a, np.array(col, np.float32))

    def disc(self, x, y, rad, col):
        win = self._window(x - rad - 1, y - rad - 1, x + rad + 1, y + rad + 1)
        if win is None:
            return
        d = np.hypot(win[4] - x, win[5] - y)
        a = np.clip(rad - d + 0.5, 0, 1)
        if a.any():
            shade = (1.05 - 0.25 * (d / max(rad, 1e-3)))[..., None]
            self._over(win, a, np.array(col, np.float32) * shade)

    def result(self, bleed=True):
        """RGBA with the colour bled into transparent texels, so mipmaps and WebP
        compression do not pull black fringes into the leaf edges."""
        # self.rgb was composited over black, so it is premultiplied by self.a.
        a = self.a
        solid = a > 1e-3
        rgb = np.zeros_like(self.rgb)
        rgb[solid] = self.rgb[solid] / a[solid][..., None]
        if bleed:
            acc, wsum = self.rgb.copy(), a.copy()
            for k in (2, 4, 8, 16, 32):
                acc = _blur(acc, k)
                wsum = _blur(wsum, k)
            fill = acc / np.maximum(wsum, 1e-6)[..., None]
            rgb[~solid] = fill[~solid]
        out = np.zeros((self.h, self.w, 4), np.float32)
        out[..., :3] = np.clip(rgb, 0, 1)
        out[..., 3] = np.clip(a, 0, 1)
        return out


def _blur(x, k):
    """Box blur of radius k (wrapping), along both axes."""
    out = x
    for axis in (0, 1):
        c = np.cumsum(np.concatenate([np.take(out, range(-k - 1, 0), axis=axis), out,
                                      np.take(out, range(0, k), axis=axis)], axis=axis), axis=axis)
        n = out.shape[axis]
        hi = np.take(c, range(2 * k + 1, 2 * k + 1 + n), axis=axis)
        lo = np.take(c, range(0, n), axis=axis)
        out = (hi - lo) / (2 * k + 1)
    return out


def _jitter(rng, col, amount=0.12):
    c = np.array(col) * rng.uniform(1 - amount, 1 + amount)
    c = c + rng.uniform(-amount, amount, 3) * np.array(col) * 0.5
    return tuple(np.clip(c, 0, 1))


def _paste(atlas, cell, ox, oy):
    h, w = cell.shape[:2]
    atlas[oy:oy + h, ox:ox + w] = cell


# Leaf atlases are 2 x 2 cells (u, v in 0..0.5 / 0.5..1); cards pick a cell (see prop_shapes.cards).

def _neem_cell(n, seed):
    rng = np.random.default_rng(seed)
    cv = Canvas(n, n)
    stem = (0.33, 0.30, 0.16)
    greens = [(0.24, 0.38, 0.12), (0.28, 0.42, 0.14), (0.20, 0.33, 0.10), (0.32, 0.45, 0.17)]
    # twig enters from the bottom centre and forks
    base = (n * 0.5, n * 0.02)
    tips = []
    for k in range(7):
        ang = math.radians(90 + rng.uniform(-62, 62))
        L = n * rng.uniform(0.30, 0.44)
        p1 = (base[0] + math.cos(ang) * L * 0.45, base[1] + math.sin(ang) * L * 0.45 + n * 0.12)
        tips.append((p1, ang))
    cv.line(base, (n * 0.5, n * 0.14), n * 0.012, stem, n * 0.009)
    for (p1, ang) in tips:
        cv.line((n * 0.5, n * 0.14), p1, n * 0.008, stem, n * 0.005)
        for j in range(3):
            a2 = ang + rng.uniform(-0.7, 0.7)
            L = n * rng.uniform(0.24, 0.36)
            ca, sa = math.cos(a2), math.sin(a2)
            end = (p1[0] + ca * L, p1[1] + sa * L)
            cv.line(p1, end, n * 0.004, (0.38, 0.40, 0.17), n * 0.002)
            pairs = rng.integers(5, 8)
            col = greens[rng.integers(len(greens))]
            for i in range(pairs):
                t = 0.18 + 0.8 * i / pairs
                px, py = p1[0] + ca * L * t, p1[1] + sa * L * t
                ll = n * 0.075 * (0.75 + 0.35 * math.sin(math.pi * min(t, 0.95)))
                for s in (-1, 1):
                    la = a2 + s * math.radians(rng.uniform(48, 68))
                    cv.leaf(px, py, la, ll, ll * 0.26, _jitter(rng, col), peak=0.3, tip=1.4,
                            curve=s * 0.12, vein=0.8)
            cv.leaf(end[0], end[1], a2, n * 0.07, n * 0.018, _jitter(rng, col), peak=0.3, tip=1.4)
    return cv.result()


@texture("leaf_neem", (1024, 1024), alpha=True)
def leaf_neem(w, h):
    atlas = np.zeros((h, w, 4), np.float32)
    n = w // 2
    for k, (ox, oy) in enumerate(((0, 0), (n, 0), (0, n), (n, n))):
        _paste(atlas, _neem_cell(n, 100 + k), ox, oy)
    return atlas


def _broadleaf_cell(n, seed, greens, leaf_len, count, tip=1.6, aerial=False):
    """Banyan-like leathery leaves on short twigs."""
    rng = np.random.default_rng(seed)
    cv = Canvas(n, n)
    stem = (0.34, 0.30, 0.22)
    base = (n * 0.5, n * 0.03)
    hub = (n * 0.5, n * 0.2)
    cv.line(base, hub, n * 0.016, stem, n * 0.012)
    twigs = []
    for k in range(6):
        ang = math.radians(90 + rng.uniform(-70, 70))
        L = n * rng.uniform(0.22, 0.36)
        end = (hub[0] + math.cos(ang) * L, hub[1] + math.sin(ang) * L)
        cv.line(hub, end, n * 0.01, stem, n * 0.006)
        twigs.append((end, ang))
    for (end, ang) in twigs:
        for i in range(count):
            a2 = ang + rng.uniform(-1.6, 1.6)
            L = leaf_len * n * rng.uniform(0.8, 1.15)
            off = rng.uniform(0, n * 0.05)
            px, py = end[0] + math.cos(a2) * off, end[1] + math.sin(a2) * off
            col = _jitter(rng, greens[rng.integers(len(greens))], 0.14)
            cv.leaf(px, py, a2, L, L * rng.uniform(0.46, 0.56), col, peak=0.45, tip=tip,
                    curve=rng.uniform(-0.08, 0.08), vein=0.75, side=0.16)
    return cv.result()


@texture("leaf_banyan", (1024, 1024), alpha=True)
def leaf_banyan(w, h):
    greens = [(0.13, 0.27, 0.07), (0.17, 0.32, 0.09), (0.11, 0.23, 0.06), (0.22, 0.36, 0.12)]
    atlas = np.zeros((h, w, 4), np.float32)
    n = w // 2
    for k, (ox, oy) in enumerate(((0, 0), (n, 0), (0, n), (n, n))):
        _paste(atlas, _broadleaf_cell(n, 200 + k, greens, 0.13, 13), ox, oy)
    return atlas


def _bipinnate_cell(n, seed):
    """Gulmohar: feathery bipinnate leaves."""
    rng = np.random.default_rng(seed)
    cv = Canvas(n, n)
    greens = [(0.26, 0.47, 0.10), (0.31, 0.52, 0.13), (0.22, 0.41, 0.09)]
    base = (n * 0.5, n * 0.02)
    for k in range(5):
        ang = math.radians(90 + rng.uniform(-55, 55))
        L = n * rng.uniform(0.62, 0.85)
        ca, sa = math.cos(ang), math.sin(ang)
        end = (base[0] + ca * L, base[1] + sa * L)
        cv.line(base, end, n * 0.005, (0.36, 0.40, 0.18), n * 0.002)
        col = greens[rng.integers(len(greens))]
        pinnae = 9
        for i in range(pinnae):
            t = 0.12 + 0.86 * i / pinnae
            px, py = base[0] + ca * L * t, base[1] + sa * L * t
            pl = n * 0.15 * (0.6 + 0.5 * math.sin(math.pi * t))
            for s in (-1, 1):
                pa = ang + s * math.radians(rng.uniform(55, 75))
                cb, sb = math.cos(pa), math.sin(pa)
                cv.line((px, py), (px + cb * pl, py + sb * pl), 1.2, (0.34, 0.44, 0.16))
                for j in range(11):
                    q = 0.08 + 0.9 * j / 11
                    qx, qy = px + cb * pl * q, py + sb * pl * q
                    for s2 in (-1, 1):
                        cv.leaf(qx, qy, pa + s2 * 1.25, n * 0.016, n * 0.008, _jitter(rng, col, 0.1),
                                peak=0.5, tip=1.0, vein=0.0, side=0.08)
    return cv.result()


def _gulmohar_flower_cell(n, seed):
    rng = np.random.default_rng(seed)
    cv = Canvas(n, n)
    reds = [(0.80, 0.07, 0.03), (0.88, 0.14, 0.04), (0.72, 0.05, 0.03), (0.92, 0.22, 0.05)]
    base = (n * 0.5, n * 0.02)
    hubs = []
    for k in range(5):
        ang = math.radians(90 + rng.uniform(-60, 60))
        L = n * rng.uniform(0.3, 0.5)
        end = (base[0] + math.cos(ang) * L, base[1] + math.sin(ang) * L)
        cv.line(base, end, n * 0.008, (0.30, 0.28, 0.14), n * 0.004)
        hubs.append(end)
    # a few leaves behind the flowers
    for (hx, hy) in hubs:
        for i in range(4):
            a = rng.uniform(0, 2 * math.pi)
            cv.leaf(hx, hy, a, n * 0.12, n * 0.035, (0.25, 0.45, 0.10), peak=0.5, tip=1.0, vein=0.3)
    for (hx, hy) in hubs:
        for i in range(8):
            r = n * rng.uniform(0.0, 0.16)
            a = rng.uniform(0, 2 * math.pi)
            fx, fy = hx + math.cos(a) * r, hy + math.sin(a) * r
            pr = n * rng.uniform(0.032, 0.045)
            red = reds[rng.integers(len(reds))]
            rot = rng.uniform(0, 2 * math.pi)
            for p in range(5):
                pa = rot + p * 2 * math.pi / 5
                if p == 0:
                    cv.leaf(fx, fy, pa, pr * 1.15, pr * 0.9, (0.96, 0.90, 0.72), peak=0.65, tip=0.7, vein=0.0)
                    cv.leaf(fx, fy, pa, pr * 0.9, pr * 0.25, (0.85, 0.12, 0.05), peak=0.6, vein=0.0)
                else:
                    cv.leaf(fx, fy, pa, pr, pr * 0.95, _jitter(rng, red, 0.08), peak=0.65, tip=0.7,
                            vein=0.0, side=0.1)
            cv.disc(fx, fy, pr * 0.18, (0.55, 0.08, 0.03))
        for i in range(5):
            a = rng.uniform(0, 2 * math.pi)
            r = n * rng.uniform(0.04, 0.2)
            cv.disc(hx + math.cos(a) * r, hy + math.sin(a) * r, n * 0.009, (0.62, 0.18, 0.06))
    return cv.result()


@texture("leaf_gulmohar", (1024, 1024), alpha=True)
def leaf_gulmohar(w, h):
    """Cells: (0,0) (1,0) (0,1) foliage, (1,1) flowers (used by slot_bloom via bloom_gulmohar)."""
    atlas = np.zeros((h, w, 4), np.float32)
    n = w // 2
    _paste(atlas, _bipinnate_cell(n, 300), 0, 0)
    _paste(atlas, _bipinnate_cell(n, 301), n, 0)
    _paste(atlas, _bipinnate_cell(n, 302), 0, n)
    _paste(atlas, _bipinnate_cell(n, 303), n, n)
    return atlas


@texture("bloom_gulmohar", (512, 512), alpha=True)
def bloom_gulmohar(w, h):
    return _gulmohar_flower_cell(w, 310)


def _frond_half(w, h, seed, green=True):
    """Half a coconut frond: rachis along the left edge (u = 0), leaflets towards u = 1,
    frond base at v = 0 and tip at v = 1."""
    rng = np.random.default_rng(seed)
    cv = Canvas(w, h)
    if green:
        cols = [(0.30, 0.42, 0.10), (0.36, 0.48, 0.12), (0.26, 0.37, 0.09), (0.42, 0.50, 0.16)]
        rach = (0.55, 0.52, 0.26)
    else:
        cols = [(0.45, 0.34, 0.18), (0.52, 0.40, 0.22), (0.38, 0.28, 0.15)]
        rach = (0.48, 0.38, 0.24)
    cv.line((2, 0), (2, h), 5, rach, 2)
    count = 46
    for i in range(count):
        t = 0.04 + 0.95 * i / count
        y = t * h
        L = w * (0.35 + 0.62 * math.sin(math.pi * min(1.0, 0.15 + t * 0.95))) * rng.uniform(0.9, 1.05)
        ang = math.radians(rng.uniform(22, 34))
        col = _jitter(rng, cols[rng.integers(len(cols))], 0.1)
        cv.leaf(3, y, ang, L / math.cos(ang) * 0.98, h * 0.016, col, peak=0.35, tip=1.6,
                curve=-0.05, vein=0.9, side=0.15)
    return cv.result()


@texture("leaf_palm", (512, 1024), alpha=True)
def leaf_palm(w, h):
    """u 0..0.5 green frond half, u 0.5..1 dry frond half (see _frond_half)."""
    atlas = np.zeros((h, w, 4), np.float32)
    _paste(atlas, _frond_half(w // 2, h, 400, True), 0, 0)
    _paste(atlas, _frond_half(w // 2, h, 401, False), w // 2, 0)
    return atlas


def _oleander_cell(n, seed, flowers):
    rng = np.random.default_rng(seed)
    cv = Canvas(n, n)
    greens = [(0.13, 0.28, 0.09), (0.17, 0.33, 0.11), (0.11, 0.24, 0.08)]
    pinks = [(0.92, 0.42, 0.58), (0.95, 0.55, 0.68), (0.85, 0.32, 0.48)]
    for k in range(9):
        x0 = n * rng.uniform(0.25, 0.75)
        ang = math.radians(90 + rng.uniform(-40, 40))
        L = n * rng.uniform(0.55, 0.9)
        ca, sa = math.cos(ang), math.sin(ang)
        end = (x0 + ca * L, sa * L)
        cv.line((x0, 0), end, n * 0.009, (0.30, 0.32, 0.17), n * 0.004)
        for i in range(6):
            t = 0.3 + 0.7 * i / 6
            px, py = x0 + ca * L * t, sa * L * t
            for j in range(3):
                a2 = ang + rng.uniform(-1.3, 1.3)
                ll = n * rng.uniform(0.13, 0.2)
                cv.leaf(px, py, a2, ll, ll * 0.16, _jitter(rng, greens[rng.integers(3)], 0.12),
                        peak=0.4, tip=1.3, curve=rng.uniform(-0.1, 0.1), vein=0.9)
        if flowers:
            for f in range(rng.integers(2, 5)):
                fx = end[0] + rng.uniform(-n * 0.05, n * 0.05)
                fy = end[1] + rng.uniform(-n * 0.05, n * 0.03)
                pr = n * rng.uniform(0.022, 0.03)
                col = pinks[rng.integers(3)]
                rot = rng.uniform(0, 2 * math.pi)
                for p in range(5):
                    cv.leaf(fx, fy, rot + p * 1.2566, pr, pr * 0.85, _jitter(rng, col, 0.06),
                            peak=0.6, tip=0.8, curve=0.15, vein=0.0)
                cv.disc(fx, fy, pr * 0.2, (0.98, 0.85, 0.8))
    return cv.result()


@texture("leaf_shrub", (1024, 512), alpha=True)
def leaf_shrub(w, h):
    """Oleander: cell u 0..0.5 leaves, u 0.5..1 leaves with pink flowers."""
    atlas = np.zeros((h, w, 4), np.float32)
    n = h
    _paste(atlas, _oleander_cell(n, 500, False), 0, 0)
    _paste(atlas, _oleander_cell(n, 501, True), n, 0)
    return atlas
