"""Helpers shared by the bus and heavy truck scripts (pmpml_bus, shivneri_bus,
cement_mixer). Opt-in: importing this module changes nothing in the shared pipeline.

spin_node() is the one piece that reaches into Vehicle: it registers an extra mesh
node (the mixer drum) on Vehicle.wheels without a wheel_ name, so run.py bakes it
like a wheel (self-occlusion only, which stays correct while it spins), parents it
to the root and exports it, while the runtime and tests/art-models.mjs, which look
for the wheel_ prefix, do not treat it as a wheel."""

import math

import bmesh
from mathutils import Matrix, Vector

from .core import mesh_object, smooth
from .materials import get_material
from .shapes import box, patch, rounded_poly
from .wheels import make_wheel

__all__ = ["spin_node", "tube", "rect", "lamp", "box_lamp", "seat", "axle_wheels", "outward", "spans", "in_spans", "subtract_spans",
           "set_emissive", "body_levels", "mirror_ear", "plate"]


def spin_node(v, obj, name, axis_gltf, local_axis_gltf, rotation_x_deg=0.0):
    """Attach obj as its own node under the vehicle root. Build the mesh around the
    spin axis through the origin, set obj.location to a point on the axis and tilt
    it with rotation_x_deg (Blender X), so quantisation can only move the node
    origin along the axis. Extras: spin, axis (glTF model space), localAxis."""
    obj.name = name
    obj.data.name = name
    obj.rotation_euler = (math.radians(rotation_x_deg), 0.0, 0.0)
    obj["spin"] = True
    obj["axis"] = [round(c, 5) for c in axis_gltf]
    obj["localAxis"] = [round(c, 5) for c in local_axis_gltf]
    v.wheels.append((name, obj))
    return obj


def tube(name, pts, radius, mat="steel_bare", segs=8, caps=True, smooth_angle=60.0):
    """Swept round tube through 3D points (parallel-transported frame)."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    tangents = []
    for i in range(n):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, n - 1)]
        tangents.append((b - a).normalized())
    ref = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0))
    u = tangents[0].cross(ref).normalized()
    verts, faces = [], []
    for i, (p, t) in enumerate(zip(pts, tangents)):
        u = (u - t * u.dot(t)).normalized()
        w = t.cross(u).normalized()
        scale = 1.0
        if 0 < i < n - 1:
            d0 = (pts[i] - pts[i - 1]).normalized()
            cosh = max(0.5, d0.dot(t))
            scale = 1.0 / cosh
        for k in range(segs):
            a = 2 * math.pi * k / segs
            verts.append(p + (u * math.cos(a) * scale + w * math.sin(a)) * radius)
    for i in range(n - 1):
        for k in range(segs):
            k2 = (k + 1) % segs
            faces.append((i * segs + k, i * segs + k2, (i + 1) * segs + k2, (i + 1) * segs + k))
    if caps:
        faces.append(tuple(range(segs))[::-1])
        faces.append(tuple((n - 1) * segs + k for k in range(segs)))
    obj = mesh_object(name, verts, faces, mat, smooth_angle=None)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    smooth(obj, smooth_angle)
    return obj


def rect(u0, v0, u1, v1, r=0.0, n=2):
    pts = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    return rounded_poly(pts, r, n) if r > 0 else pts


def lamp(surf, frame, outer, inner, lens_mat, bezel_mat="trim_black", density=0.05, bulge=0.004):
    """Raised bezel with a lens standing proud of it, both conformed to surf."""
    bezel = patch("lamp_bezel", surf, frame, outer, bezel_mat, offset=0.003, raise_=0.014,
                  density=density)
    lens = patch("lamp_lens", surf, frame, inner, lens_mat, offset=0.018, raise_=0.004,
                 density=density, bulge=bulge)
    return [bezel, lens]


def box_lamp(name, center, size, lens_mat, facing=-1, housing="trim_black", lens_inset=0.012):
    """Boxed lamp on a flat member: housing plus a lens on the face pointing to
    facing*Y (-1 rear, +1 front)."""
    cx, cy, cz = center
    sx, sy, sz = size
    house = box(name + "_house", (sx, sy, sz), center, bevel=0.008, segments=1, mat=housing)
    lens = box(name + "_lens", (sx - 2 * lens_inset, 0.012, sz - 2 * lens_inset),
               (cx, cy + facing * (sy / 2 + 0.004), cz), bevel=0.003, segments=1, mat=lens_mat)
    return [house, lens]


def seat(name, x, y, z_floor, width=0.88, facing=1, high=False, cushion="interior",
         back="plastic_grey", frame=None):
    """Bench-style seat for one row side: cushion, back and (optional) a frame bar.
    facing=+1 faces the front (+Y)."""
    ch = 0.45
    parts = [box(name + "_cushion", (width, 0.44, 0.10), (x, y, z_floor + ch), bevel=0.025,
                 segments=1, mat=cushion)]
    bh = 0.78 if high else 0.52
    bk = box(name + "_back", (width, 0.08, bh), (x, y - facing * 0.22, z_floor + ch + 0.05 + bh / 2),
             bevel=0.025, segments=1, mat=back)
    m = Matrix.Translation((x, y - facing * 0.22, z_floor + ch + 0.05)) @ \
        Matrix.Rotation(math.radians(-10 * facing), 4, "X") @ \
        Matrix.Translation((-x, -(y - facing * 0.22), -(z_floor + ch + 0.05)))
    bk.data.transform(m)
    parts.append(bk)
    if frame:
        parts.append(box(name + "_leg", (width * 0.7, 0.05, ch - 0.05), (x, y, z_floor + (ch - 0.05) / 2),
                         mat=frame, smooth_angle=None))
    return parts


def axle_wheels(v, axles, radius, width, rim_in=20, segs=30):
    """axles: list of (prefix, y, track, steer, style). prefix '' gives FL/FR or RL/RR
    by steer; otherwise <prefix>L/<prefix>R (e.g. 'R2')."""
    for prefix, y, track, steer, style in axles:
        for side in ("L", "R"):
            pos = (prefix or ("F" if steer else "R")) + side
            x = (-1 if side == "L" else 1) * track / 2
            w = make_wheel(pos, style, radius, width, rim_in=rim_in, side=side,
                           location=(x, y, radius - 0.01), segs=segs)
            v.wheel(pos, w, steer=steer)


def set_emissive(name, strength=1.0):
    """Give a fixed material an emissive colour equal to its base colour (exported
    as glTF emissiveFactor). Used for the destination board LEDs."""
    mat = get_material(name)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    c = bsdf.inputs["Base Color"].default_value
    bsdf.inputs["Emission Color"].default_value = (c[0], c[1], c[2], 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def spans(pillars, w=0.10):
    """Glass spans (y0, y1) between pillar centres listed front to rear."""
    return [(a + w / 2, b - w / 2) for a, b in zip(pillars[1:], pillars[:-1])]


def in_spans(y, sp):
    return any(a < y < b for a, b in sp)


def subtract_spans(span, cuts, pad=0.0):
    """(a, b) minus the (c0, c1) cuts, padded; returns the remaining pieces."""
    out = [span]
    for c0, c1 in cuts:
        c0, c1 = c0 - pad, c1 + pad
        nxt = []
        for a, b in out:
            if c1 <= a or c0 >= b:
                nxt.append((a, b))
                continue
            if c0 > a:
                nxt.append((a, c0))
            if c1 < b:
                nxt.append((c1, b))
        out = nxt
    return [(a, b) for a, b in out if b - a > 0.05]


def outward(mat_fn):
    """lib.loft passes mat_fn the normal of each face as wound, before it recalculates
    normals. Rings from rounded_rect run clockwise seen from above, so for rings
    stacked bottom to top that normal points into the body. This wrapper hands mat_fn
    the outward normal instead."""
    def fn(i, j, c, n):
        return mat_fn(i, j, c, -n)
    return fn


def body_levels(levels, xbreaks, ybreaks, n=4):
    """Plan-view rings for a box body. levels: (z, front_y, rear_y, half_width,
    front_radius, rear_radius)."""
    from .shapes import rounded_rect
    return [rounded_rect(hw, f, r, max(0.02, rf), z, n=n, xbreaks=xbreaks, ybreaks=ybreaks,
                         r_rear=max(0.02, rr))
            for z, f, r, hw, rf, rr in levels]


def mirror_ear(name, pts, head, head_size=(0.20, 0.05, 0.36), mat="trim_black",
               glass="chrome", stalk_r=0.016):
    """Bus 'rabbit ear' mirror on the right (+X): a stalk through pts ending on top
    of the head, the glass on the head's rear (-Y) face. Pair it for the left."""
    hx, hy, hz = head
    stalk = tube(name + "_stalk", list(pts) + [(hx, hy, hz + head_size[2] / 2 + 0.01)], stalk_r, mat, segs=8)
    head_o = box(name + "_head", head_size, head, bevel=0.015, segments=1, mat=mat)
    glass_o = box(name + "_glass", (head_size[0] - 0.03, 0.006, head_size[2] - 0.04),
                  (hx, hy - head_size[1] / 2 - 0.002, hz), mat=glass, smooth_angle=None)
    return [stalk, head_o, glass_o]


def plate(name, center, facing=1, mat="plate_yellow", size=(0.52, 0.12)):
    """Indian two-line commercial plate on a black backing, facing +Y (front) or -Y."""
    cx, cy, cz = center
    back = box(name + "_back", (size[0] + 0.03, 0.012, size[1] + 0.03), center, mat="trim_black",
               smooth_angle=None)
    face = box(name, (size[0], 0.008, size[1]), (cx, cy + facing * 0.009, cz), mat=mat, smooth_angle=None)
    return [back, face]
