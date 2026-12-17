"""Right-hand curve warning sign (IRC 67): 900 mm equilateral triangle with a red
border, white face and a black curved-arrow symbol, on a black and white striped post.
Mirror X for a left-hand curve."""

import math

from lib import box, join
from lib.prop_signs import striped_post, plate, flat_poly, rounded_triangle, stroke

NAME = "curve_sign"
BUDGET = 1000
SIDE = 0.9
BOTTOM = 1.5


def build(p):
    h = SIDE * math.sqrt(3) / 2
    cz = BOTTOM + h / 3            # centroid height
    post = striped_post("post", BOTTOM + h * 0.8, radius=0.033, band=0.25)
    p.solid(post, lod1=0.35)
    y = 0.045
    outer = rounded_triangle(SIDE, 0.04, 4, cz)
    inner = rounded_triangle(SIDE * 0.76, 0.025, 4, cz)
    p.solid(plate("board", outer, y, 0.004, "sign_red"), lod1="keep")
    p.solid(flat_poly("white", inner, y + 0.0008, "sign_white"), lod1="keep")
    # symbol: a vertical stem that curves right by 55 degrees, with an arrowhead on its tangent
    pts = [(-0.06, cz - 0.17), (-0.06, cz - 0.06)]
    r, sweep = 0.17, math.radians(55)
    for k in range(1, 9):
        a = math.pi - sweep * k / 8
        pts.append((-0.06 + r + r * math.cos(a), cz - 0.06 + r * math.sin(a)))
    tx, tz = math.sin(sweep), math.cos(sweep)          # end tangent
    nx, nz = tz, -tx
    ex, ez = pts[-1]
    arrow = [(ex + nx * 0.065, ez + nz * 0.065), (ex + tx * 0.09, ez + tz * 0.09), (ex - nx * 0.065, ez - nz * 0.065)]
    # drawn bending to +X; seen from the front (+Y) the driver's right is -X, so mirror
    pts = [(-x, z) for x, z in pts]
    arrow = [(-x, z) for x, z in arrow]
    sym = flat_poly("stem", stroke(pts, 0.042), y + 0.0016, "sign_black")
    head = flat_poly("arrow", arrow, y + 0.0016, "sign_black")
    p.solid(join([sym, head], "symbol"), lod1="keep")
    clamps = [box(f"clamp{k}", (0.09, 0.03, 0.05), center=(0, 0.025, z), mat="steel_galv")
              for k, z in enumerate((BOTTOM + 0.12, BOTTOM + h * 0.55))]
    p.solid(join(clamps, "clamps"), lod1="drop")
    p.lod1_ratio = 0.4
    p.ao_distance = 0.3
    p.preview_angles = ("front3q", "rear3q")
    p.preview_zoom = 1.6
