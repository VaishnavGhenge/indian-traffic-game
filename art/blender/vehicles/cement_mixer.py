"""Indian transit mixer (RMC truck) on a 6x4 tipper-style chassis: white forward-control
cab in the style of a current Tata or Ashok Leyland heavy cab, water tank behind the cab,
front drive pedestal and gearbox, an egg-shaped drum tilted 13 degrees with two painted
helical bands over the blade welds, a track ring on two rear rollers, hopper with the
feed and swing-down discharge chutes, ladder and platform, rear tandem with dual wheels.
Built at the TD_VEHICLE_SPECS size (8.1 x 2.52 x 3.4 m, wheelbase 4.4 m to the bogie).

The drum is its own node ("drum"), see build_drum()."""

import math

import lib
from lib import Frame, Matrix, Vector
from lib import heavy_parts as hp

KIND = "cement_mixer"

HALF_L = 4.05
AXLE_F = 2.95
BOGIE = AXLE_F - 4.4
AXLE_R1, AXLE_R2 = BOGIE + 0.675, BOGIE - 0.675
TYRE_R, TYRE_W = 0.52, 0.28
TRACK_F, TRACK_R = 2.02, 1.84

CAB_FRONT, CAB_REAR = 3.985, 2.00
GLASS_Z = (1.88, 2.56)
FRAME_Z = (1.84, 2.60)
RAIL_Z = (0.85, 1.11)      # chassis rails
SUB_Z = (1.11, 1.27)       # mixer subframe on top of the rails

# drum: nose (drive flange) at DRUM_NOSE, axis rising towards the rear
TILT = 13.0
DRUM_NOSE = Vector((0.0, 0.95, 1.93))
DRUM_LEN = 4.25
AX = Vector((0.0, -math.cos(math.radians(TILT)), math.sin(math.radians(TILT))))   # nose -> mouth
TRACK_T = 0.74

# z, front y, rear y, half width, front corner radius, rear corner radius
CAB_LEVELS = [
    (0.80, 3.955, CAB_REAR, 1.17, 0.10, 0.04),
    (0.95, 3.970, CAB_REAR, 1.20, 0.12, 0.04),
    (1.40, 3.980, CAB_REAR, 1.215, 0.13, 0.04),
    (1.84, 3.985, CAB_REAR, 1.22, 0.14, 0.04),
    (1.88, 3.980, CAB_REAR, 1.22, 0.14, 0.04),
    (2.22, 3.920, CAB_REAR, 1.215, 0.15, 0.04),
    (2.56, 3.860, CAB_REAR, 1.21, 0.16, 0.05),
    (2.60, 3.852, CAB_REAR, 1.205, 0.165, 0.05),
    (2.80, 3.810, CAB_REAR + 0.01, 1.19, 0.19, 0.06),
    (2.92, 3.750, CAB_REAR + 0.03, 1.15, 0.23, 0.08),
    (2.98, 3.660, CAB_REAR + 0.08, 1.08, 0.27, 0.10),
    (3.00, 3.550, CAB_REAR + 0.14, 0.98, 0.30, 0.10),
]
XBREAKS = [0.45, 0.85, 1.02, 1.06]
YBREAKS = [3.60, 3.56, 2.56, 2.52, 2.30]


def cab_levels(inset=0.0):
    return [(z, f - inset, r + inset, hw - inset, rf, rr) for z, f, r, hw, rf, rr in CAB_LEVELS]


def cab_material(i, j, c, n):
    gz = GLASS_Z[0] < c.z < GLASS_Z[1]
    fz = FRAME_Z[0] < c.z < FRAME_Z[1]
    ax = abs(c.x)
    if n.y > 0.7:
        if gz and ax < 1.02:
            return "glass"
        if fz and ax < 1.06:
            return "trim_black"
        return "paint_white"
    if abs(n.x) > 0.7:
        if gz and 2.56 < c.y < 3.56:
            return "glass"
        if fz and 2.52 < c.y < 3.60:
            return "trim_black"
        return "paint_white"
    if n.z < -0.7:
        return "chassis"
    return "paint_white"


def build_cab(v):
    rings = hp.body_levels(cab_levels(), XBREAKS, YBREAKS, n=3)
    cab = lib.loft("cab", rings, hp.outward(cab_material), smooth_angle=30, cap_mats=("chassis", "paint_white"))
    lib.car.wheel_arches(cab, [(AXLE_F, TYRE_R, TYRE_R + 0.10)], depth=0.45, segments=32)
    lib.smooth(cab, 30)
    v.body(cab)
    tub = lib.loft("cab_tub", hp.body_levels(cab_levels(0.05)[2:-1], XBREAKS, YBREAKS, n=3), "interior",
                   smooth_angle=40, cap_mats=("interior", "interior"))
    tub.data.flip_normals()
    v.body(tub, 0.2)
    return cab


def cab_details(v, surf):
    F = Frame.front(4.6)
    # grille: black panel with three grey bars, blank badge plinth
    v.body(lib.patch("grille", surf, F, hp.rect(-0.80, 1.16, 0.80, 1.76, 0.05), "trim_black", offset=0.003,
                     raise_=0.014, density=0.12), "decimate")
    for z in (1.30, 1.45, 1.60):
        v.body(lib.strip("grille_bar", surf, F, [(-0.74, z), (0.74, z)], 0.045, "plastic_grey", offset=0.02,
                         step=0.3), "drop")
    v.body(lib.strip("grille_chrome", surf, F, [(-0.80, 1.79), (0.80, 1.79)], 0.03, "chrome", offset=0.004,
                     step=0.3), "keep")
    v.body(lib.patch("badge", surf, F, hp.rect(-0.16, 1.66, 0.16, 1.72, 0.02), "chrome", offset=0.022,
                     raise_=0.006, density=0.06), "drop")
    # windscreen seal, wipers, sun visor in the fleet colour
    v.body(lib.strip("ws_seal", surf, F, lib.rounded_poly([(-1.03, 1.875), (1.03, 1.875), (1.03, 2.565),
                                                           (-1.03, 2.565)], 0.06, 3),
                     0.03, "rubber", offset=0.004, step=0.1, closed=True), "drop")
    for x0 in (-0.45, 0.25):
        wp = lib.box("wiper", (0.62, 0.02, 0.02), (x0 + 0.31, 3.99, 1.92), mat="trim_black")
        lib.rotate(wp, 12, "Y", pivot=(x0, 3.99, 1.92))
        v.body(wp, "drop")
    visor = lib.box("visor", (2.22, 0.30, 0.05), (0, 3.95, 2.70), bevel=0.015, segments=1, mat="slot_paint")
    lib.rotate(visor, -8, "X", pivot=(0, 3.86, 2.70))
    v.body(visor, "keep")
    # fleet-colour band along the cab sides and across the front below the grille
    for q in lib.pair(lib.strip("cab_band", surf, Frame.side(2.0, right=True), [(2.02, 1.40), (3.86, 1.40)],
                                0.12, "slot_paint", offset=0.003, step=0.25)):
        v.body(q, "keep")
    v.body(lib.strip("front_band", surf, F, [(-1.12, 1.06), (1.12, 1.06)], 0.10, "slot_paint", offset=0.003,
                     step=0.25), "keep")
    # door shut lines, handles, steps behind the wheel, side repeaters
    S = Frame.side(2.0, right=True)
    door = [(2.46, 0.98), (2.46, 2.64), (3.70, 2.64), (3.70, 1.18), (3.62, 0.98)]
    for q in lib.pair(lib.strip("door_gap", surf, S, door, 0.008, "trim_black", offset=0.002, step=0.1,
                                closed=True)):
        v.body(q, "drop")
    for q in lib.pair(lib.box("handle", (0.03, 0.18, 0.04), (1.228, 2.62, 1.72), bevel=0.008, segments=1,
                              mat="trim_black")):
        v.body(q, "drop")
    for z in (0.50, 0.86):
        for q in lib.pair(lib.box("step", (0.36, 0.26, 0.04), (1.02, 2.17, z), bevel=0.01, segments=1,
                                  mat="steel_bare")):
            v.body(q, "drop")
    for q in lib.pair(lib.box("step_hanger", (0.04, 0.22, 0.40), (1.18, 2.17, 0.68), mat="chassis",
                              smooth_angle=None)):
        v.body(q, "drop")
    for q in lib.pair(hp.tube("grab", [(1.23, 2.05, 1.05), (1.25, 2.04, 1.30), (1.25, 2.04, 2.30),
                                       (1.23, 2.05, 2.45)], 0.016, "steel_bare", segs=6)):
        v.body(q, "drop")
    for q in lib.pair(lib.patch("repeater", surf, S, hp.rect(3.70, 1.56, 3.82, 1.62, 0.02), "slot_blinkR",
                                offset=0.003, raise_=0.01, density=0.05)):
        v.body(q, "drop")
    # mirrors on tubular arms from the A-pillar: main and wide-angle
    for q in lib.pair(hp.tube("mirror_arm", [(1.20, 3.74, 2.45), (1.26, 3.74, 2.42), (1.26, 3.72, 1.86)],
                              0.014, "trim_black", segs=6)):
        v.body(q, "drop")
    for z, h in ((2.20, 0.36), (1.93, 0.16)):
        head = lib.box("mirror", (0.05, 0.20, h), (1.265, 3.70, z), bevel=0.012, segments=1, mat="trim_black")
        glass = lib.box("mirror_glass", (0.006, 0.17, h - 0.04), (1.238, 3.70, z), mat="chrome",
                        smooth_angle=None)
        for o in (head, glass):
            for q in lib.pair(o):
                v.body(q, "decimate" if o is head else "drop")
    # air intake snorkel behind the cab on the right
    v.body(hp.tube("air_intake", [(1.02, 1.93, 1.15), (1.02, 1.93, 2.55), (1.00, 2.02, 2.80)], 0.09,
                   "trim_black", segs=12), "decimate")
    v.body(lib.cylinder("intake_cap", 0.12, 0.16, (1.00, 2.05, 2.86), axis="Z", segments=12, mat="trim_black",
                        bevel=0.02), "drop")
    # roof marker lamps
    for x in (-0.6, 0.6):
        v.body(lib.box("marker", (0.12, 0.05, 0.05), (x, 3.62, 3.01), bevel=0.01, segments=1,
                       mat="reflector_amber"), "drop")


def front_end(v):
    # bumper with the headlamps, indicators and fog lamps set into it
    v.body(lib.box("bumper", (2.42, 0.24, 0.50), (0, 3.92, 0.78), bevel=0.03, segments=1, mat="plastic_grey"),
           "keep")
    v.body(lib.box("bumper_lip", (2.30, 0.20, 0.06), (0, 3.92, 0.52), mat="trim_black", smooth_angle=None),
           "keep")
    lamps = [
        lib.box("head_house", (0.42, 0.03, 0.20), (0.80, 4.045, 0.87), bevel=0.01, segments=1, mat="trim_black"),
        lib.box("head", (0.38, 0.012, 0.16), (0.80, 4.062, 0.87), bevel=0.004, segments=1, mat="slot_head"),
        lib.cylinder("head_proj", 0.055, 0.02, (0.72, 4.068, 0.87), axis="Y", segments=12, mat="chrome"),
        lib.cylinder("head_proj2", 0.055, 0.02, (0.89, 4.068, 0.87), axis="Y", segments=12, mat="chrome"),
        lib.box("blink_house", (0.16, 0.03, 0.20), (1.10, 4.04, 0.87), bevel=0.01, segments=1, mat="trim_black"),
        lib.box("blink_f", (0.13, 0.012, 0.16), (1.10, 4.056, 0.87), bevel=0.004, segments=1, mat="slot_blinkR"),
        lib.cylinder("fog", 0.06, 0.03, (0.80, 4.045, 0.64), axis="Y", segments=14, mat="lamp_clear"),
        lib.cylinder("fog_ring", 0.075, 0.02, (0.80, 4.035, 0.64), axis="Y", segments=14, mat="trim_black"),
    ]
    for o in lamps:
        keep = o.name.startswith(("head", "blink_f")) and "proj" not in o.name and "house" not in o.name
        for q in lib.pair(o):
            v.body(q, "keep" if keep else "drop")
    for q in hp.plate("plate_f", (0, 4.035, 0.64), facing=1, size=(0.50, 0.12)):
        v.body(q, "drop" if q.name.startswith("plate_f_back") else "keep")
    for x in (-0.45, 0.45):
        v.body(lib.box("tow_hook", (0.07, 0.10, 0.10), (x, 4.0, 0.47), mat="chassis"), "drop")


def cab_interior(v):
    v.body(lib.box("dash", (2.1, 0.40, 0.32), (0, 3.66, 1.70), bevel=0.04, segments=1, mat="interior"), "drop")
    for x, w in ((0.62, 0.55), (-0.45, 1.0)):
        for o in hp.seat("cab_seat", x, 2.55, 1.05, width=w, facing=1, high=True, cushion="interior",
                         back="interior"):
            v.body(o, "drop")
    wheel = lib.lathe("steering", [(0.014 * math.cos(a), 0.23 + 0.016 * math.sin(a))
                                   for a in [2 * math.pi * k / 6 for k in range(7)]], 16, mats="trim_black")
    lib.rotate(wheel, 90, "Z")
    lib.rotate(wheel, -35, "X")
    lib.move(wheel, 0.62, 3.25, 1.98)
    v.body(wheel, "drop")


def chassis(v):
    for x in (-0.43, 0.43):
        v.body(lib.box("rail", (0.09, 7.55, RAIL_Z[1] - RAIL_Z[0]), (x, -0.13, sum(RAIL_Z) / 2), mat="chassis",
                       smooth_angle=None), "keep")
        v.body(lib.box("subframe", (0.13, 5.05, SUB_Z[1] - SUB_Z[0]), (x * 1.04, -1.05, sum(SUB_Z) / 2),
                       mat="chassis", smooth_angle=None), "keep")
    for y in (3.55, 1.95, 0.55, -0.80, -2.15, -3.40):
        v.body(lib.box("cross", (0.86, 0.10, 0.18), (0, y, 0.95), mat="chassis", smooth_angle=None), "drop")
    v.body(lib.box("engine", (0.80, 1.35, 0.55), (0, 3.15, 0.75), bevel=0.05, segments=1, mat="chassis"), "drop")
    v.body(lib.box("gearbox_main", (0.45, 0.75, 0.40), (0, 2.15, 0.75), bevel=0.04, segments=1, mat="chassis"),
           "drop")
    v.body(lib.cylinder("prop", 0.05, 3.1, (0, 0.30, 0.66), axis="Y", segments=8, mat="chassis"), "drop")
    v.body(lib.cylinder("prop2", 0.045, 1.35, (0, BOGIE, 0.60), axis="Y", segments=8, mat="chassis"), "drop")
    # axles, diffs, springs (front leaves, rear bogie)
    v.body(lib.box("axle_f", (1.80, 0.11, 0.13), (0, AXLE_F, TYRE_R - 0.06), mat="chassis", smooth_angle=None),
           "drop")
    for y in (AXLE_R1, AXLE_R2):
        v.body(lib.cylinder("axle_r", 0.09, 1.50, (0, y, TYRE_R), axis="X", segments=10, mat="chassis"), "drop")
        v.body(lib.cylinder("diff", 0.21, 0.32, (0, y, TYRE_R), axis="Y", segments=12, mat="chassis"), "drop")
    for x in (-0.43, 0.43):
        # leaf spring packs: each leaf shorter than the one above it
        for k in range(5):
            v.body(lib.box("leaf_f", (0.09, 1.40 - k * 0.22, 0.022), (x, AXLE_F, 0.80 - k * 0.026), mat="chassis",
                           smooth_angle=None), "drop")
        for k in range(6):
            v.body(lib.box("leaf_r", (0.10, 1.70 - k * 0.22, 0.026), (x, BOGIE, 0.80 - k * 0.03), mat="chassis",
                           smooth_angle=None), "drop")
        for y in (AXLE_F - 0.08, AXLE_F + 0.08, BOGIE - 0.08, BOGIE + 0.08):
            v.body(lib.box("u_bolt", (0.13, 0.025, 0.22), (x, y, 0.70), mat="steel_bare", smooth_angle=None), "drop")
        v.body(lib.box("trunnion", (0.18, 0.30, 0.30), (x * 1.1, BOGIE, 0.74), mat="chassis", smooth_angle=None),
               "drop")
        v.body(hp.tube("shock", [(x * 1.15, AXLE_F - 0.25, 0.55), (x * 1.18, AXLE_F - 0.32, 0.98)], 0.035,
                       "chassis", segs=8), "drop")
        v.body(lib.box("front_flap", (0.30, 0.012, 0.40), (x / 0.43 * 1.00, AXLE_F - 0.62, 0.45), mat="rubber",
                       smooth_angle=None), "drop")
    # brake chambers behind every axle
    for y in (AXLE_F, AXLE_R1, AXLE_R2):
        for x in (-0.62, 0.62):
            v.body(lib.cylinder("brake_chamber", 0.08, 0.12, (x, y - 0.22, TYRE_R + 0.05), axis="Y", segments=12,
                                mat="chassis"), "drop")
    # fuel tank (left), air tanks and battery box (right)
    v.body(lib.box("fuel_tank", (0.52, 0.90, 0.52), (-0.86, 1.30, 0.80), bevel=0.06, segments=2,
                   mat="steel_bare"), "decimate")
    for y in (1.05, 1.55):
        v.body(lib.box("tank_strap", (0.56, 0.04, 0.56), (-0.86, y, 0.80), bevel=0.02, segments=1,
                       mat="chassis"), "drop")
    v.body(lib.cylinder("fuel_cap", 0.05, 0.04, (-0.80, 1.55, 1.07), segments=10, mat="chrome"), "drop")
    for z in (0.70, 0.98):
        v.body(lib.cylinder("air_tank", 0.13, 0.80, (0.80, 1.40, z), axis="Y", segments=14, mat="chassis",
                            bevel=0.03), "decimate")
    v.body(lib.box("battery", (0.42, 0.55, 0.38), (0.82, 0.45, 0.86), bevel=0.02, segments=1, mat="chassis"),
           "drop")
    v.body(lib.cylinder("muffler", 0.14, 0.70, (0.80, 2.35, 0.72), axis="Y", segments=12, mat="steel_bare"),
           "drop")
    # side under-run guard between the front wheel and the bogie
    y0, y1 = 2.18, -0.15
    for side in (1, -1):
        for z in (0.48, 0.78):
            v.body(lib.box("sideguard", (0.05, y0 - y1, 0.11), (side * 1.16, (y0 + y1) / 2, z), bevel=0.01,
                           segments=1, mat="livery_yellow"), "decimate")
        for y in (1.95, 0.95, 0.05):
            v.body(lib.box("guard_bracket", (0.72, 0.06, 0.06), (side * 0.80, y, 0.78), mat="chassis",
                           smooth_angle=None), "drop")
            v.body(lib.box("guard_post", (0.06, 0.06, 0.36), (side * 1.13, y, 0.64), mat="chassis",
                           smooth_angle=None), "drop")
    # rear mudguards over the tandem, mudflaps behind it
    for side in (1, -1):
        xc = side * TRACK_R / 2
        y_a, y_b = AXLE_R1 + 0.72, AXLE_R2 - 0.72
        v.body(lib.box("guard_top", (0.66, y_a - y_b - 0.30, 0.03), (xc, (y_a + y_b) / 2, 1.17), mat="trim_black",
                       smooth_angle=None), "keep")
        for ya, sgn in ((y_a, 1), (y_b, -1)):
            g = lib.box("guard_end", (0.66, 0.03, 0.42), (xc, ya - sgn * 0.12, 1.00), mat="trim_black",
                        smooth_angle=None)
            lib.rotate(g, sgn * 40, "X", pivot=(xc, ya - sgn * 0.15, 1.17))
            v.body(g, "keep")
        v.body(lib.box("guard_lip", (0.025, y_a - y_b - 0.30, 0.16), (xc + side * 0.33, (y_a + y_b) / 2, 1.10),
                       mat="trim_black", smooth_angle=None), "keep")
        v.body(lib.box("guard_stay", (0.60, 0.05, 0.05), (side * 0.75, BOGIE, 1.15), mat="chassis",
                       smooth_angle=None), "drop")
        v.body(lib.box("mudflap", (0.60, 0.012, 0.62), (xc, AXLE_R2 - 0.68, 0.60), mat="rubber", smooth_angle=None),
               "keep")
        v.body(lib.box("flap_refl", (0.44, 0.006, 0.05), (xc, AXLE_R2 - 0.687, 0.40), mat="reflector_amber",
                       smooth_angle=None), "drop")


def drum_point(t, r=0.0, ang=0.0):
    """World point on the drum at axial fraction t, radius r and angle ang (0 = +X,
    90 = up, measured in the drum's cross-section)."""
    up = AX.cross(Vector((1, 0, 0))).normalized()
    if up.z < 0:
        up = -up
    a = math.radians(ang)
    return DRUM_NOSE + AX * (t * DRUM_LEN) + (Vector((1, 0, 0)) * math.cos(a) + up * math.sin(a)) * r


DRUM_KEYS = [(0.0, 0.30), (0.02, 0.50), (0.05, 0.67), (0.09, 0.80), (0.14, 0.89), (0.20, 0.95), (0.30, 0.985),
             (0.40, 0.965), (0.50, 0.905), (0.60, 0.82), (0.70, 0.725), (0.80, 0.625), (0.90, 0.525),
             (1.00, 0.425)]
DRUM_R = lib.Curve(DRUM_KEYS)
SEAMS = (0.12, 0.30, 0.50, 0.86)
TRACK_W = 0.03


def build_drum(v):
    """Drum mesh around its local Y axis (nose at +Y), origin at mid-length on the
    axis, tilted by the node rotation. Two painted helical bands (paint_white) wind
    once round the drum over the blade welds, with a raised weld bead along each."""
    N = 48
    turns = 1.0
    t0, t1 = TRACK_T - TRACK_W / 2, TRACK_T + TRACK_W / 2
    # (t, r, material of the band from this ring to the next)
    prof = []
    for k in range(41):
        t = k / 40
        if any(abs(t - s) < 0.009 for s in SEAMS) or t0 - 0.012 < t < t1 + 0.012:
            continue
        prof.append((t, DRUM_R(t), "drum"))
    for s in SEAMS:   # weld seams between the drum sections
        prof += [(s - 0.005, DRUM_R(s - 0.005), "drum"), (s, DRUM_R(s) + 0.012, "drum"),
                 (s + 0.005, DRUM_R(s + 0.005), "drum")]
    # track ring the rear rollers run on
    prof += [(t0, DRUM_R(t0), "chassis"), (t0 + 0.0005, DRUM_R(t0) + 0.07, "steel_bare"),
             (t1 - 0.0005, DRUM_R(t1) + 0.07, "chassis"), (t1, DRUM_R(t1), "drum")]
    prof.sort(key=lambda p: p[0])
    prof[-1] = (1.0, DRUM_R(1.0), "steel_bare")
    nose = [(-0.03, 0.0, "chassis"), (-0.03, 0.27, "chassis")]
    mouth = [(1.008, 0.445, "steel_bare"), (1.016, 0.445, "steel_bare"), (1.016, 0.37, "trim_black"),
             (0.95, 0.36, "trim_black"), (0.92, 0.0, "trim_black")]
    full = nose + prof + mouth

    half = DRUM_LEN / 2
    verts, faces, mats = [], [], []
    rings = []
    for t, r, _ in full:
        y = half - t * DRUM_LEN
        if r <= 1e-6:
            rings.append([len(verts)])
            verts.append(Vector((0.0, y, 0.0)))
            continue
        phase = 2 * math.pi * turns * t
        ring = []
        for k in range(N):
            a = 2 * math.pi * k / N + phase
            painted = 0.03 < t < 0.995
            rr = r * (1.008 if painted and k % (N // 2) == 0 else 1.0)
            ring.append(len(verts))
            verts.append(Vector((rr * math.cos(a), y, rr * math.sin(a))))
        rings.append(ring)
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        band = full[i][2]
        t_mid = (full[i][0] + full[i + 1][0]) / 2
        for k in range(N):
            k2 = (k + 1) % N
            if band == "drum":
                m = "paint_white" if (k % (N // 2)) < 5 and 0.03 < t_mid < 0.995 else "slot_paint"
            else:
                m = band
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                faces.append((a[0], b[k2], b[k]))
            elif len(b) == 1:
                faces.append((a[k], a[k2], b[0]))
            else:
                faces.append((a[k], a[k2], b[k2], b[k]))
            mats.append(m)
    drum = lib.mesh_object("drum", verts, faces, mats, smooth_angle=None)
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(drum.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(drum.data)
    bm.free()
    lib.smooth(drum, 32)

    mid = drum_point(0.5)
    drum.location = mid
    # glTF: x, z, -y of Blender. Axis from nose to mouth (rear and up).
    ax_gltf = (AX.x, AX.z, -AX.y)
    hp.spin_node(v, drum, "drum", ax_gltf, (0.0, 0.0, 1.0), rotation_x_deg=-TILT)
    # drum top line, for the height budget (the hopper sets the overall height)
    top = max(drum_point(t, DRUM_R(t) + (0.07 if abs(t - TRACK_T) < 0.02 else 0.012), 90).z
              for t in [k / 100 for k in range(101)])
    print(f"DRUM top z {top:.3f}, belly z {min(drum_point(t, DRUM_R(t), -90).z for t in [k / 100 for k in range(101)]):.3f}")
    return drum


def drum_support(v):
    # front pedestal: A-frame plates from the subframe to the gearbox under the drum nose
    gb_c = drum_point(-0.08)
    ped = lib.extrude_profile("pedestal", [(-0.58, SUB_Z[1]), (0.58, SUB_Z[1]), (0.30, gb_c.z - 0.22),
                                           (-0.30, gb_c.z - 0.22)], 0.14, "XZ", offset=gb_c.y + 0.10,
                              mat="chassis", bevel=0.01, segments=1)
    v.body(ped, "keep")
    for x in (-0.5, 0.5):
        g = lib.extrude_profile("ped_gusset", [(gb_c.y + 0.17, SUB_Z[1]), (gb_c.y - 0.45, SUB_Z[1]),
                                               (gb_c.y + 0.03, gb_c.z - 0.30)], 0.03, "YZ", offset=x * 0.8,
                                mat="chassis")
        v.body(g, "drop")
    gb = lib.cylinder("gearbox", 0.27, 0.30, (0, 0, 0), axis="Y", segments=18, mat="plastic_grey", bevel=0.02)
    lib.rotate(gb, -TILT, "X")
    lib.move(gb, *gb_c)
    v.body(gb, "decimate")
    motor = lib.cylinder("hyd_motor", 0.12, 0.26, (0, 0, 0), axis="Y", segments=12, mat="chassis")
    lib.rotate(motor, -TILT, "X")
    lib.move(motor, *(drum_point(-0.15) + Vector((0.12, 0, -0.05))))
    v.body(motor, "drop")
    for dx in (0.08, 0.16):
        v.body(hp.tube("hose", [drum_point(-0.15) + Vector((dx + 0.08, 0.0, -0.08)),
                                Vector((dx + 0.28, 1.45, 1.60)), Vector((dx + 0.35, 2.0, 1.05)),
                                Vector((dx + 0.30, 2.6, 0.85))], 0.02, "rubber", segs=6), "drop")
    v.body(lib.box("oil_tank", (0.36, 0.55, 0.42), (-0.82, 0.45, 1.05), bevel=0.03, segments=1,
                   mat="chassis"), "decimate")
    v.body(lib.cylinder("oil_filter", 0.07, 0.22, (-0.82, 0.45, 1.36), segments=12, mat="steel_bare"), "drop")
    v.body(lib.cylinder("water_pump", 0.09, 0.24, (0.70, 0.20, 1.02), axis="Y", segments=12, mat="steel_bare"),
           "drop")
    for dx in (0.0, 0.06):
        v.body(hp.tube("oil_line", [(-0.62 - dx, 0.45, 1.20), (-0.55 - dx, 0.9, 1.30), (-0.30 - dx, 1.25, 1.55)],
                       0.018, "rubber", segs=6), "drop")
    # water tank across the frame behind the cab, on two saddles
    v.body(lib.cylinder("water_tank", 0.25, 1.66, (0, 1.72, 1.66), axis="X", segments=24, mat="paint_white",
                        bevel=0.05), "decimate")
    for x in (-0.55, 0.55):
        v.body(lib.box("tank_band", (0.05, 0.54, 0.54), (x, 1.72, 1.66), bevel=0.02, segments=1, mat="chassis"),
               "drop")
        v.body(lib.box("tank_saddle", (0.14, 0.40, 0.20), (x, 1.72, 1.40), mat="chassis", smooth_angle=None), "drop")
    v.body(lib.cylinder("tank_cap", 0.07, 0.06, (0.4, 1.72, 1.92), segments=12, mat="trim_black"), "drop")
    # rear rollers under the track ring, on a frame from the subframe
    rt = DRUM_R(TRACK_T) + 0.07
    for side in (1, -1):
        ang = -90 + side * 38
        c = drum_point(TRACK_T, rt + 0.11, ang)
        roll = lib.cylinder("roller", 0.11, 0.16, (0, 0, 0), axis="Y", segments=16, mat="steel_bare")
        lib.rotate(roll, -TILT, "X")
        lib.move(roll, *c)
        v.body(roll, "decimate")
        hub = lib.box("roller_bracket", (0.10, 0.30, 0.20), (c.x + side * 0.08, c.y, c.z - 0.05), mat="chassis",
                      smooth_angle=None)
        v.body(hub, "drop")
        foot_f = Vector((side * 0.47, c.y + 0.55, SUB_Z[1]))
        foot_r = Vector((side * 0.47, c.y - 0.55, SUB_Z[1]))
        top = Vector((c.x + side * 0.10, c.y, c.z - 0.12))
        for foot in (foot_f, foot_r):
            v.body(hp.tube("roller_leg", [foot, top], 0.06, "chassis", segs=6), "keep")
        v.body(lib.box("roller_beam", (0.12, 1.20, 0.10), (side * 0.47, c.y, SUB_Z[1] + 0.05), mat="chassis",
                       smooth_angle=None), "drop")


def hopper(v):
    """Hopper over the mouth, the fixed feed chute, the collector and the swing-down
    discharge chute (stowed hanging at the rear), the rear frame, ladder and platform."""
    mouth = drum_point(1.0)
    yc = mouth.y - 0.30
    levels = [  # (z, front y, rear y, half width, radius)
        (mouth.z + 0.10, yc + 0.18, yc - 0.12, 0.26, 0.06),
        (3.15, yc + 0.30, yc - 0.36, 0.42, 0.08),
        (3.36, yc + 0.38, yc - 0.48, 0.52, 0.10),
        (3.40, yc + 0.38, yc - 0.48, 0.52, 0.10),
    ]
    outer = [lib.rounded_rect(hw, f, r, rad, z, n=3) for z, f, r, hw, rad in levels]
    inner = [lib.rounded_rect(hw - 0.035, f - 0.035, r + 0.035, max(0.02, rad - 0.03), z - (0.02 if k == 3 else 0),
                              n=3) for k, (z, f, r, hw, rad) in enumerate(levels)]
    rings = outer + list(reversed(inner))[0:1] + list(reversed(inner))[1:]
    no = len(outer)

    def hmat(i, j, c, n):
        if i < no - 1:
            return "slot_paint"
        if i == no - 1:
            return "steel_bare"
        return "plastic_grey"
    hop = lib.loft("hopper", rings, hmat, smooth_angle=35, cap_mats=("plastic_grey", "plastic_grey"))
    v.body(hop, "keep")
    # rear frame: posts from the subframe to the hopper, cross bars, braces
    for side in (1, -1):
        foot = Vector((side * 0.48, yc - 0.05, SUB_Z[1]))
        head = Vector((side * 0.40, yc - 0.10, 3.10))
        v.body(hp.tube("rear_post", [foot, head], 0.065, "chassis", segs=6), "keep")
        v.body(hp.tube("rear_brace", [Vector((side * 0.48, yc + 1.05, SUB_Z[1])), Vector((side * 0.44, yc, 2.40))],
                       0.045, "chassis", segs=6), "drop")
        v.body(hp.tube("hopper_stay", [Vector((side * 0.40, yc - 0.10, 3.10)),
                                       Vector((side * 0.46, yc + 0.20, 3.30))], 0.035, "chassis", segs=6), "drop")
    v.body(lib.box("rear_frame_bar", (0.96, 0.10, 0.10), (0, yc - 0.10, 2.35), mat="chassis", smooth_angle=None),
           "keep")
    # chutes: U-section swept along a path, open side up/rear
    U = [(-0.23, 0.10), (-0.23, -0.04), (-0.15, -0.12), (0.15, -0.12), (0.23, -0.04), (0.23, 0.10),
         (0.21, 0.10), (0.21, -0.03), (0.14, -0.10), (-0.14, -0.10), (-0.21, -0.03), (-0.21, 0.10)]

    def chute(name, path, scale=1.0, xoff=0.0):
        path = [Vector(p) for p in path]
        rings = []
        for i, p in enumerate(path):
            t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            u = Vector((1, 0, 0))
            w = t.cross(u).normalized()
            rings.append([p + u * (a * scale + xoff) + w * (b * scale) for a, b in U])

        def cmat(i, j, c, n):
            if j < 5:
                return "slot_paint"
            if j in (5, 11):
                return "steel_bare"
            return "plastic_grey"
        return lib.loft(name, rings, cmat, smooth_angle=40, cap_mats=("steel_bare", "steel_bare"))
    pivot = Vector((0, mouth.y - 0.50, mouth.z - 0.62))
    v.body(chute("collector", [Vector((0, mouth.y + 0.05, mouth.z - 0.38)), pivot]), "keep")
    end = Vector((0, -HALF_L + 0.12, 1.30))
    v.body(chute("main_chute", [pivot + Vector((0, -0.02, -0.04)), pivot.lerp(end, 0.5), end]), "keep")
    v.body(lib.cylinder("chute_pivot", 0.07, 0.56, pivot, axis="X", segments=12, mat="chassis"), "drop")
    v.body(hp.tube("chute_crank", [pivot + Vector((0.30, 0, 0)), pivot + Vector((0.42, -0.05, -0.30)),
                                   pivot + Vector((0.42, -0.02, -0.55))], 0.02, "steel_bare", segs=6), "drop")
    # extension chute stowed upright on the right of the rear frame
    v.body(chute("ext_chute", [Vector((0.80, -3.62, 1.35)), Vector((0.80, -3.66, 2.40))], scale=0.85), "keep")
    v.body(lib.box("ext_bracket", (0.40, 0.06, 0.06), (0.62, -3.62, 2.10), mat="chassis", smooth_angle=None),
           "drop")
    # ladder at the rear left to a platform beside the hopper
    xl = -0.62
    base, topp = Vector((xl, -HALF_L + 0.03, 0.72)), Vector((xl, yc - 0.22, 2.98))
    for dx in (-0.18, 0.18):
        v.body(hp.tube("ladder_rail", [base + Vector((dx, 0, 0)), topp + Vector((dx, 0, 0)),
                                       topp + Vector((dx, 0.05, 0.42))], 0.022, "steel_bare", segs=6), "keep")
    for k in range(1, 9):
        p = base.lerp(topp, k / 9)
        v.body(hp.tube("rung", [p + Vector((-0.18, 0, 0)), p + Vector((0.18, 0, 0))], 0.016, "steel_bare", segs=6,
                       caps=False), "drop")
    v.body(lib.box("platform", (0.46, 0.42, 0.04), (xl - 0.18, yc - 0.02, 2.96), mat="steel_bare",
                   smooth_angle=None), "keep")
    v.body(hp.tube("handrail", [Vector((xl - 0.39, yc - 0.20, 2.96)), Vector((xl - 0.39, yc - 0.20, 3.30)),
                                Vector((xl - 0.39, yc + 0.18, 3.30)), Vector((xl - 0.39, yc + 0.18, 2.96))],
                   0.02, "steel_bare", segs=6), "drop")


def rear_end(v):
    y = -HALF_L + 0.14
    v.body(lib.box("rear_member", (2.30, 0.12, 0.16), (0, y, 1.00), mat="chassis", smooth_angle=None), "keep")
    for side in (1, -1):
        x = side * 1.06
        parts = [
            (lib.box("tail_house", (0.38, 0.08, 0.18), (x, y - 0.09, 1.00), bevel=0.01, segments=1, mat="trim_black"),
             "drop"),
            (lib.box("tail_brake", (0.15, 0.012, 0.13), (x - side * 0.09, y - 0.134, 1.00), bevel=0.003,
                     segments=1, mat="slot_brake"), "keep"),
            (lib.box("tail_blink", (0.11, 0.012, 0.13), (x + side * 0.10, y - 0.134, 1.00), bevel=0.003,
                     segments=1, mat="slot_blinkR" if side > 0 else "slot_blinkL"), "keep"),
            (lib.box("tail_rev", (0.06, 0.012, 0.13), (x + side * 0.003, y - 0.134, 1.00), mat="lamp_clear",
                     smooth_angle=None), "drop"),
            (lib.box("refl", (0.22, 0.008, 0.05), (side * 0.95, y - 0.07, 0.83), mat="tail_red", smooth_angle=None),
             "drop"),
        ]
        for o, mode in parts:
            v.body(o, mode)
    for q in hp.plate("plate_r", (0.40, y - 0.08, 0.82), facing=-1, size=(0.34, 0.20)):
        v.body(q, "keep")
    n = 10
    for k in range(n):
        x0 = -1.10 + 2.20 * k / n
        v.body(lib.box("underrun", (2.20 / n, 0.10, 0.13), (x0 + 1.10 / n, -HALF_L + 0.20, 0.52),
                       mat="tail_red" if k % 2 == 0 else "plate", smooth_angle=None), "keep")
    for x in (-0.43, 0.43):
        v.body(lib.box("underrun_arm", (0.07, 0.07, 0.45), (x, -HALF_L + 0.24, 0.76), mat="chassis",
                       smooth_angle=None), "drop")


def build(v):
    v.ao_distance = 1.0
    v.ao_floor = 0.35
    v.preview_paint = (v.spec.get("colors") or ["#ea580c"])[0]
    cab = build_cab(v)
    surf = lib.Surface([cab])
    cab_details(v, surf)
    front_end(v)
    cab_interior(v)
    chassis(v)
    build_drum(v)
    drum_support(v)
    hopper(v)
    rear_end(v)
    hp.axle_wheels(v, [("", AXLE_F, TRACK_F, True, "truck_front"),
                       ("", AXLE_R1, TRACK_R, False, "truck_dual"),
                       ("R2", AXLE_R2, TRACK_R, False, "truck_dual")], TYRE_R, TYRE_W, rim_in=20)
