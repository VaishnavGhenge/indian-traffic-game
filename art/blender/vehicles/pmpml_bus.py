"""Pune city bus in PMPML style (Tata Starbus / Marcopolo-type CNG standard-floor body):
boxy shell with a deep two-piece windscreen, destination board above it, large side
windows with black pillars and a sliding upper pane, two doors on the kerb side
(left, -X: India drives on the left), roof CNG cylinder pod and escape hatches,
rear engine hatch, rabbit-ear mirrors on stalks, seats and grab rails behind the glass.
Built at the TD_VEHICLE_SPECS size (10.6 x 2.52 x 3.15 m, wheelbase 5.4 m)."""

import math

import lib
from lib import Frame, Vector
from lib import heavy_parts as hp

KIND = "pmpml_bus"

FRONT, REAR = 5.25, -5.25
AXLE_F = 3.00
AXLE_R = AXLE_F - 5.4
TYRE_R, TYRE_W = 0.51, 0.28
TRACK_F, TRACK_R = 2.06, 1.84
FLOOR = 0.95

WS_Z = (1.10, 2.55)        # windscreen glass
WS_FRAME = (1.06, 2.58)
WS_HW = 1.12
DEST_Z = (2.63, 2.88)
GLASS_Z = (1.62, 2.50)     # side glass
FRAME_Z = (1.58, 2.55)
SLIDE_Z = 2.12             # sliding upper pane line
REAR_GLASS = (1.95, 2.50, 0.95)

# doors on the left (kerb) side: (y0, y1)
DOORS = [(3.68, 4.78), (-1.55, -0.45)]
DOOR_GLASS_Z = (1.10, 2.48)


WIN_R = hp.spans([4.92, 3.95, 2.78, 1.60, 0.42, -0.76, -1.94, -3.12, -4.30, -5.02])
WIN_L = hp.spans([3.60, 2.45, 1.25, 0.05]) + hp.spans([-1.62, -2.78, -3.92, -5.02])
# driver's window and the fixed pane over the front door on the left
WIN_R[0] = (4.0, 4.86)
WIN_L = [(4.84, 4.95)] + WIN_L

LEVELS = [  # z, front y, rear y, half width, front radius, rear radius
    (0.36, 5.17, -5.18, 1.21, 0.12, 0.12),
    (0.46, 5.235, -5.24, 1.25, 0.15, 0.15),
    (1.00, 5.25, -5.25, 1.25, 0.15, 0.15),
    (WS_FRAME[0], 5.25, -5.25, 1.25, 0.15, 0.15),
    (WS_Z[0], 5.25, -5.25, 1.25, 0.15, 0.15),
    (1.40, 5.245, -5.25, 1.25, 0.15, 0.15),
    (1.48, 5.244, -5.25, 1.25, 0.15, 0.15),
    (FRAME_Z[0], 5.242, -5.25, 1.25, 0.15, 0.15),
    (GLASS_Z[0], 5.241, -5.25, 1.25, 0.15, 0.15),
    (REAR_GLASS[0], 5.232, -5.25, 1.25, 0.15, 0.15),
    (SLIDE_Z, 5.228, -5.25, 1.25, 0.15, 0.15),
    (GLASS_Z[1], 5.215, -5.25, 1.25, 0.15, 0.15),
    (WS_Z[1], 5.214, -5.25, 1.25, 0.15, 0.15),
    (WS_FRAME[1], 5.212, -5.25, 1.25, 0.15, 0.15),
    (DEST_Z[0], 5.21, -5.25, 1.25, 0.15, 0.15),
    (DEST_Z[1], 5.20, -5.248, 1.248, 0.16, 0.16),
    (2.95, 5.18, -5.24, 1.235, 0.18, 0.17),
    (2.99, 5.12, -5.20, 1.19, 0.22, 0.21),
    (3.01, 5.00, -5.10, 1.08, 0.30, 0.30),
]
XBREAKS = [0.035, 0.06, 0.95, 1.0, WS_HW, WS_HW + 0.04]


def ybreaks():
    ys = set()
    for a, b in WIN_R + WIN_L:
        ys.update((round(a, 3), round(b, 3)))
    for a, b in DOORS:
        m = (a + b) / 2
        ys.update((a, b, a + 0.06, b - 0.06, m - 0.02, m + 0.02))
    ys.update((-0.20, 0.30))   # side destination board by the middle door
    return sorted(ys)


def side_mat(left, y, z):
    if left:
        for a, b in DOORS:
            if a < y < b:
                m = (a + b) / 2
                if z < 0.47:
                    return "trim_black"
                if DOOR_GLASS_Z[0] < z < DOOR_GLASS_Z[1] and a + 0.06 < y < b - 0.06 and abs(y - m) > 0.02:
                    return "glass"
                if z < DOOR_GLASS_Z[0] and abs(y - m) > 0.02 and a + 0.06 < y < b - 0.06:
                    return "slot_paint"
                if z > FRAME_Z[1] + 0.02:
                    return "paint_white"
                return "trim_black"
    if GLASS_Z[0] < z < GLASS_Z[1]:
        return "glass" if hp.in_spans(y, WIN_L if left else WIN_R) else "trim_black"
    if FRAME_Z[0] < z < FRAME_Z[1]:
        return "trim_black"
    if z > FRAME_Z[1]:
        return "paint_white"
    return "slot_paint"


def body_material(i, j, c, n):
    ax, z = abs(c.x), c.z
    if n.z < -0.7:
        return "chassis"
    if n.z > 0.7:
        return "paint_white"
    if n.y > 0.7:
        if WS_Z[0] < z < WS_Z[1] and ax < WS_HW:
            return "trim_black" if ax < 0.035 else "glass"
        if WS_FRAME[0] < z < WS_FRAME[1] and ax < WS_HW + 0.04:
            return "trim_black"
        if DEST_Z[0] < z < DEST_Z[1] and ax < 1.0:
            return "trim_gloss"
        if z > WS_FRAME[1]:
            return "paint_white"
        return "slot_paint"
    if n.y < -0.7:
        g0, g1, hw = REAR_GLASS
        if g0 < z < g1 and ax < hw:
            return "glass"
        if g0 - 0.05 < z < g1 + 0.05 and ax < hw + 0.05:
            return "trim_black"
        if z > FRAME_Z[1]:
            return "paint_white"
        return "slot_paint"
    if abs(n.x) > 0.7:
        return side_mat(c.x < 0, c.y, z)
    # rounded corners: black pillars in the glazed band, livery elsewhere
    if FRAME_Z[0] < z < FRAME_Z[1] or (c.y > 0 and WS_FRAME[0] < z < WS_FRAME[1]):
        return "trim_black"
    if z > FRAME_Z[1]:
        return "paint_white"
    return "slot_paint"


def levels(inset=0.0):
    return [(z, f - inset, r + inset, hw - inset, rf, rr) for z, f, r, hw, rf, rr in LEVELS]


def build_shell(v):
    yb = ybreaks()
    shell = lib.loft("body", hp.body_levels(levels(), XBREAKS, yb, n=4), hp.outward(body_material),
                     smooth_angle=30, cap_mats=("chassis", "paint_white"))
    lib.car.wheel_arches(shell, [(AXLE_F, TYRE_R, TYRE_R + 0.09)], depth=0.40, segments=32)
    lib.car.wheel_arches(shell, [(AXLE_R, TYRE_R, TYRE_R + 0.10)], depth=0.72, segments=32)
    lib.smooth(shell, 30)
    v.body(shell)
    tub_levels = [l for l in levels(0.05) if FLOOR - 0.01 < l[0] < 2.96]
    tub = lib.loft("tub", hp.body_levels(tub_levels, XBREAKS, yb, n=2), "interior", smooth_angle=40,
                   cap_mats=("plastic_grey", "interior"))
    tub.data.flip_normals()
    v.body(tub, 0.15)
    return shell


def front_details(v, surf):
    F = Frame.front(6.0)
    # destination board LEDs, wipers, centre trim
    v.body(lib.patch("dest_led", surf, F, hp.rect(-0.80, 2.70, 0.80, 2.81, 0.01), "dest_led", offset=0.004,
                     raise_=0.004, density=0.2), "keep")
    for x0 in (-0.95, 0.10):
        wp = lib.box("wiper", (0.85, 0.022, 0.022), (x0 + 0.42, 5.27, 1.16), mat="trim_black")
        lib.rotate(wp, 9, "Y", pivot=(x0, 5.27, 1.16))
        v.body(wp, "drop")
    # lower front mask: black panel with grille slots, headlamps and indicators at the corners
    v.body(lib.patch("mask", surf, F, hp.rect(-1.18, 0.62, 1.18, 1.00, 0.04), "trim_black", offset=0.003,
                     raise_=0.01, density=0.15), "decimate")
    for k in range(4):
        z = 0.70 + k * 0.07
        v.body(lib.strip("grille_slot", surf, F, [(-0.55, z), (0.55, z)], 0.03, "plastic_grey", offset=0.016,
                         step=0.4), "drop")
    for o in hp.lamp(surf, F, hp.rect(0.66, 0.70, 1.08, 0.94, 0.03), hp.rect(0.69, 0.73, 1.05, 0.91, 0.02),
                     "slot_head"):
        for q in lib.pair(o):
            v.body(q, "keep")
    for o in hp.lamp(surf, F, hp.rect(1.10, 0.70, 1.20, 0.94, 0.02), hp.rect(1.115, 0.72, 1.185, 0.92, 0.015),
                     "slot_blinkR"):
        for q in lib.pair(o):
            v.body(q, "keep")
    # marker lamps on the roof dome
    for x in (-0.9, -0.6, 0.6, 0.9):
        v.body(lib.box("marker", (0.12, 0.04, 0.05), (x, 5.20, 2.92), bevel=0.01, segments=1,
                       mat="reflector_amber"), "drop")
    # bumper, tow eyes, plate
    v.body(lib.box("bumper", (2.44, 0.22, 0.26), (0, 5.22, 0.50), bevel=0.04, segments=2, mat="plastic_grey"),
           "keep")
    for x in (-0.6, 0.6):
        v.body(lib.box("tow_eye", (0.08, 0.08, 0.08), (x, 5.36, 0.42), mat="chassis"), "drop")
    for q in hp.plate("plate_f", (0, 5.335, 0.52), facing=1, size=(0.50, 0.12)):
        v.body(q, "keep")
    # rabbit-ear mirrors
    for o in hp.mirror_ear("mirror", [(1.12, 5.16, 2.78), (1.20, 5.32, 2.86), (1.24, 5.46, 2.70)],
                           (1.20, 5.46, 2.36)):
        for q in lib.pair(o):
            v.body(q, "keep" if "head" in o.name else "drop")


def side_details(v, surf):
    S = Frame.side(2.0, right=True)
    L = Frame.side(2.0, right=False)
    # yellow belt stripe and the rubbing strip along both sides
    arches = [(AXLE_F - 0.62, AXLE_F + 0.62), (AXLE_R - 0.64, AXLE_R + 0.64)]
    for fr, left in ((S, False), (L, True)):
        for name, z, w, m in (("belt_stripe", 1.44, 0.07, "livery_yellow"), ("rub_strip", 0.66, 0.05,
                                                                              "trim_black")):
            cuts = (DOORS if left else []) + (arches if z < 1.2 else [])
            for a, b in hp.subtract_spans((REAR + 0.20, FRONT - 0.20), cuts, pad=0.03):
                v.body(lib.strip(name, surf, fr, [(a, z), (b, z)], w, m, offset=0.003, step=0.4), "keep")
    # sliding window rails across the glazed band
    for fr, sp in ((S, WIN_R[1:]), (L, WIN_L[1:])):
        for a, b in sp:
            v.body(lib.strip("slide_rail", surf, fr, [(a, SLIDE_Z), (b, SLIDE_Z)], 0.03, "trim_black", offset=0.004,
                             step=0.6), "drop")
    # side destination board by the middle door, side repeaters, reflectors
    v.body(lib.patch("side_dest", surf, L, hp.rect(-0.18, 2.24, 0.28, 2.42, 0.01), "trim_gloss", offset=0.006,
                     raise_=0.006, density=0.2), "drop")
    v.body(lib.patch("side_dest_led", surf, L, hp.rect(-0.14, 2.30, 0.24, 2.36, 0.005), "dest_led", offset=0.014,
                     density=0.2), "drop")
    for q in lib.pair(lib.patch("repeater", surf, S, hp.rect(4.55, 1.20, 4.70, 1.26, 0.02), "slot_blinkR",
                                offset=0.003, raise_=0.01, density=0.05)):
        v.body(q, "keep")
    for y in (1.5, -0.5, -3.6):
        for q in lib.pair(lib.patch("side_refl", surf, S, hp.rect(y, 0.52, y + 0.12, 0.57, 0.01),
                                    "reflector_amber", offset=0.004, density=0.05)):
            v.body(q, "drop")
    # door rubber seals and step wells
    for a, b in DOORS:
        m = (a + b) / 2
        v.body(lib.strip("door_seal", surf, L, [(m, 0.48), (m, 2.52)], 0.02, "rubber", offset=0.006, step=0.4),
               "drop")
        v.body(lib.box("step_well", (0.30, b - a - 0.06, 0.05), (-1.08, m, 0.62), mat="plastic_grey",
                       smooth_angle=None), "drop")
        v.body(lib.box("step_well2", (0.30, b - a - 0.06, 0.05), (-0.85, m, 0.80), mat="plastic_grey",
                       smooth_angle=None), "drop")
    # fuel filler (CNG) flap and battery box door on the right side
    v.body(lib.patch("cng_flap", surf, S, hp.rect(0.70, 0.85, 1.05, 1.15, 0.03), "trim_black", offset=0.003,
                     raise_=0.005, density=0.1), "drop")
    v.body(lib.strip("battery_door", surf, S, hp.rect(-1.40, 0.55, -0.40, 1.20, 0.03), 0.012, "trim_black",
                     offset=0.003, step=0.2, closed=True), "drop")


def rear_details(v, surf):
    R = Frame.rear(-6.0)   # u = -x
    # engine hatch with louvres
    v.body(lib.strip("hatch_gap", surf, R, hp.rect(-0.95, 0.55, 0.95, 1.55, 0.05), 0.012, "trim_black",
                     offset=0.003, step=0.2, closed=True), "drop")
    for k in range(7):
        z = 0.95 + k * 0.075
        v.body(lib.strip("louvre", surf, R, [(-0.65, z), (0.65, z)], 0.035, "trim_black", offset=0.004,
                         step=0.4), "drop")
    # tall corner lamp clusters: brake, indicator, reverse
    for o, m in ((hp.lamp(surf, R, hp.rect(-1.20, 0.62, -0.98, 1.52, 0.03),
                          hp.rect(-1.18, 1.10, -1.00, 1.48, 0.02), "slot_brake"), None),
                 ([lib.patch("tail_blink", surf, R, hp.rect(-1.18, 0.86, -1.00, 1.06, 0.02), "slot_blinkR",
                             offset=0.018, raise_=0.004, density=0.05)], None),
                 ([lib.patch("tail_rev", surf, R, hp.rect(-1.18, 0.66, -1.00, 0.82, 0.02), "lamp_clear",
                             offset=0.018, raise_=0.004, density=0.05)], None)):
        for p in o:
            for q in lib.pair(p):
                v.body(q, "keep")
    # high-level brake lamp and route number board
    v.body(lib.patch("hbl", surf, R, hp.rect(-0.30, 2.62, 0.30, 2.68, 0.02), "slot_brake", offset=0.004,
                     raise_=0.008, density=0.1), "keep")
    v.body(lib.patch("route_board", surf, R, hp.rect(-0.45, 1.70, 0.45, 1.88, 0.01), "trim_gloss", offset=0.004,
                     raise_=0.004, density=0.2), "drop")
    v.body(lib.patch("route_led", surf, R, hp.rect(-0.38, 1.75, 0.38, 1.83, 0.005), "dest_led", offset=0.01,
                     density=0.2), "drop")
    v.body(lib.box("bumper_r", (2.44, 0.20, 0.26), (0, -5.21, 0.50), bevel=0.04, segments=2, mat="plastic_grey"),
           "keep")
    for q in hp.plate("plate_r", (0, -5.32, 0.70), facing=-1, size=(0.34, 0.20)):
        v.body(q, "keep")
    v.body(lib.cylinder("exhaust", 0.06, 0.30, (0.80, -5.08, 0.34), axis="Y", segments=10, mat="steel_bare"),
           "drop")


def roof(v):
    # CNG cylinder pod over the front half of the roof, escape hatches behind it
    pod = lib.box("cng_pod", (2.02, 4.10, 0.20), (0, 2.45, 3.05), bevel=0.08, segments=3, mat="paint_white")
    v.body(pod, "decimate")
    for y in (4.30, 0.60):
        v.body(lib.box("pod_vent", (1.40, 0.10, 0.03), (0, y, 3.155), mat="plastic_grey", smooth_angle=None), "drop")
    for y in (-1.6, -3.6):
        v.body(lib.box("hatch", (0.70, 0.70, 0.06), (0, y, 3.02), bevel=0.02, segments=1, mat="plastic_grey"),
               "keep")
        v.body(lib.box("hatch_lid", (0.60, 0.60, 0.03), (0, y, 3.06), bevel=0.01, segments=1, mat="trim_black"),
               "drop")
    for x in (-1.1, 1.1):
        v.body(lib.box("gutter", (0.03, 9.8, 0.03), (x, -0.1, 2.965), mat="trim_black", smooth_angle=None), "drop")


def interior(v):
    # floor, seats in 2+2 rows (door bays left open), driver, grab rails, stanchions
    v.body(lib.box("floor", (2.36, 10.2, 0.04), (0, -0.05, FLOOR), mat="plastic_grey", smooth_angle=None), "keep")
    rows = [y for y in [3.10 - k * 0.78 for k in range(11)] if y > -4.85]
    for y in rows:
        for x, side in ((0.72, "R"), (-0.72, "L")):
            if side == "L" and any(a - 0.30 < y < b + 0.30 for a, b in DOORS):
                continue
            for o in hp.seat("seat", x, y, FLOOR, width=0.86, facing=1, cushion="interior", back="livery_blue"):
                v.body(o, "drop")
    # rear bench across the back
    for o in hp.seat("rear_bench", 0, -4.85, FLOOR + 0.20, width=2.2, facing=1, cushion="interior",
                     back="livery_blue"):
        v.body(o, "drop")
    # driver's seat, dash, steering wheel (right-hand drive)
    for o in hp.seat("driver", 0.70, 4.25, FLOOR, width=0.55, facing=1, high=True, cushion="interior",
                     back="interior"):
        v.body(o, "drop")
    v.body(lib.box("dash", (2.3, 0.40, 0.30), (0, 5.00, 1.05), bevel=0.04, segments=1, mat="interior"), "drop")
    wheel = lib.lathe("steering", [(0.016 * math.cos(a), 0.25 + 0.018 * math.sin(a))
                                   for a in [2 * math.pi * k / 6 for k in range(7)]], 16, mats="trim_black")
    lib.rotate(wheel, 90, "Z")
    lib.rotate(wheel, -60, "X")
    lib.move(wheel, 0.70, 4.75, 1.55)
    v.body(wheel, "drop")
    for x in (-0.50, 0.50):
        v.body(hp.tube("grab_rail", [(x, 4.4, 2.55), (x, -4.7, 2.55)], 0.016, "steel_bare", segs=6), "drop")
    for a, b in DOORS:
        for y in (a - 0.05, b + 0.05):
            v.body(hp.tube("stanchion", [(-0.85, y, FLOOR), (-0.85, y, 2.55)], 0.018, "livery_yellow", segs=6),
                   "drop")


def chassis(v):
    for x in (-0.45, 0.45):
        v.body(lib.box("rail", (0.09, 9.6, 0.22), (x, 0.0, 0.62), mat="chassis", smooth_angle=None), "drop")
    v.body(lib.box("axle_f", (1.85, 0.11, 0.13), (0, AXLE_F, TYRE_R - 0.06), mat="chassis", smooth_angle=None),
           "drop")
    v.body(lib.cylinder("axle_r", 0.09, 1.50, (0, AXLE_R, TYRE_R), axis="X", segments=10, mat="chassis"), "drop")
    v.body(lib.cylinder("diff", 0.20, 0.30, (0, AXLE_R, TYRE_R), axis="Y", segments=12, mat="chassis"), "drop")
    v.body(lib.box("engine", (0.9, 1.2, 0.55), (0, -4.3, 0.75), bevel=0.04, segments=1, mat="chassis"), "drop")
    v.body(lib.box("under_tray", (2.3, 9.9, 0.03), (0, 0.0, 0.40), mat="chassis", smooth_angle=None), "keep")


def build(v):
    v.ao_distance = 1.0
    v.ao_floor = 0.35
    v.preview_paint = (v.spec.get("colors") or ["#dc2626"])[0]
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
