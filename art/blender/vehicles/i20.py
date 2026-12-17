"""Hyundai i20, third generation (2020-2023): low, wide premium hatch with a long sloping
bonnet, a full-width trapezoid grille with a studded mesh, slim swept headlamps with
L-shaped DRLs, a chrome window line that kicks up across the black C-pillar, a raked
rear glass and Z-pattern tail lamps joined by a chrome strip across the tailgate.
Real proportions inside the TD_VEHICLE_SPECS bounds: 4.02 m long, wheelbase 2.58 m,
195/55 R16 tyres, ground clearance 0.17 m."""

import lib
from lib import car, car_kit as K
from lib import Frame

KIND = "i20"

YF, YR = 2.04, -1.98
AXLE_F = 1.24
AXLE_R = AXLE_F - 2.58
TRACK = 1.56
TYRE_R = lib.tyre_radius(195, 55, 16)
WHEEL_Z = TYRE_R - 0.006
ARCH = (TYRE_R + 0.034, WHEEL_Z + 0.012)

COWL, ROOF_F, ROOF_R, TAIL_GLASS = 1.05, 0.15, -1.28, -1.72
B_PILLAR = (-0.02, -0.12)
C_START = -1.02

NOSE = (0.64, 0.38, 2.2)
TAIL = (0.74, 0.26, 2.4)

CURVES = {
    "zr": [(YF, 0.60), (2.035, 0.66), (2.02, 0.70), (1.99, 0.735), (1.94, 0.755), (1.83, 0.772),
           (1.58, 0.81), (1.3, 0.87), (COWL, 0.93), (0.98, 0.962), (0.7, 1.13), (0.4, 1.32), (ROOF_F, 1.412),
           (-0.2, 1.438), (-0.6, 1.442), (-1.0, 1.425), (ROOF_R, 1.395), (-1.36, 1.345), (-1.46, 1.265),
           (-1.56, 1.175), (-1.65, 1.09), (TAIL_GLASS, 1.03), (-1.77, 1.0), (-1.82, 0.95), (-1.87, 0.87),
           (-1.91, 0.77), (-1.94, 0.68), (-1.965, 0.62), (YR, 0.56)],
    "zs": [(YF, 0.56), (2.035, 0.62), (2.02, 0.66), (1.99, 0.695), (1.94, 0.715), (1.83, 0.735),
           (1.58, 0.775), (1.3, 0.835), (COWL, 0.90), (0.6, 0.94), (0.0, 0.965), (-0.6, 0.99), (-1.0, 1.01),
           (-1.3, 1.03), (-1.5, 1.035), (TAIL_GLASS, 1.0), (-1.77, 0.97), (-1.82, 0.92), (-1.87, 0.845),
           (-1.91, 0.75), (-1.94, 0.665), (-1.965, 0.60), (YR, 0.54)],
    "zw": [(YF, 0.46), (2.01, 0.55), (1.88, 0.68), (1.5, 0.77), (0.8, 0.82), (0.0, 0.85), (-1.0, 0.875),
           (-1.5, 0.88), (-1.76, 0.85), (-1.88, 0.74), (-1.95, 0.58), (YR, 0.47)],
    "zb": [(YF, 0.30), (2.02, 0.24), (1.98, 0.215), (1.6, 0.205), (1.0, 0.19), (-1.0, 0.19), (-1.55, 0.21),
           (-1.88, 0.25), (-1.96, 0.30), (YR, 0.33)],
    "wm": K.ends([(YF, 0.89), (1.6, 0.895), (AXLE_F, 0.898), (0.6, 0.885), (0.0, 0.878), (-0.7, 0.886),
                  (AXLE_R, 0.898), (-1.7, 0.894), (YR, 0.89)], YF, YR, NOSE, TAIL),
    "wl": K.ends([(YF, 0.84), (AXLE_F, 0.845), (0.0, 0.835), (AXLE_R, 0.845), (YR, 0.84)], YF, YR, NOSE, TAIL),
    # shoulder almost as wide as the waist and the belt well inboard: a crisp shoulder crease
    "wsh": K.ends([(YF, 0.88), (AXLE_F, 0.89), (0.0, 0.872), (AXLE_R, 0.892), (YR, 0.88)], YF, YR,
                  NOSE, TAIL),
    "wbl": K.ends([(YF, 0.82), (1.5, 0.81), (COWL, 0.795), (0.0, 0.785), (-1.2, 0.79), (TAIL_GLASS, 0.77),
                   (YR, 0.765)], YF, YR, NOSE, TAIL),
    "wr": K.ends([(YF, 0.66), (1.6, 0.67), (COWL, 0.68), (0.7, 0.65), (ROOF_F, 0.615), (-0.6, 0.62),
                  (ROOF_R, 0.60), (-1.5, 0.63), (TAIL_GLASS, 0.66), (YR, 0.65)], YF, YR,
                 (0.74, 0.38, 2.2), (0.80, 0.26, 2.4)),
    "crown": [(YF, 0.004), (1.9, 0.025), (COWL, 0.03), (ROOF_F, 0.028), (-0.5, 0.032), (ROOF_R, 0.026),
              (TAIL_GLASS, 0.028), (-1.88, 0.012), (YR, 0.005)],
    "rail": [(YF, 0.0), (COWL + 0.01, 0.0), (COWL - 0.05, 0.032), (ROOF_F, 0.038), (ROOF_R, 0.038),
             (-1.40, 0.032), (TAIL_GLASS, 0.02), (-1.78, 0.0), (YR, 0.0)],
}


def roof_z(y):
    return SHELL.c["zr"](y) + SHELL.c["crown"](y)


WINDOWS = [
    [(COWL + 0.1, 0.8), (B_PILLAR[0], 0.8), (B_PILLAR[0], 1.6), (COWL + 0.1, 1.6)],
    [(B_PILLAR[1], 0.8), (C_START, 0.8), (C_START, 1.03), (-0.86, 1.6), (B_PILLAR[1], 1.6)],
]

MUST = [COWL, ROOF_F, ROOF_R, TAIL_GLASS, *B_PILLAR, C_START, COWL - 0.05,
        AXLE_F + ARCH[0], AXLE_F - ARCH[0], AXLE_R + ARCH[0], AXLE_R - ARCH[0]]
SHELL = car.CarShell(CURVES, K.stations(YF, YR, MUST, step=0.09, nose=(0.38, 10), tail=(0.28, 8)),
                     tuck=0.07, glass_bulge=0.012)


def build_shell(v):
    mat = K.body_materials(COWL, ROOF_F, ROOF_R, TAIL_GLASS, WINDOWS, pillar="trim_gloss",
                           frame="trim_gloss")
    obj = SHELL.build("body", mat, smooth_angle=30)
    K.arches(obj, [(AXLE_F, ARCH[1], ARCH[0]), (AXLE_R, ARCH[1], ARCH[0])], depth=0.30)
    lib.smooth(obj, 30)
    v.body(obj)
    return obj


def front(v, surf):
    F = Frame.front(3.5)
    # full-width trapezoid grille with a studded mesh
    g = lib.rounded_poly([(-0.50, 0.61), (0.50, 0.61), (0.66, 0.52), (0.56, 0.30), (-0.56, 0.30),
                          (-0.66, 0.52)], [0.03, 0.03, 0.05, 0.05, 0.05, 0.05], 3)
    v.body(lib.patch("grille_frame", surf, F, K.scaled(g, 1.04), "trim_gloss", offset=0.002, raise_=0.006,
                     density=0.08), "keep")
    v.body(lib.patch("grille", surf, F, g, "trim_black", offset=0.01, density=0.08), "keep")
    K.lattice(v, surf, F, g, "grille_mesh", pitch=0.055, angles=(24, -24), width=0.009, mat="alloy_dark",
              offset=0.014, inset=0.02)
    v.body(lib.patch("badge", surf, F, lib.ellipse(0.0, 0.565, 0.055, 0.028, 14), "chrome", offset=0.022,
                     raise_=0.004, density=0.04), "drop")
    K.plate(v, surf, True, 0.40, w=0.50, h=0.12)
    # boomerang pods at the grille corners with the fog lamps
    pod = lib.rounded_poly([(0.60, 0.46), (0.74, 0.50), (0.76, 0.33), (0.64, 0.30)], 0.03, 2)
    K.lamp(v, surf, F, pod, "fog", depth=0.012, housing="trim_gloss", rim=None, lens=None, inner=[
        dict(kind="strip", pts=[(0.62, 0.47), (0.73, 0.49), (0.745, 0.34)], width=0.014, mat="alloy", h=0.006),
        dict(kind="dome", pts=lib.ellipse(0.69, 0.38, 0.028, 0.028, 12), mat="lamp_clear", h=0.004,
             raise_=0.002, bulge=0.005),
    ])
    # slim headlamps on the corners above the grille, swept back along the fenders
    HF = Frame.radial(0.40, 1.70, 0.36, phi0=0)
    lamp = lib.rounded_poly([(0.06, 0.625), (0.02, 0.69), (0.18, 0.722), (0.40, 0.75), (0.56, 0.765),
                             (0.60, 0.752), (0.44, 0.718), (0.26, 0.67), (0.12, 0.628)],
                            [0.02, 0.02, 0.04, 0.04, 0.01, 0.02, 0.04, 0.04, 0.02], 2)
    K.lamp(v, surf, HF, lamp, "head", depth=0.024, inner=[
        dict(kind="strip", pts=lib.ellipse(0.13, 0.68, 0.038, 0.034, 14), width=0.009, closed=True,
             mat="chrome", h=0.006),
        dict(kind="dome", pts=lib.ellipse(0.13, 0.68, 0.03, 0.027, 12), mat="slot_head", h=0.006,
             raise_=0.004, bulge=0.006),
        dict(kind="dome", pts=lib.ellipse(0.24, 0.70, 0.03, 0.026, 12), mat="slot_head", h=0.006,
             raise_=0.004, bulge=0.005),
        dict(kind="strip", pts=[(0.05, 0.64), (0.14, 0.645), (0.30, 0.69), (0.46, 0.73), (0.56, 0.752)],
             width=0.01, mat="slot_head", h=0.013),
        dict(pts=lib.rounded_poly([(0.32, 0.725), (0.50, 0.752), (0.50, 0.742), (0.33, 0.714)], 0.004, 1),
             mat="slot_blinkR", h=0.01),
    ])
    T = Frame.top(3.0)
    v.body(lib.strip("hood_line", surf, T, [(-0.74, COWL - 0.02), (-0.78, 1.5), (-0.74, 1.84), (-0.56, 1.97),
                                            (0, 1.995), (0.56, 1.97), (0.74, 1.84), (0.78, 1.5),
                                            (0.74, COWL - 0.02)], 0.006, "trim_black", offset=0.002,
                     step=0.08), "drop")
    v.body(lib.strip("lip", surf, F, [(-0.62, 0.24), (0.62, 0.24)], 0.03, "trim_black", offset=0.003,
                     step=0.2), "drop")


def side(v, surf):
    S = Frame.side(2.5, right=True)
    lines = [
        [(COWL - 0.02, 0.89), (0.97, 0.74), (0.92, 0.52), (0.90, 0.26)],
        [(-0.07, 0.97), (-0.07, 0.26)],
        [(C_START - 0.02, 1.02), (-1.03, 0.80), (-0.98, 0.62), (-0.94, 0.46), (-0.94, 0.26)],
        [(0.90, 0.26), (-0.94, 0.26)],
    ]
    for k, pl in enumerate(lines):
        K.add_pair(v, lib.strip(f"gap{k}", surf, S, pl, 0.006, "trim_black", offset=0.0015,
                                step=0.3 if k == 3 else 0.06))
    # chrome window line that kicks up across the black C-pillar
    K.add_pair(v, lib.strip("belt_chrome", surf, S, [(COWL - 0.04, 0.902), (0.4, 0.95), (-0.4, 0.98),
                                                     (C_START - 0.005, 1.013), (-1.07, 1.05), (-1.12, 1.13),
                                                     (-1.17, 1.24), (-1.20, 1.33)], 0.014, "chrome", offset=0.003, step=0.05),
               "decimate")
    K.add_pair(v, lib.strip("c_edge", surf, S, [(C_START + 0.004, 1.05), (-0.94, 1.30), (-0.88, 1.40)], 0.018,
                            "trim_gloss", offset=0.002, step=0.04))
    for y0 in (0.10, -0.86):
        z0 = 0.86 if y0 > 0 else 0.88
        h = lib.rounded_poly([(y0, z0), (y0 + 0.14, z0), (y0 + 0.14, z0 + 0.028), (y0, z0 + 0.028)], 0.012, 2)
        K.add_pair(v, lib.patch("handle", surf, S, h, "chrome", offset=0.004, raise_=0.01, density=0.04))
    SL = Frame.side(2.5, right=False)
    v.body(lib.strip("fuel_lid", surf, SL, lib.rounded_poly(
        [(-1.52, 0.86), (-1.68, 0.86), (-1.68, 0.97), (-1.52, 0.97)], 0.02, 2), 0.006, "trim_black",
        offset=0.0015, step=0.04, closed=True), "drop")
    K.add_pair(v, lib.patch("repeater", surf, S, lib.rounded_poly(
        [(1.45, 0.76), (1.54, 0.76), (1.54, 0.785), (1.45, 0.785)], 0.01, 1), "slot_blinkR", offset=0.004,
        raise_=0.004, density=0.04))
    K.door_mirror(v, (0.79, COWL - 0.12, 0.94), length=0.16, height=0.115, depth=0.085, reach=0.0, yaw=6,
                  cap="slot_paint")


def rear(v, surf):
    R = Frame.rear(-3.5)
    # tail lamps wrapping the corners with a Z-shaped LED inside
    TF = Frame.radial(0.50, -1.70, 0.34, phi0=180, sign=-1)
    lamp = lib.rounded_poly([(-0.12, 0.99), (-0.14, 0.92), (0.0, 0.88), (0.20, 0.86), (0.36, 0.865),
                             (0.48, 0.90), (0.50, 0.97), (0.34, 1.0), (0.10, 1.005)], 0.02, 2)
    K.lamp(v, surf, TF, lamp, "tail", depth=0.022, housing="trim_gloss", inner=[
        dict(kind="strip", pts=[(-0.11, 0.975), (0.10, 0.975), (0.22, 0.89), (0.44, 0.89)], width=0.016,
             mat="slot_brake", h=0.012),
        dict(pts=lib.rounded_poly([(-0.12, 0.955), (0.06, 0.955), (0.14, 0.90), (-0.12, 0.905)], 0.01, 1),
             mat="tail_red", h=0.008),
        dict(pts=lib.rounded_poly([(0.26, 0.955), (0.46, 0.955), (0.47, 0.91), (0.30, 0.91)], 0.01, 1),
             mat="tail_red", h=0.008),
        dict(pts=lib.rounded_poly([(0.32, 0.99), (0.46, 0.985), (0.47, 0.965), (0.30, 0.965)], 0.006, 1),
             mat="slot_blinkR", h=0.01),
    ])
    v.body(lib.strip("tail_strip", surf, R, [(-0.40, 0.93), (0.40, 0.93)], 0.016, "chrome", offset=0.005,
                     step=0.1), "keep")
    v.body(lib.strip("tail_strip_red", surf, R, [(-0.40, 0.952), (0.40, 0.952)], 0.008, "slot_brake",
                     offset=0.005, step=0.1), "drop")
    K.plate(v, surf, False, 0.52, w=0.50, h=0.12)
    v.body(lib.strip("tailgate_line", surf, R, [(0.52, 1.03), (0.56, 0.86), (0.50, 0.66), (-0.50, 0.66),
                                                (-0.56, 0.86), (-0.52, 1.03)], 0.006, "trim_black",
                     offset=0.0015, step=0.06), "drop")
    v.body(lib.patch("diffuser", surf, R, lib.rounded_poly(
        [(0.72, 0.40), (0.40, 0.37), (-0.40, 0.37), (-0.72, 0.40), (-0.66, 0.28), (0.66, 0.28)], 0.03, 2),
        "trim_black", offset=0.004, raise_=0.005, density=0.06), "keep")
    for q in lib.pair(lib.patch("reflector", surf, R, lib.rounded_poly(
            [(-0.58, 0.43), (-0.72, 0.44), (-0.72, 0.46), (-0.58, 0.45)], 0.006, 1), "tail_red",
            offset=0.004, raise_=0.004, density=0.04)):
        v.body(q, "drop")
    z0 = roof_z(ROOF_R)
    sp = lib.extrude_profile("spoiler", [(ROOF_R + 0.08, roof_z(ROOF_R + 0.08) + 0.002), (ROOF_R - 0.07, z0 - 0.02),
                                         (ROOF_R - 0.13, z0 - 0.06), (ROOF_R - 0.11, z0 - 0.075),
                                         (ROOF_R - 0.03, z0 - 0.06)], 1.12, "YZ", bevel=0.01,
                             mat="slot_paint")
    v.body(sp, "keep")
    v.body(lib.box("hmsl", (0.24, 0.01, 0.014), (0, ROOF_R - 0.125, z0 - 0.065), bevel=0.003, segments=1,
                   mat="slot_brake"), "drop")
    K.rear_wiper(v, surf, [(0.0, 1.10), (0.30, 1.24)])
    v.body(lib.box("shark_fin", (0.06, 0.15, 0.045), (0, -1.10, roof_z(-1.10) + 0.018), bevel=0.02, segments=2,
                   mat="trim_gloss", taper=(0.5, 0.4)), "drop")


def build(v):
    v.ao_distance = 0.45
    v.preview_paint = "#58a6d8"
    v.ao_overlay = K.ao_overlay
    shell = build_shell(v)
    surf = lib.Surface([shell])
    front(v, surf)
    side(v, surf)
    rear(v, surf)
    K.wipers(v, surf, [(0.44, COWL - 0.07), (-0.14, COWL - 0.07)], 0.56, 176)
    K.interior(v, SHELL, COWL - 0.03, TAIL_GLASS + 0.05, floor=0.30, dash=(0.82, 0.84, 0.36, 0.2),
               seats=(-0.08, 0.48, 0.37), rear_seat=(-1.02, 0.50, 1.32), steer=(0.37, 0.52, 0.94))
    K.four_wheels(v, AXLE_F, AXLE_R, TRACK, TYRE_R, 0.195, 16, dict(
        spokes=5, w_hub=0.065, w_rim=0.024, twin=0.05, bend=0.018, face="alloy", wall="trim_black", lugs=4))
