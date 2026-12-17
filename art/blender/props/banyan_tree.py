"""Banyan (Ficus benghalensis): a massive buttressed trunk, long near-horizontal limbs
and aerial roots hanging from them; some have reached the ground and thickened into
pillars. Leathery dark leaves. About 11 m tall and 17 m across (a mature roadside tree,
smaller than the giants)."""

import math

from mathutils import Vector

from lib.prop_trees import Branch, Tree, TreeSpec

NAME = "banyan_tree"
BUDGET = 3000
MATERIALS = {"slot_foliage": dict(texture="leaf_banyan")}


def _root(rng, top, bottom_z, r_top, r_bot, segs=3):
    pts = [Vector(top)]
    for k in range(1, segs + 1):
        t = k / segs
        z = top[2] + (bottom_z - top[2]) * t
        pts.append(Vector((top[0] + rng.normal(0, 0.06), top[1] + rng.normal(0, 0.06), z)))
    radii = [r_top + (r_bot - r_top) * (k / segs) for k in range(segs + 1)]
    return Branch(pts, radii, 3)


def build(p):
    t = Tree(TreeSpec(seed=21, trunk_h=3.0, trunk_r=0.75, lean=0.02, limbs=8, limb_len=(5.5, 7.5),
                      limb_el=(12, 32), limb_bend=0.05, limb_droop=0.0, twigs=(3, 4), twig_len=(1.8, 2.8),
                      twig_el=(25, 65), card=2.3, cards_per_twig=18, cards_per_limb_tip=16, flare=0.7,
                      sides=(10, 5, 3), limb_segs=5, card_jitter=0.5, lod1_cards=0.2, leader=False)).grow()
    rng = t.rng
    # aerial roots: thin ones hang part way, a few pillar roots reach the ground
    for i, br in enumerate(t.limbs):
        for k in range(3):
            q, d, r = br.at(rng.uniform(0.3, 0.9))
            top = (q.x, q.y, q.z - r * 0.5)
            if k == 0 and i % 2 == 0:
                t.extra.append((_root(rng, top, 0.0, 0.07, 0.11, 3), 5, "decimate"))
            else:
                t.extra.append((_root(rng, top, rng.uniform(0.8, 2.6), 0.025, 0.012, 2), 3, "drop"))
    # a second, fused trunk beside the main one
    a = rng.uniform(0, 2 * math.pi)
    side = Vector((math.cos(a) * 0.65, math.sin(a) * 0.65, 0))
    t.extra.append((Branch([side + Vector((0, 0, -0.05)), side + Vector((0.05, 0.05, 1.5)),
                            side * 0.5 + Vector((0, 0, 3.0))], [0.42, 0.36, 0.3], 1), 7, "decimate"))
    t.wood(p)
    t.leaves(p)
    p.lod1_ratio = 0.25
    p.ao_distance = 2.0
    p.preview_angles = ("front3q", "side")
    p.preview_zoom = 0.85
