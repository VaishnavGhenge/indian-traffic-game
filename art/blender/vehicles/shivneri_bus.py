"""MSRTC Shivneri style intercity coach (Volvo B9R with a 9400-type body): tall,
smooth shell with a big raked windscreen that wraps round the front corners and carries
the destination board behind the glass at the top, one long band of tinted glass with
thin black pillars, single front door on the kerb side (left, -X), luggage bays with
shut lines between the axles, low roof AC pod, rear engine grille and vents, white
body with a blue band and a yellow pinstripe, reclining seats behind the glass.
Built at the TD_VEHICLE_SPECS size (11.8 x 2.56 x 3.45 m, wheelbase 6.1 m)."""

import math

import lib
from lib import Frame, Vector
from lib import heavy_parts as hp

KIND = "shivneri_bus"

FRONT, REAR = 5.85, -5.85
AXLE_F = 3.20
AXLE_R = AXLE_F - 6.1
TYRE_R, TYRE_W = 0.52, 0.29
TRACK_F, TRACK_R = 2.10, 1.86
FLOOR = 1.35

WS_Z = (1.15, 2.78)        # windscreen glass below the board
BOARD_Z = (2.78, 3.05)     # destination board behind the glass
WS_FRAME = (1.10, 3.09)
LAMP_Z = (0.62, 0.95)
GLASS_Z = (1.66, 2.98)
FRAME_Z = (1.61, 3.02)
REAR_GLASS = (2.30, 3.00, 0.98)
GRILLE_Z = (0.52, 1.42)

DOOR = (4.32, 5.22)        # left front door
DOOR_GLASS_Z = (0.95, 2.95)
PILLARS = [4.27, 2.62, 0.95, -0.72, -2.39, -4.06, -5.52]
WIN_R = [(4.30, 5.40)] + hp.spans(PILLARS, 0.07)
WIN_L = [(5.27, 5.40)] + hp.spans(PILLARS, 0.07)
BAYS = [(2.44, 0.88), (0.82, -0.74), (-0.80, -2.20)]
BAY_Z = (0.44, 1.32)

LEVELS = [  # z, front y, rear y, half width, front radius, rear radius
    (0.38, 5.78, -5.80, 1.24, 0.26, 0.14),
    (0.50, 5.84, -5.85, 1.27, 0.30, 0.16),
    (LAMP_Z[0], 5.85, -5.85, 1.28, 0.32, 0.16),
    (LAMP_Z[1], 5.85, -5.85, 1.28, 0.32, 0.16),
    (WS_FRAME[0], 5.845, -5.85, 1.28, 0.32, 0.16),
    (WS_Z[0], 5.835, -5.85, 1.28, 0.32, 0.16),
    (1.45, 5.79, -5.85, 1.28, 0.33, 0.16),
    (FRAME_Z[0], 5.765, -5.85, 1.28, 0.33, 0.16),
    (GLASS_Z[0], 5.755, -5.85, 1.28, 0.33, 0.16),
    (2.20, 5.665, -5.85, 1.28, 0.34, 0.16),
    (REAR_GLASS[0], 5.645, -5.85, 1.28, 0.34, 0.16),
    (WS_Z[1], 5.56, -5.85, 1.275, 0.35, 0.16),
    (GLASS_Z[1], 5.52, -5.85, 1.27, 0.36, 0.16),
    (FRAME_Z[1], 5.51, -5.85, 1.268, 0.36, 0.16),
    (BOARD_Z[1], 5.505, -5.85, 1.267, 0.36, 0.16),
    (WS_FRAME[1], 5.49, -5.85, 1.265, 0.37, 0.16),
    (3.16, 5.40, -5.82, 1.25, 0.42, 0.20),
    (3.24, 5.26, -5.74, 1.20, 0.50, 0.26),
    (3.30, 5.02, -5.58, 1.08, 0.60, 0.36),
]
XBREAKS = [0.80, REAR_GLASS[2], REAR_GLASS[2] + 0.04]


def ybreaks():
    ys = set()
    for a, b in WIN_R + WIN_L:
        ys.update((round(a, 3), round(b, 3)))
    a, b = DOOR
    ys.update((a, b, a + 0.07, b - 0.07))
    return sorted(ys)


def side_mat(left, y, z):
    if left and DOOR[0] < y < DOOR[1]:
        if z < 0.45:
            return "trim_black"
        if DOOR_GLASS_Z[0] < z < DOOR_GLASS_Z[1] and DOOR[0] + 0.07 < y < DOOR[1] - 0.07:
            return "glass"
        if z > FRAME_Z[1] + 0.02:
            return "slot_paint"
        return "trim_black"
    if GLASS_Z[0] < z < GLASS_Z[1]:
        return "glass" if hp.in_spans(y, WIN_L if left else WIN_R) else "trim_black"
    if FRAME_Z[0] < z < FRAME_Z[1]:
        return "trim_black"
    return "slot_paint"


def body_material(i, j, c, n):
    ax, z = abs(c.x), c.z
    if n.z < -0.7:
        return "chassis"
    if n.z > 0.75:
        return "slot_paint"
    front_zone = c.y > 4.9
    if front_zone and n.y > 0.3:
        # windscreen wraps round the corners; thin A-pillar where it meets the side glass
        if n.y < 0.42 and WS_FRAME[0] < z < WS_FRAME[1]:
            return "trim_black"
        if BOARD_Z[0] < z < BOARD_Z[1]:
            return "trim_gloss"
        if WS_Z[0] < z < WS_Z[1]:
            return "glass"
        if WS_FRAME[0] < z < WS_FRAME[1]:
            return "trim_black"
        if LAMP_Z[0] < z < LAMP_Z[1]:
            return "trim_black"
        return "slot_paint"
    if n.y < -0.7:
        g0, g1, hw = REAR_GLASS
        if g0 < z < g1 and ax < hw:
            return "glass"
        if g0 - 0.05 < z < g1 + 0.05 and ax < hw + 0.04:
            return "trim_black"
        if GRILLE_Z[0] < z < GRILLE_Z[1] and ax < 0.80:
            return "trim_black"
        return "slot_paint"
    if c.y < -5.5 and FRAME_Z[0] < z < FRAME_Z[1]:
        return "trim_black"
    return side_mat(c.x < 0, c.y, z)


def levels(inset=0.0):
    return [(z, f - inset, r + inset, hw - inset, rf, rr) for z, f, r, hw, rf, rr in LEVELS]


def build_shell(v):
    yb = ybreaks()
    shell = lib.loft("body", hp.body_levels(levels(), XBREAKS, yb, n=6), hp.outward(body_material),
                     smooth_angle=28, cap_mats=("chassis", "slot_paint"))
    lib.car.wheel_arches(shell, [(AXLE_F, TYRE_R, TYRE_R + 0.09)], depth=0.40, segments=32)
    lib.car.wheel_arches(shell, [(AXLE_R, TYRE_R, TYRE_R + 0.10)], depth=0.72, segments=32)
    lib.smooth(shell, 28)
    v.body(shell)
    tub_levels = [l for l in levels(0.05) if FLOOR - 0.01 < l[0] < 3.20]
    tub = lib.loft("tub", hp.body_levels(tub_levels, XBREAKS, yb, n=2), "interior", smooth_angle=40,
                   cap_mats=("plastic_grey", "interior"))
    tub.data.flip_normals()
    v.body(tub, 0.15)
    return shell


def front_details(v, surf):
    F = Frame.front(7.0)
    v.body(lib.patch("dest_led", surf, F, hp.rect(-0.72, 2.86, 0.72, 2.97, 0.01), "dest_led", offset=0.006,
                     raise_=0.003, density=0.2), "keep")
    # headlamp band: twin projector lamps in each sweep, indicators round the corner
    for o in hp.lamp(surf, F, hp.rect(0.55, 0.66, 1.10, 0.91, 0.06), hp.rect(0.59, 0.69, 1.06, 0.88, 0.05),
                     "slot_head", bezel_mat="trim_gloss", density=0.07):
        for q in lib.pair(o):
            v.body(q, "keep" if o.name.startswith("lamp_lens") else "decimate")
    for x in (0.70, 0.92):
        for q in lib.pair(lib.patch("projector", surf, F, lib.ellipse(x, 0.785, 0.065, 0.065, 14), "chrome",
                                    offset=0.024, raise_=0.004, density=0.05)):
            v.body(q, "drop")
    for q in lib.pair(lib.patch("blink_f", surf, Frame.radial(0.96, 5.53, 0.32, 55), hp.rect(-0.07, 0.68, 0.07,
                                                                                            0.88, 0.02),
                                "slot_blinkR", offset=0.016, raise_=0.004, density=0.04)):
        v.body(q, "keep")
    # grille slats between the lamps, chrome strip under the windscreen
    for k in range(3):
        z = 0.70 + k * 0.08
        v.body(lib.strip("grille_slat", surf, F, [(-0.45, z), (0.45, z)], 0.035, "plastic_grey", offset=0.006,
                         step=0.3), "drop")
    v.body(lib.strip("ws_chrome", surf, F, [(-0.9, 1.04), (0.9, 1.04)], 0.03, "chrome", offset=0.004, step=0.3),
           "keep")
    # blue band across the nose
    v.body(lib.strip("nose_band", surf, F, [(-0.85, 0.99), (0.85, 0.99)], 0.05, "livery_blue", offset=0.003,
                     step=0.3), "keep")
    # wipers parked at the bottom of the screen
    for x0 in (-1.0, 0.05):
        wp = lib.box("wiper", (0.95, 0.022, 0.022), (x0 + 0.47, 5.86, 1.22), mat="trim_black")
        lib.rotate(wp, 6, "Y", pivot=(x0, 5.86, 1.22))
        lib.rotate(wp, -12, "X", pivot=(0, 5.86, 1.22))
        v.body(wp, "drop")
    for q in hp.plate("plate_f", (0, 5.86, 0.48), facing=1, size=(0.50, 0.12)):
        v.body(q, "keep")
    v.body(lib.box("bumper_lip", (2.30, 0.10, 0.06), (0, 5.80, 0.40), mat="trim_black", smooth_angle=None), "keep")
    for o in hp.mirror_ear("mirror", [(1.05, 5.45, 3.06), (1.18, 5.72, 3.10), (1.22, 5.98, 2.92)],
                           (1.19, 5.98, 2.58), head_size=(0.20, 0.05, 0.40)):
        for q in lib.pair(o):
            v.body(q, "keep" if "head" in o.name else "drop")


def side_details(v, surf):
    S = Frame.side(2.0, right=True)
    L = Frame.side(2.0, right=False)
    arches = [(AXLE_F - 0.62, AXLE_F + 0.62), (AXLE_R - 0.64, AXLE_R + 0.64)]
    for fr, left in ((S, False), (L, True)):
        for name, z, w, m in (("blue_band", 1.33, 0.30, "livery_blue"), ("pinstripe", 1.525, 0.035,
                                                                          "livery_yellow")):
            cuts = ([DOOR] if left else []) + (arches if z - w / 2 < 1.16 else [])
            for a, b in hp.subtract_spans((REAR + 0.15, FRONT - 0.40), cuts, pad=0.03):
                v.body(lib.strip(name, surf, fr, [(a, z), (b, z)], w, m, offset=0.003, step=0.5), "keep")
        # luggage bays: shut lines, handles, hinge line
        for a, b in BAYS:
            v.body(lib.strip("bay_gap", surf, fr, hp.rect(b, BAY_Z[0], a, BAY_Z[1], 0.04), 0.012, "trim_black",
                             offset=0.004, step=0.3, closed=True), "drop")
            m = (a + b) / 2
            v.body(lib.patch("bay_handle", surf, fr, hp.rect(m - 0.10, 0.56, m + 0.10, 0.60, 0.01), "chrome",
                             offset=0.005, raise_=0.008, density=0.05), "drop")
        # engine bay vents behind the rear wheel
        v.body(lib.patch("vent", surf, fr, hp.rect(-5.45, 0.62, -3.75, 1.10, 0.04), "trim_black", offset=0.003,
                         raise_=0.004, density=0.25), "decimate")
        for k in range(5):
            z = 0.68 + k * 0.09
            v.body(lib.strip("vent_slat", surf, fr, [(-5.40, z), (-3.80, z)], 0.03, "plastic_grey", offset=0.01,
                             step=0.5), "drop")
        # side marker reflectors
        for y in (2.0, -0.2, -3.5):
            v.body(lib.patch("side_refl", surf, fr, hp.rect(y, 0.47, y + 0.12, 0.52, 0.01), "reflector_amber",
                             offset=0.004, density=0.05), "drop")
    for q in lib.pair(lib.patch("repeater", surf, S, hp.rect(4.70, 0.98, 4.85, 1.03, 0.02), "slot_blinkR",
                                offset=0.004, raise_=0.01, density=0.05)):
        v.body(q, "keep")
    # door: centre seal, handle, steps inside
    v.body(lib.strip("door_seal", surf, L, [((DOOR[0] + DOOR[1]) / 2, 0.48), ((DOOR[0] + DOOR[1]) / 2, 2.98)],
                     0.02, "rubber", offset=0.006, step=0.5), "drop")
    for k, z in enumerate((0.50, 0.78, 1.06)):
        v.body(lib.box("door_step", (0.34, DOOR[1] - DOOR[0] - 0.10, 0.05), (-1.08 + k * 0.30, sum(DOOR) / 2, z),
                       mat="plastic_grey", smooth_angle=None), "drop")
    v.body(hp.tube("door_rail", [(-0.75, DOOR[0] - 0.02, 1.15), (-0.75, DOOR[0] - 0.02, 2.35)], 0.016,
                   "steel_bare", segs=6), "drop")


def rear_details(v, surf):
    R = Frame.rear(-7.0)   # u = -x
    for k in range(8):
        z = GRILLE_Z[0] + 0.08 + k * 0.105
        v.body(lib.strip("grille_bar", surf, R, [(-0.74, z), (0.74, z)], 0.04, "plastic_grey", offset=0.006,
                         step=0.5), "drop")
    for o in hp.lamp(surf, R, hp.rect(-1.24, 0.55, -1.00, 1.95, 0.05), hp.rect(-1.21, 1.42, -1.03, 1.90, 0.03),
                     "slot_brake", bezel_mat="trim_gloss", density=0.1):
        for q in lib.pair(o):
            v.body(q, "keep" if o.name.startswith("lamp_lens") else "decimate")
    for name, z0, z1, m, mode in (("tail_blink", 1.05, 1.36, "slot_blinkR", "keep"),
                                  ("tail_rev", 0.62, 0.98, "lamp_clear", "decimate")):
        for q in lib.pair(lib.patch(name, surf, R, hp.rect(-1.21, z0, -1.03, z1, 0.03), m, offset=0.018,
                                    raise_=0.004, density=0.1)):
            v.body(q, mode)
    v.body(lib.patch("hbl", surf, R, hp.rect(-0.35, 3.08, 0.35, 3.13, 0.02), "slot_brake", offset=0.004,
                     raise_=0.008, density=0.1), "keep")
    v.body(lib.patch("route_board", surf, R, hp.rect(-0.45, 1.98, 0.45, 2.18, 0.01), "trim_gloss", offset=0.004,
                     raise_=0.004, density=0.2), "drop")
    v.body(lib.patch("route_led", surf, R, hp.rect(-0.38, 2.04, 0.38, 2.12, 0.005), "dest_led", offset=0.01,
                     density=0.2), "drop")
    v.body(lib.box("bumper_r", (2.46, 0.14, 0.22), (0, -5.82, 0.44), bevel=0.04, segments=2, mat="trim_black"),
           "keep")
    for q in hp.plate("plate_r", (0, -5.90, 0.44), facing=-1, size=(0.50, 0.12)):
        v.body(q, "keep")


def roof(v):
    pod = lib.box("ac_pod", (1.90, 3.60, 0.17), (0, 0.40, 3.36), bevel=0.07, segments=3, mat="slot_paint",
                  taper=(0.92, 0.94))
    v.body(pod, "decimate")
    for y in (1.6, -0.8):
        v.body(lib.box("pod_grille", (1.30, 0.50, 0.02), (0, y, 3.445), mat="trim_black", smooth_angle=None), "drop")
    v.body(lib.box("hatch", (0.70, 0.70, 0.05), (0, -3.4, 3.31), bevel=0.02, segments=1, mat="plastic_grey"), "keep")
    v.body(lib.box("hatch2", (0.70, 0.70, 0.05), (0, 3.2, 3.31), bevel=0.02, segments=1, mat="plastic_grey"), "keep")


def interior(v):
    v.body(lib.box("deck", (2.40, 10.6, 0.04), (0, -0.30, FLOOR), mat="plastic_grey", smooth_angle=None), "keep")
    for k in range(12):
        y = 3.85 - k * 0.80
        for x in (0.68, -0.68):
            for o in hp.seat("seat", x, y, FLOOR, width=0.92, facing=1, high=True, cushion="interior",
                             back="plastic_grey"):
                v.body(o, "drop")
    # driver sits lower at the front right, dash under the screen
    for o in hp.seat("driver", 0.68, 4.85, 0.95, width=0.55, facing=1, high=True, cushion="interior",
                     back="interior"):
        v.body(o, "drop")
    v.body(lib.box("dash", (2.3, 0.45, 0.35), (0, 5.45, 1.25), bevel=0.05, segments=1, mat="interior"), "drop")
    wheel = lib.lathe("steering", [(0.016 * math.cos(a), 0.24 + 0.018 * math.sin(a))
                                   for a in [2 * math.pi * k / 6 for k in range(7)]], 16, mats="trim_black")
    lib.rotate(wheel, 90, "Z")
    lib.rotate(wheel, -55, "X")
    lib.move(wheel, 0.68, 5.25, 1.75)
    v.body(wheel, "drop")
    v.body(lib.box("partition", (1.3, 0.05, 0.90), (0.55, 4.45, FLOOR + 0.45), mat="interior",
                   smooth_angle=None), "drop")
    for x in (-1.05, 1.05):
        v.body(lib.box("parcel_rack", (0.42, 9.4, 0.06), (x, -0.6, 2.98), mat="plastic_grey", smooth_angle=None),
               "drop")


def chassis(v):
    for x in (-0.45, 0.45):
        v.body(lib.box("rail", (0.09, 10.8, 0.22), (x, -0.2, 0.62), mat="chassis", smooth_angle=None), "drop")
    v.body(lib.box("axle_f", (1.90, 0.11, 0.13), (0, AXLE_F, TYRE_R - 0.06), mat="chassis", smooth_angle=None),
           "drop")
    v.body(lib.cylinder("axle_r", 0.09, 1.55, (0, AXLE_R, TYRE_R), axis="X", segments=10, mat="chassis"), "drop")
    v.body(lib.cylinder("diff", 0.21, 0.32, (0, AXLE_R, TYRE_R), axis="Y", segments=12, mat="chassis"), "drop")
    v.body(lib.box("under_tray", (2.35, 11.2, 0.03), (0, 0.0, 0.42), mat="chassis", smooth_angle=None), "keep")


def build(v):
    v.ao_distance = 1.0
    v.ao_floor = 0.35
    v.preview_paint = (v.spec.get("colors") or ["#f1f5f9"])[0]
    hp.set_emissive("dest_led", 1.5)
    shell = build_shell(v)
    surf = lib.Surface([shell])
    front_details(v, surf)
    side_details(v, surf)
    rear_details(v, surf)
    roof(v)
    interior(v)
    chassis(v)
    hp.axle_wheels(v, [("", AXLE_F, TRACK_F, True, "truck_front"),
                       ("", AXLE_R, TRACK_R, False, "truck_dual")], TYRE_R, TYRE_W, rim_in=22.5)
