"""Overhead sign gantry over one carriageway (three lanes plus shoulder): two tubular
galvanised columns on concrete plinths, a Warren box truss, and a blank green direction
board on the traffic side. The board face is slot_sign with UV 0..1 over the whole face
(u left to right as the driver sees it), so the runtime can map destination text.
Columns are 15.2 m apart, the board clears the road by 5.6 m."""

import math

from mathutils import Vector

from lib import box, cylinder, join, box_uv
from lib.prop_shapes import tube, planar_uv

NAME = "gantry_sign"
BUDGET = 3500
MATERIALS = {"slot_sign": dict(color=(0.004, 0.13, 0.04))}

SPAN = 15.2
COL_H = 7.9
CHORD_LO, CHORD_HI = 6.75, 7.75
DEPTH = 0.9                 # front to back chords
BOARD_W, BOARD_H = 12.0, 2.4
BOARD_Z = 5.6               # bottom of the board
PANELS = 15


def _bar(name, a, b, r, sides=4):
    return tube(name, [a, b], [r, r], sides=sides, mat="steel_galv", cap_end=False, uv_around=0.3, uv_up=1.0)


def build(p):
    half = SPAN / 2
    cols, plinths = [], []
    for s in (-1, 1):
        x = s * half
        cols.append(cylinder(f"col{s}", 0.2, COL_H - 0.3, center=(x, 0, 0.3 + (COL_H - 0.3) / 2), segments=12,
                             mat="steel_galv", smooth_angle=50))
        cols.append(box(f"base{s}", (0.6, 0.6, 0.04), center=(x, 0, 0.32), mat="steel_galv"))
        plinths.append(box(f"plinth{s}", (1.0, 1.0, 0.3), center=(x, 0, 0.15), bevel=0.02, segments=1, mat="concrete"))
    p.solid(join(cols, "columns"), lod1="decimate")
    plinth = join(plinths, "plinths")
    box_uv(plinth, 1.0)
    p.solid(plinth, lod1="keep")

    chords = []
    yf, yb = DEPTH / 2, -DEPTH / 2
    for y in (yf, yb):
        for z in (CHORD_LO, CHORD_HI):
            chords.append(_bar(f"chord{y}{z}", (-half - 0.25, y, z), (half + 0.25, y, z), 0.07, 6))
    p.solid(join(chords, "chords"), lod1="decimate")

    web = []
    step = SPAN / PANELS
    for i in range(PANELS):
        x0, x1 = -half + i * step, -half + (i + 1) * step
        lo, hi = (x0, x1) if i % 2 == 0 else (x1, x0)
        for y in (yf, yb):
            web.append(_bar(f"diag{i}{y}", (lo, y, CHORD_LO), (hi, y, CHORD_HI), 0.035))
        web.append(_bar(f"top{i}", (x0, yf, CHORD_HI), (x0, yb, CHORD_HI), 0.03))
        web.append(_bar(f"bot{i}", (x0, yf, CHORD_LO), (x0, yb, CHORD_LO), 0.03))
        web.append(_bar(f"plan{i}", (x0, yf, CHORD_HI), (x1, yb, CHORD_HI), 0.025))
    p.solid(join(web, "web"), lod1="drop")

    # column heads: brackets that carry the truss
    heads = [box(f"head{s}", (0.5, DEPTH + 0.3, CHORD_HI - CHORD_LO + 0.3), center=(s * half, 0, (CHORD_LO + CHORD_HI) / 2),
                 mat="steel_galv") for s in (-1, 1)]
    p.solid(join(heads, "heads"), lod1="keep")

    yb_face = yf + 0.28
    board = box("board", (BOARD_W, 0.06, BOARD_H), center=(0, yb_face - 0.03, BOARD_Z + BOARD_H / 2), mat="sign_back")
    from lib import set_materials
    set_materials(board, ["slot_sign" if poly.normal.y > 0.9 else "sign_back" for poly in board.data.polygons])
    # u runs left to right as the driver sees it: the driver faces -Y, so left is +X
    planar_uv(board, "slot_sign", (BOARD_W / 2, 0, BOARD_Z), (-1, 0, 0), (0, 0, 1), BOARD_W, BOARD_H)
    p.solid(board, lod1="keep")
    border = []
    bw = 0.07
    for z in (BOARD_Z + 0.12, BOARD_Z + BOARD_H - 0.12):
        border.append(box(f"bh{z}", (BOARD_W - 0.24 + bw, 0.004, bw), center=(0, yb_face + 0.002, z), mat="sign_white"))
    for x in (-BOARD_W / 2 + 0.12, BOARD_W / 2 - 0.12):
        border.append(box(f"bv{x}", (bw, 0.004, BOARD_H - 0.24 + bw), center=(x, yb_face + 0.002, BOARD_Z + BOARD_H / 2),
                          mat="sign_white"))
    p.solid(join(border, "border"), lod1="keep")
    hangers = []
    for x in (-4.5, -1.5, 1.5, 4.5):
        hangers.append(box(f"hang{x}", (0.1, 0.25, BOARD_H), center=(x, yf + 0.13, BOARD_Z + BOARD_H / 2), mat="steel_galv"))
    p.solid(join(hangers, "hangers"), lod1="drop")
    p.extras["sign"] = {"material": "slot_sign", "width": BOARD_W, "height": BOARD_H}
    p.lod1_ratio = 0.25
    p.ao_distance = 0.8
    p.preview_angles = ("front3q", "rear3q", "front")
    p.preview_zoom = 0.85
