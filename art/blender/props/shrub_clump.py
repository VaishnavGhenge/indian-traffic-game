"""Oleander (kaner) clump, the standard median and verge shrub on Indian highways:
upright stems of narrow dark leaves with pink flowers. About 1.5 m tall, 1.8 m across."""

import math

import numpy as np
from mathutils import Vector

from lib.prop_shapes import card_quads, canopy_normals, canopy_ao, fit_inside

NAME = "shrub_clump"
BUDGET = 1000
MATERIALS = {"slot_foliage": dict(texture="leaf_shrub")}

CENTRE = Vector((0, 0, 0.5))
RADII = Vector((0.85, 0.85, 0.75))


def _cards(rng, n, size, scale=1.0):
    cards = []
    for k in range(n):
        a = rng.uniform(0, 2 * math.pi)
        r = math.sqrt(rng.random()) * 0.45
        h = rng.uniform(0.0, 0.35)
        pos = Vector((math.cos(a) * r, math.sin(a) * r, h))
        out = Vector((math.cos(a), math.sin(a), 0))
        up = (Vector((0, 0, 1)) + out * (0.15 + r * 0.8) + Vector(rng.normal(0, 0.12, 3))).normalized()
        nrm = (out + Vector(rng.normal(0, 0.5, 3))).normalized()
        cell = (1, 0) if rng.random() < 0.45 else (0, 0)
        s = size * rng.uniform(0.75, 1.15) * scale
        cards.append(dict(pos=pos, up=up, normal=nrm, h=s, w=s, cell=cell, flip=bool(rng.integers(2)), pivot=0.0))
    return cards


def build(p):
    rng = np.random.default_rng(3)
    obj = card_quads("shrub", _cards(rng, 150, 0.8), grid=(2, 1), floor=0.0)
    canopy_normals(obj, CENTRE, RADII, blend=0.7)
    canopy_ao(obj, CENTRE, RADII, floor=0.45, inner=0.1, bottom=0.6)
    p.cards(obj, lod1="drop")
    obj1 = card_quads("shrub_lod1", _cards(rng, 28, 0.8, 1.4), grid=(2, 1), floor=0.0)
    fit_inside(obj1, [obj], CENTRE)
    canopy_normals(obj1, CENTRE, RADII, blend=0.7)
    canopy_ao(obj1, CENTRE, RADII, floor=0.45, inner=0.1, bottom=0.6)
    p.lod1_cards(obj1)
    p.preview_angles = ("front3q", "side")
    p.preview_zoom = 0.9
