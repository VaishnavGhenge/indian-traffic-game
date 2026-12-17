"""Passenger-car kit shared by the swift, creta, i20, fortuner and nano scripts.

Builds on car.CarShell (it does not change it): plan-view rounding of the nose and
tail, station spacing, a face classifier with cladding and per-pillar materials,
layered lamp clusters (housing, reflectors and LEDs under a clear lens), car wheels
with several rim designs, door mirrors, wipers, number plates and a cabin interior.
"""

import math

from mathutils import Vector

from . import car
from .car import (B_UNDER, B_SILL, B_SHOULDER, B_SEAL, B_GLASS_LO, B_GLASS_HI, B_FRAME,
                  B_ROOF_EDGE)
from .core import clamp, lerp, pair, rotate, move
from .shapes import Curve, Frame, patch, strip, box, cylinder, lathe, extrude_profile
from .wheels import MeshBuf, _tyre

__all__ = ["ends", "stations", "body_materials", "lamp", "car_wheel", "four_wheels", "door_mirror",
           "wipers", "rear_wiper", "plate", "ao_overlay", "arc_pts", "arch_flare", "interior", "on_surface", "add_pair", "scaled"]


# ---------------------------------------------------------------- shell curves

def _as_fn(keys):
    if callable(keys):
        return keys
    if isinstance(keys, (list, tuple)):
        return Curve(keys)
    return lambda y, c=keys: c


def ends(keys, yf, yr, nose=None, tail=None):
    """Half-width curve with rounded plan-view corners at the nose and tail.
    keys: Curve keys, a callable or a constant (the mid-body width).
    nose/tail: (tip_ratio, depth[, power]): the width eases from keys(y) * tip_ratio at
    the very end to keys(y) at `depth` metres in, along a superellipse of that power."""
    base = _as_fn(keys)

    def f(y):
        w = base(y)
        for d, spec in ((yf - y, nose), (y - yr, tail)):
            if spec is None or d >= spec[1]:
                continue
            tip, depth = spec[0], spec[1]
            p = spec[2] if len(spec) > 2 else 2.0
            t = clamp(d / depth, 0.0, 1.0)
            k = (1 - (1 - t) ** p) ** (1 / p)
            w *= tip + (1 - tip) * k
        return w
    return f


def stations(yf, yr, must=(), step=0.07, nose=(0.32, 11), tail=(0.30, 10)):
    """Loft stations front to rear: cosine-packed at both ends, `step` apart in between,
    plus every y in `must` (window edges, pillar lines, glass breaks)."""
    ys = set()
    for (depth, n), sgn, y0 in ((nose, -1, yf), (tail, 1, yr)):
        for k in range(n + 1):
            t = 1 - math.cos(math.pi / 2 * k / n)
            ys.add(round(y0 + sgn * depth * t, 4))
    a, b = yr + tail[0], yf - nose[0]
    m = max(1, round((b - a) / step))
    for k in range(m + 1):
        ys.add(round(a + (b - a) * k / m, 4))
    must = {round(y, 4) for y in must}
    out = []
    for y in sorted(ys | must, reverse=True):
        if out and abs(out[-1] - y) < 0.006:
            if y in must and out[-1] not in must:
                out[-1] = y
            continue
        out.append(y)
    return out


def body_materials(cowl, roof_f, roof_r, tail_glass, windows, *, pillar="trim_gloss",
                   frame="trim_gloss", seal="trim_black", under="trim_black", paint="slot_paint",
                   roof="slot_paint", screen_edge="trim_black", cabin_rear=None, lower=None):
    """Face classifier for CarShell.build (same bands as car.greenhouse_materials).
    pillar, frame, seal: a material name or fn(y, z) -> name.
    lower: fn(band, y, z, nrm) -> name or None, for cladding on the lower bands."""
    cabin_rear = tail_glass if cabin_rear is None else cabin_rear

    def pick(m, y, z):
        return m(y, z) if callable(m) else m

    def fn(band, c, nrm, y0, y1):
        y, z = c.y, c.z
        in_cabin = cabin_rear - 1e-4 <= y <= cowl + 1e-4
        if band <= B_SHOULDER and lower is not None:
            m = lower(band, y, z, nrm)
            if m:
                return m
        if band <= B_SILL:
            return under if band == B_UNDER or nrm.z < -0.5 else paint
        if band <= B_SHOULDER:
            return paint
        if band == B_SEAL:
            return pick(seal, y, z) if in_cabin else paint
        if band in (B_GLASS_LO, B_GLASS_HI):
            if not in_cabin:
                return paint
            return "glass" if any(car._pip(y, z, w) for w in windows) else pick(pillar, y, z)
        if band == B_FRAME:
            return pick(frame, y, z) if in_cabin else paint
        ws = roof_f <= y <= cowl
        rr = tail_glass <= y <= roof_r
        if band == B_ROOF_EDGE:
            return screen_edge if (ws or rr) else roof
        return "glass" if (ws or rr) else roof
    return fn


# ---------------------------------------------------------------- AO

# Parts that really shade the body. Everything else a car script adds (panel gaps, handles,
# trims, badges, lamps, plates, cladding patches, mirror bases) is a thin overlay.
AO_SOLID = ("body", "tub", "dash", "seat_", "head_rest", "rear_seat", "rear_back", "rear_rest",
            "steering", "mirror_head", "mirror_glass", "mirror_back", "mirror_blink", "spoiler", "hmsl",
            "rail_bar", "side_step", "step_trim", "step_bracket", "frame_rail", "tank", "shark_fin",
            "antenna", "exhaust")


def ao_overlay(name):
    """Vehicle.ao_overlay predicate for the cars: True for thin overlay parts."""
    return not name.startswith(AO_SOLID)


# ---------------------------------------------------------------- small helpers

def scaled(outline, k, centre=None):
    if centre is None:
        cu = sum(p[0] for p in outline) / len(outline)
        cv = sum(p[1] for p in outline) / len(outline)
    else:
        cu, cv = centre
    if isinstance(k, (int, float)):
        k = (k, k)
    return [(cu + (u - cu) * k[0], cv + (v - cv) * k[1]) for u, v in outline]


def add_pair(v, obj, lod="drop"):
    for q in pair(obj):
        v.body(q, lod)


def on_surface(surf, frame, u, w):
    """Point and outward normal where frame ray (u, w) meets the surface."""
    p, d = frame.ray(u, w)
    loc, n = surf.hit(p, d)
    if loc is None:
        raise RuntimeError(f"on_surface: ray ({u}, {w}) missed")
    if n.dot(d) > 0:
        n = -n
    return loc, n


# ---------------------------------------------------------------- lamps

def lamp(v, surf, frame, outline, name, inner=(), depth=0.024, housing="trim_gloss",
         rim="trim_black", lens="lamp_lens", density=0.045, mirror=True, bulge=0.004,
         housing_lod="decimate"):
    """Lamp cluster with depth. Layers along the body normal: a dark housing just off
    the body, inner elements at their own heights, then a clear lens with clear side
    walls `depth` above the body and a shut-line rim round the outline.

    inner: dicts with
      kind  'patch' (outline) or 'strip' (polyline, width) or 'dome' (outline, raised)
      pts   outline or polyline in frame space
      mat   material (slot_head, slot_brake, slot_blinkR, lamp_clear, chrome, tail_red ...)
      h     height above the body (default depth * 0.5)
      width strip width; closed: closed strip
      lod   'keep' / 'decimate' / 'drop' (slot faces default to 'keep' so LOD1 lamps light)
    Right-hand (+X) lamps are mirrored when mirror=True (blinker slots swap)."""
    parts = []
    parts.append((patch(name + "_housing", surf, frame, outline, housing, offset=0.006,
                        density=density), housing_lod))
    for k, el in enumerate(inner):
        kind = el.get("kind", "patch")
        mat = el["mat"]
        h = el.get("h", depth * 0.5)
        lod = el.get("lod", "decimate" if mat.startswith("slot_") else "drop")
        nm = f"{name}_{k}_{mat}"
        if kind == "strip":
            o = strip(nm, surf, frame, el["pts"], el["width"], mat, offset=h, step=el.get("step", 0.02),
                      closed=el.get("closed", False))
        elif kind == "dome":
            o = patch(nm, surf, frame, el["pts"], mat, offset=h, raise_=el.get("raise", 0.004),
                      bulge=el.get("bulge", 0.006), density=el.get("density", 0.022))
        else:
            o = patch(nm, surf, frame, el["pts"], mat, offset=h, raise_=el.get("raise", 0.0),
                      bulge=el.get("bulge", 0.0), density=el.get("density", density))
        parts.append((o, lod))
    if lens:
        parts.append((patch(name + "_lens", surf, frame, outline, lens, offset=0.002,
                            raise_=depth - 0.002, bulge=bulge, density=max(density, 0.06)), "drop"))
    if rim:
        parts.append((strip(name + "_rim", surf, frame, outline, 0.007, rim, offset=0.0015,
                            step=0.05, closed=True), "drop"))
    for o, lod in parts:
        if mirror:
            for q in pair(o):
                v.body(q, lod)
        else:
            v.body(o, lod)
    return [o for o, _ in parts]


# ---------------------------------------------------------------- wheels

def _rot(p, a):
    return Vector((p.x, p.y * math.cos(a) - p.z * math.sin(a), p.y * math.sin(a) + p.z * math.cos(a)))


def _spoke(buf, a0, r0, r1, w0, w1, xf, xb, spread=0.0, ridge=0.004, n=6, top="alloy", wall="alloy_dark",
           bend=0.0):
    """One spoke from radius r0 (hub) to r1 (rim) centred on angle a0 (+ spread * t / r for a
    twin or Y spoke), linear width w0 -> w1, face height xf(t), back at xb. Faces +X."""
    L, C, Rr, Lb, Rb = [], [], [], [], []
    for i in range(n + 1):
        t = i / n
        r = lerp(r0, r1, t)
        c = a0 + (spread * t ** 0.85 + bend * math.sin(math.pi * t)) / r
        h = lerp(w0, w1, t) / 2 / r
        x = xf(t)
        for lst, ang, xx in ((L, c - h, x), (C, c, x + ridge), (Rr, c + h, x), (Lb, c - h, xb), (Rb, c + h, xb)):
            lst.append(len(buf.verts))
            buf.verts.append(Vector((xx, r * math.cos(ang), r * math.sin(ang))))
    for i in range(n):
        buf.faces += [(L[i], L[i + 1], C[i + 1], C[i]), (C[i], C[i + 1], Rr[i + 1], Rr[i]),
                      (L[i], Lb[i], Lb[i + 1], L[i + 1]), (Rr[i], Rr[i + 1], Rb[i + 1], Rb[i])]
        buf.mats += [top, top, wall, wall]


def car_wheel(name, R, W, rim_in, side="R", design=None, location=(0, 0, 0), segs=36, n=48):
    """Car wheel: tyre with sidewall bulge and tread blocks (wheels._tyre), rim lip and
    barrel, and either an alloy face with explicit spokes over a dark drum (brake disc and
    caliper behind) or a pressed steel disc with vents and a centre cap.
    design keys (alloy): spokes, w_hub, w_rim (metres), twin (gap at the rim, 0 = single),
      bend (sideways sweep), dish, face (spoke top), wall (spoke sides), lip, cap, lugs, recess.
    design keys (steel): kind='steel', vents, cap_r, face, cap, lugs."""
    d = dict(kind="alloy", spokes=5, w_hub=0.05, w_rim=0.035, twin=0.0, bend=0.0, face="alloy",
             wall="alloy_dark", lip="alloy", cap="alloy_dark", lugs=4, dish=0.016, recess=0.07,
             ridge=0.004, hub=0.3)
    d.update(design or {})
    buf = MeshBuf()
    Rr = rim_in * 0.0254 / 2 + 0.012
    hw = W / 2
    _tyre(buf, R, W, Rr, segs, "car")
    lip_x = hw * 0.80
    if d["kind"] == "alloy":
        hub = Rr * d["hub"]
        xb = lip_x - d["recess"]
        rin = Rr - 0.018
        buf.polar([(Rr + 0.004, lip_x), (Rr - 0.006, lip_x - 0.001), (rin, lip_x - 0.012)], n,
                  lambda bi, k: d["lip"])
        buf.lathe([(lip_x - 0.012, rin), (xb, rin - 0.004), (-hw * 0.7, rin - 0.006)], n,
                  ["alloy_dark", "alloy_dark"])
        # dark drum back, brake disc and caliper seen through the windows
        buf.polar([(rin - 0.004, xb), (hub, xb)], n, lambda bi, k: "chassis")
        buf.polar([(Rr * 0.74, xb + 0.008), (Rr * 0.36, xb + 0.008)], 32, lambda bi, k: "alloy_dark")
        s0 = len(buf.verts)
        buf.box((xb + 0.024, Rr * 0.64, 0.0), (0.04, 0.07, 0.15), "chassis")
        buf.transform(s0, lambda p: _rot(p, math.radians(105)))
        dish = d["dish"]

        def xf(t):
            return lip_x - 0.006 - dish * math.sin(math.pi * min(1.0, t * 1.1)) - 0.006 * t
        ns = d["spokes"]
        for j in range(ns):
            a0 = 2 * math.pi * j / ns
            subs = (-1, 1) if d["twin"] > 0 else (0,)
            for s in subs:
                _spoke(buf, a0, hub * 0.92, rin + 0.004, d["w_hub"] / len(subs) * (1.15 if s else 1.0),
                       d["w_rim"], xf, xb, spread=s * d["twin"] / 2, ridge=d["ridge"],
                       top=d["face"], wall=d["wall"], bend=d["bend"])
        # hub face and centre cap
        buf.polar([(hub, xb), (hub, lip_x - 0.008), (hub * 0.62, lip_x - 0.004)], n // 2,
                  lambda bi, k: d["wall"] if bi == 0 else d["face"])
        buf.polar([(hub * 0.62, lip_x - 0.004), (hub * 0.5, lip_x + 0.002), (hub * 0.42, lip_x + 0.004)],
                  n // 2, lambda bi, k: d["cap"], centre=(lip_x + 0.005, d["cap"]))
        lug_r, lug_x = hub * 0.78, lip_x - 0.004
    else:
        cap_r = d.get("cap_r", Rr * 0.4)
        vents = d.get("vents", 0)
        rings = [(Rr + 0.004, lip_x), (Rr - 0.012, lip_x - 0.008), (Rr * 0.86, lip_x - 0.03),
                 (Rr * 0.74, lip_x - 0.024), (Rr * 0.62, lip_x - 0.01), (cap_r * 1.12, lip_x - 0.004),
                 (cap_r, lip_x + 0.006), (cap_r * 0.8, lip_x + 0.016), (cap_r * 0.45, lip_x + 0.022)]

        def fmat(bi, k):
            if bi >= 6:
                return d["cap"]
            if bi == 3 and vents and (k % (n // vents)) in (0, 1):
                return "trim_black"
            return d["face"]
        buf.polar(rings, n, fmat, centre=(lip_x + 0.024, d["cap"]))
        buf.lathe([(lip_x - 0.012, Rr - 0.014), (-hw * 0.7, Rr - 0.02), (-hw * 0.7, Rr * 0.3)], 24,
                  ["alloy_dark", "chassis"])
        lug_r, lug_x = cap_r * 1.12 * 0.0 + (cap_r + Rr * 0.62) / 2 * 0.0 + cap_r * 1.25, lip_x - 0.004
    lugs = d.get("lugs", 4)
    for k in range(lugs):
        a = 2 * math.pi * k / lugs + math.pi / max(lugs, 1)
        buf.box((lug_x + 0.008, lug_r * math.cos(a), lug_r * math.sin(a)), (0.016, 0.018, 0.018), "chrome")
    obj = buf.to_object(name, 35, mirror_x=(side == "L"))
    obj.location = location
    obj["steer"] = False
    obj["radius"] = round(R, 4)
    return obj


def four_wheels(v, axle_f, axle_r, track, R, W, rim_in, design, z=None, track_r=None, segs=36,
                rear=None):
    """rear: (R, W, rim_in) for a different rear tyre (the Nano)."""
    z = R - 0.006 if z is None else z
    for pos, y, steer in (("FL", axle_f, True), ("FR", axle_f, True), ("RL", axle_r, False),
                          ("RR", axle_r, False)):
        sd = pos[-1]
        tr = track if (steer or track_r is None) else track_r
        x = (-1 if sd == "L" else 1) * tr / 2
        r, w, ri = (R, W, rim_in) if (steer or rear is None) else rear
        zz = z if (steer or rear is None) else r - 0.006
        wh = car_wheel(pos, r, w, ri, side=sd, design=design, location=(x, y, zz), segs=segs)
        v.wheel(pos, wh, steer=steer)


# ---------------------------------------------------------------- body furniture

def door_mirror(v, at, length=0.2, height=0.12, depth=0.09, cap="slot_paint", base="trim_black",
                yaw=8.0, reach=0.05, blink=True, arm=False):
    """Door mirror on the right (+X), mirrored to the left. at: (x, y, z) of the base on
    the door at the window's front lower corner."""
    x, y, z = at
    hx = x + reach + length / 2
    parts = []
    if arm:
        parts.append((box("mirror_arm", (reach + 0.04, 0.04, 0.035), (x + (reach + 0.04) / 2, y, z + 0.01),
                          bevel=0.01, segments=1, mat=base), "keep"))
    else:
        parts.append((box("mirror_base", (0.06 + reach, 0.13, 0.06), (x + (reach + 0.06) / 2 - 0.02, y + 0.02, z),
                          bevel=0.018, segments=1, mat=base, taper=(0.8, 0.7)), "keep"))
    hz = z + height * 0.45
    head = box("mirror_head", (length, depth, height), (hx, y, hz), bevel=min(0.035, height * 0.3),
               segments=1, mat=cap, taper=(0.94, 0.86))
    parts.append((head, "decimate"))
    parts.append((box("mirror_glass", (length * 0.86, 0.006, height * 0.78), (hx + 0.004, y - depth / 2 - 0.001, hz),
                      bevel=0.003, segments=1, mat="chrome"), "drop"))
    parts.append((box("mirror_back", (length * 0.9, 0.004, height * 0.86), (hx + 0.004, y - depth / 2 + 0.003, hz),
                      bevel=0.002, segments=1, mat="trim_black"), "drop"))
    if blink:
        parts.append((box("mirror_blink", (length * 0.55, 0.016, 0.014),
                          (hx + length * 0.18, y + depth / 2 - 0.006, hz - height * 0.36),
                          bevel=0.004, segments=1, mat="slot_blinkR"), "drop"))
    for o, lod in parts:
        rotate(o, yaw, "Z", pivot=(x, y, z))
        for q in pair(o):
            v.body(q, lod)


def wipers(v, surf, pivots, length, angle, width=0.016):
    """Wiper arms and blades parked along the windscreen base, projected from above.
    pivots: [(x, y)] in plan; angle: blade direction in plan (degrees from +X)."""
    T = Frame.top(3.0)
    a = math.radians(angle)
    for k, (x0, y0) in enumerate(pivots):
        x1, y1 = x0 + length * math.cos(a), y0 + length * math.sin(a)
        v.body(strip(f"wiper_blade{k}", surf, T, [(x0 + 0.06 * math.cos(a), y0 + 0.06 * math.sin(a)), (x1, y1)],
                     width, "trim_black", offset=0.012, step=0.05), "drop")
        v.body(strip(f"wiper_arm{k}", surf, T, [(x0, y0), (x0 + 0.85 * length * math.cos(a),
                                                          y0 + 0.85 * length * math.sin(a) + 0.01)],
                     0.011, "trim_black", offset=0.024, step=0.05), "drop")
        v.body(cylinder(f"wiper_pivot{k}", 0.015, 0.03, tuple(on_surface(surf, T, x0, y0)[0]), axis="Z",
                        segments=8, mat="trim_black"), "drop")


def rear_wiper(v, surf, pts, width=0.016):
    """Rear wiper arm and blade lying on the rear glass, projected from behind.
    pts: [(u, z)] from the pivot to the blade tip in the rear frame."""
    R = Frame.rear(-4.0)
    v.body(strip("rwiper_blade", surf, R, pts, width, "trim_black", offset=0.012, step=0.05), "drop")
    v.body(cylinder("rwiper_pivot", 0.016, 0.03, tuple(on_surface(surf, R, pts[0][0], pts[0][1])[0]), axis="Y",
                    segments=8, mat="trim_black"), "drop")


def plate(v, surf, front, z, w=0.50, h=0.12, x=0.0, surround=True):
    """White number plate on a black holder, flat, tilted to the surface it sits on."""
    F = Frame.front(4.0) if front else Frame.rear(-4.0)
    loc, n = on_surface(surf, F, x if front else -x, z)
    tilt = math.degrees(math.atan2(n.z, abs(n.y)))
    s = 1 if front else -1
    parts = []
    if surround:
        parts.append(box("plate_holder", (w + 0.03, 0.012, h + 0.03), (0, 0, 0), bevel=0.004, segments=1,
                         mat="trim_black"))
    pl = box("plate_" + ("f" if front else "r"), (w, 0.008, h), (0, s * 0.008, 0), bevel=0.003, segments=1,
             mat="plate")
    parts.append(pl)
    for o in parts:
        rotate(o, -s * tilt, "X")
        move(o, loc.x, loc.y + s * 0.006, loc.z)
        v.body(o, "keep" if o is pl else "drop")


def interior(v, shell, front_y, rear_y, floor, dash, seats, rear_seat, steer, wheel_r=0.18):
    """Cabin hint: lining tub, dashboard, front seats with headrests, rear bench, steering
    wheel (right-hand drive). dash=(y, z, depth, height); seats=(y, z, x);
    rear_seat=(y, z, width); steer=(x, y, z)."""
    v.body(shell.inner_tub("tub", front_y, rear_y, inset=0.045, floor=floor, every=4), 0.2)
    dy, dz, dd, dh = dash
    v.body(box("dash", (1.40, dd, dh), (0, dy, dz), bevel=0.05, segments=1, mat="interior"), "drop")
    v.body(box("dash_top", (1.30, dd * 0.6, 0.03), (0, dy + dd * 0.12, dz + dh / 2 + 0.01), bevel=0.012,
               segments=1, mat="trim_black"), "drop")
    sy, sz, sx = seats
    for x in (sx, -sx):
        v.body(box("seat_c", (0.48, 0.50, 0.12), (x, sy, sz), bevel=0.04, segments=1, mat="interior"), "drop")
        back = box("seat_b", (0.48, 0.12, 0.60), (x, sy - 0.27, sz + 0.34), bevel=0.05, segments=1, mat="interior")
        rotate(back, -12, "X", pivot=(x, sy - 0.25, sz + 0.05))
        v.body(back, "drop")
        v.body(box("head_rest", (0.26, 0.09, 0.17), (x, sy - 0.40, sz + 0.75), bevel=0.04, segments=1,
                   mat="interior"), "drop")
    ry, rz, rw = rear_seat
    v.body(box("rear_seat", (rw, 0.48, 0.14), (0, ry, rz), bevel=0.05, segments=1, mat="interior"), "drop")
    rb = box("rear_back", (rw, 0.13, 0.56), (0, ry - 0.26, rz + 0.32), bevel=0.05, segments=1, mat="interior")
    rotate(rb, -15, "X", pivot=(0, ry - 0.24, rz + 0.05))
    v.body(rb, "drop")
    for x in (rw * 0.33, -rw * 0.33):
        v.body(box("rear_rest", (0.24, 0.08, 0.13), (x, ry - 0.36, rz + 0.66), bevel=0.03, segments=1,
                   mat="interior"), "drop")
    sx_, sy_, sz_ = steer
    prof = [(0.012 * math.cos(a), wheel_r + 0.014 * math.sin(a))
            for a in [2 * math.pi * k / 8 for k in range(9)]]
    wheel = lathe("steering", prof[::2], 14, mats="trim_black")
    rotate(wheel, 90, "Z")
    rotate(wheel, -62, "X")
    move(wheel, sx_, sy_, sz_)
    v.body(wheel, "drop")


# ---------------------------------------------------------------- grilles

def clip_line(p, d, poly):
    """Segments of the infinite line p + t d that lie inside polygon poly (2D)."""
    ts = []
    n = len(poly)
    for i in range(n):
        a, b = Vector(poly[i]), Vector(poly[(i + 1) % n])
        e = b - a
        den = d.x * e.y - d.y * e.x
        if abs(den) < 1e-12:
            continue
        w = a - Vector(p)
        t = (w.x * e.y - w.y * e.x) / den
        s = (w.x * d.y - w.y * d.x) / den
        if 0 <= s < 1:
            ts.append(t)
    ts.sort()
    return [(Vector(p) + d * ts[k], Vector(p) + d * ts[k + 1]) for k in range(0, len(ts) - 1, 2)]


def lattice(v, surf, frame, poly, name, pitch=0.05, angles=(35, -35), width=0.01, mat="trim_gloss",
            offset=0.01, inset=0.012, lod="drop", step=0.06):
    """Grille mesh: families of parallel bars at `angles` (degrees from +u), `pitch` apart,
    clipped to poly shrunk by `inset`, conformed to the surface."""
    cu = sum(p[0] for p in poly) / len(poly)
    cv = sum(p[1] for p in poly) / len(poly)
    span = max(max(abs(p[0] - cu), abs(p[1] - cv)) for p in poly) * 1.5
    inner = []
    for u, w in poly:
        dx, dy = u - cu, w - cv
        L = math.hypot(dx, dy) or 1.0
        inner.append((u - dx / L * inset, w - dy / L * inset))
    k = 0
    for ang in angles:
        a = math.radians(ang)
        d = Vector((math.cos(a), math.sin(a)))
        nrm = Vector((-d.y, d.x))
        m = int(span / pitch)
        for j in range(-m, m + 1):
            p = Vector((cu, cv)) + nrm * (j * pitch)
            for s0, s1 in clip_line(p, d, inner):
                if (s1 - s0).length < width * 1.5:
                    continue
                try:
                    o = strip(f"{name}{k}", surf, frame, [tuple(s0), tuple(s1)], width, mat, offset=offset,
                              step=step)
                except RuntimeError:
                    continue
                v.body(o, lod)
                k += 1


# ---------------------------------------------------------------- wheel arches

def _arch_loops(shell, wells, half):
    """Extra edge loops on the body sides round each well (just above the arch and at
    mid height), so the dark baked AO at the arch edge does not smear across the panel
    along long boolean triangles."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(shell.data)
    for (y, z, r) in wells:
        for zc in (z + r + 0.015, z + r + 0.06, z + r * 0.45):
            faces = [f for f in bm.faces
                     if abs(f.calc_center_median().y - y) < r + 0.06 and abs(f.normal.x) > 0.3
                     and abs(f.calc_center_median().z - zc) < 0.4]
            if not faces:
                continue
            edges = list({e for f in faces for e in f.edges})
            verts = list({v for f in faces for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=faces + edges + verts, plane_co=(0, 0, zc), plane_no=(0, 0, 1))
    bm.to_mesh(shell.data)
    bm.free()
    shell.data.update()


def arches(shell, wells, depth=0.30, segments=40, mat="trim_black", profile=None):
    """Boolean-cut wheel wells on both sides. wells: [(y, z, radius)]. profile: optional
    closed side-view outline [(dy, dz)] relative to (y, z) for a non-round (squared) arch,
    used in place of the circle (radius then only places the extra edge loops). Same idea as
    car.wheel_arches, but each cutter is a plain cylinder spanning from `depth` inside
    the widest point to well outside the body, so both sides cut the same way."""
    from .core import apply_modifiers
    import bpy
    half = car.shell_half_width(shell)
    _arch_loops(shell, wells, half)
    cutters = []
    for (y, z, r) in wells:
        for s in (1, -1):
            x0, x1 = s * (half - depth), s * (half + 1.0)
            if profile is None:
                cutters.append(cylinder("arch_cut", r, abs(x1 - x0), ((x0 + x1) / 2, y, z), axis="X",
                                        segments=segments, mat=mat, smooth_angle=None))
            else:
                cut = extrude_profile("arch_cut", [(y + dy, z + dz) for dy, dz in profile], abs(x1 - x0),
                                      "YZ", offset=(x0 + x1) / 2, mat=mat, smooth_angle=None)
                cutters.append(cut)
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


# ---------------------------------------------------------------- SUV furniture

def arch_trim(v, surf, y, z, r, width=0.06, mat="trim_black", a0=-12.0, a1=192.0, raise_=0.008,
              lod="decimate"):
    """Cladding round a wheel arch on both sides: a band just outside the arch edge."""
    S = Frame.side(3.0, right=True)
    rr = r + width / 2 - 0.004
    pts = [(y + rr * math.cos(math.radians(a)), z + rr * math.sin(math.radians(a)))
           for a in [a0 + (a1 - a0) * k / 20 for k in range(21)]]
    from .shapes import patch as _patch  # noqa: F401
    o = strip("arch_trim", surf, S, pts, width, mat, offset=0.002 + raise_, step=0.05)
    for q in pair(o):
        v.body(q, lod)


def arc_pts(y, z, r, a0=-6.0, a1=186.0, n=18):
    """Points round a circular wheel-arch edge in side view, rear-bottom to front-bottom
    when a0 < a1 (angles from +Y, counter-clockwise seen from +X)."""
    return [(y + r * math.cos(math.radians(a)), z + r * math.sin(math.radians(a)))
            for a in [a1 + (a0 - a1) * k / n for k in range(n + 1)]]


def arch_flare(v, surf, edge, centre, width=0.07, thick=0.022, mat="trim_black", lip=0.035,
               name="arch_flare", lod="decimate"):
    """Raised moulding round a wheel arch on both sides (cladding or a body-colour flare).
    edge: side-view polyline (y, z) along the arch opening; centre: a point inside the
    opening, used to orient the band outward. Each section runs from the body surface
    `width` out from the edge, up `thick` off the body, to the edge, then turns in `lip`
    towards the wheel, so the moulding reads as a solid lip from the side and in 3/4."""
    import bmesh
    from .core import bm_object
    S = Frame.side(3.0, right=True)
    cy, cz = centre
    secs = []
    for k, (y, z) in enumerate(edge):
        a = Vector(edge[max(0, k - 1)])
        b = Vector(edge[min(len(edge) - 1, k + 1)])
        t = (b - a).normalized()
        nrm = Vector((-t.y, t.x))
        if nrm.dot(Vector((y - cy, z - cz))) < 0:
            nrm = -nrm
        pts = []
        for d in (width, width * 0.55, 0.012):
            q = Vector((y, z)) + nrm * d
            p, dv = S.ray(q.x, q.y)
            loc, n = surf.hit(p, dv, 1.5)
            if loc is None:
                break
            if n.dot(dv) > 0:
                n = -n
            pts.append((loc, n))
        if len(pts) < 3:
            secs.append(None)
            continue
        (l0, n0), (l1, n1), (l2, n2) = pts
        e = Vector((l2.x, y, z))
        ring = [l0 + n0 * 0.002, l1 + n1 * (thick * 0.8), l2 + n2 * thick,
                Vector((e.x + thick, e.y, e.z)), Vector((e.x + thick - lip * 0.3, e.y - nrm.x * 0.004, e.z - nrm.y * 0.004)),
                Vector((e.x - lip, e.y - nrm.x * 0.006, e.z - nrm.y * 0.006))]
        secs.append(ring)
    bm = bmesh.new()
    prev = None
    for ring in secs:
        if ring is None:
            prev = None
            continue
        cur = [bm.verts.new(p) for p in ring]
        if prev is not None:
            for i in range(len(cur) - 1):
                bm.faces.new((prev[i], prev[i + 1], cur[i + 1], cur[i]))
        prev = cur
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.x * f.calc_area() for f in bm.faces) < 0:
        for f in bm.faces:
            f.normal_flip()
    o = bm_object(name, bm, mat, smooth_angle=50)
    for q in pair(o):
        v.body(q, lod)
    return o


def roof_rails(v, surf, x, y0, y1, height=0.05, width=0.034, feet=(0.0, 1.0), mat="alloy",
               foot_mat="trim_black", lod="decimate"):
    """Roof rails on both sides: a bar `height` above the roof from y0 (front) to y1
    (rear), standing on feet at the given fractions of its length."""
    T = Frame.top(4.0)
    pts = [(x, lerp(y0, y1, t / 12)) for t in range(13)]
    bar = [(px - width / 2, py) for px, py in pts] + [(px + width / 2, py) for px, py in reversed(pts)]
    o = patch("rail_bar", surf, T, bar, mat, offset=height - 0.014, raise_=0.014, density=0.15)
    for q in pair(o):
        v.body(q, lod)
    for f in feet:
        yf = lerp(y0, y1, f) + (0.05 if f < 0.5 else -0.05)
        foot = [(x - width * 0.6, yf - 0.06), (x + width * 0.6, yf - 0.06), (x + width * 0.6, yf + 0.06),
                (x - width * 0.6, yf + 0.06)]
        o = patch("rail_foot", surf, T, foot, foot_mat, offset=0.002, raise_=height - 0.012, density=0.08)
        for q in pair(o):
            v.body(q, "drop")
