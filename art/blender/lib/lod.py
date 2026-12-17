"""LOD1 is built part by part, before the parts are joined into LOD0.

Per part, the lod1 flag given to Vehicle.body() decides:
  'keep'      copied as is
  'drop'      left out
  'decimate'  collapsed with a ratio shared by all 'decimate' parts, chosen to hit the target
  a float     collapsed with that fixed ratio (for example 0.15 for an interior tub)

Collapsing one joined mesh of many small boxes shreds it, so every part is decimated on
its own, parts under MIN_TRIS are copied, and the shared ratio never drops below
MIN_RATIO (LOD1 overshoots the target instead; flag more parts 'drop' to get it back)."""

import math

import bpy

from .core import duplicate, join, tri_count

MIN_TRIS = 64
MIN_RATIO = 0.15
PLANAR_DEG = 4.0


def _straddles_x(obj):
    xs = [v.co.x for v in obj.data.vertices]
    return bool(xs) and min(xs) < -0.05 and max(xs) > 0.05 and abs(min(xs) + max(xs)) < 0.02


def _apply(obj, mod):
    with bpy.context.temp_override(object=obj, active_object=obj):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def _collapse(obj, ratio):
    """Planar dissolve first (keeps material borders such as window outlines on flat
    panels), then edge collapse for whatever is still over the ratio."""
    if ratio >= 0.999:
        return
    goal = tri_count(obj) * ratio
    mod = obj.modifiers.new("planar", "DECIMATE")
    mod.decimate_type = "DISSOLVE"
    mod.angle_limit = math.radians(PLANAR_DEG)
    mod.delimit = {"MATERIAL"}
    _apply(obj, mod)
    mod = obj.modifiers.new("tri", "TRIANGULATE")
    _apply(obj, mod)
    now = tri_count(obj)
    if now <= goal:
        return
    mod = obj.modifiers.new("collapse", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = goal / now
    mod.use_collapse_triangulate = True
    if _straddles_x(obj):
        mod.use_symmetry = True
        mod.symmetry_axis = "X"
    _apply(obj, mod)


def make_lod1(parts, target, name="LOD1"):
    fixed, shared, copies = [], [], []
    for o, mode in parts:
        if mode == "drop":
            continue
        d = duplicate(o, o.name + "_lod1")
        tris = tri_count(d)
        if mode == "keep" or tris < MIN_TRIS:
            copies.append(d)
        elif mode == "decimate":
            shared.append(d)
        else:
            fixed.append((d, float(mode)))
    for d, r in fixed:
        _collapse(d, r)
    if shared:
        rest = sum(tri_count(o) for o in copies) + sum(tri_count(d) for d, _ in fixed)
        pool = sum(tri_count(o) for o in shared)
        ratio = max(MIN_RATIO, min(1.0, (target - rest) / max(pool, 1)))
        for d in shared:
            _collapse(d, ratio)
    lod1 = join(copies + [d for d, _ in fixed] + shared, name)
    lod1.data.name = name
    return lod1
