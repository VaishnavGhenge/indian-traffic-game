"""Hyundai Creta, second generation (2020-2023): compact SUV with split headlamps (slim
LED DRL and indicator units on the bonnet line, tri-beam main lamps low in the bumper),
a large cascading grille with a studded mesh, black wheel-arch and sill cladding, silver
skid plates, roof rails, the silver garnish that runs along the rear window line and
arcs over the C-pillar, and slim wrap-round tail lamps joined by a light bar.
Built at the TD_VEHICLE_SPECS size (4.35 x 1.84 x 1.66 m, wheelbase 2.61 m)."""

import lib
from lib import car, car_kit as K
from lib import Frame
from lib.car import B_SILL, B_LOWER

KIND = "creta"

YF, YR = 2.175, -2.175
AXLE_F, AXLE_R = 1.33, -1.28
TRACK = 1.57
TYRE_R = lib.tyre_radius(215, 60, 17)
WHEEL_Z = TYRE_R - 0.006
ARCH = (TYRE_R + 0.05, WHEEL_Z + 0.02)

COWL, ROOF_F, ROOF_R, TAIL_GLASS = 1.12, 0.30, -1.50, -1.86
B_PILLAR = (-0.02, -0.12)
C_PILLAR = (-1.02, -1.10)

NOSE = (0.76, 0.30, 2.6)
TAIL = (0.80, 0.24, 2.6)

CURVES = {
    "zr": [(YF, 0.78), (2.17, 0.86), (2.155, 0.92), (2.13, 0.955), (2.09, 0.978), (2.0, 0.99),
           (1.7, 1.012), (1.4, 1.042), (COWL, 1.075), (1.06, 1.11), (0.8, 1.30), (0.5, 1.50),
           (ROOF_F, 1.572), (0.0, 1.592), (-0.5, 1.598), (-1.0, 1.59), (ROOF_R, 1.565), (-1.56, 1.54),
           (-1.65, 1.44), (-1.75, 1.32), (TAIL_GLASS, 1.19), (-1.92, 1.15), (-1.98, 1.09), (-2.04, 0.99),
           (-2.08, 0.88), (-2.12, 0.80), (-2.155, 0.76), (YR, 0.70)],
    "zs": [(YF, 0.74), (2.17, 0.82), (2.155, 0.88), (2.13, 0.915), (2.09, 0.94), (2.0, 0.952),
           (1.7, 0.975), (1.4, 1.005), (COWL, 1.04), (0.6, 1.07), (0.0, 1.09), (-0.6, 1.11), (-1.1, 1.13),
           (-1.5, 1.15), (TAIL_GLASS, 1.15), (-1.92, 1.11), (-1.98, 1.06), (-2.04, 0.97), (-2.08, 0.86),
           (-2.12, 0.78), (-2.155, 0.74), (YR, 0.67)],
    "zw": [(YF, 0.58), (2.16, 0.68), (2.1, 0.80), (1.9, 0.86), (1.4, 0.90), (0.0, 0.93), (-1.2, 0.95),
           (-1.8, 0.96), (-1.98, 0.92), (-2.08, 0.80), (-2.15, 0.66), (YR, 0.56)],
    "zb": [(YF, 0.40), (2.16, 0.33), (2.12, 0.29), (2.0, 0.27), (1.6, 0.255), (1.0, 0.225),
           (-1.0, 0.225), (-1.7, 0.27), (-2.05, 0.33), (-2.14, 0.38), (YR, 0.42)],
    "wm": K.ends([(YF, 0.892), (1.7, 0.898), (AXLE_F, 0.905), (0.8, 0.894), (0.0, 0.885), (-0.8, 0.893),
                  (AXLE_R, 0.905), (-1.8, 0.90), (YR, 0.895)], YF, YR, NOSE, TAIL),
    "wl": K.ends([(YF, 0.86), (AXLE_F, 0.86), (0.0, 0.85), (AXLE_R, 0.86), (YR, 0.86)], YF, YR, NOSE, TAIL),
    "wsh": K.ends([(YF, 0.875), (AXLE_F, 0.88), (0.0, 0.868), (AXLE_R, 0.882), (YR, 0.875)], YF, YR,
                  NOSE, TAIL),
    "wbl": K.ends([(YF, 0.85), (1.5, 0.845), (COWL, 0.83), (0.0, 0.82), (-1.2, 0.822), (TAIL_GLASS, 0.81),
                   (YR, 0.81)], YF, YR, NOSE, TAIL),
    "wr": K.ends([(YF, 0.72), (1.6, 0.72), (COWL, 0.72), (0.8, 0.69), (ROOF_F, 0.665), (-0.6, 0.668),
                  (ROOF_R, 0.66), (-1.6, 0.68), (TAIL_GLASS, 0.71), (YR, 0.70)], YF, YR,
                 (0.84, 0.30, 2.6), (0.86, 0.24, 2.6)),
    "crown": [(YF, 0.004), (2.0, 0.02), (COWL, 0.025), (ROOF_F, 0.022), (-0.5, 0.025), (ROOF_R, 0.022),
              (TAIL_GLASS, 0.02), (-2.0, 0.012), (YR, 0.005)],
    "rail": [(YF, 0.0), (COWL + 0.01, 0.0), (COWL - 0.05, 0.035), (ROOF_F, 0.042), (ROOF_R, 0.042),
             (-1.62, 0.035), (TAIL_GLASS, 0.02), (-1.92, 0.0), (YR, 0.0)],
}

WINDOWS = [
    [(COWL + 0.1, 0.8), (B_PILLAR[0], 0.8), (B_PILLAR[0], 1.8), (COWL + 0.1, 1.8)],
    [(B_PILLAR[1], 0.8), (C_PILLAR[0], 0.8), (C_PILLAR[0], 1.8), (B_PILLAR[1], 1.8)],
    [(C_PILLAR[1], 1.0), (-1.47, 1.0), (-1.38, 1.40), (-1.24, 1.53), (C_PILLAR[1], 1.8)],
]

MUST = [COWL, ROOF_F, ROOF_R, TAIL_GLASS, *B_PILLAR, *C_PILLAR, -1.47, COWL - 0.05,
        AXLE_F + ARCH[0], AXLE_F - ARCH[0], AXLE_R + ARCH[0], AXLE_R - ARCH[0]]
SHELL = car.CarShell(CURVES, K.stations(YF, YR, MUST, step=0.1, nose=(0.30, 9), tail=(0.24, 8)), tuck=0.06, glass_bulge=0.012)


def pillar(y, z):
    return "trim_gloss" if y > -0.6 else "slot_paint"


def cladding(band, y, z, nrm):
    if band in (B_SILL, B_LOWER) and z < 0.36:
        return "trim_black"
    return None


def build_shell(v):
    mat = K.body_materials(COWL, ROOF_F, ROOF_R, TAIL_GLASS, WINDOWS, pillar=pillar,
                           frame="trim_gloss", lower=cladding)
    obj = SHELL.build("body", mat, smooth_angle=30)
    K.arches(obj, [(AXLE_F, ARCH[1], ARCH[0]), (AXLE_R, ARCH[1], ARCH[0])], depth=0.32)
    lib.smooth(obj, 30)
    v.body(obj)
    return obj


def front(v, surf):
    F = Frame.front(3.5)
    # cascading grille: gloss surround, black, studded diamond mesh
    g = lib.rounded_poly([(-0.42, 0.885), (0.42, 0.885), (0.50, 0.80), (0.56, 0.62), (0.47, 0.565),
                          (-0.47, 0.565), (-0.56, 0.62), (-0.50, 0.80)], [0.03, 0.03, 0.04, 0.05, 0.04,
                                                                          0.04, 0.05, 0.04], 3)
    v.body(lib.patch("grille_frame", surf, F, K.scaled(g, 1.05), "chrome", offset=0.002, raise_=0.006,
                     density=0.08), "keep")
    v.body(lib.patch("grille", surf, F, g, "trim_black", offset=0.01, density=0.08), "keep")
    K.lattice(v, surf, F, g, "grille_mesh", pitch=0.06, angles=(32, -32), width=0.011, mat="alloy_dark",
              offset=0.014, inset=0.02)
    badge = lib.ellipse(0.0, 0.80, 0.06, 0.03, 14)
    v.body(lib.patch("badge", surf, F, badge, "chrome", offset=0.022, raise_=0.004, density=0.04), "drop")
    K.plate(v, surf, True, 0.50, w=0.50, h=0.12)
    # silver skid plate and black lower intake
    v.body(lib.patch("skid", surf, F, lib.rounded_poly([(-0.46, 0.44), (0.46, 0.44), (0.40, 0.355),
                                                        (-0.40, 0.355)], 0.02, 2),
                     "alloy", offset=0.003, raise_=0.006, density=0.08), "keep")
    for q in lib.pair(lib.patch("intake_side", surf, F, lib.rounded_poly(
            [(0.50, 0.52), (0.72, 0.56), (0.74, 0.42), (0.52, 0.40)], 0.03, 2), "trim_black",
            offset=0.003, raise_=0.004, density=0.06)):
        v.body(q, "keep")
    # upper lamps on the bonnet line: LED DRL strip and indicator, wrapping the corner
    HF = Frame.radial(0.50, 1.86, 0.32, phi0=0)
    up = lib.rounded_poly([(-0.04, 0.875), (-0.05, 0.92), (0.10, 0.94), (0.30, 0.945), (0.42, 0.938),
                           (0.40, 0.905), (0.22, 0.89), (0.05, 0.868)], 0.015, 2)
    K.lamp(v, surf, HF, up, "drl", depth=0.018, density=0.065, inner=[
        dict(kind="strip", pts=[(-0.03, 0.885), (0.12, 0.912), (0.30, 0.926), (0.40, 0.925)], width=0.012,
             mat="slot_head", h=0.01),
        dict(pts=lib.rounded_poly([(-0.035, 0.905), (0.10, 0.93), (0.20, 0.935), (0.20, 0.925), (0.06, 0.915)],
                                  0.004, 1), mat="slot_blinkR", h=0.008),
    ])
    # main tri-beam headlamps in the bumper corners
    LF = Frame.radial(0.54, 1.86, 0.32, phi0=0)
    low = lib.rounded_poly([(0.0, 0.62), (0.0, 0.78), (0.18, 0.80), (0.34, 0.78), (0.36, 0.66),
                            (0.20, 0.61)], [0.03, 0.03, 0.04, 0.04, 0.04, 0.04], 2)
    inner = []
    for k, u in enumerate((0.06, 0.15, 0.24)):
        inner.append(dict(kind="strip", pts=lib.ellipse(u, 0.705, 0.04, 0.042, 14), width=0.01, closed=True,
                          mat="chrome", h=0.006))
        inner.append(dict(kind="dome", pts=lib.ellipse(u, 0.705, 0.03, 0.032, 12), mat="slot_head", h=0.006,
                          raise_=0.004, bulge=0.006))
    inner.append(dict(kind="strip", pts=[(0.30, 0.64), (0.31, 0.76)], width=0.02, mat="lamp_clear", h=0.01))
    K.lamp(v, surf, LF, low, "head", depth=0.024, inner=inner)
    # bonnet shut line
    T = Frame.top(3.0)
    v.body(lib.strip("hood_line", surf, T, [(-0.80, COWL - 0.02), (-0.81, 1.6), (-0.78, 1.98), (-0.6, 2.085),
                                            (0, 2.10), (0.6, 2.085), (0.78, 1.98), (0.81, 1.6),
                                            (0.80, COWL - 0.02)], 0.006, "trim_black", offset=0.002,
                     step=0.08), "drop")


def side(v, surf):
    S = Frame.side(2.5, right=True)
    lines = [
        [(COWL - 0.02, 1.06), (1.04, 0.88), (0.98, 0.62), (0.96, 0.36)],
        [(-0.07, 1.10), (-0.07, 0.36)],
        [(C_PILLAR[0] - 0.02, 1.13), (-1.04, 0.78), (-0.96, 0.66), (-0.92, 0.50), (-0.92, 0.36)],
    ]
    for k, pl in enumerate(lines):
        K.add_pair(v, lib.strip(f"gap{k}", surf, S, pl, 0.006, "trim_black", offset=0.0015, step=0.06))
    # silver garnish along the rear window line, arcing over the C-pillar to the roof
    gar = [(0.0, 1.095), (-0.6, 1.115), (-1.1, 1.135), (-1.40, 1.15), (-1.50, 1.17), (-1.56, 1.22),
           (-1.595, 1.29), (-1.605, 1.37), (-1.59, 1.45), (-1.55, 1.51), (-1.49, 1.55)]
    K.add_pair(v, lib.strip("garnish", surf, S, gar, 0.035, "alloy", offset=0.003, step=0.05), "decimate")
    K.add_pair(v, lib.strip("belt_f", surf, S, [(COWL - 0.03, 1.045), (0.0, 1.09)], 0.012, "chrome",
                            offset=0.003, step=0.1))
    # quarter glass surround
    K.add_pair(v, lib.strip("q_edge", surf, S, [(-1.47, 1.17), (-1.38, 1.40), (-1.24, 1.53)], 0.02,
                            "trim_gloss", offset=0.002, step=0.04))
    # body-colour door pulls with chrome inserts
    for y0 in (0.12, -0.92):
        h = lib.rounded_poly([(y0, 1.0), (y0 + 0.14, 1.0), (y0 + 0.14, 1.03), (y0, 1.03)], 0.012, 2)
        K.add_pair(v, lib.patch("handle", surf, S, h, "chrome", offset=0.004, raise_=0.01, density=0.06))
    # sill and arch cladding
    for ax in (AXLE_F, AXLE_R):
        K.arch_trim(v, surf, ax, ARCH[1], ARCH[0], width=0.07, mat="trim_black")
    K.add_pair(v, lib.strip("sill_trim", surf, S, [(AXLE_F - ARCH[0] - 0.02, 0.33), (AXLE_R + ARCH[0] + 0.02, 0.33)],
                            0.012, "alloy", offset=0.004, step=0.4))
    K.add_pair(v, lib.patch("repeater", surf, S, lib.rounded_poly(
        [(1.55, 0.80), (1.64, 0.80), (1.64, 0.83), (1.55, 0.83)], 0.01, 1), "slot_blinkR", offset=0.004,
        raise_=0.004, density=0.04))
    SL = Frame.side(2.5, right=False)
    v.body(lib.strip("fuel_lid", surf, SL, lib.rounded_poly(
        [(-1.55, 0.92), (-1.72, 0.92), (-1.72, 1.04), (-1.55, 1.04)], 0.02, 2), 0.006, "trim_black",
        offset=0.0015, step=0.04, closed=True), "drop")
    K.door_mirror(v, (0.80, COWL - 0.12, 1.08), length=0.155, height=0.13, depth=0.09, reach=0.0, yaw=6,
                  cap="slot_paint")
    K.roof_rails(v, surf, 0.56, ROOF_F - 0.05, ROOF_R + 0.06, height=0.05, mat="alloy")


def rear(v, surf):
    R = Frame.rear(-3.5)
    # slim tail lamps wrapping the corners, joined by a light bar across the tailgate
    TF = Frame.radial(0.56, -1.86, 0.32, phi0=180, sign=-1)
    lamp = lib.rounded_poly([(-0.10, 1.15), (-0.10, 1.07), (0.08, 1.01), (0.28, 0.985), (0.44, 1.0),
                             (0.48, 1.08), (0.34, 1.14), (0.10, 1.16)], 0.025, 2)
    K.lamp(v, surf, TF, lamp, "tail", depth=0.02, housing="tail_red", density=0.07, inner=[
        dict(kind="strip", pts=[(-0.08, 1.125), (0.12, 1.115), (0.30, 1.105), (0.44, 1.07)], width=0.022,
             mat="slot_brake", h=0.012),
        dict(kind="strip", pts=[(-0.06, 1.07), (0.10, 1.035), (0.28, 1.02), (0.40, 1.025)], width=0.014,
             mat="slot_brake", h=0.012),
        dict(pts=lib.rounded_poly([(0.12, 1.085), (0.30, 1.075), (0.30, 1.055), (0.12, 1.065)], 0.006, 1),
             mat="trim_gloss", h=0.008),
    ])
    v.body(lib.strip("light_bar", surf, R, [(-0.44, 1.115), (0.44, 1.115)], 0.018, "slot_brake", offset=0.008,
                     step=0.08), "keep")
    v.body(lib.strip("light_bar_rim", surf, R, [(-0.45, 1.115), (0.45, 1.115)], 0.03, "trim_gloss",
                     offset=0.003, step=0.08), "drop")
    # lower lamps in the bumper: indicators and reflectors
    for q in lib.pair(lib.patch("blink_r", surf, R, lib.rounded_poly(
            [(-0.62, 0.66), (-0.78, 0.66), (-0.80, 0.62), (-0.62, 0.62)], 0.01, 1), "slot_blinkR",
            offset=0.004, raise_=0.004, density=0.04)):
        v.body(q, "keep")
    for q in lib.pair(lib.patch("reflector", surf, R, lib.rounded_poly(
            [(-0.62, 0.58), (-0.78, 0.58), (-0.78, 0.60), (-0.62, 0.60)], 0.006, 1), "tail_red",
            offset=0.004, raise_=0.004, density=0.04)):
        v.body(q, "drop")
    K.plate(v, surf, False, 0.86, w=0.50, h=0.12)
    v.body(lib.strip("garnish_r", surf, R, [(-0.30, 0.95), (0.30, 0.95)], 0.02, "chrome", offset=0.004,
                     step=0.1), "drop")
    v.body(lib.strip("tailgate_line", surf, R, [(0.55, 1.18), (0.58, 0.98), (0.55, 0.76), (-0.55, 0.76),
                                                (-0.58, 0.98), (-0.55, 1.18)], 0.006, "trim_black",
                     offset=0.0015, step=0.06), "drop")
    v.body(lib.patch("skid_r", surf, R, lib.rounded_poly([(-0.50, 0.50), (0.50, 0.50), (0.44, 0.42),
                                                          (-0.44, 0.42)], 0.02, 2), "alloy", offset=0.003,
                     raise_=0.005, density=0.08), "keep")
    v.body(lib.patch("bumper_r_lower", surf, R, lib.rounded_poly(
        [(-0.80, 0.56), (0.80, 0.56), (0.76, 0.40), (-0.76, 0.40)], 0.03, 2), "trim_black", offset=0.004,
        density=0.06), "keep")
    sp = lib.extrude_profile("spoiler", [(ROOF_R + 0.06, 1.59), (-1.60, 1.57), (-1.66, 1.53),
                                         (-1.64, 1.515), (-1.55, 1.52)], 1.24, "YZ", bevel=0.01,
                             mat="slot_paint")
    v.body(sp, "keep")
    v.body(lib.box("hmsl", (0.26, 0.01, 0.014), (0, -1.645, 1.525), bevel=0.003, segments=1,
                   mat="slot_brake"), "drop")
    w = lib.box("wiper_r", (0.024, 0.40, 0.012), (0.0, -1.71, 1.37), bevel=0.004, segments=1, mat="trim_black")
    lib.rotate(w, -52, "X", pivot=(0, -1.71, 1.37))
    lib.rotate(w, 30, "Y", pivot=(0, -1.80, 1.25))
    v.body(w, "drop")
    fin = lib.box("shark_fin", (0.06, 0.16, 0.05), (0, -1.30, 1.615), bevel=0.02, segments=1, mat="slot_paint",
                  taper=(0.5, 0.4))
    v.body(fin, "drop")


def build(v):
    v.ao_distance = 0.5
    v.preview_paint = "#1b3b66"
    shell = build_shell(v)
    surf = lib.Surface([shell])
    front(v, surf)
    side(v, surf)
    rear(v, surf)
    K.wipers(v, surf, [(0.46, COWL - 0.07), (-0.14, COWL - 0.07)], 0.58, 176)
    K.interior(v, SHELL, COWL - 0.03, TAIL_GLASS + 0.05, floor=0.36, dash=(0.90, 0.98, 0.36, 0.22),
               seats=(0.0, 0.62, 0.38), rear_seat=(-1.0, 0.62, 1.36), steer=(0.38, 0.62, 1.10))
    K.four_wheels(v, AXLE_F, AXLE_R, TRACK, TYRE_R, 0.215, 17, dict(
        spokes=5, w_hub=0.07, w_rim=0.028, twin=0.06, face="alloy", wall="alloy_dark", lugs=5,
        dish=0.02))
