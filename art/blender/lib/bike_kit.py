"""Geometry helpers for the two-wheelers, the auto rickshaw and their riders:
swept tubes with per-station cross sections, plan-section lofts along Y,
mudguard arcs, and discs or sprockets that ride on a wheel node (so they spin
with it and stay out of the body budget)."""

import math

from mathutils import Vector

from . import shapes
from .core import join
from .wheels import MeshBuf, make_wheel

__all__ = [
    "ring_circle", "ring_ellipse", "ring_super", "path_frames", "sweep", "tube", "yloft",
    "St", "Zs", "zloft", "arc_points", "fender", "disc", "sprocket", "drum", "bike_wheel", "ik", "bezier",
]


def ring_circle(r, n=8, off=(0.0, 0.0), phase=0.0):
    return [(off[0] + r * math.cos(phase + 2 * math.pi * k / n), off[1] + r * math.sin(phase + 2 * math.pi * k / n))
            for k in range(n)]


def ring_ellipse(ra, rb, n=8, off=(0.0, 0.0), phase=0.0):
    return [(off[0] + ra * math.cos(phase + 2 * math.pi * k / n), off[1] + rb * math.sin(phase + 2 * math.pi * k / n))
            for k in range(n)]


def _sp(c, e):
    return math.copysign(abs(c) ** e, c)


def ring_super(ra, rb, p=2.5, n=12, off=(0.0, 0.0), pb=None):
    """Superellipse; p = 2 is an ellipse, larger is boxier. pb: exponent for the -b half."""
    out = []
    for k in range(n):
        t = 2 * math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        e = 2 / (p if (s >= 0 or pb is None) else pb)
        out.append((off[0] + ra * _sp(c, e), off[1] + rb * _sp(s, e)))
    return out


def path_frames(points, hint=(1, 0, 0)):
    """(point, tangent, N, B) per point: N is hint made normal to the tangent, B = T x N."""
    pts = [Vector(p) for p in points]
    n = len(pts)
    h0 = Vector(hint).normalized()
    out = []
    prev = None
    for i in range(n):
        a, b = pts[max(i - 1, 0)], pts[min(i + 1, n - 1)]
        t = (b - a).normalized()
        h = h0 if abs(t.dot(h0)) < 0.97 else Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((0, 1, 0))
        N = h - t * h.dot(t)
        if N.length < 1e-6:
            N = prev or t.orthogonal()
        N.normalize()
        out.append((pts[i], t, N, t.cross(N)))
        prev = N
    return out


def sweep(name, points, sections, mat="chassis", hint=(1, 0, 0), caps=True, smooth_angle=50.0,
          cap_mats=None):
    """Loft rings placed along a polyline. sections: one 2D ring [(a, b)] used everywhere, or
    one ring per point (same point count). a runs along hint (made normal to the path).
    mat: a material name or fn(i, j, centre, normal) as in shapes.loft."""
    if isinstance(sections[0][0], (int, float)):
        sections = [sections] * len(points)
    rings = []
    for (p, t, N, B), sec in zip(path_frames(points, hint), sections):
        rings.append([p + N * a + B * b for a, b in sec])
    m0 = mat if isinstance(mat, str) else "chassis"
    return shapes.loft(name, rings, mat, cap_start=caps, cap_end=caps, smooth_angle=smooth_angle,
                       cap_mats=cap_mats or (m0, m0))


def tube(name, points, radius, n=8, mat="chassis", hint=(1, 0, 0), caps=True, smooth_angle=50.0,
         cap_mats=None):
    """Round (or elliptical: radius (ra, rb)) tube along a polyline; radius may vary per point."""
    radii = radius if isinstance(radius, list) else [radius] * len(points)
    secs = [ring_ellipse(*(r if isinstance(r, tuple) else (r, r)), n=n) for r in radii]
    return sweep(name, points, secs, mat, hint, caps, smooth_angle, cap_mats)


class St:
    """Plan section for yloft: at y, from zb to zt, half width hw. pt/pb: superellipse
    exponents of the top and bottom halves. taper < 0 narrows the top (x scaled by
    1 + taper * zn, zn from -1 at the bottom to 1 at the top). x0 shifts the section."""

    def __init__(self, y, zb, zt, hw, pt=2.5, pb=2.5, taper=0.0, x0=0.0):
        self.y, self.zb, self.zt, self.hw = y, zb, zt, hw
        self.pt, self.pb, self.taper, self.x0 = pt, pb, taper, x0

    def ring(self, n):
        zc, hh = (self.zb + self.zt) / 2, (self.zt - self.zb) / 2
        out = []
        for k in range(n):
            t = 2 * math.pi * k / n
            c, s = math.cos(t), math.sin(t)
            e = 2 / (self.pt if s >= 0 else self.pb)
            zn = _sp(s, e)
            x = self.hw * _sp(c, e) * (1 + self.taper * zn)
            out.append((self.x0 + x, self.y, zc + hh * zn))
        return out


def yloft(name, stations, n=16, mat="slot_paint", caps=True, smooth_angle=40.0, cap_mats=None):
    """Body loft through plan sections ordered along Y (tanks, seats, tails, cowls)."""
    rings = [s.ring(n) for s in stations]
    m0 = mat if isinstance(mat, str) else "slot_paint"
    return shapes.loft(name, rings, mat, cap_start=caps, cap_end=caps, smooth_angle=smooth_angle,
                       cap_mats=cap_mats or (m0, m0))


class Zs:
    """Plan section for zloft: at height z, from y = yr (rear) to yf (front), half width hw.
    pf/pr: superellipse exponents of the front and rear halves; x0 shifts it sideways."""

    def __init__(self, z, yr, yf, hw, pf=2.2, pr=3.0, x0=0.0):
        self.z, self.yr, self.yf, self.hw, self.pf, self.pr, self.x0 = z, yr, yf, hw, pf, pr, x0

    def ring(self, n):
        yc, hl = (self.yr + self.yf) / 2, (self.yf - self.yr) / 2
        out = []
        for k in range(n):
            t = 2 * math.pi * k / n
            c, s = math.cos(t), math.sin(t)
            e = 2 / (self.pf if s >= 0 else self.pr)
            out.append((self.x0 + self.hw * _sp(c, e), yc + hl * _sp(s, e), self.z))
        return out


def zloft(name, stations, n=20, mat="slot_paint", caps=True, smooth_angle=40.0, cap_mats=None):
    """Body loft through plan sections ordered along Z (scooter aprons, cowls)."""
    rings = [s.ring(n) for s in stations]
    m0 = mat if isinstance(mat, str) else "slot_paint"
    return shapes.loft(name, rings, mat, cap_start=caps, cap_end=caps, smooth_angle=smooth_angle,
                       cap_mats=cap_mats or (m0, m0))


def arc_points(cy, cz, r, a0, a1, n=10, x=0.0):
    """Points on a circle in the YZ plane; angles in degrees, 0 = forward (+Y), 90 = up."""
    out = []
    for k in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * k / n)
        out.append((x, cy + r * math.cos(a), cz + r * math.sin(a)))
    return out


def fender(name, axle_y, axle_z, r, a0, a1, hw, th=0.006, n=12, mat="slot_paint", x=0.0, drop=0.35):
    """Mudguard: a band round the wheel whose cross section curls down at the edges
    (drop is the curl depth as a fraction of hw)."""
    pts = arc_points(axle_y, axle_z, r, a0, a1, n, x)
    sec = []
    m = 4
    for k in range(m + 1):            # outer skin, edge to edge
        a = -1 + 2 * k / m
        sec.append((hw * a, -hw * drop * (a * a) - th))
    for k in range(m, -1, -1):       # inner skin back
        a = -1 + 2 * k / m
        sec.append((hw * a * 0.96, -hw * drop * (a * a) + th))
    # b runs along T x X: for an arc going forward-to-back over the top that is outward
    return sweep(name, pts, sec, mat, hint=(1, 0, 0), caps=True, smooth_angle=50)


def disc(name, r_out, r_in, thick, x, petals=0, petal_depth=0.06, mat="steel_bare", segs=40):
    """Brake disc around the X axis at x (axle-centred mesh, to join into a wheel)."""
    buf = MeshBuf()
    h = thick / 2
    prof = [(x - h, r_in), (x - h, r_out), (x + h, r_out), (x + h, r_in), (x - h, r_in)]

    def rfn(i, k):
        if petals and i in (1, 2):
            return 1 - petal_depth * (0.5 + 0.5 * math.cos(2 * math.pi * k * petals / segs))
        return 1.0
    buf.lathe(prof, segs, [mat] * 4, rfn=rfn)
    return buf.to_object(name, 30)


def sprocket(name, r, teeth, thick, x, mat="alloy_dark", r_in=None):
    buf = MeshBuf()
    h = thick / 2
    ri = r_in or r * 0.55
    segs = teeth * 2
    prof = [(x - h, ri), (x - h, r), (x + h, r), (x + h, ri), (x - h, ri)]
    buf.lathe(prof, segs, [mat] * 4, rfn=lambda i, k: (0.93 if k % 2 else 1.0) if i in (1, 2) else 1.0)
    return buf.to_object(name, 30)


def drum(name, r, width, x, mat="alloy", face_mat="alloy_dark", segs=20):
    """Drum brake hub (axle-centred), with a dished face on the +X side."""
    buf = MeshBuf()
    h = width / 2
    buf.lathe([(x - h, 0.02), (x - h, r * 0.9), (x - h + 0.01, r), (x + h - 0.01, r), (x + h, r * 0.9),
               (x + h, r * 0.45), (x + h + 0.008, r * 0.4), (x + h + 0.008, 0.02)], segs,
              [mat, mat, mat, mat, face_mat, face_mat, face_mat])
    return buf.to_object(name, 40)


def bike_wheel(pos, style, radius, width, location, rim_in=None, extras=(), segs=None, spokes=5):
    """make_wheel plus axle-centred extras (discs, sprockets, drums) joined into the node."""
    w = make_wheel(pos, style, radius, width, rim_in=rim_in, side="R", location=(0, 0, 0), segs=segs,
                   spokes=spokes)
    if extras:
        w = join([w] + list(extras), pos)
    w["radius"] = round(radius, 4)
    w.location = location
    return w


def ik(a, c, l1, l2, hint, label=""):
    """Middle joint of a two-bone chain from a to c, bending toward hint.
    An over-stretched chain is straightened (and reported)."""
    a, c = Vector(a), Vector(c)
    d = c - a
    L = d.length
    dn = d / L
    p = Vector(hint)
    p = p - dn * p.dot(dn)
    p.normalize()
    if L >= l1 + l2:
        print(f"IK {label}: reach {L:.3f} > {l1 + l2:.3f}, limb straightened")
        return a + dn * (L * l1 / (l1 + l2))
    L = max(L, abs(l1 - l2) + 1e-3)
    x = (l1 * l1 - l2 * l2 + L * L) / (2 * L)
    h = math.sqrt(max(l1 * l1 - x * x, 0.0))
    return a + dn * x + p * h


def bezier(p0, p1, p2, p3=None, n=8):
    """Quadratic (or cubic with p3) Bezier sampled into n + 1 points."""
    P = [Vector(p) for p in (p0, p1, p2) + ((p3,) if p3 is not None else ())]
    out = []
    for k in range(n + 1):
        t = k / n
        if p3 is None:
            q = P[0] * (1 - t) ** 2 + P[1] * 2 * (1 - t) * t + P[2] * t * t
        else:
            q = (P[0] * (1 - t) ** 3 + P[1] * 3 * (1 - t) ** 2 * t + P[2] * 3 * (1 - t) * t * t
                 + P[3] * t ** 3)
        out.append(tuple(q))
    return out
