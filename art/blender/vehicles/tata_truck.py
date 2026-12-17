"""Tata LPT-style rigid two-axle goods truck as seen on Indian highways: flat-fronted
semi-forward cab with a split windscreen and louvred grille, timber high-side body
with a hand-painted tailgate, a canopy ("top") over the cab, a tarpaulin-covered
load, dual rear wheels, mudflaps and a striped under-run bar.
Built at the TD_VEHICLE_SPECS size (7.4 x 2.42 x 3.25 m, wheelbase 4.2 m)."""

import math

import lib
from lib import Frame, Vector

KIND = "tata_truck"

HALF_L = 3.70
AXLE_F, AXLE_R = 2.40, -1.80
TYRE_R, TYRE_W = 0.52, 0.27
TRACK_F, TRACK_R = 1.95, 1.80

CAB_REAR = 1.80
GLASS_Z = (1.70, 2.38)
FRAME_Z = (1.66, 2.42)
DECK_Z = (1.15, 1.25)
BODY_FRONT, BODY_REAR = 1.68, -HALF_L
BODY_HW = 1.21
SIDE_TOP = 2.47

# cab rings: z, front y, rear y, half width, front corner radius
CAB_RINGS = [
    (0.76, 3.63, CAB_REAR, 1.11, 0.10),
    (1.00, 3.63, CAB_REAR, 1.12, 0.10),
    (1.30, 3.625, CAB_REAR, 1.12, 0.10),
    (1.62, 3.615, CAB_REAR, 1.12, 0.10),
    (1.66, 3.612, CAB_REAR, 1.12, 0.10),
    (1.70, 3.61, CAB_REAR, 1.12, 0.10),
    (2.04, 3.585, CAB_REAR, 1.12, 0.105),
    (2.38, 3.56, CAB_REAR, 1.115, 0.11),
    (2.42, 3.557, CAB_REAR, 1.113, 0.11),
    (2.52, 3.55, CAB_REAR, 1.105, 0.12),
    (2.63, 3.525, CAB_REAR + 0.01, 1.085, 0.14),
    (2.70, 3.48, CAB_REAR + 0.04, 1.045, 0.17),
    (2.735, 3.40, CAB_REAR + 0.09, 0.97, 0.22),
]
XBREAKS = [0.035, 0.07, 0.32, 0.50, 0.54, 0.70, 0.96, 0.99]
YBREAKS = [3.44, 3.40, 3.36, 3.06, 3.02, 2.98, 2.62, 2.08, 2.04, 1.92]


def cab_rings(inset=0.0):
    rings = []
    for z, f, r, hw, rad in CAB_RINGS:
        rings.append(lib.rounded_rect(hw - inset, f - inset, r + inset, max(0.02, rad - inset * 0.5),
                                      z, n=3, xbreaks=XBREAKS, ybreaks=YBREAKS))
    return rings


def cab_material(i, j, c, n):
    gz = GLASS_Z[0] < c.z < GLASS_Z[1]
    fz = FRAME_Z[0] < c.z < FRAME_Z[1]
    ax = abs(c.x)
    if n.y > 0.8:   # front
        if gz and 0.07 < ax < 0.96:
            return "glass"
        if fz and ax < 0.99:
            return "trim_black"
        return "slot_paint"
    if abs(n.x) > 0.8:   # sides
        if gz and (2.08 < c.y < 2.98 or 3.06 < c.y < 3.36):
            return "glass"
        if fz and 2.04 < c.y < 3.40:
            return "trim_black"
        return "slot_paint"
    if n.y < -0.8:   # back of the cab
        if gz and ax < 0.50:
            return "glass"
        if fz and ax < 0.54:
            return "trim_black"
        return "slot_paint"
    return "slot_paint"


def build_cab(v):
    cab = lib.loft("cab", cab_rings(), cab_material, cap_start=True, cap_end=True,
                   smooth_angle=30, cap_mats=("chassis", "slot_paint"))
    lib.car.wheel_arches(cab, [(AXLE_F, TYRE_R + 0.02, TYRE_R + 0.09)], depth=0.42, segments=32)
    lib.smooth(cab, 30)
    v.body(cab)
    tub = lib.loft("cab_tub", cab_rings(0.05)[1:-1], "interior", smooth_angle=40,
                   cap_mats=("interior", "interior"))
    tub.data.flip_normals()
    v.body(tub, "decimate")
    return cab


def cab_details(v, surf):
    F = Frame.front(4.6)
    # grille panel with louvres between the headlamps
    grille = lib.rounded_poly([(-0.66, 1.52), (0.66, 1.52), (0.66, 0.96), (-0.66, 0.96)], 0.04, 2)
    v.body(lib.patch("grille", surf, F, grille, "trim_black", offset=0.003, raise_=0.012, density=0.12),
           "decimate")
    for k in range(8):
        z = 1.00 + k * 0.064
        v.body(lib.strip(f"louvre{k}", surf, F, [(-0.62, z), (0.62, z)], 0.026, "slot_paint",
                         offset=0.02, step=0.3), "drop")
    v.body(lib.strip("grille_trim", surf, F, [(-0.66, 1.555), (0.66, 1.555)], 0.03, "chrome",
                     offset=0.004, step=0.3), "keep")
    v.body(lib.patch("badge", surf, F, lib.ellipse(0, 1.43, 0.09, 0.045, 14), "chrome", offset=0.022,
                     raise_=0.006, density=0.05), "drop")
    # headlamps (rectangular, in black bezels), indicators and parking lamps above them
    for part in (
        lib.patch("head_bezel", surf, F, lib.rounded_poly([(0.70, 1.28), (1.02, 1.28), (1.02, 1.00),
                                                           (0.70, 1.00)], 0.03, 2),
                  "trim_black", offset=0.003, raise_=0.012, density=0.1),
        lib.patch("head", surf, F, lib.rounded_poly([(0.73, 1.25), (0.99, 1.25), (0.99, 1.03),
                                                     (0.73, 1.03)], 0.03, 2),
                  "slot_head", offset=0.02, raise_=0.006, density=0.06),
        lib.patch("head_ring", surf, F, lib.ellipse(0.86, 1.14, 0.075, 0.075, 16), "chrome",
                  offset=0.03, density=0.05),
        lib.patch("blink_f", surf, F, lib.rounded_poly([(0.76, 1.44), (0.98, 1.44), (0.98, 1.34),
                                                        (0.76, 1.34)], 0.02, 1),
                  "slot_blinkR", offset=0.003, raise_=0.012, density=0.06),
    ):
        for q in lib.pair(part):
            v.body(q, "decimate" if part.name in ("head", "blink_f") else "drop")
    # windscreen rubber, wipers hanging from the top (as on the LPT cab), sun visor
    for x0 in (-1, 1):
        v.body(lib.strip("ws_frame", surf, F, lib.rounded_poly(
            [(x0 * 0.075, 2.375), (x0 * 0.955, 2.375), (x0 * 0.955, 1.705), (x0 * 0.075, 1.705)],
            0.06, 3), 0.025, "rubber", offset=0.004, step=0.1, closed=True), "drop")
        wp = lib.box("wiper", (0.018, 0.02, 0.55), (x0 * 0.5, 3.60, 2.08), mat="trim_black")
        lib.rotate(wp, x0 * 14, "Y", pivot=(x0 * 0.5, 3.60, 2.36))
        v.body(wp, "drop")
    visor = lib.box("visor", (2.16, 0.22, 0.04), (0, 3.62, 2.47), bevel=0.012, segments=1,
                    mat="slot_paint")
    lib.rotate(visor, -12, "X", pivot=(0, 3.55, 2.47))
    v.body(visor, "keep")
    # side: door gaps, handles, steps, mirrors on arms
    S = Frame.side(2.0, right=True)
    door = [(2.02, 1.12), (2.02, 2.44), (3.01, 2.44), (3.01, 1.20), (2.95, 1.12)]
    for q in lib.pair(lib.strip("door_gap", surf, S, door, 0.008, "trim_black", offset=0.002,
                                step=0.1, closed=True)):
        v.body(q, "drop")
    for q in lib.pair(lib.box("handle", (0.03, 0.16, 0.035), (1.126, 2.16, 1.58), bevel=0.008,
                              segments=1, mat="chrome")):
        v.body(q, "drop")
    for q in lib.pair(lib.box("step", (0.28, 0.40, 0.04), (1.02, 1.98, 0.62), bevel=0.01, segments=1,
                              mat="steel_bare")):
        v.body(q, "drop")
    arm = lib.cylinder("mirror_arm", 0.012, 0.16, (1.18, 3.38, 2.10), axis="X", segments=8, mat="chrome")
    arm2 = lib.cylinder("mirror_arm2", 0.012, 0.16, (1.18, 3.38, 1.80), axis="X", segments=8, mat="chrome")
    mhead = lib.box("mirror", (0.035, 0.20, 0.36), (1.245, 3.38, 1.95), bevel=0.012, segments=1,
                    mat="trim_black")
    mglass = lib.box("mirror_glass", (0.005, 0.17, 0.32), (1.226, 3.38, 1.95), mat="chrome")
    for o in (arm, arm2, mhead, mglass):
        for q in lib.pair(o):
            v.body(q, "keep" if o is mhead else "drop")
    # front bumper: painted steel with the usual diamond band, tow hooks, plate
    v.body(lib.box("bumper", (2.30, 0.14, 0.30), (0, 3.68, 0.60), bevel=0.02, segments=1,
                   mat="chassis"), "keep")
    band = []
    n = 6
    for k in range(n):
        x0, x1 = -1.12 + 2.24 * k / n, -1.12 + 2.24 * (k + 1) / n
        band.append(((x0, 3.752, 0.50), (x1, 3.752, 0.50), (x1, 3.752, 0.70), (x0, 3.752, 0.70)))
    v.body(decor_quads("bumper_band", band, (0.5, 0.0, 1.0, 0.5)), "keep")
    v.body(lib.box("plate_f", (0.34, 0.012, 0.20), (0, 3.765, 0.60), mat="plate_yellow"), "drop")
    for x in (-0.75, 0.75):
        v.body(lib.box("tow_hook", (0.06, 0.10, 0.10), (x, 3.78, 0.47), mat="chassis"), "drop")


def decor_quads(name, quads, uv_rect, mat="cargo_decor"):
    """Quads (4 corners, counter-clockwise seen from outside) each mapped to uv_rect
    (u0, v0, u1, v1) of the decor atlas."""
    u0, v0, u1, v1 = uv_rect
    verts, faces, uvs = [], [], []
    for q in quads:
        b = len(verts)
        verts += [Vector(p) for p in q]
        faces.append((b, b + 1, b + 2, b + 3))
        uvs.append([(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    return lib.mesh_object(name, verts, faces, mat, uvs=uvs, smooth_angle=None)


def wood(name, size, center):
    o = lib.box(name, size, center, mat="cargo_wood", smooth_angle=None)
    lib.box_uv(o, 1.25, offset=(center[0] * 0.37, center[2] * 0.53))
    return o


def cargo_body(v):
    y0, y1 = BODY_REAR, BODY_FRONT
    L = y1 - y0
    ym = (y0 + y1) / 2
    # deck and cross bearers
    v.body(wood("deck", (2 * BODY_HW, L, DECK_Z[1] - DECK_Z[0]), (0, ym, sum(DECK_Z) / 2)), "keep")
    for k in range(9):
        y = y0 + 0.2 + k * (L - 0.4) / 8
        v.body(lib.box("bearer", (2.3, 0.08, 0.12), (0, y, 1.09), mat="chassis", smooth_angle=None), "drop")
    # side walls: four planks each side, steel posts, painted top band
    plank_h, gap = 0.27, 0.012
    for side in (1, -1):
        x = side * (BODY_HW - 0.022)
        for k in range(4):
            z = DECK_Z[1] + gap + k * (plank_h + gap) + plank_h / 2
            v.body(wood("plank", (0.044, L - 0.02, plank_h), (x, ym, z)), "decimate")
        for k in range(7):
            y = y0 + 0.04 + k * (L - 0.08) / 6
            v.body(lib.box("post", (0.05, 0.07, SIDE_TOP - DECK_Z[0]), (side * (BODY_HW - 0.005), y,
                           (SIDE_TOP + DECK_Z[0]) / 2), mat="chassis", smooth_angle=None), "keep")
    # decorated top band on both sides (outer faces) and the steel top rail
    for side in (1, -1):
        xo = side * (BODY_HW + 0.002)
        quads = []
        n = 5
        for k in range(n):
            ya, yb = y0 + L * k / n, y0 + L * (k + 1) / n
            if side > 0:
                q = ((xo, ya, 2.30), (xo, yb, 2.30), (xo, yb, 2.44), (xo, ya, 2.44))
            else:
                q = ((xo, yb, 2.30), (xo, ya, 2.30), (xo, ya, 2.44), (xo, yb, 2.44))
            quads.append(q)
        v.body(decor_quads("side_band", quads, (0.5, 0.5, 1.0, 1.0)), "keep")
        v.body(lib.box("top_rail", (0.06, L, 0.05), (side * (BODY_HW - 0.02), ym, SIDE_TOP),
                       bevel=0.01, segments=1, mat="chassis"), "keep")
    # front wall rising into the canopy over the cab
    for k in range(4):
        z = DECK_Z[1] + gap + k * (plank_h + gap) + plank_h / 2
        v.body(wood("front_plank", (2 * BODY_HW - 0.09, 0.044, plank_h), (0, y1 - 0.022, z)), "decimate")
    v.body(lib.box("front_wall_up", (2 * BODY_HW - 0.04, 0.06, 0.80), (0, y1 - 0.03, 2.86),
                   mat="slot_paint", smooth_angle=None), "decimate")
    can = lib.extrude_profile("canopy", [(y1 - 0.06, 2.80), (3.30, 2.86), (3.47, 2.92), (3.47, 3.18),
                                         (y1 - 0.06, 3.22)], 2 * BODY_HW - 0.06, "YZ", mat="slot_paint",
                              bevel=0.02, segments=1)
    # collapse decimation throws vertices off thin extrusions and humped lofts
    v.body(can, "keep")
    v.body(decor_quads("canopy_art", [((1.17, 3.476, 2.93), (-1.17, 3.476, 2.93), (-1.17, 3.476, 3.17),
                                       (1.17, 3.476, 3.17))], (0.0, 0.30, 0.5, 0.70)), "keep")
    # tailgate: planks behind a hand-painted panel, latches and reflectors
    for k in range(4):
        z = DECK_Z[1] + gap + k * (plank_h + gap) + plank_h / 2
        v.body(wood("tail_plank", (2 * BODY_HW - 0.09, 0.044, plank_h), (0, y0 + 0.03, z)), "decimate")
    v.body(decor_quads("tailgate_art", [((-1.17, y0 + 0.004, 1.28), (1.17, y0 + 0.004, 1.28),
                                         (1.17, y0 + 0.004, 2.42), (-1.17, y0 + 0.004, 2.42))],
                       (0.0, 0.0, 0.5, 1.0)), "keep")
    for x in (-1.0, 1.0):
        v.body(lib.box("latch", (0.06, 0.05, 0.10), (x, y0 - 0.02, 2.30), mat="chrome", smooth_angle=None),
               "drop")
        v.body(lib.box("hinge", (0.12, 0.05, 0.05), (x * 0.95, y0 - 0.02, 1.32), mat="chassis",
                       smooth_angle=None), "drop")


def load(v):
    """Tarpaulin-covered load rising above the side boards, with rope lines."""
    rings = []
    y0, y1 = BODY_REAR + 0.10, BODY_FRONT - 0.08
    n = 16
    for k in range(n + 1):
        y = y1 + (y0 - y1) * k / n
        hump = 3.12 + 0.04 * math.sin(k * 1.7) - 0.30 * (abs(2 * k / n - 1) ** 6)
        ring = []
        m = 10
        for t in range(m + 1):
            a = math.pi * t / m
            x = (BODY_HW - 0.06) * math.cos(a)
            z = SIDE_TOP - 0.04 + (hump - SIDE_TOP + 0.04) * (math.sin(a) ** 0.55)
            ring.append((x, y, z))
        rings.append(ring)
    tarp = lib.loft("tarp", rings, "tarp", smooth_angle=50, cap_mats=("tarp", "tarp"))
    v.body(tarp, "keep")
    surf = lib.Surface([tarp])
    T = Frame.top(4.0)
    for k in range(5):
        y = y0 + 0.4 + k * (y1 - y0 - 0.8) / 4
        v.body(lib.strip("rope", surf, T, [(-1.16, y), (1.16, y)], 0.025, "plastic_grey", offset=0.006,
                         step=0.15), "drop")


def chassis(v):
    for x in (-0.45, 0.45):
        v.body(lib.box("rail", (0.08, 7.05, 0.24), (x, -0.08, 0.90), mat="chassis", smooth_angle=None),
               "keep")
    v.body(lib.box("engine", (0.75, 1.30, 0.40), (0, 2.80, 0.62), bevel=0.04, segments=1, mat="chassis"),
           "drop")
    v.body(lib.box("axle_f", (1.75, 0.10, 0.12), (0, AXLE_F, TYRE_R - 0.05), mat="chassis",
                   smooth_angle=None), "drop")
    v.body(lib.cylinder("axle_r", 0.09, 1.55, (0, AXLE_R, TYRE_R), axis="X", segments=10, mat="chassis"),
           "drop")
    v.body(lib.cylinder("diff", 0.20, 0.30, (0, AXLE_R, TYRE_R), axis="Y", segments=12, mat="chassis"),
           "drop")
    v.body(lib.cylinder("prop", 0.05, 3.6, (0, 0.30, 0.62), axis="Y", segments=8, mat="chassis"), "drop")
    for y in (AXLE_F, AXLE_R):
        for x in (-0.45, 0.45):
            v.body(lib.box("spring", (0.08, 1.30, 0.10), (x, y, 0.74), mat="chassis", smooth_angle=None),
                   "drop")
    v.body(lib.cylinder("fuel_tank", 0.24, 0.95, (-0.82, 0.55, 0.80), axis="Y", segments=16,
                        mat="steel_bare", bevel=0.02), "decimate")
    v.body(lib.box("battery", (0.40, 0.55, 0.35), (0.80, 0.55, 0.82), bevel=0.02, segments=1, mat="chassis"),
           "drop")
    v.body(lib.cylinder("muffler", 0.12, 0.70, (0.72, 1.40, 0.72), axis="Y", segments=12, mat="steel_bare"),
           "drop")
    # rear mudguards over the duals, mudflaps
    for side in (1, -1):
        v.body(lib.box("mudflap", (0.56, 0.012, 0.62), (side * TRACK_R / 2, AXLE_R - 0.66, 0.62),
                       mat="rubber", smooth_angle=None), "keep")
        v.body(lib.box("flap_refl", (0.40, 0.006, 0.05), (side * TRACK_R / 2, AXLE_R - 0.672, 0.42),
                       mat="reflector_amber", smooth_angle=None), "drop")


def rear_lights(v):
    y = BODY_REAR + 0.06
    v.body(lib.box("rear_member", (2.30, 0.10, 0.14), (0, y, 0.98), mat="chassis", smooth_angle=None),
           "keep")
    for side in (1, -1):
        x = side * 0.88
        lamp = [
            lib.box("tail_lamp", (0.36, 0.06, 0.13), (x, y - 0.07, 0.98), bevel=0.01, segments=1,
                    mat="trim_black"),
            lib.box("tail_brake", (0.16, 0.01, 0.10), (x - side * 0.08, y - 0.104, 0.98), mat="slot_brake",
                    smooth_angle=None),
            lib.box("tail_blink", (0.12, 0.01, 0.10), (x + side * 0.10, y - 0.104, 0.98),
                    mat="slot_blinkR" if side > 0 else "slot_blinkL", smooth_angle=None),
            lib.box("reflector", (0.20, 0.008, 0.04), (side * 0.80, BODY_REAR - 0.004, 1.34), mat="tail_red",
                    smooth_angle=None),
        ]
        for o in lamp:
            v.body(o, "keep" if o.name.startswith(("tail_brake", "tail_blink")) else "drop")
    v.body(lib.box("plate_r", (0.34, 0.012, 0.20), (0, y - 0.11, 0.80), mat="plate_yellow",
                   smooth_angle=None), "keep")
    v.body(lib.box("plate_bracket", (0.06, 0.08, 0.20), (0, y - 0.06, 0.85), mat="chassis",
                   smooth_angle=None), "drop")
    # under-run bar with red and white stripes
    n = 10
    for k in range(n):
        x0 = -1.05 + 2.10 * k / n
        v.body(lib.box("underrun", (2.10 / n, 0.10, 0.12), (x0 + 1.05 / n, BODY_REAR + 0.14, 0.52),
                       mat="tail_red" if k % 2 == 0 else "plate", smooth_angle=None), "keep")
    for x in (-0.45, 0.45):
        v.body(lib.box("underrun_arm", (0.06, 0.06, 0.40), (x, BODY_REAR + 0.16, 0.74), mat="chassis",
                       smooth_angle=None), "drop")


def cab_interior(v):
    v.body(lib.box("dash", (2.0, 0.35, 0.30), (0, 3.38, 1.55), bevel=0.04, segments=1, mat="interior"),
           "drop")
    v.body(lib.box("bench", (2.0, 0.55, 0.18), (0, 2.25, 1.30), bevel=0.04, segments=1, mat="interior"),
           "drop")
    v.body(lib.box("bench_back", (2.0, 0.14, 0.70), (0, 1.94, 1.70), bevel=0.04, segments=1, mat="interior"),
           "drop")
    prof = [(0.014 * math.cos(a), 0.24 + 0.016 * math.sin(a)) for a in [2 * math.pi * k / 6 for k in range(7)]]
    wheel = lib.lathe("steering", prof, 16, mats="trim_black")
    lib.rotate(wheel, 90, "Z")
    lib.rotate(wheel, -30, "X")
    lib.move(wheel, 0.52, 3.05, 1.80)
    v.body(wheel, "drop")


def wheels(v):
    for pos, y, steer, style, track in (("FL", AXLE_F, True, "truck_front", TRACK_F),
                                        ("FR", AXLE_F, True, "truck_front", TRACK_F),
                                        ("RL", AXLE_R, False, "truck_dual", TRACK_R),
                                        ("RR", AXLE_R, False, "truck_dual", TRACK_R)):
        side = pos[-1]
        x = (-1 if side == "L" else 1) * track / 2
        w = lib.make_wheel(pos, style, TYRE_R, TYRE_W, rim_in=20, side=side, location=(x, y, TYRE_R - 0.01),
                           segs=28)
        v.wheel(pos, w, steer=steer)


def build(v):
    v.ao_distance = 1.0
    v.ao_floor = 0.35
    v.preview_paint = v.spec.get("colors", ["#c2410c"])[0]
    cab = build_cab(v)
    surf = lib.Surface([cab])
    cab_details(v, surf)
    cab_interior(v)
    cargo_body(v)
    load(v)
    chassis(v)
    rear_lights(v)
    wheels(v)
