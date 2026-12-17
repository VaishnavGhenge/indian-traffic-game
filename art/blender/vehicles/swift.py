"""Maruti Suzuki Swift, third generation (2018-2023): tall, upright 5-door hatch with a
short bonnet, blacked-out A, B and C pillars under a body-colour roof (the floating
roof), upright headlamps on the front corners that sweep back along the fenders, a
hexagonal honeycomb grille with a chrome bar, rear door handles in the C-pillars and
wrap-round LED tail lamps on a near-vertical tailgate.
Built at the TD_VEHICLE_SPECS size (3.9 x 1.76 x 1.5 m, wheelbase 2.45 m)."""

import lib
from lib import car, car_kit as K
from lib import Frame

KIND = "swift"

YF, YR = 1.95, -1.95
AXLE_F, AXLE_R = 1.24, -1.21
TRACK = 1.50
TYRE_R = lib.tyre_radius(185, 65, 15)
WHEEL_Z = TYRE_R - 0.006
ARCH = (TYRE_R + 0.045, WHEEL_Z + 0.018)

COWL, ROOF_F, ROOF_R, TAIL_GLASS = 1.00, 0.16, -1.42, -1.70
B_PILLAR = (-0.08, -0.20)
C_START = -0.98

NOSE = (0.60, 0.34, 2.2)
TAIL = (0.68, 0.28, 2.3)

CURVES = {
    "zr": [(YF, 0.67), (1.945, 0.745), (1.93, 0.79), (1.90, 0.82), (1.86, 0.836), (1.75, 0.852),
           (1.5, 0.885), (1.25, 0.925), (COWL, 0.965), (0.94, 0.995), (0.7, 1.15), (0.4, 1.335),
           (ROOF_F, 1.432), (0.0, 1.448), (-0.4, 1.455), (-0.9, 1.448), (-1.25, 1.436), (ROOF_R, 1.42),
           (-1.46, 1.398), (-1.55, 1.315), (-1.63, 1.20), (TAIL_GLASS, 1.105), (-1.75, 1.075),
           (-1.80, 1.035), (-1.84, 0.97), (-1.87, 0.88), (-1.895, 0.76), (-1.92, 0.68), (-1.94, 0.64),
           (YR, 0.58)],
    "zs": [(YF, 0.66), (1.945, 0.715), (1.93, 0.755), (1.90, 0.785), (1.86, 0.80), (1.75, 0.815),
           (1.5, 0.85), (1.25, 0.89), (COWL, 0.93), (0.6, 0.965), (0.0, 0.995), (-0.6, 1.025),
           (-0.98, 1.05), (-1.2, 1.068), (-1.45, 1.078), (TAIL_GLASS, 1.068), (-1.75, 1.04),
           (-1.80, 1.005), (-1.84, 0.945), (-1.87, 0.86), (-1.895, 0.745), (-1.92, 0.665),
           (-1.94, 0.625), (YR, 0.56)],
    "zw": [(YF, 0.50), (1.93, 0.58), (1.85, 0.70), (1.6, 0.77), (1.0, 0.82), (0.0, 0.85), (-1.0, 0.875),
           (-1.5, 0.885), (-1.75, 0.86), (-1.84, 0.80), (-1.90, 0.66), (-1.93, 0.56), (YR, 0.48)],
    "zb": [(YF, 0.32), (1.94, 0.26), (1.91, 0.225), (1.85, 0.21), (1.5, 0.205), (1.0, 0.19),
           (-0.9, 0.19), (-1.5, 0.21), (-1.80, 0.24), (-1.90, 0.28), (-1.94, 0.31), (YR, 0.35)],
    # flared arches over both axles, pinched at the doors
    "wm": K.ends([(YF, 0.855), (1.55, 0.862), (AXLE_F, 0.866), (0.75, 0.852), (0.0, 0.84),
                  (-0.75, 0.85), (AXLE_R, 0.868), (-1.6, 0.864), (YR, 0.856)], YF, YR, NOSE, TAIL),
    "wl": K.ends([(YF, 0.80), (0.9, 0.80), (0.0, 0.795), (-0.9, 0.80), (YR, 0.80)], YF, YR, NOSE, TAIL),
    "wsh": K.ends([(YF, 0.84), (AXLE_F, 0.842), (0.6, 0.83), (0.0, 0.822), (-0.6, 0.83),
                   (AXLE_R, 0.845), (YR, 0.835)], YF, YR, NOSE, TAIL),
    "wbl": K.ends([(YF, 0.81), (1.3, 0.80), (COWL, 0.79), (0.0, 0.782), (-1.2, 0.787),
                   (TAIL_GLASS, 0.77), (YR, 0.765)], YF, YR, NOSE, TAIL),
    "wr": K.ends([(YF, 0.62), (1.6, 0.615), (COWL, 0.66), (0.7, 0.64), (ROOF_F, 0.612), (-0.6, 0.618),
                  (ROOF_R, 0.60), (-1.55, 0.62), (TAIL_GLASS, 0.65), (YR, 0.64)], YF, YR,
                 (0.74, 0.34, 2.2), (0.78, 0.28, 2.3)),
    "crown": [(YF, 0.004), (1.85, 0.025), (COWL, 0.03), (ROOF_F, 0.028), (-0.5, 0.03), (ROOF_R, 0.026),
              (TAIL_GLASS, 0.03), (-1.85, 0.015), (YR, 0.006)],
    "rail": [(YF, 0.0), (COWL + 0.01, 0.0), (COWL - 0.05, 0.035), (ROOF_F, 0.04), (ROOF_R, 0.04),
             (-1.55, 0.035), (TAIL_GLASS, 0.02), (-1.76, 0.0), (YR, 0.0)],
}

# side windows (side view y, z); B and C pillars between them are gloss black
WINDOWS = [
    [(COWL + 0.1, 0.8), (B_PILLAR[0], 0.8), (B_PILLAR[0], 1.6), (COWL + 0.1, 1.6)],
    [(B_PILLAR[1], 0.8), (C_START + 0.08, 0.8), (C_START, 1.0), (C_START, 1.6), (B_PILLAR[1], 1.6)],
]

MUST = [COWL, ROOF_F, ROOF_R, TAIL_GLASS, B_PILLAR[0], B_PILLAR[1], C_START, C_START + 0.08,
        AXLE_F + ARCH[0], AXLE_F - ARCH[0], AXLE_R + ARCH[0], AXLE_R - ARCH[0], COWL - 0.05]
SHELL = car.CarShell(CURVES, K.stations(YF, YR, MUST, step=0.075), tuck=0.07, glass_bulge=0.012)


def build_shell(v):
    mat = K.body_materials(COWL, ROOF_F, ROOF_R, TAIL_GLASS, WINDOWS, pillar="trim_gloss",
                           frame="trim_gloss")
    obj = SHELL.build("body", mat, smooth_angle=30)
    K.arches(obj, [(AXLE_F, ARCH[1], ARCH[0]), (AXLE_R, ARCH[1], ARCH[0])], depth=0.30)
    lib.smooth(obj, 30)
    v.body(obj)
    return obj


def front(v, surf):
    F = Frame.front(3.0)
    # hexagonal grille: gloss frame, recessed black, honeycomb mesh, chrome bar
    hexa = lib.rounded_poly([(-0.33, 0.665), (0.33, 0.665), (0.43, 0.585), (0.36, 0.43), (-0.36, 0.43),
                             (-0.43, 0.585)], [0.03, 0.03, 0.04, 0.05, 0.05, 0.04], 3)
    v.body(lib.patch("grille_frame", surf, F, K.scaled(hexa, 1.06), "trim_gloss", offset=0.002,
                     raise_=0.006, density=0.06), "keep")
    v.body(lib.patch("grille", surf, F, hexa, "trim_black", offset=0.009, density=0.06), "keep")
    K.lattice(v, surf, F, hexa, "grille_mesh", pitch=0.045, angles=(28, -28), width=0.008,
              mat="trim_gloss", offset=0.013)
    v.body(lib.strip("grille_bar", surf, F, [(-0.415, 0.575), (0.415, 0.575)], 0.02, "chrome",
                     offset=0.017, step=0.05), "keep")
    badge = lib.rounded_poly([(0, 0.61), (0.045, 0.575), (0, 0.54), (-0.045, 0.575)], 0.01, 2)
    v.body(lib.patch("badge", surf, F, badge, "chrome", offset=0.02, raise_=0.004, density=0.03), "drop")
    K.plate(v, surf, True, 0.36, w=0.50, h=0.12)
    # lower intake and lip, fog lamps in triangular corner pods
    v.body(lib.patch("intake", surf, F, lib.rounded_poly(
        [(-0.42, 0.29), (0.42, 0.29), (0.47, 0.235), (-0.47, 0.235)], 0.02, 2), "trim_black",
        offset=0.003, raise_=0.004, density=0.05), "keep")
    fog = lib.rounded_poly([(0.50, 0.45), (0.69, 0.47), (0.70, 0.30), (0.56, 0.30)], 0.03, 2)
    K.lamp(v, surf, F, fog, "fog", depth=0.014, housing="trim_black", rim=None,
           inner=[dict(kind="dome", pts=lib.ellipse(0.62, 0.375, 0.033, 0.033, 12), mat="lamp_clear",
                       h=0.004, raise_=0.002, bulge=0.006)], lens=None)
    # headlamps on the front corners: (arc length, z) round a vertical axis, swept back
    # along the fender, top edge on the bonnet shut line
    HF = Frame.radial(0.36, 1.52, 0.44, phi0=0)
    lamp = lib.rounded_poly([(0.02, 0.632), (0.0, 0.715), (0.10, 0.772), (0.30, 0.80), (0.50, 0.817),
                             (0.60, 0.822), (0.57, 0.782), (0.42, 0.748), (0.24, 0.69), (0.10, 0.64)],
                            [0.03, 0.03, 0.03, 0.05, 0.03, 0.015, 0.03, 0.05, 0.05, 0.03], 2)
    K.lamp(v, surf, HF, lamp, "head", depth=0.026, inner=[
        dict(kind="strip", pts=lib.ellipse(0.105, 0.718, 0.05, 0.048, 16), width=0.012, closed=True,
             mat="chrome", h=0.006),
        dict(kind="dome", pts=lib.ellipse(0.105, 0.718, 0.04, 0.038, 14), mat="slot_head", h=0.006,
             raise_=0.006, bulge=0.008),
        dict(kind="strip", pts=lib.ellipse(0.225, 0.742, 0.042, 0.04, 14), width=0.01, closed=True,
             mat="chrome", h=0.006),
        dict(kind="dome", pts=lib.ellipse(0.225, 0.742, 0.033, 0.031, 12), mat="slot_head", h=0.006,
             raise_=0.004, bulge=0.006),
        dict(kind="strip", pts=[(0.03, 0.648), (0.14, 0.663), (0.27, 0.708), (0.40, 0.752), (0.52, 0.785)],
             width=0.011, mat="slot_head", h=0.014),
        dict(kind="strip", pts=[(0.03, 0.765), (0.20, 0.79), (0.36, 0.806), (0.50, 0.815)],
             width=0.012, mat="chrome", h=0.008),
        dict(pts=lib.rounded_poly([(0.40, 0.772), (0.575, 0.808), (0.565, 0.79), (0.42, 0.762)], 0.006, 1),
             mat="slot_blinkR", h=0.01),
    ])
    # bonnet shut line (clamshell edge seen from above) and the bumper/fender joint
    T = Frame.top(3.0)
    v.body(lib.strip("hood_line", surf, T, [(-0.70, COWL - 0.02), (-0.745, 1.45), (-0.71, 1.74),
                                            (-0.55, 1.87), (0, 1.905), (0.55, 1.87), (0.71, 1.74),
                                            (0.745, 1.45), (0.70, COWL - 0.02)],
                     0.006, "trim_black", offset=0.002, step=0.05), "drop")
    S = Frame.side(2.0)
    K.add_pair(v, lib.strip("bumper_joint", surf, S, [(1.57, 0.81), (1.60, 0.62), (1.55, 0.52)], 0.006,
                            "trim_black", offset=0.0015, step=0.04))


def side(v, surf):
    S = Frame.side(2.0, right=True)
    lines = [
        [(COWL - 0.02, 0.96), (0.93, 0.80), (0.88, 0.58), (0.86, 0.26)],             # front door front
        [(-0.14, 1.0), (-0.14, 0.26)],                                              # front/rear door
        [(C_START - 0.03, 1.06), (C_START - 0.04, 0.72), (-0.93, 0.60), (-0.88, 0.48),
         (-0.86, 0.36), (-0.86, 0.26)],                                              # rear door rear
        [(0.86, 0.262), (-0.86, 0.262)],                                             # sills
    ]
    for k, pl in enumerate(lines):
        K.add_pair(v, lib.strip(f"gap{k}", surf, S, pl, 0.006, "trim_black", offset=0.0015,
                                step=0.2 if k == 3 else 0.05))
    # slanted window edges, so the glass/pillar boundary is not stair-stepped
    K.add_pair(v, lib.strip("c_edge", surf, S, [(C_START + 0.08, 1.02), (C_START, 1.20), (C_START, 1.40)],
                            0.02, "trim_gloss", offset=0.002, step=0.03))
    # front door handle: recess and body-colour pull
    h = lib.rounded_poly([(0.06, 0.885), (0.20, 0.885), (0.20, 0.912), (0.06, 0.912)], 0.012, 2)
    K.add_pair(v, lib.patch("handle_recess", surf, S, K.scaled(h, 1.25), "trim_black", offset=0.0015,
                            density=0.03))
    K.add_pair(v, lib.patch("handle", surf, S, h, "slot_paint", offset=0.004, raise_=0.01, density=0.03))
    # rear handle tucked into the black C-pillar
    K.add_pair(v, lib.patch("handle_r", surf, S, lib.rounded_poly(
        [(-1.03, 1.17), (-1.06, 1.17), (-1.06, 1.30), (-1.03, 1.30)], 0.01, 1),
        "trim_black", offset=0.004, raise_=0.006, density=0.03))
    SL = Frame.side(2.0, right=False)
    v.body(lib.strip("fuel_lid", surf, SL, lib.rounded_poly(
        [(-1.36, 0.86), (-1.52, 0.86), (-1.52, 0.97), (-1.36, 0.97)], 0.02, 2), 0.006, "trim_black",
        offset=0.0015, step=0.03, closed=True), "drop")
    # side repeater on the front fender
    K.add_pair(v, lib.patch("repeater", surf, S, lib.rounded_poly(
        [(1.36, 0.80), (1.44, 0.80), (1.44, 0.82), (1.36, 0.82)], 0.008, 1), "slot_blinkR",
        offset=0.004, raise_=0.004, density=0.03))
    K.door_mirror(v, (0.76, COWL - 0.10, 1.0), length=0.15, height=0.11, depth=0.08, reach=0.0,
                  yaw=6)


def rear(v, surf):
    R = Frame.rear(-3.0)
    # tail lamps wrap the rear corners: (arc length, z) round a vertical axis
    TF = Frame.radial(0.47, -1.60, 0.38, phi0=180, sign=-1)
    lamp = lib.rounded_poly([(-0.05, 1.07), (-0.075, 0.87), (-0.045, 0.765), (0.10, 0.75), (0.26, 0.795),
                             (0.40, 0.88), (0.49, 0.975), (0.47, 1.045), (0.30, 1.075), (0.10, 1.08)],
                            [0.02, 0.05, 0.04, 0.05, 0.05, 0.05, 0.03, 0.04, 0.04, 0.03], 2)
    K.lamp(v, surf, TF, lamp, "tail", depth=0.022, housing="tail_red", inner=[
        dict(kind="strip", pts=[(0.40, 1.04), (0.06, 1.045), (-0.03, 1.0), (-0.05, 0.88), (-0.01, 0.80),
                                (0.10, 0.785), (0.26, 0.825), (0.38, 0.90)], width=0.03, mat="slot_brake",
             h=0.012),
        dict(pts=lib.rounded_poly([(0.04, 0.98), (0.26, 0.99), (0.30, 0.90), (0.08, 0.84), (0.03, 0.88)],
                                  0.02, 2), mat="trim_gloss", h=0.006),
        dict(pts=lib.rounded_poly([(0.10, 0.965), (0.24, 0.97), (0.26, 0.93), (0.10, 0.92)], 0.01, 1),
             mat="slot_blinkR", h=0.009),
        dict(pts=lib.rounded_poly([(0.10, 0.905), (0.24, 0.91), (0.22, 0.87), (0.10, 0.865)], 0.01, 1),
             mat="lamp_clear", h=0.009),
    ])
    # bumper: black lower, reflectors, plate, exhaust
    v.body(lib.patch("diffuser", surf, R, lib.rounded_poly(
        [(0.66, 0.40), (0.40, 0.38), (-0.40, 0.38), (-0.66, 0.40), (-0.62, 0.29), (0.62, 0.29)],
        0.03, 2), "trim_black", offset=0.003, raise_=0.005, density=0.06), "keep")
    K.add_pair(v, lib.patch("reflector", surf, R, lib.rounded_poly(
        [(-0.50, 0.42), (-0.64, 0.43), (-0.64, 0.45), (-0.50, 0.44)], 0.006, 1),
        "tail_red", offset=0.004, raise_=0.004, density=0.03))
    K.plate(v, surf, False, 0.56, w=0.50, h=0.12)
    v.body(lib.cylinder("exhaust", 0.025, 0.12, (-0.42, -1.90, 0.255), axis="Y", segments=12,
                        mat="chrome"), "drop")
    # tailgate shut line, badge and the chrome strip over the plate
    v.body(lib.strip("tailgate_line", surf, R, [(0.47, 1.10), (0.50, 0.80), (0.46, 0.64),
                                                (-0.46, 0.64), (-0.50, 0.80), (-0.47, 1.10)],
                     0.006, "trim_black", offset=0.0015, step=0.04), "drop")
    v.body(lib.strip("garnish", surf, R, [(-0.28, 0.66), (0.28, 0.66)], 0.016, "chrome", offset=0.004,
                     step=0.05), "drop")
    badge = lib.rounded_poly([(0, 0.95), (0.042, 0.915), (0, 0.88), (-0.042, 0.915)], 0.01, 2)
    v.body(lib.patch("badge_r", surf, R, badge, "chrome", offset=0.004, raise_=0.004, density=0.03), "drop")
    # roof spoiler with the high-mount stop lamp, rear wiper, antenna
    sp = lib.extrude_profile("spoiler", [(ROOF_R + 0.08, 1.445), (-1.47, 1.428), (-1.52, 1.398),
                                         (-1.505, 1.383), (-1.44, 1.388)], 1.12, "YZ", bevel=0.01,
                             mat="slot_paint")
    v.body(sp, "keep")
    v.body(lib.box("hmsl", (0.24, 0.01, 0.014), (0, -1.514, 1.395), bevel=0.003, segments=1,
                   mat="slot_brake"), "drop")
    w = lib.box("wiper_r", (0.024, 0.36, 0.012), (0.0, -1.57, 1.27), bevel=0.004, segments=1, mat="trim_black")
    lib.rotate(w, -50, "X", pivot=(0, -1.57, 1.27))
    lib.rotate(w, 32, "Y", pivot=(0, -1.66, 1.14))
    v.body(w, "drop")
    ant = lib.cylinder("antenna", 0.005, 0.10, (0, -1.25, 1.505), axis="Z", segments=6, mat="trim_black")
    lib.rotate(ant, -40, "X", pivot=(0, -1.25, 1.46))
    v.body(ant, "drop")


def build(v):
    v.ao_distance = 0.45
    v.preview_paint = "#a82028"
    shell = build_shell(v)
    surf = lib.Surface([shell])
    front(v, surf)
    side(v, surf)
    rear(v, surf)
    K.wipers(v, surf, [(0.42, COWL - 0.07), (-0.12, COWL - 0.07)], 0.52, 176)
    K.interior(v, SHELL, COWL - 0.03, TAIL_GLASS + 0.05, floor=0.30, dash=(0.78, 0.86, 0.34, 0.2),
               seats=(-0.05, 0.50, 0.36), rear_seat=(-0.95, 0.50, 1.28), steer=(0.36, 0.50, 0.98))
    K.four_wheels(v, AXLE_F, AXLE_R, TRACK, TYRE_R, 0.185, 15, dict(
        spokes=5, w_hub=0.06, w_rim=0.024, twin=0.05, face="alloy", wall="alloy_dark", lugs=4))
