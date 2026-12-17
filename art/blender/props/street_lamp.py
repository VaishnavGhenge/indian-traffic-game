"""Twin-arm median street lamp of an Indian national highway: octagonal tapered
galvanised pole on a concrete pedestal, two curved outreach arms over both carriageways,
flat LED luminaires whose undersides are slot_head (they glow at night).
The road runs along X, the arms reach along +Y (front) and -Y. extras.lights holds the
emitter centres in glTF coordinates."""

import math

from mathutils import Vector

from lib import box, cylinder, join, box_uv
from lib.prop_shapes import tube, bezier
from lib.props import to_gltf

NAME = "street_lamp"
BUDGET = 1000
POLE_H = 9.0
OUTREACH = 1.9
RISE = 0.55


def _arm(sign):
    top = Vector((0, 0, POLE_H - 0.35))
    pts = bezier(top, top + Vector((0, 0, 0.55)), top + Vector((0, sign * OUTREACH * 0.45, RISE + 0.35)),
                 top + Vector((0, sign * OUTREACH, RISE + 0.18)), 7)
    return tube(f"arm{sign}", pts, [0.042 - 0.012 * k / 7 for k in range(8)], sides=6, mat="steel_galv",
                uv_around=0.3, uv_up=1.0)


def _head(sign):
    # The arm tip enters the rear of the luminaire: arm ends at y = OUTREACH, z = POLE_H + RISE - 0.17.
    tip = Vector((0, sign * (OUTREACH + 0.34), POLE_H + RISE - 0.17))
    body = box(f"head{sign}", (0.34, 0.78, 0.1), center=tip, bevel=0.03, segments=2, mat="lamp_housing", taper=(0.86, 0.9))
    lens = box(f"lens{sign}", (0.26, 0.6, 0.02), center=tip - Vector((0, 0, 0.055)), bevel=0.006, segments=1,
               mat="slot_head")
    # 5 degree uptilt away from the pole, as installed
    for o in (body, lens):
        o.data.transform(_tilt(sign, tip))
    return body, lens, tip - Vector((0, 0, 0.065))


def _tilt(sign, pivot):
    from mathutils import Matrix
    return Matrix.Translation(pivot) @ Matrix.Rotation(math.radians(5) * -sign, 4, "X") @ Matrix.Translation(-pivot)


def build(p):
    pedestal = box("pedestal", (0.5, 0.5, 0.45), center=(0, 0, 0.225), bevel=0.02, segments=1, mat="concrete")
    box_uv(pedestal, 1.0)
    p.solid(pedestal, lod1="decimate")
    plate = box("plate", (0.32, 0.32, 0.025), center=(0, 0, 0.4625), mat="steel_galv")
    p.solid(plate, lod1="drop")
    pole = cylinder("pole", 0.105, POLE_H - 0.47, center=(0, 0, 0.475 + (POLE_H - 0.47) / 2), segments=8,
                    mat="steel_galv", radius2=0.045, smooth_angle=50)
    p.solid(pole, lod1="keep")
    door = box("door", (0.012, 0.09, 0.32), center=(0.1, 0, 1.0), mat="steel_galv")
    p.solid(door, lod1="drop")
    lights = []
    for sign in (1, -1):
        p.solid(_arm(sign), lod1=0.3)
        body, lens, emit = _head(sign)
        p.solid(body, lod1=0.3)
        p.solid(lens, lod1="keep")
        lights.append(to_gltf(emit))
    p.extras["lights"] = lights
    p.lod1_ratio = 0.4
    p.ao_distance = 0.6
    p.preview_angles = ("front3q", "side")
    p.preview_zoom = 1.15
