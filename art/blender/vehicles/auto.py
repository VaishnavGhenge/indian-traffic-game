"""Indian three-wheeler auto rickshaw in the Bajaj RE mould: yellow body with a
black lower nose, round headlamp in the front panel, raked windscreen with a
single wiper, black canvas hood on a tubular frame, open driver compartment with
a handlebar, open passenger sides (a grab rail across the traffic side), rear
bench, rear canvas curtains with a small window, tail lamps in the rear panel.
Single steered front wheel, two rear wheels on 8 inch steel rims.
Built at the TD_VEHICLE_SPECS size (2.65 x 1.32 x 1.72 m, wheelbase 1.95 m)."""

import lib
from lib import Frame, Vector
import lib.bike_kit
from lib.bike_kit import St, Zs, bike_wheel, fender, sweep, tube, yloft, zloft
from lib.rider import Pose, add_rider

KIND = "auto"

AXLE_F, AXLE_R = 1.04, -0.91
R = lib.tyre_radius(100, 95, 8)
TRACK = 1.15
HW = 0.655               # half width of the rear body
ROOF = 1.72
FLOOR = 0.36
B_POST, C_POST = 0.15, -0.95
GRIP = (0.27, 0.86, 1.0)


def nose(v):
    def mat(i, j, c, n):
        if n.y < -0.7:
            return "interior"       # dashboard face
        if c.z < 0.57:
            return "trim_black"
        return "slot_paint"
    cowl = zloft("cowl", [
        Zs(0.46, 0.94, 1.262, 0.255, 2.2, 6.0),
        Zs(0.56, 0.93, 1.305, 0.315, 2.2, 6.0),
        Zs(0.70, 0.93, 1.322, 0.365, 2.2, 6.0),
        Zs(0.84, 0.93, 1.305, 0.400, 2.2, 6.0),
        Zs(0.95, 0.93, 1.262, 0.420, 2.4, 6.0),
        Zs(1.03, 0.93, 1.200, 0.430, 2.6, 6.0)], n=28, mat=mat, smooth_angle=40,
        cap_mats=("trim_black", "slot_paint"))
    v.body(cowl, "decimate")
    surf = lib.Surface([cowl])
    F = Frame.front(1.8)
    v.body(lib.patch("head_ring", surf, F, lib.ellipse(0, 0.80, 0.098, 0.098, 20), "chrome", offset=0.003,
                     raise_=0.012, density=0.04), "drop")
    v.body(lib.patch("head", surf, F, lib.ellipse(0, 0.80, 0.082, 0.082, 20), "slot_head", offset=0.016,
                     raise_=0.004, density=0.03, bulge=0.012), "keep")
    bl = lib.patch("blink_f", surf, F, lib.rounded_poly([(0.27, 0.95), (0.36, 0.95), (0.36, 0.905), (0.27, 0.905)],
                                                        0.012, 2), "slot_blinkR", offset=0.003, raise_=0.012,
                   density=0.03)
    for q in lib.pair(bl):
        v.body(q, "keep")
    v.body(lib.patch("plate_f", surf, F, [(-0.15, 0.66), (0.15, 0.66), (0.15, 0.585), (-0.15, 0.585)], "plate_yellow",
                     offset=0.004, raise_=0.004, density=0.06), "keep")
    v.body(lib.strip("nose_trim", surf, F, [(-0.36, 0.57), (0.36, 0.57)], 0.018, "chrome", offset=0.003, step=0.06),
           "drop")
    # front mudguard, fork and the single front wheel's shock
    v.body(fender("fender_f", AXLE_F, R, R + 0.035, 15, 165, 0.072, n=10, mat="trim_black", drop=0.4), "drop")
    for s in (1, -1):
        v.body(tube("fork", [(s * 0.075, AXLE_F, R), (s * 0.07, AXLE_F - 0.06, 0.50)], 0.022, n=8,
                    mat="chassis"), "drop")
    # windscreen: glass in a black tube frame, wiper, mirrors on stalks
    bl_, br_ = Vector((-0.415, 1.175, 1.03)), Vector((0.415, 1.175, 1.03))
    tl_, tr_ = Vector((-0.455, 1.07, 1.645)), Vector((0.455, 1.07, 1.645))
    glass = lib.mesh_object("windscreen", [bl_, br_, tr_, tl_], [(0, 1, 2, 3)], "glass", smooth_angle=None)
    v.body(glass, "keep")
    v.body(tube("ws_frame", [bl_ + Vector((0, 0, -0.01)), tl_, tr_, br_ + Vector((0, 0, -0.01))], 0.02, n=8,
                mat="trim_black"), "keep")
    v.body(tube("wiper", [(0.04, 1.178, 1.06), (-0.20, 1.142, 1.36), (-0.26, 1.13, 1.42)], 0.007, n=6,
                mat="trim_black"), "drop")
    for s in (1, -1):
        v.body(tube("mirror_stalk", [(s * 0.44, 1.13, 1.30), (s * 0.56, 1.13, 1.33), (s * 0.60, 1.13, 1.36)], 0.009,
                    n=6, mat="chassis"), "drop")
        m = lib.cylinder("mirror", 0.055, 0.025, (s * 0.61, 1.13, 1.39), axis="Y", segments=12, mat="trim_black",
                         bevel=0.008)
        v.body(m, "drop")


def cabin(v):
    # floor pan through driver and passenger compartments
    v.body(lib.box("floor", (1.14, 1.32, 0.12), (0, 0.15, FLOOR - 0.06), bevel=0.02, segments=1,
                   mat="trim_black"), "decimate")
    v.body(lib.box("floor_mat", (1.04, 1.22, 0.008), (0, 0.16, FLOOR + 0.004), mat="rubber"), "keep")
    for s in (1, -1):
        sill = yloft("sill", [St(0.81, 0.25, 0.46, 0.05, 6, 6, -0.1, s * 0.575),
                              St(0.76, 0.25, 0.44, 0.06, 6, 6, -0.1, s * 0.585),
                              St(-0.28, 0.25, 0.44, 0.06, 6, 6, -0.1, s * 0.585)], n=16, mat="slot_paint")
        v.body(sill, "decimate")
        # footwell wings: the nose's sides carried back round the driver's feet
        wing = lib.extrude_profile("wing", lib.rounded_poly([(0.95, 0.47), (0.95, 1.0), (0.88, 0.97), (0.70, 0.66),
                                                             (0.64, 0.47)], [0, 0.03, 0.06, 0.08, 0], 3),
                                   0.03, plane="YZ", mat="slot_paint", bevel=0.008, segments=1)
        lib.move(wing, s * 0.43, 0, 0)
        v.body(wing, "decimate")
    # dashboard handlebar, column and speedo
    v.body(tube("column", [(0, 0.93, 0.90), (0, 0.875, 0.995)], 0.025, n=8, mat="trim_black"), "drop")
    bar = [(-0.34, GRIP[1], GRIP[2]), (-0.22, GRIP[1] + 0.005, GRIP[2] - 0.004), (-0.08, 0.875, 0.99),
           (0.08, 0.875, 0.99), (0.22, GRIP[1] + 0.005, GRIP[2] - 0.004), (0.34, GRIP[1], GRIP[2])]
    v.body(tube("bar", bar, 0.012, n=8, mat="chassis", hint=(0, 0, 1)), "decimate")
    for s in (1, -1):
        v.body(tube("grip", [(s * 0.22, GRIP[1] + 0.004, GRIP[2] - 0.003), (s * 0.33, GRIP[1], GRIP[2])], 0.019,
                    n=8, mat="rubber", hint=(0, 0, 1)), "drop")
        v.body(tube("lever", [(s * 0.17, 0.89, 0.995), (s * 0.26, 0.915, 0.985), (s * 0.32, 0.91, 0.985)], 0.007,
                    n=6, mat="alloy"), "drop")
    pod = lib.cylinder("speedo", 0.06, 0.05, (0, 0.95, 1.06), axis="Y", segments=14, mat="trim_black", bevel=0.01)
    lib.rotate(pod, 25, "X", pivot=(0, 0.95, 1.06))
    v.body(pod, "drop")
    # driver seat on a pedestal, with a small backrest on the partition
    v.body(yloft("driver_seat", [St(0.58, 0.64, 0.70, 0.17, 2.4, 4, -0.2), St(0.52, 0.62, 0.725, 0.22, 3, 4, -0.15),
                                 St(0.28, 0.62, 0.73, 0.24, 3.2, 4, -0.15), St(0.21, 0.63, 0.72, 0.21, 2.6, 4, -0.2)],
                 n=16, mat="trim_black"), "decimate")
    v.body(lib.box("seat_base", (0.34, 0.26, 0.28), (0, 0.38, 0.50), bevel=0.02, segments=1, mat="trim_black"),
           "drop")
    back = lib.box("driver_back", (0.46, 0.07, 0.30), (0, 0.185, 0.92), bevel=0.03, segments=2, mat="trim_black")
    lib.rotate(back, 8, "X", pivot=(0, 0.185, 0.92))
    v.body(back, "decimate")
    # partition posts and the passengers' front grab bar
    for s in (1, -1):
        v.body(tube("b_post", [(s * 0.595, B_POST, 0.36), (s * 0.60, B_POST, 1.10), (s * 0.61, B_POST - 0.02, 1.67)],
                    0.016, n=8, mat="trim_black"), "keep")
        v.body(tube("c_post", [(s * 0.62, C_POST, 0.93), (s * 0.62, C_POST, 1.67)], 0.016, n=8, mat="trim_black"),
               "drop")
        v.body(tube("a_rail", [(s * 0.455, 1.07, 1.645), (s * 0.60, 0.95, 1.65)], 0.016, n=8, mat="trim_black"),
               "drop")
    v.body(tube("grab_bar", [(-0.595, B_POST - 0.01, 0.96), (0.595, B_POST - 0.01, 0.96)], 0.014, n=8,
                mat="chrome", hint=(0, 0, 1)), "drop")
    v.body(tube("seat_frame", [(-0.2, 0.19, 0.74), (-0.22, 0.19, 0.84), (0.22, 0.19, 0.84), (0.2, 0.19, 0.74)],
                0.012, n=6, mat="chassis"), "drop")
    # traffic-side (right) grab rail across the passenger opening
    v.body(tube("side_rail", [(0.60, B_POST, 0.98), (0.62, -0.05, 0.98), (0.625, -0.26, 0.96),
                              (0.63, -0.30, 0.86)], 0.014, n=8, mat="chrome"), "decimate")


def rear_body(v):
    # side pods of the passenger tub: armrest height, rounded, rear wheels tucked under them
    for s_ in (1, -1):
        pod = yloft("side_pod", [
            St(-0.24, 0.30, 0.48, 0.030, 3, 6, -0.2, s_ * 0.605),
            St(-0.28, 0.30, 0.78, 0.068, 3, 6, -0.2, s_ * 0.587),
            St(-0.36, 0.30, 0.92, 0.082, 3, 6, -0.25, s_ * 0.573),
            St(-0.58, 0.30, 0.95, 0.085, 3, 6, -0.25, s_ * 0.570),
            St(-0.64, 0.43, 0.95, 0.085, 3, 6, -0.25, s_ * 0.570),
            St(-1.05, 0.43, 0.95, 0.085, 3, 6, -0.25, s_ * 0.570)], n=16, mat="slot_paint", smooth_angle=40)
        v.body(pod, "decimate")
    # rear block behind the backrest, round in plan, black skirt, lamps
    blk = yloft("rear_block", [
        St(-1.00, 0.25, 0.95, HW - 0.005, 6, 8, -0.04),
        St(-1.22, 0.25, 0.95, HW, 6, 8, -0.04),
        St(-1.29, 0.27, 0.935, HW - 0.03, 6, 8, -0.05),
        St(-1.318, 0.30, 0.90, HW - 0.09, 6, 8, -0.06)], n=28, mat=lambda i, j, c, n: "trim_black" if c.z < 0.36
        else "slot_paint", smooth_angle=40)
    v.body(blk, "decimate")
    bsurf = lib.Surface([blk])
    for q in lib.pair(lib.strip("body_stripe", bsurf, Frame.side(1.0, right=True), [(-1.00, 0.74), (-1.30, 0.74)],
                                0.03, "trim_black", offset=0.002, step=0.1)):
        v.body(q, "drop")
    v.body(lib.box("bench_base", (1.16, 0.60, 0.28), (0, -0.70, 0.50), bevel=0.02, segments=1, mat="trim_black"),
           "decimate")
    # bench and backrest
    v.body(yloft("bench", [St(-0.40, 0.62, 0.70, 0.56, 3, 4, -0.03), St(-0.45, 0.61, 0.745, 0.60, 3.5, 4, -0.03),
                           St(-0.90, 0.61, 0.745, 0.60, 3.5, 4, -0.03), St(-0.97, 0.62, 0.73, 0.58, 3, 4, -0.03)],
                 n=18, mat="trim_black"), "decimate")
    br = lib.box("backrest", (1.18, 0.10, 0.44), (0, 0, 0), bevel=0.035, segments=2, mat="trim_black")
    lib.rotate(br, 12, "X")
    lib.move(br, 0, -0.99, 0.97)
    v.body(br, "decimate")
    # rear wheel mudguards
    for s in (1, -1):
        v.body(fender("fender_r", AXLE_R, R, R + 0.035, 5, 175, 0.07, n=10, mat="trim_black", x=s * TRACK / 2,
                      drop=0.4), "drop")
    # lamps, plate, bumper bar
    y = -1.318
    for s in (1, -1):
        mat = "slot_blinkR" if s > 0 else "slot_blinkL"
        v.body(lib.box("tail_housing", (0.16, 0.03, 0.20), (s * 0.47, y + 0.005, 0.60), bevel=0.012, segments=1,
                       mat="trim_black"), "drop")
        v.body(lib.box("tail_lamp", (0.13, 0.02, 0.09), (s * 0.47, y - 0.008, 0.645), bevel=0.008, segments=1,
                       mat="slot_brake"), "keep")
        v.body(lib.box("blink_r", (0.13, 0.02, 0.06), (s * 0.47, y - 0.008, 0.545), bevel=0.008, segments=1, mat=mat),
               "keep")
    v.body(lib.box("plate_r", (0.30, 0.008, 0.14), (0, y - 0.004, 0.50), mat="plate_yellow"), "keep")
    v.body(tube("bumper", [(-0.55, -1.27, 0.30), (-0.50, -1.31, 0.30), (0.50, -1.31, 0.30), (0.55, -1.27, 0.30)],
                0.02, n=8, mat="chrome"), "drop")
    # engine underneath and the silencer on the right
    v.body(lib.box("engine", (0.42, 0.45, 0.26), (0.05, -0.95, 0.30), bevel=0.03, segments=1, mat="alloy_dark"),
           "drop")
    v.body(tube("silencer", [(0.30, -0.80, 0.24), (0.34, -1.00, 0.25), (0.36, -1.22, 0.26), (0.36, -1.28, 0.265)],
                [0.03, 0.06, 0.06, 0.04], n=12, mat="trim_black"), "decimate")
    v.body(tube("axle_r", [(-TRACK / 2 + 0.05, AXLE_R, R), (TRACK / 2 - 0.05, AXLE_R, R)], 0.03, n=8,
                mat="chassis", hint=(0, 0, 1)), "drop")


def hood(v):
    # canvas hood: one swept shell from the visor over the windscreen, along the roof and
    # down the back; the section droops into a valance along each side
    path = [(0, 1.15, 1.655), (0, 1.08, 1.685)] + [(0, y, 1.692) for y in (0.9, 0.5, 0.0, -0.5, -0.9)]
    path += [tuple(p) for p in lib.bike_kit.bezier((0, -1.02, 1.69), (0, -1.31, 1.69), (0, -1.31, 1.38), n=6)]
    path += [(0, -1.31, 1.15), (0, -1.31, 0.95)]
    sec = []
    m = 10
    for k in range(m + 1):
        a = -1 + 2 * k / m
        sec.append((HW * a, 0.028 * (1 - a * a)))
    sec += [(HW + 0.004, -0.04), (HW, -0.085), (HW - 0.018, -0.085), (HW - 0.018, -0.02)]
    for k in range(m, -1, -1):
        a = (-1 + 2 * k / m) * (HW - 0.018) / HW
        sec.append((HW * a, -0.02 + 0.026 * (1 - a * a)))
    sec += [(-HW + 0.018, -0.085), (-HW, -0.085), (-HW - 0.004, -0.04)]
    sec = [(a, b) for a, b in reversed(sec)]
    shell = sweep("hood", path, sec, "interior", hint=(1, 0, 0), smooth_angle=45)
    v.body(shell, "decimate")
    for s in (1, -1):
        cur = lib.extrude_profile("curtain", lib.rounded_poly([(C_POST + 0.02, 1.67), (C_POST + 0.02, 1.08),
                                                               (C_POST - 0.06, 0.93), (-1.29, 0.93), (-1.29, 1.67)],
                                                              [0, 0.10, 0.04, 0, 0], 3), 0.016, plane="YZ",
                                  mat="interior")
        lib.move(cur, s * (HW - 0.015), 0, 0)
        v.body(cur, "keep")
        # roll-up straps on the front edge of each curtain
        v.body(tube("roll", [(s * (HW - 0.01), C_POST + 0.03, 1.66), (s * (HW - 0.01), C_POST + 0.03, 1.08)], 0.025,
                    n=8, mat="interior"), "drop")
    rw = lib.box("rear_window", (0.56, 0.006, 0.22), (0, -1.343, 1.27), mat="glass")
    v.body(rw, "keep")
    v.body(tube("rear_window_rim", [(-0.29, -1.345, 1.15), (-0.29, -1.345, 1.39), (0.29, -1.345, 1.39),
                                    (0.29, -1.345, 1.15), (-0.29, -1.345, 1.15)], 0.008, n=6, mat="plastic_grey"),
           "drop")


def wheels(v):
    v.wheel("F", bike_wheel("F", "car_steel", R, 0.10, (0, AXLE_F, R), rim_in=8, segs=36), steer=True)
    for pos, s in (("RL", -1), ("RR", 1)):
        w = lib.make_wheel(pos, "car_steel", R, 0.10, rim_in=8, side=pos[-1], segs=36,
                           location=(s * TRACK / 2, AXLE_R, R))
        v.wheel(pos, w, steer=False)


def build(v):
    v.ao_distance = 0.6
    v.ao_floor = 0.38
    v.preview_paint = v.spec.get("colors", ["#facc15"])[0]
    nose(v)
    cabin(v)
    rear_body(v)
    hood(v)
    wheels(v)
    add_rider(v, Pose(hip=(0.37, 0.81), grip=GRIP, foot=(0.15, 0.76, FLOOR + 0.006), lean=3, foot_pitch=0,
                      toe_out=12, knee_x=0.14, elbow_x=0.34, helmet=False, knee_hint=(0.3, 1.0, 0.7),
                      elbow_hint=(0.8, -0.4, -1.0)))
