"""Wheel and tyre generator. Every wheel is built around the X axis with its
centre at the origin; the outer face points to +X for right-hand wheels and is
mirrored (mesh data, not node transform) for left-hand wheels, so wheel nodes
keep an identity rotation and spin about local X."""

import math

from mathutils import Vector

from .core import mesh_object, smooth

__all__ = ["make_wheel", "tyre_radius", "MeshBuf"]


def tyre_radius(width_mm, aspect, rim_in):
    """Radius in metres from a tyre size such as 185/65 R15."""
    return (rim_in * 25.4 / 2 + width_mm * aspect / 100) / 1000


class MeshBuf:
    def __init__(self):
        self.verts, self.faces, self.mats = [], [], []

    def add(self, verts, faces, mat):
        b = len(self.verts)
        self.verts += [Vector(v) for v in verts]
        for f in faces:
            self.faces.append(tuple(b + k for k in f))
            self.mats.append(mat if isinstance(mat, str) else mat(f))

    def lathe(self, profile, segs, mats, rfn=None, phase=0.0, xfn=None):
        """profile [(x, r)], mats: one per profile segment. rfn(i, k) scales the radius
        of profile point i at segment k (tread blocks); xfn(i, k) shifts x."""
        rings = []
        for i, (x, r) in enumerate(profile):
            ring = []
            for k in range(segs):
                a = phase + 2 * math.pi * k / segs
                rr = r * (rfn(i, k) if rfn else 1.0)
                xx = x + (xfn(i, k) if xfn else 0.0)
                ring.append(len(self.verts))
                self.verts.append(Vector((xx, rr * math.cos(a), rr * math.sin(a))))
            rings.append(ring)
        for i in range(len(rings) - 1):
            for k in range(segs):
                k2 = (k + 1) % segs
                a, b = rings[i], rings[i + 1]
                self.faces.append((a[k], a[k2], b[k2], b[k]))
                self.mats.append(mats[i] if not isinstance(mats, str) else mats)
        return rings

    def polar(self, rings, segs, face_mat, vfn=None, phase=0.0, centre=None):
        """Disc made of concentric rings [(r, x)]. face_mat(band, k) -> material.
        vfn(band_index, k, r, x) -> new x for each vertex (spoke recesses).
        centre=(x, mat) closes the middle with a fan."""
        ids = []
        for bi, (r, x) in enumerate(rings):
            ring = []
            for k in range(segs):
                a = phase + 2 * math.pi * k / segs
                xx = vfn(bi, k, r, x) if vfn else x
                ring.append(len(self.verts))
                self.verts.append(Vector((xx, r * math.cos(a), r * math.sin(a))))
            ids.append(ring)
        for bi in range(len(ids) - 1):
            for k in range(segs):
                k2 = (k + 1) % segs
                a, b = ids[bi], ids[bi + 1]
                self.faces.append((a[k], a[k2], b[k2], b[k]))
                self.mats.append(face_mat(bi, k))
        if centre is not None:
            cx, cm = centre
            c = len(self.verts)
            self.verts.append(Vector((cx, 0, 0)))
            last = ids[-1]
            for k in range(segs):
                self.faces.append((last[k], last[(k + 1) % segs], c))
                self.mats.append(cm)
        return ids

    def box(self, center, size, mat):
        cx, cy, cz = center
        sx, sy, sz = (s / 2 for s in size)
        v = [(cx + x * sx, cy + y * sy, cz + z * sz) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
        f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        self.add(v, f, mat)

    def transform(self, start, fn):
        for i in range(start, len(self.verts)):
            self.verts[i] = fn(self.verts[i])

    def to_object(self, name, smooth_angle=40.0, mirror_x=False):
        verts = self.verts
        faces = self.faces
        if mirror_x:
            verts = [Vector((-v.x, v.y, v.z)) for v in verts]
            faces = [f[::-1] for f in faces]
        obj = mesh_object(name, verts, faces, self.mats, smooth_angle=None)
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bm.to_mesh(obj.data)
        bm.free()
        smooth(obj, smooth_angle)
        return obj


def _tyre(buf, R, W, Rr, segs, tread="car", x0=0.0):
    """Tyre around the X axis centred at x0. Outer sidewall at +X."""
    h = R - Rr
    hw = W / 2
    if tread in ("moto", "scooter"):
        # round crown
        prof = [(-hw * 0.55, Rr), (-hw * 0.95, Rr + h * 0.3), (-hw, Rr + h * 0.55)]
        for k in range(1, 6):
            a = math.pi * k / 6
            prof.append((-hw * math.cos(a), Rr + h * 0.55 + h * 0.45 * math.sin(a)))
        prof += [(hw, Rr + h * 0.55), (hw * 0.95, Rr + h * 0.3), (hw * 0.55, Rr)]
        mats = ["rubber"] * (len(prof) - 1)
        tread_rows = set(range(3, 8))
        depth = 0.006
    else:
        groove = 0.012 if tread == "truck" else 0.008
        prof = [
            (-hw * 0.80, Rr),                     # bead
            (-hw * 0.97, Rr + h * 0.28),
            (-hw, Rr + h * 0.62),                 # sidewall bulge
            (-hw * 0.96, R - h * 0.12),
            (-hw * 0.86, R - 0.006),              # shoulder
            (-hw * 0.62, R),
            (-hw * 0.50, R - groove),             # groove
            (-hw * 0.38, R),
            (-hw * 0.12, R),
            (0.0, R - groove * 0.8),
            (hw * 0.12, R),
            (hw * 0.38, R),
            (hw * 0.50, R - groove),
            (hw * 0.62, R),
            (hw * 0.86, R - 0.006),
            (hw * 0.96, R - h * 0.12),
            (hw, Rr + h * 0.62),
            (hw * 0.97, Rr + h * 0.28),
            (hw * 0.80, Rr),
        ]
        if tread == "truck":
            prof = [p for p in prof if abs(p[0]) not in (hw * 0.12,)]
        mats = ["rubber"] * (len(prof) - 1)
        tread_rows = {4, 5, len(prof) - 5, len(prof) - 6}
        depth = 0.011 if tread == "truck" else 0.006
    prof = [(x + x0, r) for x, r in prof]

    def rfn(i, k):
        if i in tread_rows and k % 2 == 0:
            return (R - depth) / R
        return 1.0
    buf.lathe(prof, segs, mats, rfn=rfn)


def _spoke_mask(a, n, half_width, pairs=0.0):
    """True when angle a lies on one of n spokes. pairs > 0 makes twin spokes."""
    step = 2 * math.pi / n
    d = (a % step)
    d = min(d, step - d)
    if pairs > 0:
        return abs(d - pairs) < half_width
    return d < half_width


def make_wheel(name, style, radius, width, rim_in=None, side="R", segs=None, location=(0, 0, 0),
               dual_gap=0.04, spokes=5):
    """style: car_alloy, car_steel, truck_front, truck_dual, moto_alloy, moto_spoke, scooter.
    Returns an object at `location` (axle centre) whose mesh is centred on the origin."""
    buf = MeshBuf()
    R = radius
    if rim_in is None:
        rim_in = {"truck_front": 20, "truck_dual": 20, "moto_alloy": 17, "moto_spoke": 18,
                  "scooter": 12}.get(style, 15)
    Rr = rim_in * 0.0254 / 2 + 0.012  # visible rim lip sits just outside the bead seat
    hw = width / 2

    if style == "car_alloy":
        segs = segs or 36
        _tyre(buf, R, width, Rr, segs, "car")
        n = 50
        lip_x = hw * 0.78
        hub = Rr * 0.26
        rings = [(Rr + 0.004, lip_x), (Rr - 0.012, lip_x - 0.004), (Rr * 0.86, lip_x - 0.014),
                 (Rr * 0.62, lip_x - 0.02), (Rr * 0.40, lip_x - 0.016), (hub, lip_x - 0.006),
                 (hub * 0.55, lip_x - 0.002)]
        def on_spoke(bi, k):
            a = 2 * math.pi * (k + 0.5) / n
            return _spoke_mask(a, spokes, 0.075, pairs=0.11)
        def fmat(bi, k):
            if bi <= 1:
                return "alloy"
            if bi >= 4:
                return "alloy" if bi == 4 else "chrome"
            return "alloy" if on_spoke(bi, k) else "trim_black"
        def vfn(bi, k, r, x):
            if bi in (2, 3):
                a = 2 * math.pi * k / n
                near = any(_spoke_mask(a + s, spokes, 0.075, pairs=0.11) for s in (-0.07, 0.0, 0.07))
                if not near:
                    return x - 0.07
            return x
        buf.polar(rings, n, fmat, vfn, centre=(lip_x - 0.002, "chrome"))
        # barrel inside the tyre so the spoke windows look into a dark drum
        buf.lathe([(lip_x - 0.02, Rr - 0.012), (-hw * 0.7, Rr - 0.02), (-hw * 0.7, Rr * 0.35)], 24,
                  ["alloy_dark", "chassis"])
        smooth_angle = 35
    elif style == "car_steel":
        segs = segs or 32
        _tyre(buf, R, width, Rr, segs, "car")
        n = 32
        lip_x = hw * 0.74
        rings = [(Rr + 0.004, lip_x), (Rr - 0.015, lip_x - 0.01), (Rr * 0.82, lip_x - 0.03),
                 (Rr * 0.66, lip_x - 0.012), (Rr * 0.5, lip_x - 0.004), (Rr * 0.2, lip_x)]
        def fmat(bi, k):
            if bi == 2 and k % 4 == 0:
                return "trim_black"
            return "plastic_grey" if bi >= 3 else "steel_wheel"
        buf.polar(rings, n, fmat, centre=(lip_x + 0.004, "plastic_grey"))
        smooth_angle = 35
    elif style in ("truck_front", "truck_dual"):
        segs = segs or 32
        n = 32
        def truck_wheel(x0, outer=True):
            s = 1 if outer else -1
            _tyre(buf, R, width, Rr, segs, "truck", x0=x0)
            lip = x0 + s * hw * 0.80
            disc = x0 + s * hw * 0.35
            rings = [(Rr + 0.006, lip), (Rr - 0.02, lip - s * 0.012), (Rr * 0.78, disc + s * 0.01),
                     (Rr * 0.62, disc), (Rr * 0.48, disc), (Rr * 0.34, disc + s * 0.012)]
            def fmat(bi, k):
                if bi == 2 and k % 4 in (0, 1):
                    return "chassis"
                return "steel_wheel"
            start = len(buf.faces)
            buf.polar(rings, n, fmat)
            if not outer:
                buf.faces[start:] = [f[::-1] for f in buf.faces[start:]]
            return disc
        if style == "truck_front":
            disc = truck_wheel(0.0, True)
            hub_r = Rr * 0.34
            buf.lathe([(disc + 0.012, hub_r), (disc + 0.06, hub_r * 0.92), (disc + 0.075, hub_r * 0.55),
                       (disc + 0.08, 0.0001)], 16, ["steel_wheel", "chrome", "chrome"])
            nut_x = disc + 0.02
        else:
            off = hw + dual_gap / 2
            truck_wheel(off, True)
            truck_wheel(-off, False)
            disc = off + hw * 0.35
            hub_r = Rr * 0.34
            buf.lathe([(disc + 0.012, hub_r), (disc + 0.10, hub_r * 0.9), (disc + 0.12, hub_r * 0.5),
                       (disc + 0.125, 0.0001)], 16, ["steel_wheel", "chassis", "chassis"])
            nut_x = disc + 0.02
        for k in range(8):
            a = 2 * math.pi * k / 8
            r = hub_r * 1.18
            buf.box((nut_x, r * math.cos(a), r * math.sin(a)), (0.03, 0.028, 0.028), "chrome")
        smooth_angle = 35
    elif style in ("moto_alloy", "scooter", "moto_spoke"):
        segs = segs or 32
        tread = "scooter" if style == "scooter" else "moto"
        _tyre(buf, R, width, Rr, segs, tread)
        n = 40
        rimw = hw * 0.7
        buf.lathe([(rimw, Rr + 0.004), (rimw * 0.9, Rr - 0.01), (-rimw * 0.9, Rr - 0.01), (-rimw, Rr + 0.004)],
                  n, ["alloy_dark", "alloy_dark", "alloy_dark"])
        hub = 0.055 if style != "scooter" else 0.06
        buf.lathe([(rimw * 0.9, hub), (rimw * 0.9, 0.02), (-rimw * 0.9, 0.02), (-rimw * 0.9, hub)], 16,
                  ["alloy", "alloy", "alloy"])
        if style == "moto_spoke":
            for k in range(36):
                a = 2 * math.pi * k / 36
                side_x = rimw * 0.6 * (1 if k % 2 else -1)
                start = len(buf.verts)
                L = Rr - hub
                buf.box((side_x * 0.5, 0, hub + L / 2), (0.004, 0.004, L), "chrome")
                tilt = 0.35 if k % 4 < 2 else -0.35
                def f(v, a=a, tilt=tilt):
                    y = v.y + (v.z - hub) * tilt * 0.3
                    return Vector((v.x, y * math.cos(a) - v.z * math.sin(a), y * math.sin(a) + v.z * math.cos(a)))
                buf.transform(start, f)
        else:
            ns = 5 if style == "scooter" else 6
            for k in range(ns):
                a = 2 * math.pi * k / ns
                start = len(buf.verts)
                L = Rr - hub
                buf.box((0, 0, hub + L / 2), (0.018, 0.026, L + 0.01), "alloy_dark")
                def f(v, a=a):
                    return Vector((v.x, v.y * math.cos(a) - v.z * math.sin(a), v.y * math.sin(a) + v.z * math.cos(a)))
                buf.transform(start, f)
        smooth_angle = 40
    else:
        raise ValueError(f"unknown wheel style {style}")

    obj = buf.to_object(name, smooth_angle, mirror_x=(side == "L"))
    obj.location = location
    obj["steer"] = False
    obj["radius"] = round(R, 4)
    return obj
