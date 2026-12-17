"""Neem (Azadirachta indica), the commonest shade tree on Indian highways: short
fissured trunk that forks low into several limbs, dense rounded crown of pinnate leaves.
About 9 m tall and 8 m across."""

from lib.prop_trees import Tree, TreeSpec

NAME = "neem_tree"
BUDGET = 3000
MATERIALS = {"slot_foliage": dict(texture="leaf_neem")}


def build(p):
    t = Tree(TreeSpec(seed=7, trunk_h=2.6, trunk_r=0.26, limbs=6, limb_len=(3.0, 4.2), limb_el=(38, 62),
                      limb_bend=0.06, twigs=(4, 5), twig_len=(1.5, 2.3), twig_el=(5, 40), card=1.6,
                      cards_per_twig=22, cards_per_limb_tip=12)).grow()
    t.wood(p)
    t.leaves(p)
    p.lod1_ratio = 0.25
    p.ao_distance = 1.5
    p.preview_angles = ("front3q", "side")
    p.preview_zoom = 0.9
