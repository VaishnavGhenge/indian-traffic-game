"""Metal W-beam crash barrier segment (galvanised), as on Indian highway verges and
bridge approaches: W-beam rail on spacer blocks, C-channel posts every 2 m, a
reflective delineator on one post. Tiles every 4 m along X; the traffic face is +Y."""

import math

from lib import box, extrude_profile, join, box_uv

NAME = "guard_rail"
BUDGET = 1000
TILE = 4.0
RAIL_TOP = 0.75
RAIL_H = 0.31
DEPTH = 0.083
POST_H = 1.05
POSTS = (-1.0, 1.0)


def _w_profile(y0):
    """Closed W-beam section (y, z): two crests towards the road (+Y), 3 mm thick."""
    n = 16
    front, back = [], []
    for k in range(n + 1):
        t = k / n
        z = RAIL_TOP - RAIL_H + RAIL_H * t
        y = y0 + DEPTH * 0.5 * (1 - math.cos(4 * math.pi * t))
        front.append((y, z))
        back.append((y - 0.004, z))
    return front + list(reversed(back))


def build(p):
    y_post = -0.11
    y_rail = y_post + 0.075 + 0.15   # post flange, then 150 mm spacer
    rail = extrude_profile("rail", _w_profile(y_rail), TILE, plane="YZ", mat="steel_galv", smooth_angle=50)
    box_uv(rail, 1.0)
    p.solid(rail, lod1="decimate")
    for i, x in enumerate(POSTS):
        flange = [(-0.0375, 0.075), (0.0375, 0.075), (0.0375, 0.07), (-0.032, 0.07), (-0.032, -0.07),
                  (0.0375, -0.07), (0.0375, -0.075), (-0.0375, -0.075)]
        post = extrude_profile(f"post{i}", [(x + a, y_post + b) for b, a in flange], POST_H, plane="XY",
                               offset=0.0, centered=False, mat="steel_galv", smooth_angle=30)
        box_uv(post, 1.0)
        p.solid(post, lod1=0.5)
        spacer = box(f"spacer{i}", (0.15, 0.15, 0.36), center=(x, y_post + 0.075 + 0.075, RAIL_TOP - RAIL_H / 2),
                     mat="steel_galv")
        box_uv(spacer, 1.0)
        p.solid(spacer, lod1="drop")
        bolts = [box(f"bolt{i}_{k}", (0.03, 0.012, 0.03), center=(x + dx, y_rail + DEPTH * 0.5 + 0.006,
                     RAIL_TOP - RAIL_H / 2), mat="steel_galv") for k, dx in enumerate((-0.04, 0.04))]
        p.solid(join(bolts, f"bolts{i}"), lod1="drop")
    refl = box("delineator", (0.1, 0.012, 0.06), center=(POSTS[1], y_rail + DEPTH + 0.008, RAIL_TOP - 0.06),
               mat="reflector_amber")
    p.solid(refl, lod1="drop")
    p.tile = TILE
    p.lod1_ratio = 0.35
    p.ao_distance = 0.4
    p.preview_angles = ("front3q", "rear3q")
    p.preview_zoom = 0.9
