"""National highway kilometre stone: white body with a yellow semicircular cap (NH colour;
slot_paint lets the runtime make it green for state highways), on a small concrete footing.
The white front face is slot_sign with UV 0..1 for the place name and distance."""

import math

from lib import box, extrude_profile, set_materials, box_uv
from lib.prop_shapes import planar_uv

NAME = "km_stone"
BUDGET = 400
W, T = 0.46, 0.18      # width and thickness
BODY = 0.52            # white body height above ground; the yellow cap sits on it
SPRING = 0.60          # where the semicircular top starts


def build(p):
    r = W / 2
    body = extrude_profile("body", [(-r, 0.0), (r, 0.0), (r, BODY), (-r, BODY)], T, plane="XZ",
                           bevel=0.01, segments=1, mat="sign_white", smooth_angle=40)
    set_materials(body, ["slot_sign" if poly.normal.y > 0.7 else "sign_white" for poly in body.data.polygons])
    box_uv(body, 1.0)
    planar_uv(body, "slot_sign", (-r, 0, 0.0), (1, 0, 0), (0, 0, 1), W, BODY)
    p.solid(body, lod1="keep")

    prof = [(-r, BODY), (r, BODY), (r, SPRING)]
    for k in range(1, 12):
        a = math.pi * k / 12
        prof.append((r * math.cos(a), SPRING + r * math.sin(a)))
    prof.append((-r, SPRING))
    cap = extrude_profile("cap", prof, T, plane="XZ", bevel=0.01, segments=1, mat="slot_paint",
                          smooth_angle=40)
    box_uv(cap, 1.0)
    p.solid(cap, lod1="decimate")

    footing = box("footing", (W + 0.14, T + 0.14, 0.06), center=(0, 0, 0.03), bevel=0.01, segments=1,
                  mat="concrete")
    box_uv(footing, 1.0)
    p.solid(footing, lod1="keep")
    p.lod1_ratio = 0.45
    p.preview_paint = "#f2b705"
    p.ao_distance = 0.3
