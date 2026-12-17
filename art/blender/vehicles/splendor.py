"""100 cc Indian commuter in the Splendor mould: round headlamp in a black nacelle
on gaitered forks, upright tubular handlebar with round mirrors, rounded tank with
knee pads, long flat single seat, forward-inclined finned cylinder, chrome
silencer with a black heat shield, chain cover, twin shocks, rear carrier over the
tail lamp, saree guard on the left, spoked wheels with drum brakes. Upright rider.
Built at the TD_VEHICLE_SPECS size (2.0 x 0.72 x 1.28 m, wheelbase 1.28 m)."""

import math

import lib
from lib import Frame, Vector
from lib.bike_kit import St, bezier, bike_wheel, drum, fender, ring_super, sprocket, sweep, tube, yloft
from lib.rider import Pose, add_rider

KIND = "splendor"

AXLE_F, AXLE_R = 0.69, -0.59
R = lib.tyre_radius(70, 100, 18)   # 2.75-18
RAKE = math.radians(26)
FORK_D = Vector((0, -math.sin(RAKE), math.cos(RAKE)))
FORK_X = 0.075
GRIP = (0.305, 0.285, 1.0)
PEG = (0.205, -0.02, 0.305)
LAMP = Vector((0, 0.565, 0.835))


def fork_pt(t, x=0.0):
    return Vector((x, AXLE_F, R)) + FORK_D * t


def front_end(v):
    for s in (1, -1):
        x = s * FORK_X
        v.body(tube("fork_slider", [fork_pt(-0.03, x), fork_pt(0.26, x)], [0.024, 0.022], n=10, mat="alloy"),
               "decimate")
        gaiter = [fork_pt(0.26 + 0.17 * k / 10, x) for k in range(11)]
        v.body(tube("gaiter", gaiter, [0.026 if k % 2 == 0 else 0.021 for k in range(11)], n=8, mat="rubber"),
               "drop")
        v.body(tube("fork_cover", [fork_pt(0.42, x), fork_pt(0.66, x)], 0.027, n=10, mat="trim_black"),
               "decimate")
    for t in (0.47, 0.64):
        c = fork_pt(t)
        v.body(sweep("clamp", [c + Vector((-0.1, 0, 0)), c + Vector((0.1, 0, 0))], ring_super(0.03, 0.016, 3.0, 8),
                     "chassis", hint=(0, 1, 0)), "drop")
    v.body(fender("fender_f", AXLE_F, R, R + 0.04, 20, 150, 0.055, n=10, mat="slot_paint", drop=0.5), "keep")
    for s in (1, -1):
        v.body(tube("fender_stay", [fork_pt(0.02, s * FORK_X), Vector((s * 0.055, AXLE_F + 0.18, R + 0.26))],
                    0.006, n=6, mat="chrome"), "drop")


def headlamp(v):
    # nacelle: a short barrel along the lamp axis, black, with a chrome ring and the lens
    c = LAMP
    prof = [(-0.13, 0.05), (-0.11, 0.085), (-0.06, 0.10), (0.02, 0.105), (0.045, 0.104)]
    shell = lib.lathe("nacelle", prof, 18, mats="trim_black", smooth_angle=50)
    lib.rotate(shell, 90, "Z")
    lib.rotate(shell, -math.degrees(math.atan2(0.08, 1)), "X")
    lib.move(shell, *c)
    v.body(shell, "decimate")
    ring = lib.lathe("lamp_ring", [(0.04, 0.104), (0.052, 0.098), (0.05, 0.085)], 18, mats="chrome")
    lib.rotate(ring, 90, "Z")
    lib.rotate(ring, -math.degrees(math.atan2(0.08, 1)), "X")
    lib.move(ring, *c)
    v.body(ring, "keep")
    lens = lib.lathe("head", [(0.046, 0.087), (0.058, 0.06), (0.064, 0.0)], 18, mats="slot_head")
    lib.rotate(lens, 90, "Z")
    lib.rotate(lens, -math.degrees(math.atan2(0.08, 1)), "X")
    lib.move(lens, *c)
    v.body(lens, "keep")
    # nacelle brackets to the fork covers and a small visor-coloured cowl on top
    for s in (1, -1):
        v.body(tube("lamp_ear", [c + Vector((s * 0.09, -0.06, 0.0)), fork_pt(0.55, s * (FORK_X + 0.02))], 0.012,
                    n=6, mat="trim_black"), "drop")
        mat = "slot_blinkR" if s > 0 else "slot_blinkL"
        v.body(tube("blink_stalk_f", [c + Vector((s * 0.08, -0.05, 0.03)), c + Vector((s * 0.16, -0.06, 0.035))],
                    0.007, n=6, mat="trim_black"), "drop")
        bl = lib.lathe("blink_f", [(-0.02, 0.0), (-0.018, 0.02), (0.012, 0.024), (0.025, 0.0)], 10, mats=mat)
        lib.rotate(bl, 90, "Z")
        lib.move(bl, *(c + Vector((s * 0.18, -0.05, 0.035))))
        v.body(bl, "keep")
    cowl = yloft("lamp_cowl", [St(0.46, 0.86, 0.95, 0.085, 2.2, 3), St(0.53, 0.88, 0.955, 0.10, 2.2, 3),
                               St(0.60, 0.905, 0.94, 0.085, 2.2, 3), St(0.625, 0.915, 0.93, 0.05, 2.2, 3)],
                 n=14, mat="slot_paint")
    v.body(cowl, "decimate")
    # round speedometer pod
    pod = lib.cylinder("speedo", 0.062, 0.055, (0, 0, 0), axis="Y", segments=16, mat="trim_black", bevel=0.01)
    lib.rotate(pod, 30, "X")
    lib.move(pod, 0, 0.47, 0.985)
    v.body(pod, "decimate")
    face = lib.cylinder("speedo_face", 0.05, 0.004, (0, 0, 0), axis="Y", segments=16, mat="lamp_clear")
    lib.rotate(face, 30, "X")
    lib.move(face, 0, 0.445, 0.97)
    v.body(face, "drop")


def handlebar(v):
    pts = [(-0.355, 0.285, 1.0), (-0.24, 0.295, 0.996), (-0.13, 0.36, 0.965), (-0.06, 0.40, 0.945),
           (0.06, 0.40, 0.945), (0.13, 0.36, 0.965), (0.24, 0.295, 0.996), (0.355, 0.285, 1.0)]
    v.body(tube("bar", pts, 0.011, n=8, mat="chrome", hint=(0, 0, 1)), "decimate")
    c = fork_pt(0.64)
    for s in (1, -1):
        v.body(tube("riser", [c + Vector((s * 0.04, 0, 0)), Vector((s * 0.045, 0.40, 0.945))], 0.014, n=6,
                    mat="chassis"), "drop")
        v.body(tube("grip", [(s * 0.235, 0.29, 0.998), (s * 0.345, 0.285, 1.0)], 0.018, n=10, mat="rubber",
                    hint=(0, 0, 1)), "drop")
        v.body(lib.box("switch", (0.05, 0.048, 0.045), (s * 0.205, 0.30, 0.995), bevel=0.01, segments=1,
                       mat="trim_black"), "drop")
        v.body(tube("lever", [(s * 0.20, 0.32, 0.99), (s * 0.27, 0.36, 0.98), (s * 0.33, 0.355, 0.978)], 0.0065,
                    n=6, mat="alloy"), "drop")
        v.body(tube("mirror_stalk", [(s * 0.19, 0.31, 1.0), (s * 0.22, 0.33, 1.10), (s * 0.255, 0.34, 1.16)], 0.006,
                    n=6, mat="chrome"), "drop")
        mh = lib.cylinder("mirror", 0.055, 0.026, (0, 0, 0), axis="Y", segments=16, mat="trim_black", bevel=0.008)
        lib.scale(mh, 1.25, 1, 0.85)
        lib.move(mh, s * 0.29, 0.345, 1.19)
        v.body(mh, "decimate")
        mg = lib.cylinder("mirror_glass", 0.05, 0.004, (0, 0, 0), axis="Y", segments=16, mat="chrome")
        lib.scale(mg, 1.25, 1, 0.85)
        lib.move(mg, s * 0.29, 0.331, 1.19)
        v.body(mg, "drop")


def tank_seat_body(v):
    tank = yloft("tank", [
        St(0.425, 0.800, 0.900, 0.075, 2.2, 3, -0.2),
        St(0.385, 0.775, 0.948, 0.122, 2.2, 3, -0.25),
        St(0.30, 0.760, 0.978, 0.148, 2.1, 3, -0.25),
        St(0.18, 0.760, 0.985, 0.152, 2.1, 3, -0.22),
        St(0.08, 0.770, 0.958, 0.142, 2.1, 3, -0.2),
        St(0.00, 0.785, 0.912, 0.116, 2.2, 3, -0.15),
        St(-0.03, 0.800, 0.872, 0.080, 2.2, 3, -0.15)], n=22, mat="slot_paint", smooth_angle=45)
    v.body(tank, "decimate")
    surf = lib.Surface([tank])
    S = Frame.side(0.5, right=True)
    for q in lib.pair(lib.patch("knee_pad", surf, S, lib.rounded_poly([(0.02, 0.80), (0.16, 0.80), (0.16, 0.90),
                                                                         (0.04, 0.89)], 0.02, 2),
                                "rubber", offset=0.002, raise_=0.006, density=0.03)):
        v.body(q, "drop")
    for q in lib.pair(lib.strip("tank_stripe", surf, S, [(0.40, 0.90), (0.26, 0.93), (0.12, 0.915), (0.03, 0.88)],
                                0.022, "alloy", offset=0.002, step=0.03)):
        v.body(q, "drop")
    T = Frame.top(1.4)
    v.body(lib.patch("fuel_cap", surf, T, lib.ellipse(0, 0.26, 0.04, 0.04, 12), "chrome", offset=0.003,
                     raise_=0.006, density=0.03), "drop")
    v.body(yloft("seat", [
        St(0.005, 0.765, 0.822, 0.085, 2.4, 4, -0.2),
        St(-0.05, 0.748, 0.808, 0.125, 3.0, 4, -0.15),
        St(-0.20, 0.742, 0.802, 0.136, 3.4, 4, -0.12),
        St(-0.45, 0.748, 0.808, 0.136, 3.4, 4, -0.12),
        St(-0.62, 0.755, 0.818, 0.126, 3.0, 4, -0.15),
        St(-0.70, 0.765, 0.824, 0.10, 2.6, 4, -0.2),
        St(-0.735, 0.785, 0.818, 0.055, 2.4, 4, -0.2)], n=18, mat="interior", smooth_angle=45), "decimate")
    v.body(yloft("tail", [
        St(-0.40, 0.640, 0.755, 0.112, 2.4, 2.4, -0.1),
        St(-0.58, 0.670, 0.765, 0.106, 2.4, 2.4, -0.1),
        St(-0.76, 0.700, 0.772, 0.090, 2.4, 2.4, -0.15),
        St(-0.845, 0.712, 0.768, 0.072, 2.4, 2.4, -0.15)], n=16, mat="slot_paint"), "decimate")
    for s in (1, -1):
        sp = lib.extrude_profile("side_panel", [(0.0, 0.765), (-0.30, 0.762), (-0.37, 0.68), (-0.27, 0.565),
                                                (-0.07, 0.55), (0.02, 0.64)], 0.022, plane="YZ",
                                 mat="slot_paint", bevel=0.006, segments=1)
        lib.move(sp, s * 0.112, 0, 0)
        v.body(sp, "decimate")
        st = lib.extrude_profile("side_stripe", [(-0.02, 0.70), (-0.30, 0.70), (-0.31, 0.685), (-0.02, 0.685)],
                                 0.004, plane="YZ", mat="alloy")
        lib.move(st, s * 0.1245, 0, 0)
        v.body(st, "drop")
    # carrier behind the seat with the tail lamp tucked under it
    for s in (1, -1):
        v.body(tube("carrier_side", [(s * 0.125, -0.42, 0.77), (s * 0.13, -0.55, 0.815), (s * 0.12, -0.80, 0.818),
                                     (s * 0.085, -0.92, 0.815)], 0.011, n=6, mat="chassis"), "decimate")
        v.body(tube("carrier_leg", [(s * 0.12, -0.80, 0.818), (s * 0.11, -0.78, 0.72)], 0.009, n=6, mat="chassis"),
               "drop")
    v.body(tube("carrier_end", [(-0.085, -0.92, 0.815), (0.085, -0.92, 0.815)], 0.011, n=6, mat="chassis",
                hint=(0, 0, 1)), "decimate")
    for y in (-0.62, -0.72, -0.82):
        v.body(tube("carrier_bar", [(-0.125, y, 0.818), (0.125, y, 0.818)], 0.007, n=6, mat="chassis",
                    hint=(0, 0, 1)), "drop")
    lamp_body = lib.box("tail_housing", (0.15, 0.06, 0.07), (0, -0.865, 0.735), bevel=0.016, segments=2,
                        mat="trim_black")
    v.body(lamp_body, "decimate")
    v.body(lib.box("tail_lamp", (0.13, 0.03, 0.055), (0, -0.89, 0.735), bevel=0.012, segments=2,
                   mat="slot_brake"), "keep")
    for s in (1, -1):
        mat = "slot_blinkR" if s > 0 else "slot_blinkL"
        v.body(tube("blink_stalk_r", [(s * 0.06, -0.86, 0.72), (s * 0.15, -0.87, 0.725)], 0.007, n=6,
                    mat="trim_black"), "drop")
        bl = lib.lathe("blink_r", [(-0.025, 0.0), (-0.012, 0.024), (0.018, 0.02), (0.02, 0.0)], 10, mats=mat)
        lib.rotate(bl, -90, "Z")
        lib.move(bl, s * 0.17, -0.875, 0.725)
        v.body(bl, "keep")
    # rear mudguard round the tyre, plate on its tail
    v.body(fender("fender_r", AXLE_R, R, R + 0.04, 72, 172, 0.07, n=10, mat="trim_black", drop=0.5), "keep")
    flap = sweep("fender_flap", [(0, -0.925, 0.36), (0, -0.965, 0.44), (0, -0.968, 0.60)],
                 ring_super(0.07, 0.006, 4.0, 8), "trim_black", hint=(1, 0, 0))
    v.body(flap, "keep")
    plate = lib.box("plate_r", (0.17, 0.006, 0.10), (0, -0.976, 0.53), mat="plate")
    v.body(plate, "keep")
    v.body(tube("plate_stay", [(0, -0.97, 0.60), (0, -0.90, 0.70)], 0.01, n=6, mat="chassis"), "drop")


def engine(v):
    v.body(yloft("crankcase", [
        St(0.24, 0.30, 0.46, 0.07, 2.5, 2.5),
        St(0.20, 0.24, 0.50, 0.118, 2.8, 2.8),
        St(0.02, 0.22, 0.52, 0.125, 3.0, 3.0),
        St(-0.10, 0.25, 0.50, 0.118, 2.8, 2.8),
        St(-0.14, 0.31, 0.46, 0.08, 2.5, 2.5)], n=16, mat="alloy_dark"), "decimate")
    v.body(lib.cylinder("clutch_cover", 0.10, 0.04, (0.125, 0.06, 0.37), axis="X", segments=16, mat="alloy",
                        bevel=0.012), "drop")
    v.body(lib.cylinder("stator_cover", 0.09, 0.045, (-0.128, 0.0, 0.37), axis="X", segments=16, mat="alloy",
                        bevel=0.012), "drop")
    # cylinder pointing forward, about 15 degrees above horizontal
    base = Vector((0, 0.16, 0.43))
    ang = 75
    core = lib.box("cylinder", (0.10, 0.10, 0.19), (0, 0, 0.095), bevel=0.01, segments=1, mat="alloy_dark")
    lib.rotate(core, -ang, "X")
    lib.move(core, *base)
    v.body(core, "decimate")
    for k in range(7):
        fin = lib.box("fin", (0.17, 0.14, 0.007), (0, 0, 0.03 + k * 0.022), mat="alloy", smooth_angle=None)
        lib.rotate(fin, -ang, "X")
        lib.move(fin, *base)
        v.body(fin, "drop")
    hd = lib.box("cyl_head", (0.15, 0.13, 0.05), (0, 0, 0.20), bevel=0.014, segments=1, mat="alloy_dark")
    lib.rotate(hd, -ang, "X")
    lib.move(hd, *base)
    v.body(hd, "decimate")
    v.body(tube("carb", [(0.02, 0.02, 0.56), (0.05, -0.08, 0.60)], 0.028, n=8, mat="alloy"), "drop")
    ax = Vector((0, math.sin(math.radians(ang)), math.cos(math.radians(ang))))
    port = base + ax * 0.17 + Vector((0, 0, -0.07))
    hp = bezier(tuple(port), (0.04, 0.42, 0.20), (0.10, 0.25, 0.20), n=6)
    hp += bezier((0.10, 0.25, 0.20), (0.13, 0.05, 0.20), (0.14, -0.13, 0.25), n=5)[1:]
    v.body(tube("header", hp, 0.019, n=8, mat="chrome"), "decimate")
    mp = [(0.14, -0.13, 0.25), (0.15, -0.20, 0.27), (0.16, -0.35, 0.305), (0.165, -0.55, 0.345),
          (0.168, -0.72, 0.375), (0.168, -0.79, 0.39), (0.168, -0.82, 0.395)]
    rs = [0.022, 0.045, 0.054, 0.054, 0.05, 0.04, 0.02]
    v.body(tube("silencer", mp, rs, n=14, mat="chrome", smooth_angle=50), "decimate")
    shield = sweep("heat_shield", [(0.19, -0.18, 0.285), (0.205, -0.30, 0.31), (0.21, -0.44, 0.34)],
                   ring_super(0.012, 0.042, 3, 8), "trim_black", hint=(0, 0, 1))
    v.body(shield, "drop")


def frame_and_rear(v):
    hs = fork_pt(0.55) + Vector((0, -0.05, 0))
    v.body(tube("downtube", [hs, (0, 0.36, 0.60), (0, 0.29, 0.46)], 0.024, n=8, mat="chassis"), "decimate")
    v.body(tube("backbone", [hs + Vector((0, 0, 0.05)), (0, 0.10, 0.74), (0, -0.10, 0.66), (0, -0.12, 0.42)], 0.026,
                n=8, mat="chassis"), "drop")
    for s in (1, -1):
        v.body(tube("subframe", [(s * 0.06, -0.10, 0.64), (s * 0.10, -0.45, 0.74), (s * 0.09, -0.82, 0.76)], 0.013,
                    n=6, mat="chassis"), "drop")
        v.body(tube("swingarm", [(s * 0.095, -0.10, 0.38), (s * 0.095, -0.35, 0.345), (s * 0.09, AXLE_R, R)], 0.02,
                    n=8, mat="chassis"), "decimate")
        lo, hi = Vector((s * 0.115, AXLE_R + 0.06, R + 0.05)), Vector((s * 0.105, -0.45, 0.765))
        d = hi - lo
        v.body(tube("shock_rod", [lo, lo + d * 0.5], 0.012, n=6, mat="chrome"), "drop")
        sp = [lo + d * (0.12 + 0.55 * k / 14) for k in range(15)]
        v.body(tube("shock_spring", sp, [0.028 if k % 2 == 0 else 0.022 for k in range(15)], n=8, mat="chrome"),
               "drop")
        v.body(tube("shock_cover", [lo + d * 0.62, hi], [0.03, 0.028], n=10, mat="trim_black"), "decimate")
    v.body(tube("arm_brace", [(-0.095, -0.25, 0.36), (0.095, -0.25, 0.36)], 0.014, n=6, mat="chassis",
                hint=(0, 0, 1)), "drop")
    # chain cover on the left
    v.body(sweep("chain_case", [(-0.085, -0.06, 0.40), (-0.085, -0.30, 0.375), (-0.085, AXLE_R + 0.02, 0.36)],
                 [ring_super(0.018, 0.035, 3, 10), ring_super(0.018, 0.04, 3, 10), ring_super(0.02, 0.07, 3, 10)],
                 "chassis", hint=(1, 0, 0)), "decimate")
    # saree guard over the left of the rear wheel
    prof = [(AXLE_R + 0.17, 0.66), (AXLE_R - 0.04, 0.68), (AXLE_R - 0.16, 0.58), (AXLE_R - 0.14, 0.44),
            (AXLE_R + 0.02, 0.44), (AXLE_R + 0.15, 0.52)]
    guard = lib.extrude_profile("saree_guard", lib.rounded_poly(prof, 0.04, 2), 0.006, plane="YZ",
                                offset=-0.155, mat="alloy_dark")
    v.body(guard, "drop")
    v.body(tube("saree_rim", [(-0.16, y, z) for y, z in lib.rounded_poly(prof, 0.04, 2)] +
                [(-0.16, AXLE_R + 0.17, 0.66)], 0.008, n=6, mat="chassis"), "drop")
    v.body(tube("saree_stay", [(-0.16, AXLE_R + 0.12, 0.67), (-0.12, -0.40, 0.72)], 0.008, n=6, mat="chassis"),
           "drop")
    # pegs, pedals, centre stand folded
    for s in (1, -1):
        v.body(tube("peg", [(s * 0.12, PEG[1], PEG[2] - 0.016), (s * 0.235, PEG[1], PEG[2] - 0.016)], 0.016, n=8,
                    mat="rubber", hint=(0, 0, 1)), "drop")
        v.body(tube("pillion_peg", [(s * 0.12, -0.38, 0.40), (s * 0.20, -0.38, 0.40)], 0.012, n=6, mat="rubber",
                    hint=(0, 0, 1)), "drop")
    v.body(tube("brake_pedal", [(0.13, -0.02, 0.33), (0.145, 0.13, 0.30), (0.15, 0.17, 0.31)], 0.008, n=6,
                mat="chassis"), "drop")
    v.body(tube("gear_lever", [(-0.13, 0.0, 0.36), (-0.15, 0.15, 0.33), (-0.17, 0.18, 0.34)], 0.008, n=6,
                mat="chassis"), "drop")
    v.body(tube("centre_stand", [(-0.1, -0.12, 0.24), (-0.1, -0.30, 0.20), (0.1, -0.30, 0.20), (0.1, -0.12, 0.24)],
                0.012, n=6, mat="chassis"), "drop")


def wheels(v):
    fd = drum("drum_f", 0.065, 0.07, 0.0)
    v.wheel("F", bike_wheel("F", "moto_spoke", R, 0.07, (0, AXLE_F, R), rim_in=18, extras=[fd], segs=48),
            steer=True)
    rd = drum("drum_r", 0.075, 0.08, 0.005)
    spr = sprocket("sprocket", 0.085, 38, 0.006, -0.06)
    v.wheel("R", bike_wheel("R", "moto_spoke", R, 0.075, (0, AXLE_R, R), rim_in=18, extras=[rd, spr], segs=48),
            steer=False)


def build(v):
    v.ao_distance = 0.3
    v.ao_floor = 0.4
    v.preview_paint = "#1d4ed8"
    front_end(v)
    headlamp(v)
    handlebar(v)
    tank_seat_body(v)
    engine(v)
    frame_and_rear(v)
    wheels(v)
    add_rider(v, Pose(hip=(-0.15, 0.885), grip=GRIP, foot=PEG, lean=9, foot_pitch=4, toe_out=12, knee_x=0.17,
                      elbow_x=0.32, knee_hint=(0.25, 1.0, 0.6), elbow_hint=(0.7, -0.3, -1.0)))
