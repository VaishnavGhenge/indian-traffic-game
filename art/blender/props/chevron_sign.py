"""Chevron direction marker for curves (IRC 67): a yellow plate with a black chevron
pointing along the curve (to the driver's right, which is -X seen from the +Y front;
mirror X for left-hand curves),
on a black and white striped GI post."""

from lib import box, join
from lib.prop_signs import striped_post, plate, flat_poly

NAME = "chevron_sign"
BUDGET = 1000
W, H = 0.6, 0.75
BOTTOM = 1.2
POST_H = BOTTOM + H + 0.05


def build(p):
    post = striped_post("post", POST_H, radius=0.033, band=0.25)
    p.solid(post, lod1=0.35)
    y = 0.045
    board = plate("board", [(-W / 2, BOTTOM), (W / 2, BOTTOM), (W / 2, BOTTOM + H), (-W / 2, BOTTOM + H)],
                  y, 0.004, "sign_yellow")
    p.solid(board, lod1="keep")
    # chevron: a thick ">" pointing to +X
    cx, cz, a, t = 0.04, BOTTOM + H / 2, 0.2, 0.13
    chev = [(cx - a, cz + 0.3), (cx - a + t, cz + 0.3), (cx + a, cz), (cx - a + t, cz - 0.3), (cx - a, cz - 0.3),
            (cx + a - t, cz)]
    # seen from the front (+Y) the driver's right is -X
    chev = [(-x, z) for x, z in chev]
    p.solid(flat_poly("chevron", chev, y + 0.0015, "sign_black"), lod1="keep")
    clamps = [box(f"clamp{k}", (0.09, 0.03, 0.05), center=(0, 0.025, z), mat="steel_galv")
              for k, z in enumerate((BOTTOM + 0.12, BOTTOM + H - 0.12))]
    p.solid(join(clamps, "clamps"), lod1="drop")
    p.lod1_ratio = 0.4
    p.ao_distance = 0.3
    p.preview_angles = ("front3q", "rear3q")
    p.preview_zoom = 1.6
