"""Gulmohar (Delonix regia) in bloom: short trunk, wide umbrella crown of feathery
bipinnate leaves covered in flame-red flowers (April to June along Indian roads).
About 8 m tall and 11 m across. slot_bloom can be tinted towards orange or hidden
(scale its tint to the leaf colour) outside the flowering season."""

from lib.prop_trees import Tree, TreeSpec

NAME = "gulmohar_tree"
BUDGET = 3000
MATERIALS = {"slot_foliage": dict(texture="leaf_gulmohar"), "slot_bloom": dict(texture="bloom_gulmohar")}


def build(p):
    t = Tree(TreeSpec(seed=33, trunk_h=2.3, trunk_r=0.28, lean=0.04, limbs=6, limb_len=(4.2, 5.4),
                      limb_el=(18, 38), limb_bend=0.0, limb_droop=0.07, twigs=(3, 4), twig_len=(1.6, 2.4),
                      twig_el=(-5, 25), twig_droop=0.1, card=1.7, cards_per_twig=15, cards_per_limb_tip=10,
                      flare=0.5, card_jitter=0.3)).grow()
    t.wood(p)
    t.leaves(p)
    t.blooms(p, 330, 1.15)
    p.lod1_ratio = 0.25
    p.ao_distance = 1.5
    p.preview_angles = ("front3q", "side")
    p.preview_zoom = 0.85
