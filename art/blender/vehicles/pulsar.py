"""150 to 220 cc Indian sports-commuter in the Pulsar mould: angular headlamp cowl
with a smoked visor and twin pilot lamps, muscular tank with side shrouds, split
(stepped) seat, belly pan under an air-cooled single with a finned cylinder, short
upswept silencer on the right, petal front disc, gas-charged twin rear shocks,
split tail with an LED-style lamp and a hugging plate holder. Rider in a slight
sporty forward lean.
Built at the TD_VEHICLE_SPECS size (2.08 x 0.74 x 1.32 m, wheelbase 1.35 m)."""

import math

import lib
from lib import Frame, Vector
from lib.bike_kit import St, bezier, bike_wheel, disc, fender, sprocket, sweep, tube, yloft, ring_super
from lib.rider import Pose, add_rider

KIND = "pulsar"

AXLE_F, AXLE_R = 0.725, -0.625
RF = lib.tyre_radius(90, 90, 17)
RR = lib.tyre_radius(120, 80, 17)
RAKE = math.radians(25)
FORK_D = Vector((0, -math.sin(RAKE), math.cos(RAKE)))
FORK_X = 0.088
PIVOT = Vector((0, -0.12, 0.43))
GRIP = (0.30, 0.355, 0.99)
PEG = (0.205, -0.075, 0.345)


def fork_pt(t, x=0.0):
    return Vector((x, AXLE_F, RF)) + FORK_D * t


def front_end(v):
    # telescopic fork: black sliders, chrome stanchions, two triple clamps
    for s in (1, -1):
        x = s * FORK_X
        v.body(tube("fork_slider", [fork_pt(-0.03, x), fork_pt(0.30, x)], [0.027, 0.026], n=10,
                    mat="alloy_dark"), "decimate")
        v.body(tube("fork_tube", [fork_pt(0.29, x), fork_pt(0.62, x)], 0.019, n=10, mat="chrome"), "decimate")
    for t, hgt in ((0.50, 0.035), (0.61, 0.03)):
        c = fork_pt(t)
        v.body(sweep("clamp", [c + Vector((-0.12, 0, 0)), c + Vector((0.12, 0, 0))],
                     ring_super(0.032, hgt / 2, 3.0, 8), "alloy_dark", hint=(0, 1, 0)), "drop")
    v.body(tube("head_stock", [fork_pt(0.47) + Vector((0, -0.045, 0)), fork_pt(0.64) + Vector((0, -0.045, 0))],
                0.03, n=10, mat="chassis"), "drop")
    # front caliper on the left leg, behind the disc
    cal = lib.box("caliper", (0.03, 0.09, 0.06), (0, 0, 0), bevel=0.01, segments=1, mat="alloy_dark")
    lib.rotate(cal, -25, "X")
    lib.move(cal, -0.062, AXLE_F - 0.10, RF + 0.08)
    v.body(cal, "drop")
    # mudguard: short and sharp, with a stay to each slider
    v.body(fender("fender_f", AXLE_F, RF, RF + 0.035, 28, 150, 0.058, n=10, mat="slot_paint"), "keep")
    for s in (1, -1):
        v.body(tube("fender_stay", [fork_pt(0.05, s * FORK_X), Vector((s * 0.06, AXLE_F - 0.12, RF + 0.30))],
                    0.007, n=6, mat="alloy_dark"), "drop")


def handlebar(v):
    pts = [(-0.352, 0.355, 0.99), (-0.25, 0.362, 0.985), (-0.13, 0.40, 0.965), (-0.06, 0.43, 0.952),
           (0.06, 0.43, 0.952), (0.13, 0.40, 0.965), (0.25, 0.362, 0.985), (0.352, 0.355, 0.99)]
    v.body(tube("bar", pts, 0.011, n=8, mat="chassis", hint=(0, 0, 1)), "decimate")
    c = fork_pt(0.61)
    for s in (1, -1):
        v.body(tube("riser", [c + Vector((s * 0.045, -0.04, 0.0)), Vector((s * 0.05, 0.425, 0.952))], 0.016,
                    n=8, mat="alloy_dark"), "drop")
        v.body(tube("grip", [(s * 0.232, 0.358, 0.988), (s * 0.338, 0.356, 0.99)], 0.0175, n=10, mat="rubber",
                    hint=(0, 0, 1)), "drop")
        v.body(lib.cylinder("bar_end", 0.019, 0.025, (s * 0.35, 0.355, 0.99), axis="X", segments=10,
                            mat="alloy"), "drop")
        sw = lib.box("switch", (0.05, 0.05, 0.045), (s * 0.205, 0.365, 0.99), bevel=0.01, segments=1,
                     mat="trim_black")
        v.body(sw, "drop")
        lever = tube("lever", [(s * 0.20, 0.39, 0.985), (s * 0.27, 0.43, 0.975), (s * 0.335, 0.425, 0.972)],
                     0.0065, n=6, mat="alloy")
        v.body(lever, "drop")
        # mirrors on stalks
        stalk = tube("mirror_stalk", [(s * 0.19, 0.38, 0.995), (s * 0.23, 0.40, 1.10), (s * 0.27, 0.415, 1.175)],
                     0.0065, n=6, mat="chassis")
        v.body(stalk, "drop")
        mh = lib.box("mirror", (0.135, 0.028, 0.068), (s * 0.30, 0.415, 1.195), bevel=0.018, segments=2,
                     mat="trim_black")
        lib.rotate(mh, -s * 8, "Y", pivot=(s * 0.30, 0.415, 1.195))
        v.body(mh, "decimate")
        mg = lib.box("mirror_glass", (0.115, 0.004, 0.05), (s * 0.30, 0.400, 1.195), mat="chrome")
        lib.rotate(mg, -s * 8, "Y", pivot=(s * 0.30, 0.415, 1.195))
        v.body(mg, "drop")
    # master cylinder on the right
    v.body(lib.box("reservoir", (0.04, 0.035, 0.03), (0.17, 0.39, 1.02), bevel=0.006, segments=1,
                   mat="alloy_dark"), "drop")


def headlamp_cowl(v):
    st = [St(0.505, 0.745, 1.045, 0.150, 3.0, 3.0, -0.15),
          St(0.560, 0.735, 1.060, 0.145, 3.0, 3.0, -0.15),
          St(0.620, 0.742, 1.045, 0.130, 3.2, 3.2, -0.2),
          St(0.665, 0.758, 1.010, 0.110, 3.4, 3.4, -0.25),
          St(0.695, 0.782, 0.972, 0.088, 3.4, 3.4, -0.3),
          St(0.712, 0.805, 0.942, 0.064, 3.2, 3.2, -0.3),
          St(0.720, 0.825, 0.905, 0.032, 3.0, 3.0, -0.3)]
    cowl = yloft("cowl", st, n=20, mat="slot_paint", smooth_angle=34)
    v.body(cowl, "decimate")
    surf = lib.Surface([cowl])
    F = Frame.front(1.2)
    lamp = [(-0.062, 0.935), (0.062, 0.935), (0.075, 0.895), (0.045, 0.842), (-0.045, 0.842), (-0.075, 0.895)]
    v.body(lib.patch("head_bezel", surf, F, lib.rounded_poly([(x * 1.18, (z - 0.888) * 1.22 + 0.888)
                                                              for x, z in lamp], 0.01, 2),
                     "trim_black", offset=0.003, raise_=0.006, density=0.03), "drop")
    v.body(lib.patch("head", surf, F, lib.rounded_poly(lamp, 0.008, 2), "slot_head", offset=0.008,
                     raise_=0.004, density=0.025, bulge=0.006), "keep")
    # twin pilot lamps (the "wolf eyes") swept up along the cowl sides
    S = Frame.side(0.6, right=True)
    for q in lib.pair(lib.strip("drl", surf, S, [(0.62, 0.86), (0.585, 0.93), (0.545, 0.99)], 0.018,
                                "lamp_clear", offset=0.004, step=0.02)):
        v.body(q, "drop")
    # smoked visor and the instrument pod behind it
    vis = lib.extrude_profile("visor", [(0.60, 1.03), (0.53, 1.13), (0.505, 1.135), (0.535, 1.04)], 0.20,
                              plane="YZ", mat="glass", bevel=0.004, segments=1)
    v.body(vis, "drop")
    pod = lib.box("cluster", (0.17, 0.06, 0.10), (0, 0.475, 1.05), bevel=0.015, segments=2, mat="trim_black")
    lib.rotate(pod, -35, "X", pivot=(0, 0.475, 1.05))
    v.body(pod, "decimate")
    face = lib.box("cluster_face", (0.14, 0.004, 0.075), (0, 0.475 - 0.032, 1.05), mat="lamp_clear")
    lib.rotate(face, -35, "X", pivot=(0, 0.475, 1.05))
    v.body(face, "drop")
    # front indicators on short stalks
    for s in (1, -1):
        mat = "slot_blinkR" if s > 0 else "slot_blinkL"
        v.body(tube("blink_stalk_f", [(s * 0.12, 0.60, 0.86), (s * 0.17, 0.605, 0.86)], 0.008, n=6,
                    mat="trim_black"), "drop")
        bl = lib.box("blink_f", (0.05, 0.035, 0.024), (s * 0.19, 0.61, 0.86), bevel=0.008, segments=1, mat=mat)
        v.body(bl, "keep")


def tank_and_body(v):
    tank = yloft("tank", [
        St(0.445, 0.800, 0.935, 0.085, 2.4, 3.0, -0.2),
        St(0.405, 0.780, 1.000, 0.140, 2.2, 3.0, -0.25),
        St(0.330, 0.765, 1.040, 0.172, 2.2, 3.2, -0.25),
        St(0.220, 0.765, 1.048, 0.178, 2.2, 3.2, -0.22),
        St(0.120, 0.775, 1.022, 0.166, 2.2, 3.2, -0.2),
        St(0.040, 0.790, 0.965, 0.138, 2.2, 3.0, -0.15),
        St(-0.020, 0.800, 0.905, 0.108, 2.2, 3.0, -0.1),
        St(-0.045, 0.815, 0.865, 0.075, 2.2, 3.0, -0.1)], n=22, mat="slot_paint", smooth_angle=40)
    v.body(tank, "decimate")
    surf = lib.Surface([tank])
    T = Frame.top(1.4)
    v.body(lib.patch("fuel_cap", surf, T, lib.ellipse(0, 0.30, 0.045, 0.04, 12), "alloy", offset=0.003,
                     raise_=0.006, density=0.03), "drop")
    # tank shrouds: angular panels flaring forward and down past the tank, black lower insert
    for s in (1, -1):
        prof = [(0.46, 0.975), (0.33, 1.005), (0.17, 0.92), (0.11, 0.80), (0.16, 0.66), (0.30, 0.60),
                (0.44, 0.66), (0.50, 0.82)]
        sh = lib.extrude_profile("shroud", prof, 0.026, plane="YZ", offset=0.0, mat="slot_paint", bevel=0.006,
                                 segments=1)
        lib.rotate(sh, s * -7, "Z")
        lib.move(sh, s * 0.175, 0.0, 0.0)
        v.body(sh, "decimate")
        ins = lib.extrude_profile("shroud_insert", [(0.42, 0.68), (0.30, 0.625), (0.19, 0.68), (0.25, 0.76),
                                                    (0.40, 0.76)], 0.012, plane="YZ", mat="trim_black")
        lib.rotate(ins, s * -7, "Z")
        lib.move(ins, s * 0.19, 0.0, 0.0)
        v.body(ins, "drop")
    # split seat: rider seat low, pillion stepped up
    v.body(yloft("seat", [
        St(-0.015, 0.775, 0.845, 0.075, 2.6, 4, -0.2),
        St(-0.06, 0.745, 0.825, 0.118, 2.8, 4, -0.2),
        St(-0.16, 0.735, 0.798, 0.140, 3.2, 4, -0.15),
        St(-0.28, 0.735, 0.802, 0.146, 3.2, 4, -0.15),
        St(-0.355, 0.745, 0.818, 0.140, 3.0, 4, -0.15),
        St(-0.385, 0.765, 0.822, 0.118, 2.6, 4, -0.15)], n=18, mat="interior", smooth_angle=45), "decimate")
    v.body(yloft("pillion", [
        St(-0.375, 0.805, 0.870, 0.098, 2.6, 4, -0.2),
        St(-0.43, 0.808, 0.894, 0.115, 3.0, 4, -0.2),
        St(-0.58, 0.830, 0.908, 0.108, 3.0, 4, -0.2),
        St(-0.665, 0.848, 0.906, 0.082, 2.8, 4, -0.2),
        St(-0.695, 0.858, 0.896, 0.045, 2.6, 4, -0.2)], n=16, mat="interior", smooth_angle=45), "decimate")
    # tail: sharp, rising, split at the end round the lamp
    tail = yloft("tail", [
        St(-0.20, 0.650, 0.770, 0.120, 2.4, 2.4, -0.1),
        St(-0.34, 0.670, 0.800, 0.135, 2.4, 2.4, -0.1),
        St(-0.48, 0.710, 0.832, 0.126, 2.4, 2.4, -0.15),
        St(-0.64, 0.760, 0.858, 0.104, 2.4, 2.4, -0.2),
        St(-0.79, 0.815, 0.892, 0.080, 2.4, 2.4, -0.2),
        St(-0.895, 0.856, 0.918, 0.060, 2.4, 2.4, -0.2),
        St(-0.925, 0.870, 0.914, 0.045, 2.4, 2.4, -0.2)], n=18, mat="slot_paint", smooth_angle=35)
    v.body(tail, "decimate")
    tsurf = lib.Surface([tail])
    S = Frame.side(0.5, right=True)
    for q in lib.pair(lib.strip("tail_stripe", tsurf, S, [(-0.30, 0.715), (-0.60, 0.77), (-0.86, 0.835)], 0.016,
                                "trim_black", offset=0.002, step=0.06)):
        v.body(q, "drop")
    # side panels under the seat front
    for s in (1, -1):
        sp = lib.extrude_profile("side_panel", [(0.0, 0.77), (-0.24, 0.775), (-0.30, 0.70), (-0.22, 0.60),
                                                (-0.06, 0.56), (0.02, 0.64)], 0.022, plane="YZ",
                                 mat="slot_paint", bevel=0.005, segments=1)
        lib.move(sp, s * 0.122, 0, 0)
        v.body(sp, "decimate")
    # tail lamp (LED-style twin bar), indicators, plate holder hugging the tyre
    lamp = lib.box("tail_lamp", (0.105, 0.04, 0.042), (0, -0.915, 0.89), bevel=0.01, segments=1,
                   mat="slot_brake")
    v.body(lamp, "keep")
    v.body(lib.box("tail_lamp_rim", (0.12, 0.03, 0.054), (0, -0.898, 0.89), bevel=0.01, segments=1,
                   mat="trim_black"), "drop")
    holder = sweep("plate_holder", [(0, -0.80, 0.82), (0, -0.92, 0.785), (0, -0.995, 0.71)],
                   ring_super(0.075, 0.008, 4.0, 8), "trim_black", hint=(1, 0, 0))
    v.body(holder, "keep")
    plate = lib.box("plate_r", (0.17, 0.006, 0.105), (0, -1.022, 0.66), mat="plate")
    lib.rotate(plate, 12, "X", pivot=(0, -1.022, 0.66))
    v.body(plate, "keep")
    v.body(lib.box("plate_back", (0.185, 0.008, 0.12), (0, -1.012, 0.662), mat="trim_black"), "drop")
    for s in (1, -1):
        mat = "slot_blinkR" if s > 0 else "slot_blinkL"
        v.body(tube("blink_stalk_r", [(s * 0.05, -0.97, 0.735), (s * 0.12, -0.98, 0.74)], 0.007, n=6,
                    mat="trim_black"), "drop")
        v.body(lib.box("blink_r", (0.045, 0.035, 0.022), (s * 0.14, -0.982, 0.74), bevel=0.008, segments=1,
                       mat=mat), "keep")
    # grab rails each side of the pillion
    for s in (1, -1):
        v.body(tube("grab_rail", [(s * 0.115, -0.44, 0.80), (s * 0.135, -0.60, 0.835), (s * 0.10, -0.75, 0.85)],
                    0.011, n=6, mat="alloy_dark"), "drop")


def engine(v):
    # crankcase and side covers
    v.body(yloft("crankcase", [
        St(0.27, 0.34, 0.50, 0.08, 2.5, 2.5),
        St(0.22, 0.27, 0.54, 0.125, 2.8, 2.8),
        St(0.05, 0.24, 0.55, 0.130, 3.0, 3.0),
        St(-0.10, 0.27, 0.53, 0.125, 2.8, 2.8),
        St(-0.15, 0.33, 0.50, 0.09, 2.5, 2.5)], n=16, mat="alloy_dark"), "decimate")
    v.body(lib.cylinder("clutch_cover", 0.10, 0.04, (0.135, 0.10, 0.385), axis="X", segments=16,
                        mat="alloy", bevel=0.012), "drop")
    v.body(lib.cylinder("stator_cover", 0.088, 0.045, (-0.137, 0.03, 0.39), axis="X", segments=16,
                        mat="alloy", bevel=0.012), "drop")
    v.body(lib.box("sprocket_cover", (0.035, 0.12, 0.09), (-0.125, -0.09, 0.38), bevel=0.012, segments=1,
                   mat="alloy_dark"), "drop")
    # cylinder inclined forward, cooling fins
    base = Vector((0, 0.135, 0.53))
    ax = Vector((0, math.sin(math.radians(18)), math.cos(math.radians(18))))
    core = lib.box("cylinder", (0.105, 0.10, 0.21), (0, 0, 0.105), bevel=0.01, segments=1, mat="alloy_dark")
    lib.rotate(core, 18, "X")
    lib.move(core, *base)
    v.body(core, "decimate")
    for k in range(7):
        fin = lib.box("fin", (0.175, 0.15, 0.007), (0, 0, 0.03 + k * 0.024), mat="alloy", smooth_angle=None)
        lib.rotate(fin, 18, "X")
        lib.move(fin, *base)
        v.body(fin, "drop")
    hd = lib.box("cyl_head", (0.16, 0.14, 0.05), (0, 0, 0.215), bevel=0.014, segments=1, mat="alloy_dark")
    lib.rotate(hd, 18, "X")
    lib.move(hd, *base)
    v.body(hd, "decimate")
    # carburettor and air box intake behind the cylinder (right side)
    v.body(tube("carb", [(0.03, 0.08, 0.64), (0.06, -0.02, 0.66)], 0.03, n=8, mat="alloy"), "drop")
    # oil cooler between the shrouds
    v.body(lib.box("oil_cooler", (0.17, 0.025, 0.08), (0, 0.38, 0.60), bevel=0.006, segments=1,
                   mat="trim_black"), "drop")
    # exhaust: header from the front port, round under the engine, upswept silencer on the right
    port = base + ax * 0.17 + Vector((0, 0.06, 0))
    head_pts = bezier(tuple(port), (0.03, 0.40, 0.50), (0.07, 0.36, 0.20), n=6)
    head_pts += bezier((0.07, 0.33, 0.20), (0.11, 0.0, 0.18), (0.155, -0.22, 0.30), n=6)[1:]
    v.body(tube("header", head_pts, 0.021, n=8, mat="steel_bare"), "decimate")
    mpts = [(0.155, -0.22, 0.30), (0.172, -0.28, 0.345), (0.188, -0.39, 0.415), (0.198, -0.51, 0.485),
            (0.203, -0.585, 0.528), (0.204, -0.605, 0.54)]
    muff = sweep("silencer", mpts, [ring_super(0.03, 0.03, 2, 14), ring_super(0.055, 0.06, 2.6, 14),
                                    ring_super(0.06, 0.068, 2.8, 14), ring_super(0.058, 0.064, 2.8, 14),
                                    ring_super(0.048, 0.052, 2.6, 14), ring_super(0.036, 0.04, 2.6, 14)],
                 "trim_black", hint=(1, 0, 0), smooth_angle=40, cap_mats=("trim_black", "chassis"))
    v.body(muff, "decimate")
    v.body(tube("silencer_tip", [(0.204, -0.59, 0.531), (0.205, -0.625, 0.552)], 0.045, n=14, mat="alloy",
                caps=False), "keep")
    shield = sweep("heat_shield", [(0.232, -0.33, 0.40), (0.246, -0.43, 0.46), (0.25, -0.52, 0.51)],
                   ring_super(0.012, 0.04, 3, 8), "alloy", hint=(0, 0, 1))
    v.body(shield, "drop")


def frame_and_rear(v):
    # twin downtubes in front of the engine, spars to the pivot, subframe under the tail
    hs = fork_pt(0.5) + Vector((0, -0.05, 0))
    for s in (1, -1):
        v.body(tube("downtube", [hs + Vector((s * 0.03, 0, -0.03)), (s * 0.06, 0.33, 0.55), (s * 0.065, 0.30, 0.30),
                                 (s * 0.06, 0.18, 0.24)], 0.019, n=8, mat="chassis"), "decimate")
        v.body(tube("spar", [hs + Vector((s * 0.03, -0.03, 0.04)), (s * 0.09, 0.15, 0.75), (s * 0.105, -0.07, 0.64),
                             (s * 0.105, -0.12, 0.43)], 0.022, n=8, mat="chassis"), "decimate")
        v.body(tube("subframe", [(s * 0.1, -0.08, 0.66), (s * 0.1, -0.45, 0.76), (s * 0.08, -0.82, 0.81)], 0.014,
                    n=6, mat="chassis"), "drop")
        v.body(lib.box("pivot_plate", (0.025, 0.14, 0.22), (s * 0.108, -0.115, 0.47), bevel=0.01, segments=1,
                       mat="chassis"), "drop")
    # belly pan
    v.body(yloft("belly_pan", [
        St(0.36, 0.30, 0.42, 0.05, 2, 2, 0.3),
        St(0.31, 0.205, 0.42, 0.125, 2.4, 1.5, 0.35),
        St(0.12, 0.178, 0.37, 0.150, 2.6, 1.5, 0.35),
        St(-0.06, 0.19, 0.33, 0.140, 2.6, 1.5, 0.35),
        St(-0.11, 0.23, 0.31, 0.10, 2.4, 1.5, 0.35)], n=16, mat="trim_black", smooth_angle=30), "decimate")
    # box-section swingarm, chain adjusters, twin gas-charged shocks
    for s in (1, -1):
        arm = sweep("swingarm", [(s * 0.105, -0.12, 0.43), (s * 0.1, -0.40, 0.37), (s * 0.095, AXLE_R - 0.02, RR)],
                    ring_super(0.014, 0.034, 4.0, 8), "alloy_dark", hint=(1, 0, 0))
        v.body(arm, "decimate")
        lo, hi = Vector((s * 0.128, AXLE_R + 0.07, RR + 0.05)), Vector((s * 0.112, -0.47, 0.79))
        d = hi - lo
        v.body(tube("shock_body", [lo, lo + d * 0.45], 0.021, n=8, mat="alloy_dark"), "decimate")
        spring = [lo + d * (0.18 + 0.62 * k / 14) for k in range(15)]
        v.body(tube("shock_spring", spring, [0.031 if k % 2 == 0 else 0.025 for k in range(15)], n=8,
                    mat="chrome"), "drop")
        v.body(tube("shock_can", [lo + d * 0.78, hi], 0.022, n=8, mat="alloy_dark"), "drop")
    v.body(tube("arm_brace", [(-0.1, -0.30, 0.39), (0.1, -0.30, 0.39)], 0.015, n=6, mat="alloy_dark",
                hint=(0, 0, 1)), "drop")
    # chain on the left (top and bottom runs) and its guard
    fs = Vector((-0.085, -0.03, 0.37))
    rs = Vector((-0.085, AXLE_R, RR))
    for dz, rf_, rr_ in ((1, 0.045, 0.088), (-1, 0.045, 0.088)):
        a, b = fs + Vector((0, 0, dz * rf_)), rs + Vector((0, 0, dz * rr_))
        v.body(tube("chain", [a, b], (0.006, 0.01), n=6, mat="chassis"), "drop")
    guard = sweep("chain_guard", [(-0.09, -0.12, 0.45), (-0.09, -0.38, 0.425), (-0.09, -0.56, 0.42)],
                  ring_super(0.02, 0.006, 3, 8), "trim_black", hint=(1, 0, 0))
    v.body(guard, "drop")
    # rear hugger over the tyre
    v.body(fender("hugger", AXLE_R, RR, RR + 0.028, 62, 128, 0.07, n=8, mat="trim_black"), "drop")
    # pegs, rear-set brackets, pedals, side stand, pillion pegs
    for s in (1, -1):
        v.body(tube("peg", [(s * 0.13, PEG[1], PEG[2] - 0.016), (s * 0.235, PEG[1], PEG[2] - 0.016)], 0.014, n=8,
                    mat="rubber", hint=(0, 0, 1)), "drop")
        br = lib.extrude_profile("peg_bracket", [(PEG[1] - 0.06, PEG[2] - 0.03), (PEG[1] + 0.04, PEG[2] - 0.04),
                                                 (-0.02, 0.47), (-0.13, 0.49)], 0.012, plane="YZ",
                                 mat="alloy_dark")
        lib.move(br, s * 0.125, 0, 0)
        v.body(br, "drop")
        v.body(tube("pillion_peg", [(s * 0.12, -0.40, 0.43), (s * 0.20, -0.40, 0.43)], 0.011, n=6, mat="rubber",
                    hint=(0, 0, 1)), "drop")
    v.body(tube("brake_pedal", [(0.14, -0.05, 0.36), (0.15, 0.10, 0.33), (0.16, 0.16, 0.345)], 0.008, n=6,
                mat="alloy"), "drop")
    v.body(tube("gear_lever", [(-0.14, -0.04, 0.38), (-0.15, 0.12, 0.36), (-0.17, 0.15, 0.37)], 0.008, n=6,
                mat="alloy"), "drop")
    v.body(tube("side_stand", [(-0.12, -0.12, 0.29), (-0.15, -0.34, 0.25)], 0.012, n=6, mat="chassis"), "drop")
    # rear caliper over the right of the disc
    v.body(lib.box("caliper_r", (0.028, 0.075, 0.05), (0.083, AXLE_R + 0.06, RR + 0.07), bevel=0.008, segments=1,
                   mat="alloy_dark"), "drop")


def wheels(v):
    fdisc = disc("disc_f", 0.13, 0.088, 0.005, -0.062, petals=12, petal_depth=0.05)
    fcar = disc("carrier_f", 0.09, 0.05, 0.008, -0.06, mat="alloy_dark", segs=20)
    v.wheel("F", bike_wheel("F", "moto_alloy", RF, 0.09, (0, AXLE_F, RF), rim_in=17, extras=[fdisc, fcar],
                            spokes=5, segs=48), steer=True)
    rdisc = disc("disc_r", 0.115, 0.075, 0.005, 0.072, petals=10, petal_depth=0.05)
    rcar = disc("carrier_r", 0.08, 0.05, 0.008, 0.07, mat="alloy_dark", segs=20)
    spr = sprocket("sprocket", 0.088, 40, 0.006, -0.085)
    v.wheel("R", bike_wheel("R", "moto_alloy", RR, 0.12, (0, AXLE_R, RR), rim_in=17, extras=[rdisc, rcar, spr],
                            spokes=5, segs=48), steer=False)


def build(v):
    v.ao_distance = 0.3
    v.ao_floor = 0.4
    v.preview_paint = "#b91c1c"
    front_end(v)
    handlebar(v)
    headlamp_cowl(v)
    tank_and_body(v)
    engine(v)
    frame_and_rear(v)
    wheels(v)
    add_rider(v, Pose(hip=(-0.175, 0.885), grip=GRIP, foot=PEG, lean=25, foot_pitch=14, toe_out=6,
                      knee_x=0.19, elbow_x=0.31, knee_hint=(0.2, 1.0, 0.8)))
