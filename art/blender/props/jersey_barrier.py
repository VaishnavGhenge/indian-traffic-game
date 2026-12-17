"""Precast concrete New Jersey median barrier segment (810 mm high, 610 mm base) with a
reflector on each face. Tiles every 3 m along X; the 2 cm shortfall at each end reads
as the joint between segments. The +Y face is the traffic face."""

from lib import box, extrude_profile, box_uv, join

NAME = "jersey_barrier"
BUDGET = 400
TILE = 3.0
LENGTH = TILE - 0.02

# half section (y, z) from the base outwards, per IRC/AASHTO New Jersey shape
HALF = [(0.305, 0.0), (0.305, 0.075), (0.127, 0.33), (0.085, 0.79), (0.07, 0.81)]


def build(p):
    prof = HALF + [(-y, z) for y, z in reversed(HALF)]
    body = extrude_profile("barrier", prof, LENGTH, plane="YZ", bevel=0.012, segments=1, mat="concrete",
                           smooth_angle=30)
    box_uv(body, 1.0)
    p.solid(body, lod1="decimate")
    # lifting slots at the base
    slots = [box(f"slot{k}", (0.22, 0.62, 0.07), center=(x, 0, 0.035), mat="concrete_dark")
             for k, x in enumerate((-0.9, 0.9))]
    p.solid(join(slots, "slots"), lod1="drop")
    refl = [box(f"refl{s}", (0.1, 0.02, 0.07), center=(0, s * 0.112, 0.5), mat="reflector_amber")
            for s in (1, -1)]
    p.solid(join(refl, "reflectors"), lod1="drop")
    p.tile = TILE
    p.lod1_ratio = 0.5
    p.ao_distance = 0.4
    p.preview_angles = ("front3q", "side")
    p.preview_zoom = 0.9
