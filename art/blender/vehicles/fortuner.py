"""Toyota Fortuner, second generation (2016 on): big body-on-frame SUV with a high, long
bonnet, an upright face with a chrome-framed trapezoid grille and chrome slats that run
into slim swept LED headlamps, black fog-lamp intakes, a silver skid plate, side steps,
roof rails, the window line that kicks up sharply over the rear quarter glass, tall
sidewall tyres on six-spoke alloys, and wrap-round tail lamps joined by a chrome bar.
Real proportions inside the TD_VEHICLE_SPECS bounds: 4.80 m long, wheelbase 2.745 m,
265/60 R18 tyres, body sill about 0.43 m up (0.22 m ground clearance under the frame)."""

import lib
from lib import car, car_kit as K
from lib import Frame
from lib.car import B_SILL, B_LOWER

KIND = "fortuner"

YF, YR = 2.40, -2.40
AXLE_F = 1.50
AXLE_R = AXLE_F - 2.745
TRACK = 1.60
TYRE_R = lib.tyre_radius(265, 60, 18)
WHEEL_Z = TYRE_R - 0.006
# squared, trapezoid wheel arches (side view, relative to the axle)
ARCH_EDGE = [(-0.475, 0.0), (-0.455, 0.10), (-0.40, 0.24), (-0.33, 0.35), (-0.25, 0.41), (-0.12, 0.44),
             (0.12, 0.44), (0.25, 0.41), (0.33, 0.35), (0.40, 0.24), (0.455, 0.10), (0.475, 0.0)]
ARCH_CUT = [(-0.475, -0.6)] + ARCH_EDGE + [(0.475, -0.6)]
ARCH = (0.44, WHEEL_Z)

COWL, ROOF_F, ROOF_R, TAIL_GLASS = 1.04, 0.30, -2.02, -2.20
B_PILLAR = (0.02, -0.08)
C_PILLAR = (-1.10, -1.20)
Q_END = -1.97

NOSE = (0.84, 0.24, 3.2)
TAIL = (0.88, 0.20, 3.2)


def kink(y):
    """Belt line: flat along the doors, sweeping up under the rear quarter glass."""
    if y > -1.35:
        return 1.235 + 0.02 * (-y / 1.35)
    t = min(1.0, (-1.35 - y) / (-1.35 - Q_END))
    return 1.255 + 0.27 * t ** 1.7


CURVES = {
    "zr": [(YF, 0.98), (2.395, 1.06), (2.38, 1.10), (2.35, 1.125), (2.30, 1.138), (2.1, 1.15),
           (1.8, 1.17), (1.4, 1.20), (COWL, 1.235), (0.98, 1.27), (0.75, 1.43), (0.5, 1.61),
           (ROOF_F, 1.735), (0.0, 1.775), (-0.8, 1.79), (-1.5, 1.786), (ROOF_R, 1.77), (-2.07, 1.70),
           (-2.12, 1.58), (-2.16, 1.47), (TAIL_GLASS, 1.37), (-2.24, 1.33), (-2.29, 1.26), (-2.33, 1.14),
           (-2.36, 1.0), (-2.38, 0.86), (-2.39, 0.76), (YR, 0.66)],
    "zs": [(YF, 0.94), (2.395, 1.02), (2.38, 1.06), (2.35, 1.085), (2.30, 1.10), (2.1, 1.11),
           (1.8, 1.13), (1.4, 1.16), (COWL, 1.20)] +
          [(y, kink(y)) for y in (0.6, 0.0, -0.6, -1.0, -1.35, -1.5, -1.65, -1.80, Q_END)] +
          [(-2.04, 1.50), (-2.10, 1.43), (-2.15, 1.37), (TAIL_GLASS, 1.32), (-2.24, 1.29), (-2.29, 1.225),
           (-2.33, 1.11), (-2.36, 0.97), (-2.38, 0.83), (-2.39, 0.73), (YR, 0.63)],
    "zw": [(YF, 0.80), (2.39, 0.90), (2.3, 1.0), (2.0, 1.03), (1.0, 1.06), (0.0, 1.08), (-1.5, 1.10),
           (-2.1, 1.10), (-2.28, 1.05), (-2.36, 0.92), (-2.39, 0.78), (YR, 0.68)],
    "zb": [(YF, 0.54), (2.39, 0.50), (2.34, 0.48), (2.2, 0.47), (1.9, 0.46), (1.0, 0.43), (-0.8, 0.43),
           (-1.8, 0.47), (-2.25, 0.52), (-2.37, 0.55), (YR, 0.57)],
    "wm": K.ends([(YF, 0.925), (2.0, 0.928), (AXLE_F, 0.935), (0.8, 0.922), (0.0, 0.915), (-0.8, 0.922),
                  (AXLE_R, 0.935), (-2.0, 0.928), (YR, 0.925)], YF, YR, NOSE, TAIL),
    "wl": K.ends([(YF, 0.89), (AXLE_F, 0.89), (0.0, 0.875), (AXLE_R, 0.89), (YR, 0.89)], YF, YR, NOSE, TAIL),
    "wsh": K.ends([(YF, 0.91), (AXLE_F, 0.915), (0.0, 0.90), (AXLE_R, 0.915), (YR, 0.91)], YF, YR,
                  NOSE, TAIL),
    "wbl": K.ends([(YF, 0.89), (1.8, 0.885), (COWL, 0.87), (0.0, 0.862), (-1.5, 0.858), (TAIL_GLASS, 0.85),
                   (YR, 0.85)], YF, YR, NOSE, TAIL),
    "wr": K.ends([(YF, 0.80), (1.8, 0.80), (COWL, 0.79), (0.8, 0.76), (ROOF_F, 0.74), (-1.0, 0.745),
                  (ROOF_R, 0.74), (-2.1, 0.76), (TAIL_GLASS, 0.78), (YR, 0.78)], YF, YR,
                 (0.88, 0.24, 3.2), (0.90, 0.20, 3.2)),
    "crown": [(YF, 0.004), (2.25, 0.025), (1.8, 0.035), (COWL, 0.035), (ROOF_F, 0.022), (-0.8, 0.025),
              (ROOF_R, 0.022), (TAIL_GLASS, 0.018), (-2.3, 0.01), (YR, 0.005)],
    "rail": [(YF, 0.0), (COWL + 0.01, 0.0), (COWL - 0.05, 0.04), (ROOF_F, 0.045), (ROOF_R, 0.045),
             (-2.08, 0.035), (TAIL_GLASS, 0.02), (-2.26, 0.0), (YR, 0.0)],
}

WINDOWS = [
    [(COWL + 0.1, 0.8), (B_PILLAR[0], 0.8), (B_PILLAR[0], 1.9), (COWL + 0.1, 1.9)],
    [(B_PILLAR[1], 0.8), (C_PILLAR[0], 0.8), (C_PILLAR[0], 1.9), (B_PILLAR[1], 1.9)],
    [(C_PILLAR[1], 0.8), (Q_END, 0.8), (Q_END + 0.03, 1.9), (C_PILLAR[1], 1.9)],
]

MUST = [COWL, ROOF_F, ROOF_R, TAIL_GLASS, *B_PILLAR, *C_PILLAR, Q_END, -1.35, COWL - 0.05,
        AXLE_F + 0.475, AXLE_F - 0.475, AXLE_R + 0.475, AXLE_R - 0.475]
SHELL = car.CarShell(CURVES, K.stations(YF, YR, MUST, step=0.11, nose=(0.24, 8), tail=(0.22, 8)),
                     tuck=0.06, glass_bulge=0.012)


def roof_z(y):
    return SHELL.c["zr"](y) + SHELL.c["crown"](y)


def pillar(y, z):
    return "trim_gloss" if y > Q_END + 0.02 else "slot_paint"


def cladding(band, y, z, nrm):
    if band in (B_SILL, B_LOWER) and z < 0.50:
        return "trim_black"
    return None


def build_shell(v):
    mat = K.body_materials(COWL, ROOF_F, ROOF_R, TAIL_GLASS, WINDOWS, pillar=pillar,
                           frame="trim_gloss", lower=cladding)
    obj = SHELL.build("body", mat, smooth_angle=32)
    K.arches(obj, [(AXLE_F, ARCH[1], ARCH[0]), (AXLE_R, ARCH[1], ARCH[0])], depth=0.36, profile=ARCH_CUT)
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
        [(COWL - 0.02, 1.20), (1.00, 1.0), (0.975, 0.70), (0.965, 0.47)],
        [(-0.03, 1.23), (-0.03, 0.47)],
        [(C_PILLAR[0] - 0.02, 1.25), (-1.13, 0.92), (-0.99, 0.87), (-0.87, 0.77), (-0.79, 0.60),
         (-0.76, 0.47)],
    ]
    for k, pl in enumerate(lines):
        K.add_pair(v, lib.strip(f"gap{k}", surf, S, pl, 0.007, "trim_black", offset=0.0015, step=0.08))
    # chrome window line following the rising quarter glass
    belt = [(COWL - 0.04, 1.19), (0.6, 1.214)] + \
        [(y, kink(y) - 0.012) for y in (0.0, -0.6, -1.0, -1.35, -1.45, -1.55, -1.65, -1.75, -1.85, Q_END)]
    K.add_pair(v, lib.strip("belt_chrome", surf, S, belt, 0.016, "chrome", offset=0.003, step=0.06), "decimate")
    for y0 in (0.14, -1.0):
        h = lib.rounded_poly([(y0, 1.12), (y0 + 0.16, 1.12), (y0 + 0.16, 1.152), (y0, 1.152)], 0.014, 2)
        K.add_pair(v, lib.patch("handle", surf, S, h, "chrome", offset=0.004, raise_=0.012, density=0.05))
    # squared body-colour flares
    for ax in (AXLE_F, AXLE_R):
        edge = [(ax + dy, WHEEL_Z + dz) for dy, dz in ARCH_EDGE[::-1]]
        K.arch_flare(v, surf, edge, (ax, WHEEL_Z), width=0.10, thick=0.03, mat="slot_paint", lip=0.03)
    K.add_pair(v, lib.patch("repeater", surf, S, lib.rounded_poly(
        [(1.80, 1.00), (1.90, 1.00), (1.90, 1.03), (1.80, 1.03)], 0.01, 1), "slot_blinkR", offset=0.004,
        raise_=0.004, density=0.05))
    SL = Frame.side(2.5, right=False)
    v.body(lib.strip("fuel_lid", surf, SL, lib.rounded_poly(
        [(-1.62, 1.04), (-1.80, 1.04), (-1.80, 1.17), (-1.62, 1.17)], 0.02, 2), 0.006, "trim_black",
        offset=0.0015, step=0.05, closed=True), "drop")
    # side steps between the wheels
    y0, y1 = AXLE_F - 0.52, AXLE_R + 0.52
    step = lib.box("side_step", (0.17, y0 - y1, 0.05), (0.86, (y0 + y1) / 2, 0.41), bevel=0.015, segments=1,
                   mat="trim_black")
    trim = lib.box("step_trim", (0.03, y0 - y1 - 0.04, 0.03), (0.935, (y0 + y1) / 2, 0.428), bevel=0.008,
                   segments=1, mat="alloy")
    for o, lod in ((step, "keep"), (trim, "drop")):
        K.add_pair(v, o, lod)
    for yb in (y0 - 0.2, (y0 + y1) / 2, y1 + 0.2):
        K.add_pair(v, lib.box("step_bracket", (0.12, 0.05, 0.08), (0.80, yb, 0.40), mat="chassis"))
    # ladder frame rails and fuel tank seen under the high body
    for x in (0.42, -0.42):
        v.body(lib.box("frame_rail", (0.09, AXLE_F - AXLE_R + 0.5, 0.14), (x, (AXLE_F + AXLE_R) / 2, 0.43),
                       mat="chassis"), "keep")
    v.body(lib.box("tank", (0.70, 0.70, 0.20), (0.0, AXLE_R + 0.75, 0.40), bevel=0.03, segments=1,
                   mat="chassis"), "drop")
    K.door_mirror(v, (0.84, COWL - 0.14, 1.24), length=0.17, height=0.15, depth=0.10, reach=0.0, yaw=6,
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
    z0 = roof_z(ROOF_R)
    sp = lib.extrude_profile("spoiler", [(ROOF_R + 0.08, roof_z(ROOF_R + 0.08) + 0.002), (ROOF_R - 0.05, z0 - 0.014),
                                         (ROOF_R - 0.10, z0 - 0.05), (ROOF_R - 0.085, z0 - 0.066),
                                         (ROOF_R - 0.01, z0 - 0.06)], 1.36, "YZ", bevel=0.012,
                             mat="slot_paint")
    v.body(sp, "keep")
    v.body(lib.box("hmsl", (0.30, 0.01, 0.016), (0, ROOF_R - 0.095, z0 - 0.055), bevel=0.003, segments=1,
                   mat="slot_brake"), "drop")
    K.rear_wiper(v, surf, [(0.0, 1.42), (0.32, 1.58)])
    v.body(lib.cylinder("exhaust", 0.03, 0.12, (-0.50, -2.24, 0.47), axis="Y", segments=12, mat="chrome"), "drop")
    v.body(lib.box("shark_fin", (0.07, 0.18, 0.055), (0, -1.75, roof_z(-1.75) + 0.02), bevel=0.022, segments=2,
                   mat="slot_paint", taper=(0.5, 0.4)), "drop")


def build(v):
    v.ao_distance = 0.55
    v.preview_paint = "#f4f7fa"
    v.ao_overlay = K.ao_overlay
    shell = build_shell(v)
    surf = lib.Surface([shell])
    front(v, surf)
    side(v, surf)
    rear(v, surf)
    K.wipers(v, surf, [(0.50, COWL - 0.07), (-0.14, COWL - 0.07)], 0.62, 176)
    K.interior(v, SHELL, COWL - 0.03, TAIL_GLASS + 0.05, floor=0.50, dash=(COWL - 0.13, 1.15, 0.38, 0.24),
               seats=(0.12, 0.80, 0.40), rear_seat=(-0.92, 0.82, 1.44), steer=(0.40, COWL - 0.30, 1.27))
    K.four_wheels(v, AXLE_F, AXLE_R, TRACK, TYRE_R, 0.265, 18, dict(
        spokes=6, w_hub=0.08, w_rim=0.045, face="alloy", wall="alloy_dark", lugs=6, dish=0.024,
        recess=0.08))
