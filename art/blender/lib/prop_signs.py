"""Shared parts for road signs: striped posts, flat sign plates, outline strokes."""

import math

from mathutils import Vector

from .core import join, mesh_object
from .shapes import box, cylinder, extrude_profile


def striped_post(name, height, radius=0.035, band=0.3, mats=("sign_black", "sign_white"), sides=8):
    """GI pipe post painted in black and white bands, as on Indian highways."""
    parts = []
    n = max(1, round(height / band))
    h = height / n
    for k in range(n):
        parts.append(cylinder(f"{name}{k}", radius, h, center=(0, 0, h * (k + 0.5)), segments=sides,
                              mat=mats[k % 2], caps=(k == n - 1), smooth_angle=60))
    return join(parts, name)


def plate(name, outline, y, thickness, mat_front, mat_back="sign_back", mat_edge="sign_back"):
    """A flat plate in the XZ plane, front face at y (towards +Y). outline: (x, z) points."""
    obj = extrude_profile(name, outline, thickness, plane="XZ", offset=y - thickness, centered=False,
                          mat=mat_front, smooth_angle=20)
    from .core import set_materials
    mats = []
    for poly in obj.data.polygons:
        if poly.normal.y > 0.9:
            mats.append(mat_front)
        elif poly.normal.y < -0.9:
            mats.append(mat_back)
        else:
            mats.append(mat_edge)
    set_materials(obj, mats)
    return obj


def flat_poly(name, outline, y, mat):
    """Single-sided polygon facing +Y at y (paint, symbols, borders on a plate)."""
    verts = [(x, y, z) for x, z in outline]
    obj = mesh_object(name, verts, [tuple(range(len(verts)))], mat, smooth_angle=None)
    if obj.data.polygons[0].normal.y < 0:
        obj.data.flip_normals()
    return obj


def stroke(points, width):
    """Outline polygon of a polyline drawn with a round-ish pen (no caps)."""
    pts = [Vector(p) for p in points]
    left, right = [], []
    for i, p in enumerate(pts):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        t = (b - a).normalized()
        n = Vector((-t.y, t.x))
        left.append(p + n * width / 2)
        right.append(p - n * width / 2)
    return [tuple(v) for v in left] + [tuple(v) for v in reversed(right)]


def ring_strip(name, outer, inner, y, mat):
    """Border band between two closed outlines with the same point count."""
    n = len(outer)
    verts = [(x, y, z) for x, z in outer] + [(x, y, z) for x, z in inner]
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    obj = mesh_object(name, verts, faces, mat, smooth_angle=None)
    if obj.data.polygons[0].normal.y < 0:
        obj.data.flip_normals()
    return obj


def rounded_triangle(side, r, n=4, cz=0.0):
    """Equilateral triangle (apex up) with rounded corners, centred on its centroid."""
    h = side * math.sqrt(3) / 2
    corners = [(-side / 2, -h / 3), (side / 2, -h / 3), (0.0, 2 * h / 3)]
    pts = []
    for i, c in enumerate(corners):
        a0 = math.radians([210, 330, 90][i]) - math.radians(60)
        cc = Vector(c) - Vector((math.cos(math.radians([210, 330, 90][i])), math.sin(math.radians([210, 330, 90][i])))) * (r * 2)
        for k in range(n + 1):
            a = a0 + math.radians(120) * k / n
            pts.append((cc.x + math.cos(a) * r, cc.y + math.sin(a) * r + cz))
    return pts
