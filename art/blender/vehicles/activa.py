"""110 cc Indian scooter in the Activa mould: tall front apron with a chrome centre
garnish and indicators in its upper corners, headlamp in the handlebar cover, flat
step-through floorboard with a ribbed mat, long dual seat on a rounded rear body,
engine and CVT swinging with the rear wheel on the left, silencer on the right,
grab rail and a wide tail lamp. 12 inch front and 10 inch rear wheels. Upright
rider with both feet on the floorboard.
Built at the TD_VEHICLE_SPECS size (1.86 x 0.72 x 1.25 m, wheelbase 1.26 m)."""

import math

import lib
from lib import Frame, Vector
from lib.bike_kit import St, Zs, bezier, bike_wheel, disc, drum, fender, ring_super, sweep, tube, yloft, zloft
from lib.rider import Pose, add_rider

KIND = "activa"

AXLE_F, AXLE_R = 0.68, -0.58
RF = lib.tyre_radius(90, 90, 12)
RR = lib.tyre_radius(90, 100, 10)
RAKE = math.radians(27)
FORK_D = Vector((0, -math.sin(RAKE), math.cos(RAKE)))
GRIP = (0.305, 0.36, 0.995)
FOOT = (0.135, 0.21, 0.318)


def fork_pt(t, x=0.0):
    return Vector((x, AXLE_F, RF)) + FORK_D * t


def front(v):
    for s in (1, -1):
        v.body(tube("fork_leg", [fork_pt(-0.03, s * 0.062), fork_pt(0.30, s * 0.062)], [0.024, 0.022], n=10,
                    mat="alloy_dark"), "decimate")
    v.body(fender("fender_f", AXLE_F, RF, RF + 0.035, 22, 150, 0.068, n=10, mat="slot_paint", drop=0.45), "keep")
    # apron: plan sections stacked up from the floor to the handlebar cover
    def amat(i, j, c, n):
        return "trim_black" if n.y < -0.75 else "slot_paint"
    apron = zloft("apron", [
        Zs(0.30, 0.405, 0.525, 0.115, 2.0, 4.0),
        Zs(0.40, 0.400, 0.600, 0.158, 2.0, 4.0),
        Zs(0.52, 0.400, 0.640, 0.184, 2.0, 4.0),
        Zs(0.64, 0.405, 0.642, 0.188, 2.0, 4.0),
        Zs(0.76, 0.415, 0.612, 0.176, 2.0, 4.0),
        Zs(0.86, 0.430, 0.565, 0.152, 2.0, 4.0),
        Zs(0.925, 0.445, 0.535, 0.125, 2.0, 4.0)], n=26, mat=amat, smooth_angle=40,
        cap_mats=("trim_black", "slot_paint"))
    v.body(apron, "decimate")
    surf = lib.Surface([apron])
    F = Frame.front(1.2)
    v.body(lib.patch("garnish", surf, F, [(-0.018, 0.86), (0.018, 0.86), (0.03, 0.70), (0.0, 0.56), (-0.03, 0.70)],
                     "chrome", offset=0.003, raise_=0.006, density=0.03), "drop")
    v.body(lib.patch("apron_vent", surf, F, lib.rounded_poly([(-0.07, 0.47), (0.07, 0.47), (0.05, 0.40),
                                                              (-0.05, 0.40)], 0.015, 2),
                     "trim_black", offset=0.003, raise_=0.003, density=0.03), "drop")
    blink = lib.patch("blink_f", surf, F, lib.rounded_poly([(0.075, 0.84), (0.15, 0.785), (0.155, 0.75),
                                                            (0.085, 0.80)], 0.008, 1),
                      "slot_blinkR", offset=0.004, raise_=0.006, density=0.02)
    for q in lib.pair(blink):
        v.body(q, "keep")
    # inner leg shield: a glovebox lip and bag hook
    v.body(lib.box("hook", (0.03, 0.03, 0.05), (0, 0.39, 0.76), bevel=0.008, segments=1, mat="alloy"), "drop")


def handle_cover(v):
    def cmat(i, j, c, n):
        return "trim_black" if n.y < -0.5 and c.z > 0.95 else "slot_paint"
    cowl = yloft("handle_cover", [
        St(0.30, 0.950, 1.030, 0.120, 2.2, 3.0, -0.2),
        St(0.35, 0.915, 1.060, 0.185, 2.2, 3.0, -0.25),
        St(0.43, 0.895, 1.065, 0.205, 2.2, 3.0, -0.25),
        St(0.51, 0.895, 1.045, 0.188, 2.2, 3.0, -0.25),
        St(0.575, 0.905, 1.005, 0.140, 2.2, 3.0, -0.25),
        St(0.605, 0.920, 0.975, 0.080, 2.2, 3.0, -0.25)], n=22, mat=cmat, smooth_angle=38)
    v.body(cowl, "decimate")
    surf = lib.Surface([cowl])
    F = Frame.front(1.2)
    lamp = lib.rounded_poly([(-0.105, 0.985), (0.105, 0.985), (0.085, 0.925), (-0.085, 0.925)], 0.012, 2)
    v.body(lib.patch("head_rim", surf, F, [(x * 1.12, (z - 0.955) * 1.3 + 0.955) for x, z in lamp], "chrome",
                     offset=0.003, raise_=0.004, density=0.03), "drop")
    v.body(lib.patch("head", surf, F, lamp, "slot_head", offset=0.007, raise_=0.004, density=0.025, bulge=0.004),
           "keep")
    T = Frame.top(1.5)
    v.body(lib.patch("speedo", surf, T, lib.rounded_poly([(-0.08, 0.36), (0.08, 0.36), (0.07, 0.44), (-0.07, 0.44)],
                                                          0.02, 2),
                     "trim_black", offset=0.003, raise_=0.008, density=0.03), "drop")
    v.body(lib.patch("speedo_face", surf, T, lib.ellipse(0, 0.40, 0.055, 0.03, 14), "lamp_clear", offset=0.013,
                     density=0.03), "drop")
    # steering column between the apron and the cover
    v.body(tube("column", [fork_pt(0.30), fork_pt(0.72)], 0.03, n=8, mat="trim_black"), "drop")
    # bars out of the cover, grips, levers, mirrors
    for s in (1, -1):
        v.body(tube("bar", [(s * 0.17, 0.37, 0.99), (s * 0.235, 0.362, 0.994)], 0.012, n=8, mat="chassis",
                    hint=(0, 0, 1)), "drop")
        v.body(tube("grip", [(s * 0.232, 0.362, 0.994), (s * 0.342, 0.36, 0.996)], 0.018, n=10, mat="rubber",
                    hint=(0, 0, 1)), "drop")
        v.body(lib.cylinder("bar_end", 0.02, 0.02, (s * 0.348, 0.36, 0.996), axis="X", segments=10, mat="alloy"),
               "drop")
        v.body(tube("lever", [(s * 0.195, 0.39, 0.99), (s * 0.27, 0.425, 0.982), (s * 0.335, 0.42, 0.98)], 0.0065,
                    n=6, mat="alloy"), "drop")
        v.body(tube("mirror_stalk", [(s * 0.16, 0.37, 1.04), (s * 0.21, 0.39, 1.12), (s * 0.255, 0.40, 1.165)],
                    0.007, n=6, mat="trim_black"), "drop")
        mh = lib.box("mirror", (0.13, 0.03, 0.075), (s * 0.288, 0.405, 1.185), bevel=0.02, segments=2,
                     mat="trim_black")
        lib.rotate(mh, -s * 6, "Y", pivot=(s * 0.288, 0.405, 1.185))
        v.body(mh, "decimate")
        mg = lib.box("mirror_glass", (0.11, 0.004, 0.055), (s * 0.288, 0.389, 1.185), mat="chrome")
        lib.rotate(mg, -s * 6, "Y", pivot=(s * 0.288, 0.405, 1.185))
        v.body(mg, "drop")


def floor_and_body(v):
    floor = yloft("floor", [
        St(0.43, 0.20, 0.305, 0.135, 6, 2.5),
        St(0.36, 0.17, 0.31, 0.162, 6, 2.5),
        St(0.10, 0.165, 0.31, 0.165, 6, 2.5),
        St(-0.02, 0.17, 0.31, 0.160, 6, 2.5)], n=18, mat="slot_paint", smooth_angle=30)
    v.body(floor, "decimate")
    v.body(lib.box("floor_mat", (0.30, 0.36, 0.006), (0, 0.20, 0.312), bevel=0.003, segments=1, mat="rubber"),
           "keep")
    for k in range(6):
        v.body(lib.box("mat_rib", (0.27, 0.012, 0.006), (0, 0.06 + k * 0.055, 0.317), mat="trim_black",
                       smooth_angle=None), "drop")

    def bmat(i, j, c, n):
        return "slot_paint"
    body = yloft("rear_body", [
        St(0.035, 0.300, 0.560, 0.125, 2.4, 3.0, -0.15),
        St(-0.02, 0.295, 0.640, 0.150, 2.4, 3.0, -0.15),
        St(-0.10, 0.310, 0.668, 0.168, 2.4, 3.0, -0.18),
        St(-0.25, 0.340, 0.676, 0.180, 2.4, 3.0, -0.18),
        St(-0.40, 0.400, 0.682, 0.185, 2.4, 3.0, -0.18),
        St(-0.55, 0.452, 0.688, 0.184, 2.4, 3.0, -0.18),
        St(-0.70, 0.468, 0.694, 0.172, 2.4, 3.0, -0.18),
        St(-0.80, 0.490, 0.696, 0.148, 2.4, 3.0, -0.18),
        St(-0.86, 0.520, 0.688, 0.108, 2.4, 3.0, -0.18),
        St(-0.89, 0.555, 0.665, 0.055, 2.4, 3.0, -0.18)], n=24, mat=bmat, smooth_angle=40)
    v.body(body, "decimate")
    surf = lib.Surface([body])
    S = Frame.side(0.5, right=True)
    # side panel crease line and a lower black skirt over the engine
    for q in lib.pair(lib.strip("body_crease", surf, S, [(-0.06, 0.52), (-0.35, 0.585), (-0.62, 0.62),
                                                         (-0.84, 0.64)], 0.012, "trim_black", offset=0.002,
                                step=0.05)):
        v.body(q, "drop")
    R = Frame.rear(-1.3)
    v.body(lib.patch("tail_bezel", surf, R, lib.rounded_poly([(-0.155, 0.665), (0.155, 0.665), (0.14, 0.588),
                                                              (-0.14, 0.588)], 0.02, 2),
                     "trim_gloss", offset=0.002, raise_=0.004, density=0.03), "drop")
    v.body(lib.patch("tail_lamp", surf, R, lib.rounded_poly([(-0.09, 0.655), (0.09, 0.655), (0.08, 0.595),
                                                             (-0.08, 0.595)], 0.015, 2),
                     "slot_brake", offset=0.004, raise_=0.008, density=0.02), "keep")
    # Frame.rear's u runs toward -X, so the right-hand blinker is drawn at negative u
    rb = lib.patch("blink_r", surf, R, lib.rounded_poly([(-0.148, 0.652), (-0.100, 0.655), (-0.100, 0.600),
                                                         (-0.140, 0.600)], 0.01, 2),
                   "slot_blinkR", offset=0.004, raise_=0.008, density=0.02)
    for q in lib.pair(rb):
        v.body(q, "keep")
    # seat
    v.body(yloft("seat", [
        St(0.025, 0.630, 0.695, 0.115, 2.4, 4, -0.2),
        St(-0.04, 0.650, 0.722, 0.158, 3.0, 4, -0.15),
        St(-0.20, 0.660, 0.732, 0.170, 3.4, 4, -0.12),
        St(-0.45, 0.668, 0.752, 0.170, 3.4, 4, -0.12),
        St(-0.62, 0.675, 0.765, 0.160, 3.0, 4, -0.15),
        St(-0.70, 0.682, 0.762, 0.125, 2.6, 4, -0.2),
        St(-0.735, 0.692, 0.748, 0.065, 2.4, 4, -0.2)], n=18, mat="interior", smooth_angle=45), "decimate")
    rail = [(0.155, -0.50, 0.70), (0.165, -0.66, 0.735), (0.115, -0.81, 0.752), (0.0, -0.855, 0.758),
            (-0.115, -0.81, 0.752), (-0.165, -0.66, 0.735), (-0.155, -0.50, 0.70)]
    v.body(tube("grab_rail", rail, 0.014, n=8, mat="alloy_dark", hint=(0, 0, 1)), "decimate")
    # number plate on a black mudguard under the tail
    flap = sweep("rear_flap", [(0, -0.70, 0.46), (0, -0.86, 0.47), (0, -0.895, 0.40)],
                 ring_super(0.085, 0.006, 4.0, 8), "trim_black", hint=(1, 0, 0))
    v.body(flap, "keep")
    v.body(lib.box("plate_r", (0.17, 0.006, 0.10), (0, -0.902, 0.39), mat="plate"), "keep")


def engine_and_rear(v):
    # engine and CVT case swinging on the left, air box above it
    case = yloft("cvt", [
        St(0.02, 0.19, 0.33, 0.030, 2.4, 2.4, 0, -0.10),
        St(-0.06, 0.15, 0.37, 0.046, 2.6, 2.6, 0, -0.112),
        St(-0.40, 0.14, 0.33, 0.048, 2.8, 2.8, 0, -0.118),
        St(-0.56, 0.15, 0.30, 0.044, 2.6, 2.6, 0, -0.115),
        St(-0.63, 0.18, 0.27, 0.028, 2.4, 2.4, 0, -0.11)], n=16, mat="alloy_dark")
    v.body(case, "decimate")
    v.body(lib.box("engine_block", (0.20, 0.22, 0.14), (0.0, -0.02, 0.24), bevel=0.02, segments=1,
                   mat="alloy_dark"), "drop")
    v.body(lib.box("air_box", (0.10, 0.26, 0.10), (-0.10, -0.30, 0.39), bevel=0.02, segments=1,
                   mat="plastic_grey"), "drop")
    # single shock on the left, spring visible under the body
    lo, hi = Vector((-0.115, -0.60, 0.30)), Vector((-0.115, -0.53, 0.50))
    d = hi - lo
    v.body(tube("shock_spring", [lo + d * (0.1 + 0.8 * k / 12) for k in range(13)],
                [0.03 if k % 2 == 0 else 0.024 for k in range(13)], n=8, mat="chrome"), "drop")
    v.body(tube("shock_rod", [lo, hi], 0.012, n=6, mat="alloy_dark"), "drop")
    # silencer on the right
    hp = bezier((0.02, 0.06, 0.20), (0.10, -0.02, 0.15), (0.13, -0.24, 0.22), n=6)
    v.body(tube("header", hp, 0.018, n=8, mat="steel_bare"), "drop")
    mp = [(0.13, -0.24, 0.22), (0.14, -0.30, 0.245), (0.15, -0.45, 0.28), (0.155, -0.60, 0.315),
          (0.157, -0.70, 0.34), (0.157, -0.73, 0.345)]
    rs = [0.022, 0.052, 0.058, 0.056, 0.046, 0.03]
    v.body(tube("silencer", mp, rs, n=14, mat="trim_black", cap_mats=("trim_black", "chassis")), "decimate")
    v.body(sweep("muffler_guard", [(0.205, -0.36, 0.28), (0.215, -0.50, 0.31), (0.214, -0.62, 0.34)],
                 ring_super(0.012, 0.04, 3, 8), "alloy", hint=(0, 0, 1)), "drop")
    v.body(tube("silencer_tip", [(0.157, -0.715, 0.342), (0.158, -0.745, 0.35)], 0.032, n=12, mat="alloy",
                caps=False), "drop")
    # rear hugger over the tyre (inside the body line) and side stand folded
    v.body(fender("hugger", AXLE_R, RR, RR + 0.025, 70, 150, 0.06, n=8, mat="trim_black"), "drop")
    v.body(tube("side_stand", [(-0.12, -0.05, 0.20), (-0.16, -0.30, 0.17)], 0.012, n=6, mat="chassis"), "drop")
    v.body(tube("centre_stand", [(-0.11, -0.05, 0.17), (-0.11, -0.25, 0.13), (0.11, -0.25, 0.13),
                                 (0.11, -0.05, 0.17)], 0.012, n=6, mat="chassis"), "drop")


def wheels(v):
    fd = disc("disc_f", 0.095, 0.06, 0.005, -0.058, petals=0)
    v.wheel("F", bike_wheel("F", "scooter", RF, 0.09, (0, AXLE_F, RF), rim_in=12, extras=[fd], segs=44,
                            spokes=5), steer=True)
    rd = drum("drum_r", 0.065, 0.06, 0.0)
    v.wheel("R", bike_wheel("R", "scooter", RR, 0.09, (0, AXLE_R, RR), rim_in=10, extras=[rd], segs=44,
                            spokes=5), steer=False)


def build(v):
    v.ao_distance = 0.3
    v.ao_floor = 0.4
    v.preview_paint = "#991b1b"
    front(v)
    handle_cover(v)
    floor_and_body(v)
    engine_and_rear(v)
    wheels(v)
    add_rider(v, Pose(hip=(-0.12, 0.825), grip=GRIP, foot=FOOT, lean=6, foot_pitch=0, toe_out=10, knee_x=0.14,
                      elbow_x=0.33, knee_hint=(0.3, 1.0, 0.5), elbow_hint=(0.8, -0.3, -1.0)))
