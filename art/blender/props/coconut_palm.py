"""Coconut palm (Cocos nucifera), the coast road tree: a slender ringed trunk that leans
and curves, a crown of about 20 arching pinnate fronds with leaflets hanging in a V,
a bunch of green coconuts and a few dead fronds hanging under the crown.
About 10.5 m tall."""

import math

import numpy as np
from mathutils import Vector

from lib import join, cylinder
from lib.prop_shapes import tube, ribbon, canopy_normals, canopy_ao, set_ao, frames

NAME = "coconut_palm"
BUDGET = 3000
MATERIALS = {"slot_foliage": dict(texture="leaf_palm")}

HEIGHT = 9.8
LEAN = 1.1


def _trunk_path(n):
    pts = []
    for k in range(n + 1):
        t = k / n
        # leans out, then curves back up towards the crown
        x = LEAN * (1.6 * t * t - 0.7 * t ** 3)
        pts.append(Vector((x, 0.12 * math.sin(t * 2.6), t * HEIGHT)))
    return pts


def _frond(rng, c, az, el, length, segs, dry=False):
    """Spine points with gravity, plus the V-shaped planes for the two leaflet rows."""
    d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
    pts = [c + d * 0.25]
    step = length / segs
    sag = (0.32 if not dry else 0.9) * (1.0 + 0.3 * rng.random())
    for k in range(segs):
        d = (d + Vector((0, 0, -sag * step * (0.4 + k / segs)))).normalized()
        pts.append(pts[-1] + d * step)
    T, _, _ = frames(pts)
    widths, nl, nr = [], [], []
    for k, tg in enumerate(T):
        t = k / segs
        w = 0.95 * math.sin(math.pi * min(1.0, 0.1 + t * 0.95)) ** 0.7 + 0.05
        widths.append(w * (0.8 if dry else 1.0))
        side = tg.cross(Vector((0, 0, 1)))
        side = side.normalized() if side.length > 1e-6 else Vector((1, 0, 0))
        up = side.cross(tg).normalized()
        droop = math.radians(30 if not dry else 65)
        # plane normals for the left and right leaflet rows, tilted down into a V
        nl.append((up * math.cos(droop) - side * math.sin(droop)).normalized())
        nr.append((up * math.cos(droop) + side * math.sin(droop)).normalized())
    return pts, widths, nl, nr


def _frond_mesh(name, rng, c, az, el, length, segs, dry=False):
    pts, widths, nl, nr = _frond(rng, c, az, el, length, segs, dry)
    u = (0.5, 1.0) if dry else (0.0, 0.5)
    left = ribbon(name + "_l", pts, widths, nl, uv_u=u, side=1.0)
    right = ribbon(name + "_r", pts, widths, nr, uv_u=u, side=-1.0)
    return join([left, right], name)


def build(p):
    rng = np.random.default_rng(5)
    path = _trunk_path(14)
    radii = [0.17 + 0.11 * max(0.0, 1 - k / 2.5) ** 2 - 0.03 * (k / 14) for k in range(15)]
    trunk = tube("trunk", path, radii, sides=8, mat="bark_palm", uv_around=0.9, uv_up=0.6, cap_end=False)
    p.solid(trunk, lod1=0.25)
    c = path[-1]
    boot = cylinder("boot", 0.2, 0.9, center=(c.x, c.y, c.z + 0.2), segments=8, mat="frond_base",
                    radius2=0.12)
    p.solid(boot, lod1="keep")

    centre = c + Vector((0, 0, 0.2))
    radii_c = Vector((4.3, 4.3, 2.6))
    fronds, fronds1 = [], []
    n = 20
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        az = i * golden + rng.normal(0, 0.1)
        age = i / (n - 1)                      # 0 = young (upright), 1 = old (drooping)
        el = math.radians(68 - 95 * age + rng.normal(0, 6))
        L = rng.uniform(4.0, 4.8) * (0.75 + 0.35 * min(1.0, age * 2))
        fronds.append(_frond_mesh(f"frond{i}", rng, centre, az, el, L, 6))
        if i % 2 == 0:
            fronds1.append(_frond_mesh(f"frond1_{i}", rng, centre, az, el, L * 1.02, 3))
    for i in range(3):
        az = rng.uniform(0, 2 * math.pi)
        fronds.append(_frond_mesh(f"dead{i}", rng, centre - Vector((0, 0, 0.35)), az, math.radians(-70),
                                  rng.uniform(3.0, 3.6), 4, dry=True))
    crown = join(fronds, "fronds")
    canopy_normals(crown, centre, radii_c, blend=0.5)
    canopy_ao(crown, centre, radii_c, floor=0.5, inner=0.05, bottom=0.75)
    p.cards(crown, lod1="drop")
    crown1 = join(fronds1, "fronds_lod1")
    canopy_normals(crown1, centre, radii_c, blend=0.5)
    canopy_ao(crown1, centre, radii_c, floor=0.5, inner=0.05, bottom=0.75)
    p.lod1_cards(crown1)

    nuts = []
    for k in range(9):
        a = k * 2.4 + rng.normal(0, 0.2)
        r = 0.22 + 0.06 * rng.random()
        z = c.z - 0.05 - 0.25 * rng.random()
        nut = cylinder(f"nut{k}", 0.13, 0.24, center=(c.x + math.cos(a) * r, c.y + math.sin(a) * r, z),
                       segments=7, mat="coconut", radius2=0.09)
        nuts.append(nut)
    p.solid(join(nuts, "coconuts"), lod1="drop")
    p.lod1_ratio = 0.25
    p.ao_distance = 1.0
    p.preview_angles = ("front3q", "side")
    p.preview_zoom = 1.0
