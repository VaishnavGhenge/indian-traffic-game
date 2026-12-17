"""Car body shell: a loft along Y through cross-sections generated from side-view
and plan-view curves. Works for hatchbacks, sedans and SUVs.

Curves (functions of y, metres; build them with shapes.Curve):
  zb  sill / bumper bottom          wl  half width at the sill
  zw  waist (widest line) height    wm  max half width
  zs  belt line (window base; on the hood: fender top)
  zr  roof height (on the hood: hood top; windscreen and rear glass between)
  wbl belt half width               wr  roof (or hood top) half width
  crown  extra height at the centre line
  rail   height of the band between the side glass and the roof (0 off the cabin)

Each half section has these rows, bottom centre to roof centre:
  keel floor sill lower waist shoulder belt seal glass_lo glass_hi rail roof_edge roof_mid roof_c
Face bands are numbered by their lower row (0 keel-floor ... 12 roof_mid-roof_c).
"""

import math

import bpy
from mathutils import Vector

from .core import lerp, smoothstep, link, apply_modifiers, smooth
from .shapes import loft, Curve
from .materials import get_material

ROWS = ["keel", "floor", "sill", "lower", "waist", "shoulder", "belt", "seal",
        "glass_lo", "glass_hi", "rail", "roof_edge", "roof_mid", "roof_c"]
NROW = len(ROWS)

B_UNDER, B_SILL, B_LOWER, B_SIDE, B_WAIST, B_SHOULDER, B_SEAL, B_GLASS_LO, B_GLASS_HI, B_FRAME, \
    B_ROOF_EDGE, B_ROOF, B_ROOF_C = range(13)


def _pip(y, z, poly):
    inside = False
    n = len(poly)
    for i in range(n):
        y1, z1 = poly[i]
        y2, z2 = poly[(i + 1) % n]
        if (z1 > z) != (z2 > z):
            if y < (y2 - y1) * (z - z1) / (z2 - z1 + 1e-12) + y1:
                inside = not inside
    return inside


class CarShell:
    def __init__(self, curves, stations, tuck=0.07, glass_bulge=0.01):
        self.c = {k: (v if callable(v) else Curve(v)) for k, v in curves.items()}
        self.stations = sorted(stations, reverse=True)  # front to rear
        self.tuck = tuck
        self.glass_bulge = glass_bulge

    def half_section(self, y):
        c = {k: f(y) for k, f in self.c.items()}
        zb, zw, zs, zr = c["zb"], c["zw"], c["zs"], c["zr"]
        wl, wm, wbl, wr = c["wl"], c["wm"], c["wbl"], c["wr"]
        crown = c.get("crown", 0.02)
        rail = c.get("rail", 0.0)
        zk = c.get("zk", zb)
        wsh = c.get("wsh", wm - 0.02)
        sh_drop = min(0.05, max(0.005, (zs - zw) * 0.4))
        pts = [
            (0.0, zk),
            (max(0.05, wl - self.tuck), zb),
            (wl, zb + min(0.06, (zw - zb) * 0.3)),
            (lerp(wl, wm, 0.82), lerp(zb, zw, 0.5)),
            (wm, zw),
            (wsh, zs - sh_drop),
            (wbl, zs),
        ]
        # greenhouse: cabin layout blended with an even spread (hood, tail)
        edge = (wr - max(0.012, rail * 0.45), zr)
        belt = Vector((wbl, zs))
        cabin = [
            (wbl - 0.01, zs + 0.014),
            None,
            (wr + rail * 0.18, zr - rail),
            (wr, zr - rail * 0.3),
        ]
        hi = Vector(cabin[2])
        lo = Vector(cabin[0])
        mid = lo.lerp(hi, 0.5)
        dirv = (hi - lo)
        nrm = Vector((dirv.y, -dirv.x)).normalized() if dirv.length > 1e-6 else Vector((1, 0))
        cabin[1] = tuple(mid + nrm * self.glass_bulge)
        g = zr - zs
        b = smoothstep(0.06, 0.22, g) if rail > 0.004 else 0.0
        e = Vector(edge)
        even = [tuple(belt.lerp(e, t)) for t in (0.2, 0.4, 0.6, 0.8)]
        for k in range(4):
            pts.append(tuple(Vector(even[k]).lerp(Vector(cabin[k]), b)))
        pts.append(edge)
        pts.append((wr * 0.55, zr + crown * 0.72))
        pts.append((0.0, zr + crown))
        return pts

    def ring(self, y):
        half = self.half_section(y)
        right = [(x, y, z) for x, z in half]
        left = [(-x, y, z) for x, z in reversed(half[1:-1])]
        return right + left

    def band(self, j):
        n = NROW - 1  # 13
        a = j if j <= n else 2 * n - j
        b = (j + 1) if (j + 1) <= n else 2 * n - (j + 1)
        return min(a, b)

    def build(self, name, mat_fn, smooth_angle=32.0):
        rings = [self.ring(y) for y in self.stations]
        ys = self.stations

        def fm(i, j, c, nrm):
            return mat_fn(self.band(j), c, nrm, ys[i], ys[i + 1])
        return loft(name, rings, fm, cap_start=True, cap_end=True, smooth_angle=smooth_angle,
                    cap_mats=(self.cap_front, self.cap_rear))

    cap_front = "slot_paint"
    cap_rear = "slot_paint"

    def inner_tub(self, name, y_front, y_rear, inset=0.04, floor=None, mat="interior", every=1):
        """Inward-facing cabin lining that follows the shell, so glass shows an interior
        instead of the back-face-culled far side of the body."""
        ys = [y_front] + [y for y in self.stations if y_rear < y < y_front][::every] + [y_rear]
        rings = []
        for y in ys:
            half = self.half_section(y)
            zmid = (half[0][1] + half[-1][1]) / 2
            pts = []
            for x, z in half:
                x2 = max(0.0, x - inset)
                z2 = z - inset if z > zmid else z + inset
                if floor is not None:
                    z2 = max(z2, floor)
                pts.append((x2, z2))
            right = [(x, y, z) for x, z in pts]
            left = [(-x, y, z) for x, z in reversed(pts[1:-1])]
            rings.append(right + left)
        obj = loft(name, rings, mat, cap_start=True, cap_end=True, smooth_angle=40,
                   cap_mats=(mat, mat))
        obj.data.flip_normals()
        return obj


def greenhouse_materials(cowl, roof_front, roof_rear, tail_glass, windows, pillar="trim_gloss",
                         frame="trim_gloss", seal="trim_black", under="trim_black",
                         cabin_rear=None, paint="slot_paint"):
    """Default face classifier for CarShell.build.
    cowl/roof_front: windscreen y range; roof_rear/tail_glass: rear window y range.
    windows: side window polygons in side view (y, z)."""
    cabin_rear = tail_glass if cabin_rear is None else cabin_rear

    def fn(band, c, nrm, y0, y1):
        y, z = c.y, c.z
        in_cabin = cabin_rear - 1e-4 <= y <= cowl + 1e-4
        if band <= B_SILL:
            return under if band == B_UNDER or nrm.z < -0.5 else paint
        if band <= B_SHOULDER:
            return paint
        if band == B_SEAL:
            return seal if in_cabin else paint
        if band in (B_GLASS_LO, B_GLASS_HI):
            if not in_cabin:
                return paint
            return "glass" if any(_pip(y, z, w) for w in windows) else pillar
        if band == B_FRAME:
            return frame if in_cabin else paint
        windscreen = roof_front <= y <= cowl
        rear = tail_glass <= y <= roof_rear
        if band == B_ROOF_EDGE:
            return "trim_black" if (windscreen or rear) else paint
        return "glass" if (windscreen or rear) else paint
    return fn


def wheel_arches(shell, arches, depth=0.32, segments=40, mat="trim_black"):
    """Boolean-cut wheel wells. arches: list of (y, z, radius). The well walls get
    `mat`; each well reaches `depth` inside the widest point of the shell."""
    from .shapes import cylinder
    half = shell_half_width(shell)
    cutters = []
    for (y, z, r) in arches:
        for s in (1, -1):
            cyl = cylinder("arch_cut", r, 1.0, (0, y, z), axis="X", segments=segments, mat=mat,
                           smooth_angle=None)
            for v in cyl.data.vertices:
                v.co.x = s * 2.0 if v.co.x > 0 else s * (half - depth)
            cutters.append(cyl)
    for cyl in cutters:
        mod = shell.modifiers.new("arch", "BOOLEAN")
        mod.operation = "DIFFERENCE"
        mod.solver = "EXACT"
        mod.object = cyl
        mod.material_mode = "TRANSFER"
        apply_modifiers(shell)
    for cyl in cutters:
        bpy.data.objects.remove(cyl, do_unlink=True)
    return shell


def shell_half_width(shell):
    return max(abs(v.co.x) for v in shell.data.vertices)
