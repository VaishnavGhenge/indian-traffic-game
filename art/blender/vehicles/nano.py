"""Tata Nano (2008-2018): tiny, tall, egg-shaped rear-engined hatch. Very short nose
with no grille, only a small smile-shaped slot in the bumper, large teardrop headlamps
that climb the front corners, a steep long windscreen into a round roof, a single
wiper, engine air intakes on both rear quarters, a vent grille under the rear glass,
upright tail lamps, and 12-inch steel wheels with three lug nuts.
Built at the TD_VEHICLE_SPECS size (3.12 x 1.56 x 1.58 m) on the real 2.23 m wheelbase,
135/70 R12 front and 155/65 R12 rear tyres."""

import lib
from lib import car, car_kit as K
from lib import Frame

KIND = "nano"

YF, YR = 1.56, -1.56
AXLE_F = 1.12
AXLE_R = AXLE_F - 2.23
TRACK = 1.32
TYRE_F = (lib.tyre_radius(135, 70, 12), 0.135, 12)
TYRE_RR = (lib.tyre_radius(155, 65, 12), 0.155, 12)
ARCH_F = (TYRE_F[0] + 0.036, TYRE_F[0] + 0.006)
ARCH_R = (TYRE_RR[0] + 0.036, TYRE_RR[0] + 0.006)

COWL, ROOF_F, ROOF_R, TAIL_GLASS = 1.16, 0.42, -0.88, -1.36
B_PILLAR = (-0.10, -0.18)
C_START = -0.80

NOSE = (0.66, 0.40, 2.0)
TAIL = (0.76, 0.30, 2.2)

CURVES = {
    "zr": [(YF, 0.50), (1.555, 0.56), (1.54, 0.62), (1.51, 0.68), (1.46, 0.75), (1.38, 0.82), (1.28, 0.875),
           (COWL, 0.915), (1.10, 0.95), (0.9, 1.15), (0.65, 1.36), (ROOF_F, 1.48), (0.2, 1.53), (-0.1, 1.55),
           (-0.5, 1.545), (ROOF_R, 1.50), (-1.0, 1.46), (-1.12, 1.37), (-1.25, 1.22), (TAIL_GLASS, 1.06),
           (-1.42, 1.0), (-1.48, 0.92), (-1.52, 0.82), (-1.545, 0.72), (-1.555, 0.62), (YR, 0.55)],
    "zs": [(YF, 0.46), (1.555, 0.52), (1.54, 0.58), (1.51, 0.64), (1.46, 0.705), (1.38, 0.77),
           (1.28, 0.825), (COWL, 0.865), (0.6, 0.905), (0.0, 0.93), (-0.6, 0.95), (ROOF_R, 0.965),
           (-1.10, 0.985), (TAIL_GLASS, 0.99), (-1.42, 0.955), (-1.48, 0.885), (-1.52, 0.79), (-1.545, 0.69),
           (-1.555, 0.59), (YR, 0.52)],
    "zw": [(YF, 0.36), (1.5, 0.50), (1.3, 0.62), (0.8, 0.69), (0.0, 0.71), (-0.8, 0.71), (-1.3, 0.66),
           (-1.5, 0.52), (YR, 0.40)],
    "zb": [(YF, 0.27), (1.54, 0.23), (1.45, 0.205), (1.0, 0.185), (-1.0, 0.185), (-1.45, 0.215),
           (-1.54, 0.25), (YR, 0.29)],
    "wm": K.ends([(YF, 0.748), (AXLE_F, 0.752), (0.0, 0.748), (AXLE_R, 0.752), (YR, 0.748)], YF, YR, NOSE, TAIL),
    "wl": K.ends([(YF, 0.71), (0.0, 0.70), (YR, 0.71)], YF, YR, NOSE, TAIL),
    "wsh": K.ends([(YF, 0.735), (0.0, 0.732), (YR, 0.735)], YF, YR, NOSE, TAIL),
    "wbl": K.ends([(YF, 0.70), (COWL, 0.695), (0.0, 0.69), (TAIL_GLASS, 0.685), (YR, 0.68)], YF, YR, NOSE, TAIL),
    "wr": K.ends([(YF, 0.56), (COWL, 0.58), (0.8, 0.56), (ROOF_F, 0.53), (-0.2, 0.52), (ROOF_R, 0.52),
                  (-1.1, 0.55), (TAIL_GLASS, 0.58), (YR, 0.58)], YF, YR, (0.72, 0.40, 2.0), (0.80, 0.30, 2.2)),
    "crown": [(YF, 0.006), (1.4, 0.03), (COWL, 0.035), (ROOF_F, 0.04), (-0.2, 0.045), (ROOF_R, 0.04),
              (TAIL_GLASS, 0.03), (-1.5, 0.015), (YR, 0.006)],
    "rail": [(YF, 0.0), (COWL + 0.01, 0.0), (COWL - 0.05, 0.03), (ROOF_F, 0.036), (ROOF_R, 0.036),
             (-1.05, 0.03), (TAIL_GLASS, 0.018), (-1.42, 0.0), (YR, 0.0)],
}

WINDOWS = [
    [(COWL + 0.1, 0.8), (B_PILLAR[0], 0.8), (B_PILLAR[0], 1.7), (COWL + 0.1, 1.7)],
    [(B_PILLAR[1], 0.8), (C_START, 0.8), (C_START, 1.0), (-0.70, 1.7), (B_PILLAR[1], 1.7)],
]

MUST = [COWL, ROOF_F, ROOF_R, TAIL_GLASS, *B_PILLAR, C_START, COWL - 0.05,
        AXLE_F + ARCH_F[0], AXLE_F - ARCH_F[0], AXLE_R + ARCH_R[0], AXLE_R - ARCH_R[0]]
SHELL = car.CarShell(CURVES, K.stations(YF, YR, MUST, step=0.075, nose=(0.40, 10), tail=(0.30, 9)),
                     tuck=0.06, glass_bulge=0.014)


def pillar(y, z):
    return "trim_gloss" if y > -0.5 else "slot_paint"


def build_shell(v):
    mat = K.body_materials(COWL, ROOF_F, ROOF_R, TAIL_GLASS, WINDOWS, pillar=pillar, frame="trim_gloss")
    obj = SHELL.build("body", mat, smooth_angle=30)
    K.arches(obj, [(AXLE_F, ARCH_F[1], ARCH_F[0]), (AXLE_R, ARCH_R[1], ARCH_R[0])], depth=0.26)
    lib.smooth(obj, 30)
    v.body(obj)
    return obj


def front(v, surf):
    F = Frame.front(3.0)
    # no grille: a smile-shaped slot low in the bumper, plate above it, small badge
    smile = lib.rounded_poly([(-0.34, 0.34), (0.0, 0.30), (0.34, 0.34), (0.32, 0.30), (0.0, 0.26),
                              (-0.32, 0.30)], 0.02, 2)
    v.body(lib.patch("smile", surf, F, smile, "trim_black", offset=0.003, raise_=0.004, density=0.05), "keep")
    K.plate(v, surf, True, 0.42, w=0.34, h=0.11)
    v.body(lib.patch("badge", surf, F, lib.ellipse(0.0, 0.64, 0.05, 0.03, 14), "chrome", offset=0.005,
                     raise_=0.004, density=0.03), "drop")
    v.body(lib.strip("bumper_line", surf, F, [(-0.62, 0.50), (-0.3, 0.52), (0.3, 0.52), (0.62, 0.50)], 0.006,
                     "trim_black", offset=0.003, step=0.03), "drop")
    # teardrop headlamps climbing the front corners
    HF = Frame.radial(0.28, 1.20, 0.36, phi0=0)
    lamp = lib.rounded_poly([(0.06, 0.53), (0.04, 0.66), (0.14, 0.76), (0.28, 0.84), (0.40, 0.87),
                             (0.44, 0.83), (0.36, 0.72), (0.24, 0.58), (0.14, 0.52)],
                            [0.04, 0.05, 0.05, 0.04, 0.02, 0.03, 0.05, 0.05, 0.04], 2)
    K.lamp(v, surf, HF, lamp, "head", depth=0.03, housing="lamp_clear", bulge=0.012, inner=[
        dict(pts=lib.rounded_poly([(0.07, 0.56), (0.06, 0.68), (0.16, 0.74), (0.26, 0.70), (0.22, 0.58),
                                   (0.14, 0.54)], 0.03, 2), mat="chrome", h=0.008, bulge=-0.003),
        dict(kind="dome", pts=lib.ellipse(0.15, 0.64, 0.045, 0.05, 14), mat="slot_head", h=0.008,
             raise_=0.004, bulge=0.01),
        dict(pts=lib.rounded_poly([(0.28, 0.80), (0.40, 0.855), (0.42, 0.83), (0.32, 0.76)], 0.01, 1),
             mat="slot_blinkR", h=0.01),
    ])
    # single centre wiper
    K.wipers(v, surf, [(0.05, COWL - 0.05)], 0.50, 168)


def side(v, surf):
    S = Frame.side(2.0, right=True)
    lines = [
        [(COWL - 0.02, 0.86), (1.08, 0.70), (0.86, 0.60), (0.80, 0.40), (0.80, 0.24)],
        [(-0.14, 0.93), (-0.14, 0.24)],
        [(C_START - 0.02, 0.95), (-0.82, 0.62), (-0.78, 0.50), (-0.76, 0.40), (-0.76, 0.24)],
        [(0.80, 0.245), (-0.76, 0.245)],
    ]
    for k, pl in enumerate(lines):
        K.add_pair(v, lib.strip(f"gap{k}", surf, S, pl, 0.006, "trim_black", offset=0.0015,
                                step=0.3 if k == 3 else 0.05))
    # rear door window's slanted rear edge (hides the stepped glass/pillar border)
    K.add_pair(v, lib.strip("c_edge", surf, S, [(C_START, 0.97), (C_START + 0.04, 1.2), (-0.70, 1.55)],
                            0.03, "trim_gloss", offset=0.002, step=0.03))
    # engine air intakes on the rear quarters
    vent = lib.rounded_poly([(-0.88, 0.86), (-1.20, 0.82), (-1.24, 0.70), (-0.92, 0.70)], 0.03, 2)
    K.add_pair(v, lib.patch("intake", surf, S, vent, "trim_black", offset=0.003, raise_=0.004, density=0.05),
               "keep")
    for k in range(4):
        z = 0.725 + k * 0.034
        K.add_pair(v, lib.strip(f"intake_slat{k}", surf, S, [(-0.92, z), (-1.20, z - 0.01)], 0.01,
                                "plastic_grey", offset=0.008, step=0.1))
    for y0 in (0.02, -0.68):
        h = lib.rounded_poly([(y0, 0.80), (y0 + 0.12, 0.80), (y0 + 0.12, 0.83), (y0, 0.83)], 0.012, 2)
        K.add_pair(v, lib.patch("handle", surf, S, h, "trim_black", offset=0.004, raise_=0.01, density=0.04))
    K.add_pair(v, lib.patch("repeater", surf, S, lib.rounded_poly(
        [(1.0, 0.66), (1.07, 0.66), (1.07, 0.685), (1.0, 0.685)], 0.01, 1), "slot_blinkR", offset=0.004,
        raise_=0.004, density=0.04))
    K.door_mirror(v, (0.66, COWL - 0.12, 0.90), length=0.12, height=0.10, depth=0.07, reach=0.0, yaw=6,
                  cap="trim_black")


def rear(v, surf):
    R = Frame.rear(-3.0)
    # upright tail lamps on the corners
    TF = Frame.radial(0.42, -1.30, 0.28, phi0=180, sign=-1)
    lamp = lib.rounded_poly([(-0.02, 0.98), (-0.05, 0.70), (0.02, 0.62), (0.14, 0.62), (0.22, 0.70),
                             (0.24, 0.92), (0.14, 1.0)], [0.02, 0.04, 0.04, 0.04, 0.04, 0.04, 0.03], 2)
    K.lamp(v, surf, TF, lamp, "tail", depth=0.02, housing="tail_red", inner=[
        dict(pts=lib.rounded_poly([(-0.01, 0.96), (-0.02, 0.84), (0.20, 0.84), (0.20, 0.96)], 0.02, 1),
             mat="slot_brake", h=0.01),
        dict(pts=lib.rounded_poly([(-0.02, 0.81), (-0.02, 0.74), (0.20, 0.74), (0.20, 0.81)], 0.01, 1),
             mat="slot_blinkR", h=0.01),
        dict(pts=lib.rounded_poly([(0.0, 0.71), (0.02, 0.65), (0.16, 0.65), (0.19, 0.71)], 0.01, 1),
             mat="lamp_clear", h=0.008),
    ])
    # engine vent grille under the rear glass, plate, bumper
    grille = lib.rounded_poly([(-0.34, 0.92), (0.34, 0.92), (0.36, 0.74), (-0.36, 0.74)], 0.03, 2)
    v.body(lib.patch("vent", surf, R, grille, "trim_black", offset=0.003, raise_=0.004, density=0.06), "keep")
    for k in range(5):
        z = 0.76 + k * 0.034
        v.body(lib.strip(f"vent_slat{k}", surf, R, [(-0.32, z), (0.32, z)], 0.012, "plastic_grey",
                         offset=0.009, step=0.1), "drop")
    K.plate(v, surf, False, 0.56, w=0.34, h=0.11)
    v.body(lib.patch("bumper_r", surf, R, lib.rounded_poly(
        [(-0.62, 0.44), (0.62, 0.44), (0.60, 0.30), (-0.60, 0.30)], 0.03, 2), "plastic_grey", offset=0.004,
        raise_=0.004, density=0.06), "keep")
    for q in lib.pair(lib.patch("reflector", surf, R, lib.rounded_poly(
            [(-0.46, 0.40), (-0.58, 0.40), (-0.58, 0.42), (-0.46, 0.42)], 0.006, 1), "tail_red",
            offset=0.008, raise_=0.004, density=0.04)):
        v.body(q, "drop")
    v.body(lib.box("hmsl", (0.20, 0.012, 0.016), (0, -1.0, 1.46), bevel=0.004, segments=1, mat="slot_brake"),
           "drop")
    v.body(lib.cylinder("exhaust", 0.022, 0.1, (0.38, -1.52, 0.26), axis="Y", segments=10, mat="chrome"),
           "drop")


def build(v):
    v.ao_distance = 0.4
    v.preview_paint = "#eab308"
    v.ao_overlay = K.ao_overlay
    shell = build_shell(v)
    surf = lib.Surface([shell])
    front(v, surf)
    side(v, surf)
    rear(v, surf)
    K.interior(v, SHELL, COWL - 0.03, TAIL_GLASS + 0.06, floor=0.30, dash=(0.86, 0.80, 0.30, 0.18),
               seats=(0.02, 0.50, 0.32), rear_seat=(-0.82, 0.52, 1.14), steer=(0.32, 0.56, 0.90),
               wheel_r=0.17)
    K.four_wheels(v, AXLE_F, AXLE_R, TRACK, TYRE_F[0], TYRE_F[1], TYRE_F[2], dict(
        kind="steel", face="steel_wheel", cap="plastic_grey", lugs=3, vents=6), rear=TYRE_RR)
