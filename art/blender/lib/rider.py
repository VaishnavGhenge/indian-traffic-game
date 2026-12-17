"""Seated rider (two-wheelers) and driver (auto rickshaw): a low-poly adult about
1.70 m tall, built from swept sections so the body reads as one figure rather
than a stack of blocks.

Blender space as everywhere in the pipeline: +Y forward, +Z up, +X the rider's
right. Side-specific inputs are given for the right side and mirrored.

Segment lengths (metres): hip joint to shoulder joint 0.47 along the spine,
upper arm 0.29, forearm to wrist 0.26, thigh 0.44, shin to ankle 0.43, foot 0.27.
Helmet crown sits about 0.83 above the hip joint when upright.

Materials: slot_helmet, slot_jacket (jacket or shirt), glass (visor), trim_gloss
(eye port behind the visor), denim (trousers), skin (neck, hands, face),
trim_black and rubber (shoes, helmet rim, hair)."""

import math

from mathutils import Vector

from .core import smoothstep
from . import shapes
from .bike_kit import ik, ring_ellipse, ring_super, sweep, tube

__all__ = ["Pose", "build_rider", "add_rider"]

X = Vector((1, 0, 0))
Z = Vector((0, 0, 1))

UPPER_ARM, FOREARM = 0.29, 0.26
THIGH, SHIN = 0.44, 0.43

D, J = "denim", "slot_jacket"
# torso sections along the spine, from the seat up:
# (h above the hip joint, half width, front depth, back depth, forward offset, material of the band above)
TORSO = [
    (-0.095, 0.148, 0.10, 0.118, -0.020, D),
    (-0.060, 0.170, 0.12, 0.142, -0.020, D),
    (0.000, 0.176, 0.125, 0.148, -0.015, D),
    (0.070, 0.166, 0.115, 0.125, -0.010, D),
    (0.085, 0.166, 0.115, 0.125, -0.010, J),   # jacket hem: a small outward step
    (0.095, 0.174, 0.124, 0.133, -0.010, J),
    (0.170, 0.158, 0.112, 0.108, 0.000, J),    # waist
    (0.260, 0.166, 0.122, 0.106, 0.010, J),
    (0.350, 0.174, 0.128, 0.108, 0.012, J),    # chest
    (0.430, 0.178, 0.118, 0.106, 0.005, J),
    (0.485, 0.160, 0.098, 0.098, -0.005, J),   # shoulder line
    (0.520, 0.115, 0.075, 0.075, -0.010, J),   # trapezius
    (0.550, 0.066, 0.058, 0.058, -0.005, J),   # collar
]
SHOULDER_H, SHOULDER_X = 0.47, 0.163
HIP_X = 0.092


class Pose:
    """hip: (y, z) of the point between the hip joints (about 0.09 above the seat).
    grip: (x, y, z) of the right grip centre. foot: (x, y, z) where the right sole
    touches the peg (under the ball of the foot) or the floor.
    lean: torso angle forward of vertical, degrees. foot_pitch: toes down, degrees.
    knee_x / elbow_x: minimum knee and maximum elbow distance from the centre line
    (keeps knees off the tank and elbows inside the bike's width)."""

    def __init__(self, hip, grip, foot, lean=15.0, head_pitch=None, foot_pitch=10.0, toe_out=8.0,
                 knee_x=0.0, elbow_x=None, helmet=True, knee_hint=(0.15, 1.0, 0.7),
                 elbow_hint=(0.55, -0.2, -1.0), wrist_drop=0.0):
        self.hip = Vector((0.0, hip[0], hip[1]))
        self.grip = Vector(grip)
        self.foot = Vector(foot)
        self.lean = lean
        self.head_pitch = lean * 0.2 if head_pitch is None else head_pitch
        self.foot_pitch, self.toe_out = foot_pitch, toe_out
        self.knee_x, self.elbow_x = knee_x, elbow_x
        self.helmet = helmet
        self.knee_hint, self.elbow_hint = knee_hint, elbow_hint
        self.wrist_drop = wrist_drop


def _lean_at(p, h):
    return math.radians(p.lean) * (0.45 + 0.55 * smoothstep(-0.05, 0.40, h))


def _axes(a):
    up = Vector((0, math.sin(a), math.cos(a)))
    fwd = Vector((0, math.cos(a), -math.sin(a)))
    return up, fwd


def _spine(p, h):
    """Point on the spine curve h metres (arc length) above the hip centre."""
    pt = p.hip.copy()
    steps = max(1, int(abs(h) / 0.01))
    dh = h / steps
    for k in range(steps):
        up, _ = _axes(_lean_at(p, (k + 0.5) * dh))
        pt += up * dh
    return pt


def _torso(p, n=18):
    rings, mats = [], []
    for h, w, df, db, cf, m in TORSO:
        c = _spine(p, h)
        _, fwd = _axes(_lean_at(p, h))
        ring = []
        for k in range(n):
            t = 2 * math.pi * k / n
            cx, sy = math.cos(t), math.sin(t)
            e = 2 / 2.15
            x = w * math.copysign(abs(cx) ** e, cx)
            f = math.copysign(abs(sy) ** e, sy) * (df if sy > 0 else db)
            ring.append(c + X * x + fwd * (f + cf))
        rings.append(ring)
        mats.append(m)
    obj = shapes.loft("rider_torso", rings, lambda i, j, c, nn: mats[i], smooth_angle=60,
                      cap_mats=(D, J))
    return obj


def _head_frame(p):
    h = TORSO[-1][0]
    base = _spine(p, h - 0.02)
    a = math.radians(p.head_pitch)
    up, fwd = _axes(a)
    return base, up, fwd


def _helmet(p, n=22):
    base, up, fwd = _head_frame(p)
    C = base + up * 0.118 + fwd * 0.022
    lats = [-56, -44, -30, -16, -4, 8, 20, 34, 50, 66, 80, 90]

    def pt(lat, lon, scale=1.0):
        la, lo = math.radians(lat), math.radians(lon)
        hx, hf = math.sin(lo), math.cos(lo)
        cl = math.cos(la) if lat >= 0 else math.cos(la) ** 0.45
        sl = math.sin(la)
        rf = 0.160 if hf > 0 else 0.150
        x = 0.131 * hx * cl
        f = rf * hf * cl + 0.022 * max(0.0, hf) ** 3 * smoothstep(0, -40, lat)
        u = (0.150 if lat >= 0 else 0.150 * (1 - 0.22 * max(0.0, -hf))) * sl
        return C + (X * x + fwd * f + up * u) * scale

    rings = [[pt(lat, 360 * k / n) for k in range(n)] for lat in lats]

    def mat(i, j, c, nn):
        lat = (lats[i] + lats[i + 1]) / 2
        lon = (j + 0.5) * 360 / n
        lon = lon - 360 if lon > 180 else lon
        if i == 0:
            return "trim_black"
        if -18 < lat < 28 and abs(lon) < 60:
            return "trim_gloss"
        return "slot_helmet"
    shell = shapes.loft("rider_helmet", rings, mat, smooth_angle=70, cap_mats=("trim_black", "slot_helmet"))
    vl = [-18, -6, 6, 17, 27]
    vlon = [-66 + 132 * k / 10 for k in range(11)]
    visor = shapes.loft("rider_visor", [[pt(la, lo, 1.035) for lo in vlon] for la in vl], "glass",
                        closed=False, smooth_angle=70)
    return [shell, visor]


def _bare_head(p, n=16):
    """Face, neck line and short dark hair, for the auto driver."""
    base, up, fwd = _head_frame(p)
    C = base + up * 0.125 + fwd * 0.015
    lats = [-70, -50, -30, -12, 5, 22, 40, 58, 75, 90]

    def pt(lat, lon):
        la, lo = math.radians(lat), math.radians(lon)
        hx, hf = math.sin(lo), math.cos(lo)
        cl, sl = math.cos(la), math.sin(la)
        x = 0.077 * hx * cl
        f = (0.098 if hf > 0 else 0.092) * hf * cl
        # jaw narrower, nose bump
        if lat < -10:
            x *= 0.85
        nose = 0.016 * max(0.0, hf) ** 12 * math.exp(-((lat + 8) / 14) ** 2)
        u = (0.112 if lat >= 0 else 0.118) * sl
        return C + X * x + fwd * (f + nose) + up * u

    rings = [[pt(lat, 360 * k / n) for k in range(n)] for lat in lats]

    def mat(i, j, c, nn):
        lat = (lats[i] + lats[i + 1]) / 2
        lon = abs(((j + 0.5) * 360 / n + 180) % 360 - 180)
        if lat > 28 or (lat > -25 and lon > 105):
            return "trim_black"
        return "skin"
    return [shapes.loft("driver_head", rings, mat, smooth_angle=70, cap_mats=("skin", "trim_black"))]


def _arm(p, s, n=10):
    sh = _spine(p, SHOULDER_H) + X * (s * SHOULDER_X)
    _, fwd = _axes(_lean_at(p, SHOULDER_H))
    sh += fwd * -0.005
    g = Vector((s * p.grip.x, p.grip.y, p.grip.z))
    wrist = g + Vector((-s * 0.012, -0.068, 0.028 - p.wrist_drop))
    hint = Vector((s * p.elbow_hint[0], p.elbow_hint[1], p.elbow_hint[2]))
    el = ik(sh, wrist, UPPER_ARM, FOREARM, hint, f"arm{s:+d}")
    if p.elbow_x is not None and abs(el.x) > p.elbow_x:
        el.x = s * p.elbow_x
    pts = [sh, sh.lerp(el, 0.4), sh.lerp(el, 0.82), el, el.lerp(wrist, 0.3), el.lerp(wrist, 0.72), wrist]
    radii = [0.062, 0.056, 0.049, 0.046, 0.047, 0.041, 0.037]
    arm = tube("rider_arm", pts, radii, n=n, mat=J, smooth_angle=70)
    # hand: back of the hand from the wrist to the knuckles over the grip, fingers wrapped round it
    kn = g + Vector((0.0, 0.012, 0.028))
    d = (kn - wrist)
    palm = sweep("rider_palm", [wrist - d * 0.15, wrist.lerp(kn, 0.5), kn],
                 [ring_ellipse(0.028, 0.019, 8), ring_ellipse(0.04, 0.02, 8), ring_ellipse(0.042, 0.018, 8)],
                 "skin", hint=(1, 0, 0), smooth_angle=70)
    fing = []
    for k in range(8):
        a = math.radians(80 - 235 * k / 7)
        fing.append(g + Vector((0, 0.03 * math.cos(a), 0.03 * math.sin(a))))
    fingers = sweep("rider_fingers", fing, ring_super(0.041, 0.011, 3.0, 8), "skin", hint=(1, 0, 0),
                    smooth_angle=70)
    thumb = tube("rider_thumb", [wrist + Vector((-s * 0.028, 0.01, -0.012)),
                                 g + Vector((-s * 0.036, -0.004, -0.026))], [0.014, 0.011], n=6, mat="skin")
    return [arm, palm, fingers, thumb]


def _leg(p, s, n=10):
    hp = _spine(p, 0.0) + X * (s * HIP_X)
    _, fwd = _axes(_lean_at(p, 0.0))
    hp += fwd * 0.02
    to, fp = math.radians(p.toe_out), math.radians(p.foot_pitch)
    ff = Vector((s * math.sin(to) * math.cos(fp), math.cos(to) * math.cos(fp), -math.sin(fp)))
    fu = (Z - ff * Z.dot(ff)).normalized()
    fx = ff.cross(fu).normalized()
    ball = Vector((s * p.foot.x, p.foot.y, p.foot.z))
    heel = ball - ff * 0.18
    ankle = heel + ff * 0.055 + fu * 0.088
    hint = Vector((s * p.knee_hint[0], p.knee_hint[1], p.knee_hint[2]))
    kn = ik(hp, ankle, THIGH, SHIN, hint, f"leg{s:+d}")
    if abs(kn.x) < p.knee_x:
        kn.x = s * p.knee_x
    pts = [hp, hp.lerp(kn, 0.45), hp.lerp(kn, 0.86), kn, kn.lerp(ankle, 0.12), kn.lerp(ankle, 0.38),
           kn.lerp(ankle, 0.78), ankle]
    secs = [ring_ellipse(0.09, 0.082, n), ring_ellipse(0.08, 0.074, n), ring_ellipse(0.062, 0.058, n),
            ring_ellipse(0.058, 0.056, n), ring_ellipse(0.055, 0.054, n, off=(0, 0.004)),
            ring_ellipse(0.054, 0.058, n, off=(0, 0.012)), ring_ellipse(0.045, 0.045, n, off=(0, 0.004)),
            ring_ellipse(0.042, 0.042, n)]
    leg = sweep("rider_leg", pts, secs, D, hint=(1, 0, 0), smooth_angle=70)
    # shoe: sections along the foot from the heel, (t, half width, sole z, top z)
    shoe_st = [(0.0, 0.030, 0.006, 0.060), (0.02, 0.040, 0.0, 0.088), (0.08, 0.046, 0.0, 0.108),
               (0.13, 0.049, 0.0, 0.088), (0.19, 0.050, 0.0, 0.062), (0.24, 0.045, 0.0, 0.046),
               (0.27, 0.028, 0.008, 0.034)]
    rings = []
    for t, w, z0, z1 in shoe_st:
        c = heel + ff * t + fu * ((z0 + z1) / 2)
        rings.append([c + fx * a + fu * b for a, b in ring_super(w, (z1 - z0) / 2, 2.8, 12)])

    def smat(i, j, c, nn):
        return "rubber" if nn.dot(fu) < -0.55 else "trim_black"
    shoe = shapes.loft("rider_shoe", rings, smat, smooth_angle=60, cap_mats=("trim_black", "trim_black"))
    return [leg, shoe]


def build_rider(p):
    """All rider objects for a pose (not yet added to a vehicle)."""
    parts = [_torso(p)]
    base, up, _ = _head_frame(p)
    parts.append(tube("rider_neck", [base - up * 0.03, base + up * 0.09], [0.05, 0.047], n=8, mat="skin"))
    parts += _helmet(p) if p.helmet else _bare_head(p)
    for s in (1, -1):
        parts += _arm(p, s)
        parts += _leg(p, s)
    return parts


def add_rider(v, p):
    """Add the rider to a Vehicle; visor kept whole in LOD1, small hand parts dropped."""
    parts = build_rider(p)
    for o in parts:
        name = o.name.split(".")[0]
        if name in ("rider_thumb",):
            v.body(o, "drop")
        elif name in ("rider_visor",):
            v.body(o, "drop")
        else:
            v.body(o, "decimate")
    return parts
