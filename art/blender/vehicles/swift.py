"""Maruti Suzuki Swift, third generation (2018-2023): 5-door hatchback with
blacked-out A, B and C pillars (the floating roof), swept headlamps, a wide
hexagonal grille with a chrome bar, and tail lamps that wrap round the corners.
Built at the TD_VEHICLE_SPECS size (3.9 x 1.76 x 1.5 m, wheelbase 2.45 m)."""

import math

import lib
from lib import car
from lib import Frame, Vector

KIND = "swift"

AXLE_F, AXLE_R = 1.20, -1.25
TRACK = 1.52
TYRE_R = lib.tyre_radius(185, 65, 15)
WHEEL_Z = TYRE_R - 0.006
WHEEL_W = 0.19
ARCH_R = TYRE_R + 0.055

COWL, ROOF_F, ROOF_R, TAIL_GLASS = 0.86, 0.08, -1.42, -1.76

CURVES = {
    "zr": [(1.94, 0.66), (1.93, 0.74), (1.905, 0.79), (1.87, 0.82), (1.80, 0.845), (1.6, 0.885),
           (1.3, 0.925), (1.0, 0.955), (COWL, 0.975), (0.80, 1.01), (0.5, 1.20), (ROOF_F, 1.445),
           (-0.15, 1.468), (-0.5, 1.472), (-0.9, 1.462), (-1.2, 1.448), (ROOF_R, 1.41),
           (-1.48, 1.36), (-1.56, 1.27), (-1.64, 1.18), (-1.70, 1.12), (TAIL_GLASS, 1.07),
           (-1.80, 1.05), (-1.84, 1.01), (-1.875, 0.95), (-1.90, 0.88), (-1.92, 0.80),
           (-1.933, 0.73), (-1.94, 0.64)],
    "zs": [(1.94, 0.62), (1.93, 0.70), (1.905, 0.75), (1.87, 0.785), (1.8, 0.81), (1.6, 0.85),
           (1.3, 0.895), (1.0, 0.93), (COWL, 0.945), (0.6, 0.96), (0.0, 0.985), (-0.6, 1.0),
           (-1.0, 1.02), (-1.3, 1.045), (-1.5, 1.055), (-1.70, 1.05), (TAIL_GLASS, 1.04),
           (-1.80, 1.025), (-1.84, 0.99), (-1.875, 0.935), (-1.90, 0.865), (-1.92, 0.785),
           (-1.933, 0.72), (-1.94, 0.63)],
    "zw": [(1.94, 0.50), (1.9, 0.56), (1.8, 0.58), (1.2, 0.60), (0.0, 0.60), (-1.2, 0.64),
           (-1.6, 0.68), (-1.8, 0.68), (-1.94, 0.60)],
    "zb": [(1.94, 0.30), (1.92, 0.25), (1.87, 0.22), (1.6, 0.205), (1.2, 0.20), (0.8, 0.185),
           (-0.9, 0.185), (-1.5, 0.21), (-1.75, 0.25), (-1.88, 0.29), (-1.94, 0.33)],
    "wm": [(1.94, 0.56), (1.937, 0.63), (1.93, 0.69), (1.92, 0.74), (1.905, 0.78), (1.885, 0.805),
           (1.86, 0.825), (1.83, 0.838), (1.79, 0.846), (1.7, 0.853), (1.4, 0.86), (1.2, 0.862),
           (0.95, 0.856), (0.75, 0.845), (0.3, 0.838), (-0.4, 0.838), (-0.8, 0.845), (-1.0, 0.855),
           (-1.25, 0.862), (-1.5, 0.858), (-1.7, 0.846), (-1.78, 0.835), (-1.84, 0.815),
           (-1.88, 0.79), (-1.91, 0.755), (-1.928, 0.71), (-1.937, 0.66), (-1.94, 0.60)],
    "wl": [(1.94, 0.50), (1.93, 0.62), (1.91, 0.72), (1.87, 0.775), (1.8, 0.80), (1.6, 0.81),
           (1.2, 0.815), (0.8, 0.80), (-0.8, 0.80), (-1.3, 0.815), (-1.7, 0.80), (-1.84, 0.77),
           (-1.9, 0.72), (-1.935, 0.62), (-1.94, 0.55)],
    "wsh": [(1.94, 0.54), (1.93, 0.66), (1.91, 0.735), (1.885, 0.785), (1.85, 0.815), (1.7, 0.84),
            (1.3, 0.852), (0.9, 0.848), (0.5, 0.836), (-0.4, 0.836), (-0.9, 0.845), (-1.3, 0.857),
            (-1.6, 0.852), (-1.75, 0.838), (-1.83, 0.815), (-1.88, 0.785), (-1.91, 0.75),
            (-1.93, 0.69), (-1.94, 0.60)],
    "wbl": [(1.94, 0.50), (1.93, 0.60), (1.91, 0.67), (1.88, 0.72), (1.83, 0.755), (1.7, 0.78),
            (1.3, 0.80), (COWL, 0.80), (0.4, 0.795), (-0.6, 0.79), (-1.2, 0.795), (-1.5, 0.79),
            (TAIL_GLASS, 0.765), (-1.82, 0.74), (-1.87, 0.71), (-1.91, 0.66), (-1.935, 0.58),
            (-1.94, 0.52)],
    "wr": [(1.94, 0.36), (1.93, 0.45), (1.91, 0.51), (1.88, 0.55), (1.8, 0.58), (1.5, 0.615),
           (COWL, 0.665), (0.6, 0.645), (ROOF_F, 0.615), (-0.6, 0.62), (-1.2, 0.61), (ROOF_R, 0.60),
           (-1.55, 0.62), (TAIL_GLASS, 0.655), (-1.82, 0.645), (-1.87, 0.615), (-1.91, 0.56),
           (-1.935, 0.48), (-1.94, 0.42)],
    "crown": [(1.94, 0.005), (1.8, 0.03), (COWL, 0.035), (ROOF_F, 0.03), (-0.5, 0.032),
              (ROOF_R, 0.028), (TAIL_GLASS, 0.03), (-1.94, 0.01)],
    "rail": [(1.94, 0.0), (COWL + 0.01, 0.0), (0.76, 0.05), (ROOF_F, 0.05), (ROOF_R, 0.05),
             (-1.55, 0.045), (TAIL_GLASS, 0.03), (-1.82, 0.0), (-1.94, 0.0)],
}

# side windows in side view (y, z); the pillars between them are gloss black
WINDOWS = [
    [(COWL + 0.1, 0.8), (-0.10, 0.8), (-0.10, 1.6), (COWL + 0.1, 1.6)],
    [(-0.19, 0.8), (-0.95, 0.8), (-1.04, 1.06), (-1.04, 1.25), (-0.98, 1.6), (-0.19, 1.6)],
]


def stations():
    ys = [1.94, 1.937, 1.93, 1.92, 1.905, 1.885, 1.86, 1.83, 1.79, 1.74]
    y = 1.67
    while y > COWL + 0.03:
        ys.append(round(y, 3))
        y -= 0.07
    ys += [COWL + 0.015, COWL, 0.83, 0.79]
    y = 0.74
    while y > -1.28:
        ys.append(round(y, 3))
        y -= 0.065
    ys += [-0.10, -0.19, -0.95, -1.04, -1.34, ROOF_R, -1.46, -1.50, -1.54, -1.58, -1.62, -1.66, -1.70,
           -1.73, TAIL_GLASS, -1.80, -1.84, -1.875, -1.90, -1.92, -1.933, -1.94]
    return sorted(set(round(y, 4) for y in ys), reverse=True)


SHELL = car.CarShell(CURVES, stations())


def build_shell():
    mat = car.greenhouse_materials(COWL, ROOF_F, ROOF_R, TAIL_GLASS, WINDOWS,
                                   pillar="trim_gloss", frame="trim_gloss")
    obj = SHELL.build("body", mat, smooth_angle=28)
    car.wheel_arches(obj, [(AXLE_F, WHEEL_Z + 0.03, ARCH_R), (AXLE_R, WHEEL_Z + 0.03, ARCH_R)],
                     depth=0.30)
    lib.smooth(obj, 28)
    return obj


def wheels(v):
    for pos, y, steer in (("FL", AXLE_F, True), ("FR", AXLE_F, True), ("RL", AXLE_R, False),
                          ("RR", AXLE_R, False)):
        side = pos[-1]
        x = (-1 if side == "L" else 1) * TRACK / 2
        w = lib.make_wheel(pos, "car_alloy", TYRE_R, WHEEL_W, rim_in=15, side=side,
                           location=(x, y, WHEEL_Z), segs=32)
        v.wheel(pos, w, steer=steer)


def scaled(outline, k, centre=None):
    if centre is None:
        cu = sum(p[0] for p in outline) / len(outline)
        cv = sum(p[1] for p in outline) / len(outline)
    else:
        cu, cv = centre
    return [(cu + (u - cu) * k, cv + (v - cv) * k) for u, v in outline]


def front(v, surf):
    F = Frame.front(2.4)
    # grille: wide rounded hexagon, black mesh, chrome bar, badge, plate
    g = lib.rounded_poly([(-0.40, 0.612), (0.40, 0.612), (0.445, 0.53), (0.37, 0.355),
                          (-0.37, 0.355), (-0.445, 0.53)], [0.05, 0.05, 0.06, 0.04, 0.04, 0.06], 3)
    v.body(lib.patch("grille_frame", surf, F, g, "trim_gloss", offset=0.003, raise_=0.008,
                     density=0.05), "decimate")
    v.body(lib.patch("grille", surf, F, scaled(g, 0.93), "trim_black", offset=0.012, density=0.06),
           "keep")
    for k in range(-7, 8):
        x = k * 0.05
        v.body(lib.strip(f"grille_rib{k}", surf, F, [(x - 0.012, 0.37), (x + 0.012, 0.60)], 0.008,
                         "trim_gloss", offset=0.014, step=0.08), "drop")
    v.body(lib.strip("grille_bar", surf, F, [(-0.40, 0.495), (0.40, 0.495)], 0.02, "chrome",
                     offset=0.018, step=0.06), "keep")
    badge = lib.rounded_poly([(0, 0.585), (0.05, 0.545), (0, 0.505), (-0.05, 0.545)], 0.012, 2)
    v.body(lib.patch("badge", surf, F, badge, "chrome", offset=0.02, raise_=0.006, density=0.03),
           "drop")
    v.body(lib.box("plate_f", (0.50, 0.012, 0.12), (0, 1.955, 0.405), bevel=0.004, segments=1, mat="plate"),
           "keep")
    # lower lip and fog lamp pods
    v.body(lib.strip("lip_f", surf, F, [(-0.66, 0.31), (-0.3, 0.30), (0.3, 0.30), (0.66, 0.31)],
                     0.05, "trim_black", offset=0.003, step=0.05), "keep")
    fog = lib.rounded_poly([(0.47, 0.42), (0.66, 0.43), (0.67, 0.34), (0.48, 0.335)], 0.03, 2)
    for p in lib.pair(lib.patch("fog_pod", surf, F, fog, "trim_black", offset=0.003, raise_=0.004,
                                density=0.04)):
        v.body(p, "keep")
    for p in lib.pair(lib.patch("fog_lamp", surf, F, lib.ellipse(0.565, 0.385, 0.032, 0.03, 12),
                                "lamp_clear", offset=0.009, density=0.03)):
        v.body(p, "drop")
    # headlamps wrap the front corner: authored as (arc length, z) round an axis
    HF = Frame.radial(0.44, 1.50, 0.42, phi0=0)
    lamp = lib.rounded_poly([(-0.10, 0.605), (-0.125, 0.70), (-0.085, 0.79), (0.10, 0.815),
                             (0.30, 0.835), (0.47, 0.845), (0.60, 0.842), (0.52, 0.805),
                             (0.36, 0.755), (0.16, 0.68), (0.0, 0.615)], [0.03, 0.03, 0.03, 0.05, 0.05,
                                                                          0.03, 0.02, 0.05, 0.05, 0.05, 0.03], 2)
    parts = [
        lib.patch("head_housing", surf, HF, lamp, "trim_gloss", offset=0.002, raise_=0.006,
                  density=0.04),
        lib.patch("head_lens", surf, HF, scaled(lamp, 0.9), "slot_head", offset=0.013,
                  density=0.04),
        lib.patch("head_bezel", surf, HF, lib.rounded_poly([(-0.08, 0.635), (-0.095, 0.77), (0.14, 0.795),
                                                            (0.30, 0.79), (0.26, 0.735), (0.10, 0.665)], 0.03, 2),
                  "trim_gloss", offset=0.016, density=0.03),
        lib.patch("head_proj", surf, HF, lib.ellipse(0.0, 0.715, 0.045, 0.042, 14), "lamp_clear",
                  offset=0.019, density=0.03),
        lib.strip("head_drl", surf, HF, [(-0.07, 0.63), (0.10, 0.665), (0.30, 0.74), (0.52, 0.815)],
                  0.014, "slot_head", offset=0.02, step=0.03),
        lib.patch("head_blink", surf, HF, lib.rounded_poly([(0.34, 0.80), (0.52, 0.825), (0.50, 0.838),
                                                            (0.33, 0.828)], 0.006, 1),
                  "slot_blinkR", offset=0.018, density=0.03),
    ]
    for p in parts:
        for q in lib.pair(p):
            v.body(q, "decimate" if p.name in ("head_housing", "head_lens") else "drop")
    # hood shut line (clamshell) seen from above
    T = Frame.top(3.0)
    v.body(lib.strip("hood_line", surf, T, [(-0.64, COWL + 0.05), (-0.655, 1.45), (-0.62, 1.78),
                                            (-0.47, 1.875), (0, 1.895), (0.47, 1.875), (0.62, 1.78),
                                            (0.655, 1.45), (0.64, COWL + 0.05)],
                     0.007, "trim_black", offset=0.002, step=0.05), "drop")


def side(v, surf):
    S = Frame.side(2.0, right=True)
    lines = [
        [(COWL + 0.005, 0.955), (0.845, 0.75), (0.80, 0.55), (0.79, 0.25)],          # front door front
        [(-0.145, 0.99), (-0.145, 0.25)],                                            # B-pillar gap
        [(-1.05, 1.04), (-1.055, 0.70), (-0.951, 0.586), (-0.884, 0.468),
         (-0.862, 0.335), (-0.862, 0.25)],                                           # rear door rear
        [(0.79, 0.255), (-0.862, 0.255)],                                            # door bottoms
    ]
    for k, pl in enumerate(lines):
        for p in lib.pair(lib.strip(f"gap{k}", surf, S, pl, 0.007, "trim_black", offset=0.0015,
                                    step=0.04)):
            v.body(p, "drop")
    handle = lib.rounded_poly([(0.06, 0.905), (0.20, 0.905), (0.20, 0.935), (0.06, 0.935)], 0.012, 2)
    for y0 in (0.0, -0.96):
        if y0 == 0.0:
            h = [(u + y0, w) for u, w in handle]
            for p in lib.pair(lib.patch("handle_recess", surf, S, scaled(h, 1.25), "trim_black",
                                        offset=0.0015, density=0.03)):
                v.body(p, "drop")
            for p in lib.pair(lib.patch("handle", surf, S, h, "slot_paint", offset=0.004,
                                        raise_=0.01, density=0.03)):
                v.body(p, "drop")
    # rear handle tucked into the black C-pillar
    for p in lib.pair(lib.patch("handle_r", surf, S, lib.rounded_poly(
            [(-1.10, 1.17), (-1.125, 1.17), (-1.125, 1.29), (-1.10, 1.29)], 0.01, 1),
            "trim_black", offset=0.004, raise_=0.006, density=0.03)):
        v.body(p, "drop")
    # fuel lid on the left rear quarter
    SL = Frame.side(2.0, right=False)
    v.body(lib.strip("fuel_lid", surf, SL, lib.rounded_poly(
        [(-1.37, 0.84), (-1.53, 0.84), (-1.53, 0.95), (-1.37, 0.95)], 0.02, 2), 0.006, "trim_black",
        offset=0.0015, step=0.03, closed=True), "drop")
    # door mirrors (body colour cap, black base, blinker strip)
    base = lib.box("mirror_base", (0.07, 0.14, 0.07), (0.79, 0.79, 1.0), bevel=0.02, segments=1, mat="trim_black")
    head = lib.box("mirror_head", (0.16, 0.085, 0.12), (0.825, 0.765, 1.06), bevel=0.035, segments=3,
                   mat="slot_paint", taper=(0.96, 0.85))
    glass = lib.box("mirror_glass", (0.135, 0.006, 0.095), (0.826, 0.722, 1.06), bevel=0.002,
                    segments=1, mat="chrome")
    blink = lib.box("mirror_blink", (0.11, 0.012, 0.012), (0.84, 0.80, 1.032), bevel=0.004,
                    segments=1, mat="slot_blinkR")
    for o in (base, head, glass, blink):
        lib.rotate(o, 8, "Z", pivot=(0.80, 0.79, 1.0))
        for q in lib.pair(o):
            v.body(q, "decimate" if o in (head, base) else "drop")


def rear(v, surf):
    R = Frame.rear(-2.5)
    # tail lamps wrap the rear corners: (arc length, z) round an axis
    TF = Frame.radial(0.50, -1.64, 0.33, phi0=180, sign=-1)
    lamp = lib.rounded_poly([(-0.10, 1.05), (-0.115, 0.86), (-0.07, 0.785), (0.14, 0.775),
                             (0.32, 0.81), (0.45, 0.87), (0.49, 0.95), (0.42, 1.035),
                             (0.18, 1.06)], [0.02, 0.04, 0.04, 0.05, 0.05, 0.04, 0.04, 0.04, 0.04], 2)
    parts = [
        lib.patch("tail_housing", surf, TF, lamp, "tail_red", offset=0.002, raise_=0.008,
                  density=0.04),
        lib.patch("tail_brake", surf, TF, scaled(lamp, 0.74, (0.19, 0.94)), "slot_brake",
                  offset=0.015, density=0.04),
        lib.strip("tail_reverse", surf, TF, [(-0.08, 0.855), (0.12, 0.835), (0.32, 0.855)], 0.03,
                  "lamp_clear", offset=0.018, step=0.03),
        lib.patch("tail_blink", surf, TF, lib.rounded_poly([(0.30, 0.98), (0.42, 0.97), (0.40, 1.02),
                                                            (0.30, 1.025)], 0.01, 1),
                  "slot_blinkR", offset=0.018, density=0.03),
    ]
    for p in parts:
        for q in lib.pair(p):
            v.body(q, "decimate" if p.name in ("tail_housing", "tail_brake") else "drop")
    # bumper: black diffuser, reflectors, plate, exhaust
    v.body(lib.patch("diffuser", surf, R, lib.rounded_poly(
        [(0.66, 0.42), (0.40, 0.40), (-0.40, 0.40), (-0.66, 0.42), (-0.62, 0.30), (0.62, 0.30)],
        0.03, 2), "trim_black", offset=0.003, raise_=0.006, density=0.06), "keep")
    for q in lib.pair(lib.patch("reflector", surf, R, lib.rounded_poly(
            [(-0.50, 0.37), (-0.62, 0.375), (-0.62, 0.395), (-0.50, 0.39)], 0.006, 1),
            "tail_red", offset=0.011, density=0.03)):
        v.body(q, "drop")
    v.body(lib.box("plate_r", (0.50, 0.012, 0.12), (0, -1.947, 0.53), bevel=0.004, segments=1, mat="plate"),
           "keep")
    v.body(lib.cylinder("exhaust", 0.026, 0.12, (-0.42, -1.90, 0.255), axis="Y", segments=12,
                        mat="chrome"), "drop")
    # tailgate shut line and badge
    v.body(lib.strip("tailgate_line", surf, R, lib.rounded_poly(
        [(0.47, 1.05), (0.47, 0.70), (-0.47, 0.70), (-0.47, 1.05)], 0.05, 3),
        0.007, "trim_black", offset=0.0015, step=0.04), "drop")
    badge = lib.rounded_poly([(0, 0.95), (0.045, 0.915), (0, 0.88), (-0.045, 0.915)], 0.01, 2)
    v.body(lib.patch("badge_r", surf, R, badge, "chrome", offset=0.004, raise_=0.005, density=0.03),
           "drop")
    # roof spoiler with the high-mount stop lamp
    spoiler = lib.extrude_profile("spoiler", [(ROOF_R + 0.06, 1.445), (-1.50, 1.425), (-1.555, 1.40),
                                              (-1.535, 1.385), (-1.45, 1.385)], 1.10, "YZ",
                                  bevel=0.01, mat="slot_paint")
    v.body(spoiler, "decimate")
    v.body(lib.box("hmsl", (0.26, 0.01, 0.014), (0, -1.547, 1.398), bevel=0.003, segments=1, mat="slot_brake"),
           "drop")
    wiper = lib.box("wiper_r", (0.025, 0.40, 0.012), (0, -1.60, 1.235), bevel=0.004, segments=1, mat="trim_black")
    lib.rotate(wiper, -46, "X", pivot=(0, -1.60, 1.235))
    lib.rotate(wiper, 30, "Y", pivot=(0, -1.73, 1.10))
    v.body(wiper, "drop")
    ant = lib.cylinder("antenna", 0.005, 0.08, (0, -1.22, 1.515), axis="Z", segments=6,
                       mat="trim_black")
    lib.rotate(ant, -30, "X", pivot=(0, -1.22, 1.475))
    v.body(ant, "drop")
    v.body(lib.box("antenna_base", (0.03, 0.06, 0.025), (0, -1.22, 1.483), bevel=0.008,
                   segments=1, mat="trim_black"), "drop")


def cabin(v):
    v.body(SHELL.inner_tub("tub", COWL - 0.02, TAIL_GLASS + 0.04, inset=0.045, floor=0.30, every=3),
           "decimate")
    # dashboard, seats and steering wheel (right-hand drive)
    v.body(lib.box("dash", (1.44, 0.34, 0.20), (0, 0.66, 0.86), bevel=0.05, segments=1, mat="interior"), "drop")
    for x in (0.36, -0.36):
        v.body(lib.box("seat_c", (0.48, 0.50, 0.12), (x, -0.05, 0.50), bevel=0.04, segments=1, mat="interior"),
               "drop")
        back = lib.box("seat_b", (0.48, 0.12, 0.62), (x, -0.33, 0.84), bevel=0.05, segments=1, mat="interior")
        lib.rotate(back, -12, "X", pivot=(x, -0.30, 0.55))
        v.body(back, "drop")
        v.body(lib.box("head_rest", (0.26, 0.09, 0.18), (x, -0.45, 1.24), bevel=0.04, segments=1, mat="interior"),
               "drop")
    v.body(lib.box("rear_seat", (1.30, 0.50, 0.14), (0, -0.95, 0.50), bevel=0.05, segments=1, mat="interior"),
           "drop")
    rb = lib.box("rear_back", (1.30, 0.13, 0.58), (0, -1.22, 0.82), bevel=0.05, segments=1, mat="interior")
    lib.rotate(rb, -16, "X", pivot=(0, -1.18, 0.55))
    v.body(rb, "drop")
    prof = [(0.012 * math.cos(a), 0.175 + 0.014 * math.sin(a))
            for a in [2 * math.pi * k / 8 for k in range(9)]]
    wheel = lib.lathe("steering", prof[::2], 14, mats="trim_black")
    lib.rotate(wheel, 90, "Z")
    lib.rotate(wheel, -62, "X")
    lib.move(wheel, 0.36, 0.42, 0.98)
    v.body(wheel, "drop")
    # front wipers parked at the base of the windscreen
    for x0 in (-0.30, 0.25):
        wp = lib.box("wiper", (0.55, 0.02, 0.014), (x0, COWL - 0.06, 1.0), bevel=0.005,
                     segments=1, mat="trim_black")
        lib.rotate(wp, 4, "Z", pivot=(x0, COWL - 0.06, 1.0))
        v.body(wp, "drop")


def build(v):
    v.ao_distance = 0.45
    v.preview_paint = "#224578"
    shell = v.body(build_shell())
    surf = lib.Surface([shell])
    front(v, surf)
    side(v, surf)
    rear(v, surf)
    cabin(v)
    wheels(v)
