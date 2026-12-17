"""Toyota Fortuner, second generation (2016 on): big body-on-frame SUV with a high, long
bonnet, an upright face with a chrome-framed trapezoid grille and chrome slats that run
into slim swept LED headlamps, black fog-lamp intakes, a silver skid plate, side steps,
roof rails, the window line that kicks up sharply over the rear quarter glass, tall
sidewall tyres on six-spoke alloys, and wrap-round tail lamps joined by a chrome bar.
Built at the TD_VEHICLE_SPECS size (4.82 x 1.94 x 1.88 m, wheelbase 2.75 m)."""

import lib
from lib import car, car_kit as K
from lib import Frame
from lib.car import B_SILL, B_LOWER

KIND = "fortuner"

YF, YR = 2.41, -2.41
AXLE_F, AXLE_R = 1.49, -1.26
TRACK = 1.60
TYRE_R = lib.tyre_radius(265, 60, 18)
WHEEL_Z = TYRE_R - 0.006
ARCH = (TYRE_R + 0.06, WHEEL_Z + 0.03)

COWL, ROOF_F, ROOF_R, TAIL_GLASS = 1.24, 0.40, -1.96, -2.17
B_PILLAR = (0.02, -0.08)
C_PILLAR = (-1.10, -1.20)

NOSE = (0.84, 0.26, 3.0)
TAIL = (0.88, 0.22, 3.0)


def kink(y):
    """Lower edge of the rear quarter glass: flat, then sweeping up to the D-pillar."""
    if y > -1.45:
        return 1.255
    t = min(1.0, (-1.45 - y) / 0.45)
    return 1.255 + 0.19 * t * t


CURVES = {
    "zr": [(YF, 0.95), (2.405, 1.04), (2.39, 1.10), (2.36, 1.135), (2.30, 1.152), (2.1, 1.165),
           (1.8, 1.185), (1.5, 1.205), (COWL, 1.23), (1.18, 1.27), (0.9, 1.47), (0.6, 1.68),
           (ROOF_F, 1.758), (0.0, 1.785), (-0.8, 1.79), (-1.5, 1.782), (ROOF_R, 1.765), (-2.02, 1.74),
           (-2.08, 1.62), (-2.13, 1.50), (TAIL_GLASS, 1.39), (-2.22, 1.355), (-2.27, 1.30), (-2.31, 1.18),
           (-2.34, 1.04), (-2.37, 0.92), (-2.395, 0.86), (YR, 0.80)],
    "zs": [(YF, 0.90), (2.405, 0.99), (2.39, 1.05), (2.36, 1.09), (2.30, 1.108), (2.1, 1.12),
           (1.8, 1.14), (1.5, 1.16), (COWL, 1.19), (0.6, 1.215), (0.0, 1.23), (-0.8, 1.245), (-1.4, 1.255),
           (-1.8, 1.26), (TAIL_GLASS, 1.255), (-2.22, 1.235), (-2.27, 1.20), (-2.31, 1.12), (-2.34, 1.0),
           (-2.37, 0.89), (-2.395, 0.83), (YR, 0.76)],
    "zw": [(YF, 0.72), (2.39, 0.84), (2.3, 0.96), (2.0, 1.02), (1.0, 1.06), (0.0, 1.08), (-1.5, 1.10),
           (-2.1, 1.10), (-2.28, 1.04), (-2.36, 0.88), (-2.40, 0.74), (YR, 0.66)],
    "zb": [(YF, 0.50), (2.39, 0.43), (2.34, 0.39), (2.2, 0.37), (1.9, 0.36), (1.0, 0.30), (-0.8, 0.30),
           (-1.8, 0.36), (-2.25, 0.42), (-2.37, 0.46), (YR, 0.50)],
    "wm": K.ends([(YF, 0.925), (2.0, 0.928), (AXLE_F, 0.932), (0.8, 0.922), (0.0, 0.915), (-0.8, 0.922),
                  (AXLE_R, 0.932), (-2.0, 0.928), (YR, 0.925)], YF, YR, NOSE, TAIL),
    "wl": K.ends([(YF, 0.89), (AXLE_F, 0.89), (0.0, 0.875), (AXLE_R, 0.89), (YR, 0.89)], YF, YR, NOSE, TAIL),
    "wsh": K.ends([(YF, 0.91), (AXLE_F, 0.915), (0.0, 0.90), (AXLE_R, 0.915), (YR, 0.91)], YF, YR,
                  NOSE, TAIL),
    "wbl": K.ends([(YF, 0.89), (1.8, 0.885), (COWL, 0.87), (0.0, 0.862), (-1.5, 0.862), (TAIL_GLASS, 0.855),
                   (YR, 0.855)], YF, YR, NOSE, TAIL),
    "wr": K.ends([(YF, 0.78), (1.8, 0.78), (COWL, 0.78), (0.9, 0.75), (ROOF_F, 0.735), (-1.0, 0.74),
                  (ROOF_R, 0.735), (-2.05, 0.75), (TAIL_GLASS, 0.77), (YR, 0.77)], YF, YR,
                 (0.88, 0.26, 3.0), (0.90, 0.22, 3.0)),
    "crown": [(YF, 0.004), (2.25, 0.03), (1.8, 0.045), (COWL, 0.04), (ROOF_F, 0.022), (-0.8, 0.025),
              (ROOF_R, 0.022), (TAIL_GLASS, 0.018), (-2.3, 0.01), (YR, 0.005)],
    "rail": [(YF, 0.0), (COWL + 0.01, 0.0), (COWL - 0.05, 0.04), (ROOF_F, 0.045), (ROOF_R, 0.045),
             (-2.06, 0.035), (TAIL_GLASS, 0.02), (-2.24, 0.0), (YR, 0.0)],
}

WINDOWS = [
    [(COWL + 0.1, 0.8), (B_PILLAR[0], 0.8), (B_PILLAR[0], 1.9), (COWL + 0.1, 1.9)],
    [(B_PILLAR[1], 0.8), (C_PILLAR[0], 0.8), (C_PILLAR[0], 1.9), (B_PILLAR[1], 1.9)],
    [(C_PILLAR[1], 0.8)] + [(-1.2 - 0.06 * k, kink(-1.2 - 0.06 * k)) for k in range(1, 12)] +
    [(-1.86, 1.9), (C_PILLAR[1], 1.9)],
]

MUST = [COWL, ROOF_F, ROOF_R, TAIL_GLASS, *B_PILLAR, *C_PILLAR, -1.86, COWL - 0.05,
        AXLE_F + ARCH[0], AXLE_F - ARCH[0], AXLE_R + ARCH[0], AXLE_R - ARCH[0]]
SHELL = car.CarShell(CURVES, K.stations(YF, YR, MUST, step=0.11, nose=(0.26, 8), tail=(0.24, 8)),
                     tuck=0.06, glass_bulge=0.012)


def pillar(y, z):
    if y < -1.20 and z < kink(y) + 0.01:
        return "slot_paint"
    return "trim_gloss" if y > -1.86 else "slot_paint"


def cladding(band, y, z, nrm):
    if band in (B_SILL, B_LOWER) and z < 0.40:
        return "trim_black"
    return None


def build_shell(v):
    mat = K.body_materials(COWL, ROOF_F, ROOF_R, TAIL_GLASS, WINDOWS, pillar=pillar,
                           frame="trim_gloss", lower=cladding)
    obj = SHELL.build("body", mat, smooth_angle=32)
    K.arches(obj, [(AXLE_F, ARCH[1], ARCH[0]), (AXLE_R, ARCH[1], ARCH[0])], depth=0.34)
    lib.smooth(obj, 32)
    v.body(obj)
    return obj


def front(v, surf):
    F = Frame.front(4.0)
    # chrome-framed trapezoid grille with chrome slats
    g = lib.rounded_poly([(-0.48, 1.09), (0.48, 1.09), (0.44, 0.80), (-0.44, 0.80)], 0.04, 3)
    v.body(lib.patch("grille_frame", surf, F, K.scaled(g, (1.08, 1.12)), "chrome", offset=0.002, raise_=0.01,
                     density=0.1), "keep")
    v.body(lib.patch("grille", surf, F, g, "trim_black", offset=0.014, density=0.1), "keep")
    for k, z in enumerate((1.03, 0.96, 0.89, 0.83)):
        w = 0.47 - (1.09 - z) * 0.13
        v.body(lib.strip(f"slat{k}", surf, F, [(-w, z), (w, z)], 0.026 if k == 0 else 0.018, "chrome",
                         offset=0.02, step=0.12), "drop" if k else "keep")
    v.body(lib.patch("badge", surf, F, lib.ellipse(0.0, 0.995, 0.075, 0.05, 16), "chrome", offset=0.026,
                     raise_=0.005, density=0.05), "drop")
    # big bumper: black side intakes with vertical LED fog lamps, skid plate, plate
    for q in lib.pair(lib.patch("intake", surf, F, lib.rounded_poly(
            [(0.50, 0.80), (0.82, 0.86), (0.86, 0.58), (0.56, 0.52)], 0.04, 2), "trim_black",
            offset=0.003, raise_=0.006, density=0.08)):
        v.body(q, "keep")
    for q in lib.pair(lib.strip("fog", surf, F, [(0.76, 0.80), (0.78, 0.62)], 0.03, "lamp_clear",
                                offset=0.012, step=0.05)):
        v.body(q, "drop")
    v.body(lib.patch("lower_grille", surf, F, lib.rounded_poly(
        [(-0.40, 0.74), (0.40, 0.74), (0.36, 0.60), (-0.36, 0.60)], 0.03, 2), "trim_black", offset=0.003,
        raise_=0.006, density=0.08), "keep")
    K.plate(v, surf, True, 0.67, w=0.50, h=0.12)
    v.body(lib.patch("skid", surf, F, lib.rounded_poly([(-0.58, 0.56), (0.58, 0.56), (0.50, 0.46),
                                                        (-0.50, 0.46)], 0.03, 2), "alloy", offset=0.003,
                     raise_=0.008, density=0.1), "keep")
    # slim LED headlamps joined to the grille's top corners, wrapping the front corners
    HF = Frame.radial(0.52, 2.16, 0.30, phi0=0)
    lamp = lib.rounded_poly([(-0.02, 0.985), (-0.03, 1.09), (0.14, 1.115), (0.34, 1.13), (0.44, 1.125),
                             (0.42, 1.07), (0.26, 1.03), (0.10, 0.99)], [0.02, 0.02, 0.04, 0.04, 0.02,
                                                                          0.03, 0.04, 0.03], 2)
    K.lamp(v, surf, HF, lamp, "head", depth=0.026, inner=[
        dict(kind="strip", pts=lib.ellipse(0.06, 1.045, 0.04, 0.036, 14), width=0.009, closed=True,
             mat="chrome", h=0.006),
        dict(kind="dome", pts=lib.ellipse(0.06, 1.045, 0.032, 0.028, 12), mat="slot_head", h=0.006,
             raise_=0.004, bulge=0.006),
        dict(kind="dome", pts=lib.ellipse(0.16, 1.06, 0.03, 0.026, 12), mat="slot_head", h=0.006,
             raise_=0.004, bulge=0.006),
        dict(kind="strip", pts=[(-0.02, 1.0), (0.12, 1.012), (0.26, 1.045), (0.40, 1.08)], width=0.011,
             mat="slot_head", h=0.014),
        dict(pts=lib.rounded_poly([(0.24, 1.10), (0.42, 1.115), (0.42, 1.10), (0.26, 1.085)], 0.005, 1),
             mat="slot_blinkR", h=0.01),
        dict(kind="strip", pts=[(-0.02, 1.085), (0.20, 1.11), (0.36, 1.12)], width=0.012, mat="chrome", h=0.008),
    ])
    T = Frame.top(3.0)
    v.body(lib.strip("hood_line", surf, T, [(-0.84, COWL - 0.02), (-0.85, 1.9), (-0.82, 2.24), (-0.62, 2.32),
                                            (0, 2.335), (0.62, 2.32), (0.82, 2.24), (0.85, 1.9),
                                            (0.84, COWL - 0.02)], 0.007, "trim_black", offset=0.002,
                     step=0.1), "drop")


def side(v, surf):
    S = Frame.side(2.5, right=True)
    lines = [
        [(COWL - 0.02, 1.18), (1.18, 0.98), (1.10, 0.70), (1.06, 0.42)],
        [(-0.03, 1.23), (-0.03, 0.42)],
        [(C_PILLAR[0] - 0.02, 1.25), (-1.16, 0.90), (-1.02, 0.78), (-0.96, 0.60), (-0.96, 0.42)],
    ]
    for k, pl in enumerate(lines):
        K.add_pair(v, lib.strip(f"gap{k}", surf, S, pl, 0.007, "trim_black", offset=0.0015, step=0.08))
    # chrome window line following the rising quarter glass
    belt = [(COWL - 0.04, 1.195), (0.0, 1.228), (-1.0, 1.25), (-1.45, 1.255)] + \
        [(-1.45 - 0.05 * k, kink(-1.45 - 0.05 * k) - 0.012) for k in range(1, 9)]
    K.add_pair(v, lib.strip("belt_chrome", surf, S, belt, 0.016, "chrome", offset=0.003, step=0.06), "decimate")
    for y0 in (0.14, -1.0):
        h = lib.rounded_poly([(y0, 1.12), (y0 + 0.16, 1.12), (y0 + 0.16, 1.152), (y0, 1.152)], 0.014, 2)
        K.add_pair(v, lib.patch("handle", surf, S, h, "chrome", offset=0.004, raise_=0.012, density=0.05))
    for ax in (AXLE_F, AXLE_R):
        K.arch_trim(v, surf, ax, ARCH[1], ARCH[0], width=0.055, mat="trim_black")
    K.add_pair(v, lib.patch("repeater", surf, S, lib.rounded_poly(
        [(1.80, 1.00), (1.90, 1.00), (1.90, 1.03), (1.80, 1.03)], 0.01, 1), "slot_blinkR", offset=0.004,
        raise_=0.004, density=0.05))
    SL = Frame.side(2.5, right=False)
    v.body(lib.strip("fuel_lid", surf, SL, lib.rounded_poly(
        [(-1.62, 1.04), (-1.80, 1.04), (-1.80, 1.17), (-1.62, 1.17)], 0.02, 2), 0.006, "trim_black",
        offset=0.0015, step=0.05, closed=True), "drop")
    # side steps between the wheels
    y0, y1 = AXLE_F - ARCH[0] - 0.04, AXLE_R + ARCH[0] + 0.04
    step = lib.box("side_step", (0.16, y0 - y1, 0.05), (0.865, (y0 + y1) / 2, 0.40), bevel=0.015, segments=1,
                   mat="trim_black")
    trim = lib.box("step_trim", (0.03, y0 - y1 - 0.04, 0.03), (0.935, (y0 + y1) / 2, 0.418), bevel=0.008,
                   segments=1, mat="alloy")
    for o, lod in ((step, "keep"), (trim, "drop")):
        K.add_pair(v, o, lod)
    for yb in (y0 - 0.2, (y0 + y1) / 2, y1 + 0.2):
        K.add_pair(v, lib.box("step_bracket", (0.12, 0.05, 0.08), (0.82, yb, 0.36), mat="chassis"))
    K.door_mirror(v, (0.84, COWL - 0.14, 1.22), length=0.17, height=0.15, depth=0.10, reach=0.0, yaw=6,
                  cap="slot_paint")
    K.roof_rails(v, surf, 0.62, ROOF_F - 0.04, ROOF_R + 0.06, height=0.06, mat="alloy")


def rear(v, surf):
    R = Frame.rear(-4.0)
    TF = Frame.radial(0.60, -2.20, 0.25, phi0=180, sign=-1)
    lamp = lib.rounded_poly([(-0.10, 1.36), (-0.12, 1.07), (0.04, 1.04), (0.22, 1.06), (0.32, 1.12),
                             (0.33, 1.32), (0.20, 1.37)], [0.02, 0.03, 0.04, 0.04, 0.04, 0.04, 0.03], 2)
    K.lamp(v, surf, TF, lamp, "tail", depth=0.024, housing="tail_red", inner=[
        dict(kind="strip", pts=[(-0.09, 1.30), (0.10, 1.31), (0.26, 1.30), (0.30, 1.20)], width=0.026,
             mat="slot_brake", h=0.012),
        dict(pts=lib.rounded_poly([(-0.08, 1.20), (0.06, 1.21), (0.06, 1.15), (-0.08, 1.14)], 0.01, 1),
             mat="slot_blinkR", h=0.01),
        dict(pts=lib.rounded_poly([(-0.08, 1.12), (0.08, 1.12), (0.10, 1.07), (-0.08, 1.07)], 0.01, 1),
             mat="lamp_clear", h=0.01),
        dict(pts=lib.rounded_poly([(0.10, 1.24), (0.26, 1.24), (0.26, 1.14), (0.12, 1.10)], 0.02, 1),
             mat="trim_gloss", h=0.006),
    ])
    v.body(lib.strip("tail_bar", surf, R, [(-0.48, 1.20), (0.48, 1.20)], 0.05, "chrome", offset=0.006,
                     step=0.12), "keep")
    K.plate(v, surf, False, 1.05, w=0.50, h=0.12)
    v.body(lib.strip("tailgate_line", surf, R, [(0.62, 1.38), (0.64, 0.92), (-0.64, 0.92), (-0.62, 1.38)],
                     0.007, "trim_black", offset=0.0015, step=0.1), "drop")
    v.body(lib.patch("bumper_r", surf, R, lib.rounded_poly(
        [(-0.86, 0.80), (0.86, 0.80), (0.84, 0.48), (-0.84, 0.48)], 0.04, 2), "trim_black", offset=0.004,
        raise_=0.004, density=0.1), "keep")
    v.body(lib.patch("step_r", surf, R, lib.rounded_poly(
        [(-0.50, 0.74), (0.50, 0.74), (0.50, 0.66), (-0.50, 0.66)], 0.02, 1), "alloy", offset=0.008,
        raise_=0.006, density=0.1), "decimate")
    for q in lib.pair(lib.patch("reflector", surf, R, lib.rounded_poly(
            [(-0.64, 0.58), (-0.82, 0.58), (-0.82, 0.61), (-0.64, 0.61)], 0.006, 1), "tail_red",
            offset=0.01, raise_=0.004, density=0.05)):
        v.body(q, "drop")
    sp = lib.extrude_profile("spoiler", [(ROOF_R + 0.06, 1.80), (-2.06, 1.78), (-2.11, 1.74), (-2.09, 1.725),
                                         (-2.0, 1.73)], 1.36, "YZ", bevel=0.012, mat="slot_paint")
    v.body(sp, "keep")
    v.body(lib.box("hmsl", (0.30, 0.01, 0.016), (0, -2.095, 1.735), bevel=0.003, segments=1, mat="slot_brake"),
           "drop")
    w = lib.box("wiper_r", (0.024, 0.36, 0.012), (0.0, -2.12, 1.53), bevel=0.004, segments=1, mat="trim_black")
    lib.rotate(w, -66, "X", pivot=(0, -2.12, 1.53))
    lib.rotate(w, 30, "Y", pivot=(0, -2.16, 1.42))
    v.body(w, "drop")
    v.body(lib.cylinder("exhaust", 0.03, 0.12, (-0.50, -2.36, 0.42), axis="Y", segments=12, mat="chrome"), "drop")
    v.body(lib.box("shark_fin", (0.07, 0.18, 0.055), (0, -1.75, 1.82), bevel=0.022, segments=2,
                   mat="slot_paint", taper=(0.5, 0.4)), "drop")


def build(v):
    v.ao_distance = 0.55
    v.preview_paint = "#f4f7fa"
    shell = build_shell(v)
    surf = lib.Surface([shell])
    front(v, surf)
    side(v, surf)
    rear(v, surf)
    K.wipers(v, surf, [(0.50, COWL - 0.07), (-0.14, COWL - 0.07)], 0.62, 176)
    K.interior(v, SHELL, COWL - 0.03, TAIL_GLASS + 0.05, floor=0.50, dash=(1.04, 1.14, 0.38, 0.24),
               seats=(0.12, 0.80, 0.40), rear_seat=(-0.92, 0.82, 1.44), steer=(0.40, 0.76, 1.26))
    K.four_wheels(v, AXLE_F, AXLE_R, TRACK, TYRE_R, 0.265, 18, dict(
        spokes=6, w_hub=0.08, w_rim=0.045, face="alloy", wall="alloy_dark", lugs=6, dish=0.024,
        recess=0.08))
