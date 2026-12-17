"""Roadside unipole hoarding (40 x 20 ft, the standard Indian highway size): a tapered
steel monopole on a concrete footing, a 12 x 6 m board on a channel frame, a catwalk
with railing along the bottom and four floodlights on arms over the top.
The board face is slot_sign with UV 0..1 (u left to right as seen from the road)."""

import math

from mathutils import Vector

from lib import box, cylinder, join, box_uv, set_materials
from lib.prop_shapes import tube, planar_uv

NAME = "billboard"
BUDGET = 3500

BW, BH = 12.2, 6.1
BOTTOM = 7.0
POLE_H = BOTTOM + BH * 0.55
FACE_Y = 0.75


def _bar(name, a, b, r, sides=4, mat="steel_galv"):
    return tube(name, [a, b], [r, r], sides=sides, mat=mat, cap_end=False, uv_around=0.3, uv_up=1.0)


def build(p):
    footing = box("footing", (1.6, 1.6, 0.35), center=(0, 0, 0.175), bevel=0.03, segments=1, mat="concrete")
    box_uv(footing, 1.0)
    p.solid(footing, lod1="keep")
    pole = cylinder("pole", 0.42, POLE_H - 0.35, center=(0, 0, 0.35 + (POLE_H - 0.35) / 2), segments=14,
                    mat="steel_galv", radius2=0.32, smooth_angle=50)
    flange = cylinder("flange", 0.62, 0.05, center=(0, 0, 0.375), segments=14, mat="steel_galv")
    p.solid(join([pole, flange], "pole"), lod1="decimate")

    # board: front face slot_sign, back sheet galvanised
    board = box("board", (BW, 0.08, BH), center=(0, FACE_Y - 0.04, BOTTOM + BH / 2), mat="sign_back")
    set_materials(board, ["slot_sign" if poly.normal.y > 0.9 else "sign_back" for poly in board.data.polygons])
    planar_uv(board, "slot_sign", (BW / 2, 0, BOTTOM), (-1, 0, 0), (0, 0, 1), BW, BH)
    p.solid(board, lod1="keep")
    trim = []
    for z in (BOTTOM - 0.06, BOTTOM + BH + 0.06):
        trim.append(box(f"trim{z}", (BW + 0.2, 0.14, 0.12), center=(0, FACE_Y - 0.05, z), mat="steel_dark"))
    for x in (-BW / 2 - 0.06, BW / 2 + 0.06):
        trim.append(box(f"trimv{x}", (0.12, 0.14, BH + 0.24), center=(x, FACE_Y - 0.05, BOTTOM + BH / 2), mat="steel_dark"))
    p.solid(join(trim, "trim"), lod1="keep")

    # back frame: horizontal and vertical channels, plus braces to the pole
    frame = []
    yb = FACE_Y - 0.08 - 0.06
    for z in (BOTTOM + 0.6, BOTTOM + BH / 2, BOTTOM + BH - 0.6):
        frame.append(box(f"h{z}", (BW, 0.12, 0.15), center=(0, yb, z), mat="steel_galv"))
    for x in [-BW / 2 + 0.3 + k * (BW - 0.6) / 6 for k in range(7)]:
        frame.append(box(f"v{x}", (0.1, 0.1, BH - 0.2), center=(x, yb - 0.1, BOTTOM + BH / 2), mat="steel_galv"))
    p.solid(join(frame, "frame"), lod1=0.5)
    braces = []
    top = Vector((0, 0, POLE_H - 0.2))
    for x in (-4.0, 4.0):
        for z in (BOTTOM + 0.6, BOTTOM + BH - 0.6):
            braces.append(_bar(f"br{x}{z}", top + Vector((0, 0.3, 0)), (x, yb - 0.1, z), 0.06, 5))
    braces.append(box("cap", (1.2, 1.0, 0.25), center=(0, 0.25, POLE_H - 0.1), mat="steel_galv"))
    p.solid(join(braces, "braces"), lod1="decimate")

    # catwalk and railing at the foot of the board
    walk = []
    wy = FACE_Y + 0.45
    walk.append(box("deck", (BW + 0.4, 0.8, 0.05), center=(0, wy - 0.05, BOTTOM - 0.25), mat="steel_dark"))
    for x in [-BW / 2 + k * BW / 6 for k in range(7)]:
        walk.append(_bar(f"post{x}", (x, wy + 0.32, BOTTOM - 0.25), (x, wy + 0.32, BOTTOM + 0.75), 0.02, 4))
        walk.append(_bar(f"arm{x}", (x, wy - 0.4, BOTTOM - 0.27), (x, yb, BOTTOM - 0.9), 0.03, 4))
    for z in (BOTTOM + 0.25, BOTTOM + 0.75):
        walk.append(_bar(f"rail{z}", (-BW / 2 - 0.2, wy + 0.32, z), (BW / 2 + 0.2, wy + 0.32, z), 0.022, 4))
    p.solid(join(walk, "catwalk"), lod1="drop")

    # floodlights on arms above the board, aimed down at the face
    lights = []
    for x in (-4.5, -1.5, 1.5, 4.5):
        a = Vector((x, yb, BOTTOM + BH - 0.3))
        b = Vector((x, FACE_Y + 1.4, BOTTOM + BH + 0.6))
        lights.append(_bar(f"larm{x}", a, b, 0.025, 4))
        head = box(f"lamp{x}", (0.4, 0.2, 0.32), center=b + Vector((0, 0.05, -0.05)), bevel=0.02, segments=1,
                   mat="lamp_housing")
        lights.append(head)
    p.solid(join(lights, "floodlights"), lod1="drop")
    p.extras["sign"] = {"material": "slot_sign", "width": BW, "height": BH}
    p.lod1_ratio = 0.25
    p.ao_distance = 1.0
    p.preview_angles = ("front3q", "rear3q")
    p.preview_zoom = 0.9
