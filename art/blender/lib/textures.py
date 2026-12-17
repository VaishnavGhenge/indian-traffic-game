"""Procedural textures generated with numpy, so no third-party image licence applies.
Images are packed into the .blend and embedded by the glTF exporter
(build.mjs converts them to WebP)."""

import math

import bpy
import numpy as np

_GEN = {}


def texture(name, size):
    def deco(fn):
        _GEN[name] = (fn, size)
        return fn
    return deco


def get_texture(name):
    img = bpy.data.images.get(name)
    if img is not None:
        return img
    fn, (w, h) = _GEN[name]
    rgb = np.clip(fn(w, h), 0.0, 1.0).astype(np.float32)  # (h, w, 3) sRGB, row 0 = bottom
    img = bpy.data.images.new(name, w, h, alpha=False)
    px = np.ones((h, w, 4), dtype=np.float32)
    px[..., :3] = rgb
    img.pixels.foreach_set(px.ravel())
    img.pack()
    img.filepath_raw = f"//{name}.png"
    img.file_format = "PNG"
    return img


def _noise(w, h, scale, seed):
    """Smooth value noise in [0, 1] (bilinear upsampled random grid)."""
    rng = np.random.default_rng(seed)
    gw, gh = max(2, int(w / scale) + 2), max(2, int(h / scale) + 2)
    g = rng.random((gh, gw))
    ys = np.linspace(0, gh - 1.001, h)
    xs = np.linspace(0, gw - 1.001, w)
    y0, x0 = ys.astype(int), xs.astype(int)
    fy, fx = (ys - y0)[:, None], (xs - x0)[None, :]
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a = g[y0][:, x0]
    b = g[y0][:, x0 + 1]
    c = g[y0 + 1][:, x0]
    d = g[y0 + 1][:, x0 + 1]
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy


@texture("wood_planks", (512, 512))
def wood_planks(w, h):
    """Horizontal varnished planks, 4 per texture height (texture = 1 m with box_uv size 1)."""
    y = np.arange(h)[:, None] / h
    x = np.arange(w)[None, :] / w
    planks = 5
    idx = np.floor(y * planks)
    local = y * planks - idx
    rng = np.random.default_rng(7)
    tone = rng.uniform(0.82, 1.12, planks)[idx.astype(int) % planks]
    grain = 0.5 + 0.5 * np.sin((x * 38 + _noise(w, h, 40, 1) * 6 + idx * 3.1) * math.pi * 2)
    grain = grain ** 3
    fine = _noise(w, h, 4, 2)
    base = np.array([0.80, 0.54, 0.30])
    dark = np.array([0.56, 0.33, 0.15])
    col = base[None, None, :] * (1 - 0.35 * grain[..., None]) + dark[None, None, :] * 0.35 * grain[..., None]
    col = col * tone[..., None] * (0.92 + 0.12 * fine[..., None])
    gap = np.broadcast_to((local < 0.035) | (local > 0.975), (h, w))
    col[gap] = col[gap] * 0.35
    return col


def _poly_mask(xx, yy, pts):
    """Even-odd point-in-polygon on pixel grids."""
    inside = np.zeros(xx.shape, dtype=bool)
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        cond = ((y1 > yy) != (y2 > yy))
        xint = (x2 - x1) * (yy - y1) / ((y2 - y1) + 1e-12) + x1
        inside ^= cond & (xx < xint)
    return inside


@texture("truck_decor", (1024, 512))
def truck_decor(w, h):
    """Hand-painted Indian truck art without lettering. Layout in UV space:
    u 0.0-0.5  tailgate panel (square),
    u 0.5-1.0  side band strips (v 0.0-0.5 diamonds band, v 0.5-1.0 flower band)."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u, v = xx / w, yy / h
    col = np.zeros((h, w, 3), np.float32)
    C = {k: np.array(c, np.float32) for k, c in {
        "yellow": (0.98, 0.78, 0.08), "red": (0.85, 0.08, 0.06), "green": (0.05, 0.55, 0.25),
        "blue": (0.08, 0.28, 0.78), "white": (0.95, 0.93, 0.88), "orange": (0.98, 0.45, 0.05),
        "pink": (0.95, 0.35, 0.55), "black": (0.05, 0.05, 0.06), "teal": (0.0, 0.6, 0.65)}.items()}

    # tailgate: square region u in [0, .5], v in [0, 1]
    tu, tv = u / 0.5, v
    tg = u < 0.5
    col[tg] = C["yellow"]
    # nested coloured borders
    for k, (c, t) in enumerate([("red", 0.035), ("green", 0.06), ("blue", 0.075), ("white", 0.09)]):
        m = tg & ((tu < t) | (tu > 1 - t) | (tv < t) | (tv > 1 - t)) & ~((tu < t - 0.025) | (tu > 1 - t + 0.025) | (tv < t - 0.025) | (tv > 1 - t + 0.025))
        col[m] = C[c]
    # zigzag band across the top and bottom
    for vc, c1, c2 in ((0.82, "red", "green"), (0.2, "blue", "orange")):
        band = tg & (np.abs(tv - vc) < 0.05)
        tri = (np.abs(((tu * 14) % 1.0) - 0.5) * 0.2 + vc - 0.05) > tv
        col[band & tri] = C[c1]
        col[band & ~tri] = C[c2]
    # central flower medallion
    cx, cy = 0.5, 0.51
    du, dv = tu - cx, tv - cy
    r = np.sqrt(du * du + dv * dv)
    ang = np.arctan2(dv, du)
    petal = 0.17 + 0.05 * np.cos(ang * 8)
    col[tg & (r < petal + 0.02)] = C["red"]
    col[tg & (r < petal)] = C["pink"]
    col[tg & (r < 0.11 + 0.025 * np.cos(ang * 8 + math.pi / 8))] = C["white"]
    col[tg & (r < 0.07)] = C["orange"]
    col[tg & (r < 0.035)] = C["red"]
    # side motifs: diamonds and dots
    for sx in (0.2, 0.8):
        d = np.abs(tu - sx) + np.abs(tv - 0.51)
        col[tg & (d < 0.12)] = C["green"]
        col[tg & (d < 0.085)] = C["white"]
        col[tg & (d < 0.05)] = C["blue"]
        for sy in (0.33, 0.69):
            rr = np.sqrt((tu - sx) ** 2 + (tv - sy) ** 2)
            col[tg & (rr < 0.035)] = C["red"]
            col[tg & (rr < 0.018)] = C["white"]

    # side band strips: u in [0.5, 1]
    sb = u >= 0.5
    su = (u - 0.5) / 0.5
    lower = sb & (v < 0.5)
    lv = v / 0.5
    col[lower] = C["blue"]
    dm = np.abs(((su * 10) % 1.0) - 0.5) + np.abs(lv - 0.5) * 0.5
    col[lower & (dm < 0.32)] = C["yellow"]
    col[lower & (dm < 0.22)] = C["red"]
    col[lower & (dm < 0.1)] = C["white"]
    col[lower & ((lv < 0.08) | (lv > 0.92))] = C["white"]
    upper = sb & (v >= 0.5)
    uv_ = (v - 0.5) / 0.5
    col[upper] = C["red"]
    cxs = ((su * 8) % 1.0) - 0.5
    rr = np.sqrt(cxs ** 2 + (uv_ - 0.5) ** 2)
    a2 = np.arctan2(uv_ - 0.5, cxs)
    pet = 0.3 + 0.1 * np.cos(a2 * 6)
    col[upper & (rr < pet)] = C["yellow"]
    col[upper & (rr < 0.16)] = C["green"]
    col[upper & (rr < 0.07)] = C["white"]
    col[upper & ((uv_ < 0.08) | (uv_ > 0.92))] = C["green"]
    # slight paint variation
    col *= (0.94 + 0.08 * _noise(w, h, 6, 5))[..., None]
    return col
