"""Geometry helpers for props: tubes along paths (trunks, branches, poles, roots),
alpha leaf cards with canopy normals and AO, ribbons (palm fronds), planar UVs."""

import math

import bmesh
import numpy as np
from mathutils import Matrix, Vector

from .core import mesh_object, smooth

AO_ATTR = "AO"

__all__ = [
    "tube", "frames", "card_quads", "canopy_normals", "set_ao", "canopy_ao", "ribbon",
    "planar_uv", "ring_points", "bezier", "set_vertex_ao_fn",
]


def bezier(p0, p1, p2, p3, n):
    """Cubic Bezier sampled at n + 1 points."""
    P = [Vector(p) for p in (p0, p1, p2, p3)]
    out = []
    for k in range(n + 1):
        t = k / n
        a = (1 - t) ** 3
        b = 3 * (1 - t) ** 2 * t
        c = 3 * (1 - t) * t * t
        d = t ** 3
        out.append(P[0] * a + P[1] * b + P[2] * c + P[3] * d)
    return out


def frames(pts):
    """Parallel-transport frames (tangent, normal, binormal) along a polyline."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    T = []
    for i in range(n):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, n - 1)]
        t = (b - a)
        T.append(t.normalized() if t.length > 1e-9 else Vector((0, 0, 1)))
    ref = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    N = [(ref - T[0] * ref.dot(T[0])).normalized()]
    for i in range(1, n):
        v = N[-1] - T[i] * N[-1].dot(T[i])
        N.append(v.normalized() if v.length > 1e-9 else N[-1])
    B = [T[i].cross(N[i]) for i in range(n)]
    return T, N, B


def ring_points(c, nrm, bin_, r, sides, phase=0.0, squash=1.0):
    return [c + (nrm * math.cos(phase + 2 * math.pi * k / sides) * squash
                 + bin_ * math.sin(phase + 2 * math.pi * k / sides)) * r for k in range(sides)]


def tube(name, pts, radii, sides=6, mat="bark", cap_start=False, cap_end=True, uv_around=0.6,
         uv_up=1.2, smooth_angle=60.0, phase=0.0, flare=None):
    """Tube through pts with a radius per point. UVs: u around (texture repeats every
    uv_around metres of circumference), v along the length (every uv_up metres).
    flare(i, k) -> radius multiplier for buttresses and root flares."""
    pts = [Vector(p) for p in pts]
    if isinstance(radii, (int, float)):
        radii = [radii] * len(pts)
    T, N, B = frames(pts)
    verts, faces, uvs = [], [], []
    rings = []
    s = 0.0
    for i, p in enumerate(pts):
        if i:
            s += (p - pts[i - 1]).length
        ring = []
        for k in range(sides + 1):  # duplicate seam column for UVs
            a = phase + 2 * math.pi * k / sides
            f = flare(i, k % sides) if flare else 1.0
            off = (N[i] * math.cos(a) + B[i] * math.sin(a)) * radii[i] * f
            ring.append(len(verts))
            verts.append(p + off)
        rings.append((ring, s))
    circ = 2 * math.pi * max(radii)
    for i in range(len(rings) - 1):
        (ra, sa), (rb, sb) = rings[i], rings[i + 1]
        for k in range(sides):
            faces.append((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            u0 = k / sides * circ / uv_around
            u1 = (k + 1) / sides * circ / uv_around
            uvs.append([(u0, sa / uv_up), (u1, sa / uv_up), (u1, sb / uv_up), (u0, sb / uv_up)])
    if cap_end:
        r, _ = rings[-1]
        faces.append(tuple(r[:sides]))
        uvs.append([(0.5 + 0.5 * math.cos(2 * math.pi * k / sides), 0.5 + 0.5 * math.sin(2 * math.pi * k / sides))
                    for k in range(sides)])
    if cap_start:
        r, _ = rings[0]
        faces.append(tuple(reversed(r[:sides])))
        uvs.append([(0.5, 0.5)] * sides)
    obj = mesh_object(name, verts, faces, mat, uvs=uvs, smooth_angle=None)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bm.to_mesh(obj.data)
    bm.free()
    # caps were wound for outward normals only roughly; recompute consistently
    _recalc(obj)
    smooth(obj, smooth_angle)
    return obj


def _recalc(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()


def card_quads(name, cards, mat="slot_foliage", grid=(2, 2), floor=None):
    """Leaf cards. Each card: dict(pos, up, normal, w, h, cell=(i, j), flip=False, pivot=0.0)
    pos is the twig base (bottom centre) moved down by pivot * h; up is the texture's
    up direction (twig to tip); the face normal is normal made perpendicular to up.
    grid: atlas cells along u and v. floor: lift each card so no corner is below this z."""
    verts, faces, uvs = [], [], []
    for c in cards:
        up = Vector(c["up"]).normalized()
        nrm = Vector(c["normal"])
        nrm = (nrm - up * nrm.dot(up))
        if nrm.length < 1e-6:
            nrm = up.orthogonal()
        nrm.normalize()
        right = up.cross(nrm)
        h, w = c["h"], c["w"]
        base = Vector(c["pos"]) - up * h * c.get("pivot", 0.0)
        quad = [base - right * w / 2, base + right * w / 2, base + right * w / 2 + up * h, base - right * w / 2 + up * h]
        if floor is not None:
            lift = max(0.0, floor - min(q.z for q in quad))
            quad = [q + Vector((0, 0, lift)) for q in quad]
        k = len(verts)
        verts += quad
        faces.append((k, k + 1, k + 2, k + 3))
        ci, cj = c.get("cell", (0, 0))
        u0, u1 = ci / grid[0], (ci + 1) / grid[0]
        v0, v1 = cj / grid[1], (cj + 1) / grid[1]
        if c.get("flip"):
            u0, u1 = u1, u0
        uvs.append([(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    return mesh_object(name, verts, faces, mat, uvs=uvs, smooth_angle=None)


def ribbon(name, spine, widths, normals, uv_u=(0.0, 0.5), mat="slot_foliage", side=1.0):
    """A strip along spine points. widths: per point (metres, from spine outward along
    side * normal x tangent). normals: per point plane normals. uv: u across from
    uv_u[0] (spine) to uv_u[1] (edge), v along 0..1."""
    spine = [Vector(p) for p in spine]
    n = len(spine)
    T, _, _ = frames(spine)
    verts, faces, uvs = [], [], []
    for i in range(n):
        out = Vector(normals[i]).cross(T[i]).normalized() * side
        verts += [spine[i], spine[i] + out * widths[i]]
    for i in range(n - 1):
        a, b = 2 * i, 2 * (i + 1)
        if side > 0:
            faces.append((a, a + 1, b + 1, b))
            uvs.append([(uv_u[0], i / (n - 1)), (uv_u[1], i / (n - 1)), (uv_u[1], (i + 1) / (n - 1)), (uv_u[0], (i + 1) / (n - 1))])
        else:
            faces.append((a, b, b + 1, a + 1))
            uvs.append([(uv_u[0], i / (n - 1)), (uv_u[0], (i + 1) / (n - 1)), (uv_u[1], (i + 1) / (n - 1)), (uv_u[1], i / (n - 1))])
    return mesh_object(name, verts, faces, mat, uvs=uvs, smooth_angle=None)


def canopy_normals(obj, centre, radii, blend=0.8):
    """Custom normals that bend card normals towards the canopy's outward direction,
    so a cloud of flat cards shades like one rounded volume."""
    me = obj.data
    c, r = Vector(centre), Vector(radii)
    loops = []
    for poly in me.polygons:
        fn = poly.normal
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co
            d = Vector(((p.x - c.x) / r.x, (p.y - c.y) / r.y, (p.z - c.z) / r.z))
            d = Vector((d.x / r.x, d.y / r.y, d.z / r.z))  # ellipsoid gradient
            if d.length < 1e-6:
                d = Vector((0, 0, 1))
            d.normalize()
            f = fn if fn.dot(d) >= 0 else -fn
            n = (f * (1 - blend) + d * blend).normalized()
            loops.append(n)
    me.normals_split_custom_set(loops)
    return obj


def _ao_attr(obj):
    me = obj.data
    attr = me.color_attributes.get(AO_ATTR)
    if attr is None:
        attr = me.color_attributes.new(AO_ATTR, "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = me.color_attributes.find(AO_ATTR)
    return attr


def set_vertex_ao_fn(obj, fn):
    """AO per vertex from fn(co) -> 0..1."""
    attr = _ao_attr(obj)
    me = obj.data
    vals = np.array([fn(v.co) for v in me.vertices], np.float32)
    col = np.ones((len(vals), 4), np.float32)
    col[:, 0] = col[:, 1] = col[:, 2] = vals
    attr.data.foreach_set("color", col.ravel())
    return obj


def set_ao(obj, value=1.0):
    return set_vertex_ao_fn(obj, lambda co: value)


def canopy_ao(obj, centre, radii, floor=0.42, inner=0.15, bottom=0.7):
    """Analytic AO for leaf cards: darker towards the inside and the underside of the
    canopy ellipsoid. Cycles' AO would treat the alpha cards as solid sheets."""
    c, r = Vector(centre), Vector(radii)

    def fn(co):
        d = Vector(((co.x - c.x) / r.x, (co.y - c.y) / r.y, (co.z - c.z) / r.z)).length
        t = min(1.0, max(0.0, (d - inner) / (1.05 - inner)))
        t = t * t * (3 - 2 * t)
        h = min(1.0, max(0.0, (co.z - (c.z - r.z)) / (2 * r.z)))
        v = floor + (1 - floor) * t
        return v * (bottom + (1 - bottom) * h)
    return set_vertex_ao_fn(obj, fn)


def planar_uv(obj, mat_name, origin, u_axis, v_axis, size_u, size_v):
    """UV 0..1 over a rectangle for faces using mat_name (sign boards, labels):
    u = (p - origin) . u_axis / size_u, v likewise."""
    me = obj.data
    layer = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    idx = [i for i, m in enumerate(me.materials) if m is not None and m.name == mat_name]
    o, U, V = Vector(origin), Vector(u_axis), Vector(v_axis)
    for poly in me.polygons:
        if poly.material_index not in idx:
            continue
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co - o
            layer.data[li].uv = (p.dot(U) / size_u, p.dot(V) / size_v)
    return obj


def _box(objs):
    P = np.array([v.co[:] for o in objs for v in o.data.vertices])
    return P.min(0), P.max(0)


def fit_inside(obj, ref_objs, centre):
    """Scale obj's vertices about centre, per axis, so its bounds stay inside ref_objs'
    bounds: larger LOD1 cards otherwise grow the silhouette and pop at the switch."""
    lo0, hi0 = _box(ref_objs)
    lo1, hi1 = _box([obj])
    c = np.array(centre[:])
    k = np.ones(3)
    for i in range(3):
        for a, b in ((hi0[i] - c[i], hi1[i] - c[i]), (c[i] - lo0[i], c[i] - lo1[i])):
            if b > 1e-6 and a < b:
                k[i] = min(k[i], max(a, 0.0) / b)
    for v in obj.data.vertices:
        v.co = c + (np.array(v.co[:]) - c) * k
