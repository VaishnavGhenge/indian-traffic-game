"""Geometry builders: bevelled boxes, cylinders, lathes, profiles, lofts, and
patches/strips projected onto a surface (lamps, grilles, panel lines, trims)."""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector, geometry
from mathutils.bvhtree import BVHTree

from .core import bm_object, link, mesh_object, smooth

__all__ = [
    "box", "cylinder", "lathe", "extrude_profile", "loft", "rounded_rect",
    "Surface", "patch", "strip", "Frame", "resample", "ellipse", "rounded_poly",
    "Curve",
]


class Curve:
    """Monotone cubic (Fritsch-Carlson) interpolation through (x, y) keys.
    Used for side-view and plan-view lines of a body."""

    def __init__(self, keys):
        keys = sorted(keys)
        self.x = [k[0] for k in keys]
        self.y = [k[1] for k in keys]
        n = len(keys)
        d = [(self.y[i + 1] - self.y[i]) / (self.x[i + 1] - self.x[i]) for i in range(n - 1)]
        m = [0.0] * n
        if n > 1:
            m[0], m[-1] = d[0], d[-1]
        for i in range(1, n - 1):
            m[i] = 0.0 if d[i - 1] * d[i] <= 0 else (d[i - 1] + d[i]) / 2
        for i in range(n - 1):
            if d[i] == 0:
                m[i] = m[i + 1] = 0.0
                continue
            a, b = m[i] / d[i], m[i + 1] / d[i]
            s = a * a + b * b
            if s > 9:
                t = 3 / math.sqrt(s)
                m[i], m[i + 1] = t * a * d[i], t * b * d[i]
        self.m = m

    def __call__(self, x):
        xs, ys, m = self.x, self.y, self.m
        if x <= xs[0]:
            return ys[0]
        if x >= xs[-1]:
            return ys[-1]
        i = max(j for j in range(len(xs) - 1) if xs[j] <= x)
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        t2, t3 = t * t, t * t * t
        return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i]
                + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1])


def _bevel(bm, width, segments, edge_filter=None):
    if width <= 0:
        return
    edges = [e for e in bm.edges if edge_filter is None or edge_filter(e)]
    bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type="OFFSET", segments=segments,
                    profile=0.5, affect="EDGES", clamp_overlap=True)


def box(name, size, center=(0, 0, 0), bevel=0.0, segments=2, mat="slot_paint",
        bevel_filter=None, smooth_angle=35.0, taper=None):
    """Axis-aligned box. taper=(sx, sy) scales the top face (for cab roofs, lamps)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if taper:
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= taper[0]
                v.co.y *= taper[1]
    _bevel(bm, bevel, segments, bevel_filter)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return bm_object(name, bm, mat, smooth_angle)


def cylinder(name, radius, depth, center=(0, 0, 0), axis="Z", segments=16, mat="chrome",
             bevel=0.0, bevel_segments=2, radius2=None, smooth_angle=40.0, caps=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=segments, radius1=radius,
                          radius2=radius if radius2 is None else radius2, depth=depth)
    if bevel > 0:
        _bevel(bm, bevel, bevel_segments, lambda e: not all(abs(f.normal.z) < 0.5 for f in e.link_faces))
    rot = {"Z": Matrix.Identity(3), "X": Matrix.Rotation(math.pi / 2, 3, "Y"),
           "Y": Matrix.Rotation(math.pi / 2, 3, "X")}[axis]
    bmesh.ops.rotate(bm, matrix=rot, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return bm_object(name, bm, mat, smooth_angle)


def lathe(name, profile, segments=24, center=(0, 0, 0), mats=None, smooth_angle=40.0, phase=0.0):
    """Revolve a profile of (x, r) points around the X axis.
    mats: material name, or one name per profile segment (len(profile) - 1).
    Points with r == 0 collapse to the axis (closed ends)."""
    verts, faces, fm = [], [], []
    rings = []
    for (x, r) in profile:
        if r <= 1e-6:
            rings.append([len(verts)])
            verts.append((x, 0.0, 0.0))
            continue
        ring = []
        for k in range(segments):
            a = phase + 2 * math.pi * k / segments
            ring.append(len(verts))
            verts.append((x, r * math.cos(a), r * math.sin(a)))
        rings.append(ring)
    seg_mats = [mats] * (len(profile) - 1) if isinstance(mats, str) or mats is None else mats
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        m = seg_mats[i] or "chrome"
        for k in range(segments):
            k2 = (k + 1) % segments
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                faces.append((a[0], b[k], b[k2]))
            elif len(b) == 1:
                faces.append((a[k], b[0], a[k2]))
            else:
                faces.append((a[k], b[k], b[k2], a[k2]))
            fm.append(m)
    obj = mesh_object(name, [Vector(v) + Vector(center) for v in verts], faces, fm, smooth_angle=None)
    _fix_normals(obj)
    if smooth_angle is not None:
        smooth(obj, smooth_angle)
    return obj


def _fix_normals(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()


def extrude_profile(name, points, depth, plane="YZ", offset=0.0, bevel=0.0, segments=2,
                    mat="slot_paint", smooth_angle=35.0, centered=True):
    """Extrude a 2D polygon. plane 'YZ' extrudes along X (side profiles),
    'XZ' along Y (front profiles), 'XY' along Z (plan shapes).
    offset is the position along the extrusion axis (centre if centered)."""
    bm = bmesh.new()
    def to3(p, t):
        a, b = p
        return {"YZ": (t, a, b), "XZ": (a, t, b), "XY": (a, b, t)}[plane]
    t0 = offset - depth / 2 if centered else offset
    vs = [bm.verts.new(to3(p, t0)) for p in points]
    f = bm.faces.new(vs)
    ax = {"YZ": Vector((1, 0, 0)), "XZ": Vector((0, 1, 0)), "XY": Vector((0, 0, 1))}[plane]
    f.normal_update()
    if f.normal.dot(ax) > 0:
        f.normal_flip()
    ret = bmesh.ops.extrude_face_region(bm, geom=[f])
    nv = [g for g in ret["geom"] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=ax * depth, verts=nv)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    _bevel(bm, bevel, segments)
    return bm_object(name, bm, mat, smooth_angle)


def ellipse(cx, cy, rx, ry, n=16, start=0.0):
    return [(cx + rx * math.cos(start + 2 * math.pi * k / n), cy + ry * math.sin(start + 2 * math.pi * k / n))
            for k in range(n)]


def rounded_poly(points, radius, n=3):
    """Round the corners of a 2D polygon. radius: one value or one per corner."""
    out = []
    m = len(points)
    for i in range(m):
        r = radius[i] if isinstance(radius, (list, tuple)) else radius
        p0, p1, p2 = Vector(points[i - 1]), Vector(points[i]), Vector(points[(i + 1) % m])
        if r <= 0:
            out.append(tuple(p1))
            continue
        a, b = (p0 - p1), (p2 - p1)
        la, lb = a.length, b.length
        r = min(r, la * 0.45, lb * 0.45)
        a.normalize(); b.normalize()
        s, e = p1 + a * r, p1 + b * r
        for k in range(n + 1):
            t = k / n
            q = (1 - t) ** 2 * s + 2 * (1 - t) * t * p1 + t * t * e
            out.append((q.x, q.y))
    return out


def resample(points, step, closed=False):
    """Resample a 2D/3D polyline so no segment is longer than step."""
    pts = [Vector(p) for p in points]
    if closed:
        pts = pts + [pts[0]]
    out = []
    for a, b in zip(pts, pts[1:]):
        n = max(1, math.ceil((b - a).length / step))
        for k in range(n):
            out.append(a.lerp(b, k / n))
    if not closed:
        out.append(pts[-1])
    return [tuple(p) for p in out]


def rounded_rect(hw, front, rear, r, z, n=4, xbreaks=(), ybreaks=(), r_rear=None):
    """Plan-view ring at height z (front at y=front, rear at y=rear), starting at the
    front centre and going right (+X) first. Same point count for any size, so rings
    with different dimensions can be lofted. xbreaks: extra x>0 positions on front and
    rear edges; ybreaks: extra y positions on the sides."""
    rr = r if r_rear is None else r_rear
    xin_f, xin_r = hw - r, hw - rr
    pts = []
    xs_f = [0.0] + sorted(min(x, xin_f - 1e-4) for x in xbreaks)
    for x in xs_f:
        pts.append((x, front, z))
    for k in range(n + 1):
        a = math.pi / 2 - (math.pi / 2) * k / n
        pts.append((xin_f + r * math.cos(a), front - r + r * math.sin(a), z))
    ys = sorted((max(min(y, front - r - 1e-4), rear + rr + 1e-4) for y in ybreaks), reverse=True)
    for y in ys:
        pts.append((hw, y, z))
    for k in range(n + 1):
        a = -(math.pi / 2) * k / n
        pts.append((xin_r + rr * math.cos(a), rear + rr + rr * math.sin(a), z))
    xs_r = sorted((min(x, xin_r - 1e-4) for x in xbreaks), reverse=True) + [0.0]
    for x in xs_r:
        pts.append((x, rear, z))
    right = pts[1:-1]
    left_rear = [(-p[0], p[1], p[2]) for p in reversed(right)]
    return pts[:1] + right + pts[-1:] + left_rear


def loft(name, rings, mat_fn="slot_paint", cap_start=True, cap_end=True, smooth_angle=35.0,
         closed=True, cap_mats=("slot_paint", "slot_paint")):
    """Quad grid through rings (lists of 3D points of equal length).
    mat_fn(i, j, centre, normal) -> material name for the face between ring i..i+1
    and points j..j+1 (or a single name)."""
    n = len(rings[0])
    assert all(len(r) == n for r in rings), "rings must have equal point counts"
    verts = [Vector(p) for r in rings for p in r]
    faces, fm = [], []
    jmax = n if closed else n - 1
    for i in range(len(rings) - 1):
        for j in range(jmax):
            j2 = (j + 1) % n
            f = (i * n + j, i * n + j2, (i + 1) * n + j2, (i + 1) * n + j)
            faces.append(f)
            if isinstance(mat_fn, str):
                fm.append(mat_fn)
            else:
                c = sum((verts[k] for k in f), Vector()) / 4
                nrm = geometry.normal([verts[k] for k in f])
                fm.append(mat_fn(i, j, c, nrm))
    if cap_start and closed:
        faces.append(tuple(range(n))[::-1])
        fm.append(cap_mats[0])
    if cap_end and closed:
        k0 = (len(rings) - 1) * n
        faces.append(tuple(range(k0, k0 + n)))
        fm.append(cap_mats[1])
    obj = mesh_object(name, verts, faces, fm, smooth_angle=None)
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
    if cap_start and cap_end and closed:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    if smooth_angle is not None:
        smooth(obj, smooth_angle)
    return obj


class Surface:
    """Ray-cast target built from one or more objects (world space)."""

    def __init__(self, objs):
        bm = bmesh.new()
        for o in objs:
            tmp = o.data.copy()
            tmp.transform(o.matrix_world)
            bm.from_mesh(tmp)
            bpy.data.meshes.remove(tmp)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        self.bvh = BVHTree.FromBMesh(bm)
        bm.free()

    def hit(self, origin, direction, back=1.5):
        d = Vector(direction).normalized()
        o = Vector(origin) - d * back
        loc, nrm, _, _ = self.bvh.ray_cast(o, d, back * 2 + 4)
        return (loc, nrm) if loc is not None else (None, None)


class Frame:
    """Projection frame: 2D (u, v) -> origin + u*U + v*V, cast along D onto a surface."""

    def __init__(self, origin, U, V, D):
        self.o, self.U, self.V = Vector(origin), Vector(U).normalized(), Vector(V).normalized()
        self.D = Vector(D).normalized()

    def point(self, u, v):
        return self.o + self.U * u + self.V * v

    def ray(self, u, v):
        return self.point(u, v), self.D

    @staticmethod
    def radial(cx, cy, r0, phi0=0.0, sign=1, far=3.0):
        """Wraps round a vertical axis at (cx, cy): u is arc length at radius r0
        (angle measured from +Y toward +X, starting at phi0 degrees), v is z.
        Rays point at the axis, so outlines can wrap a body corner."""
        return RadialFrame(cx, cy, r0, math.radians(phi0), sign, far)

    @staticmethod
    def look(origin, D, u_hint=(1, 0, 0)):
        """Frame seen from direction D (pointing at the surface). u follows u_hint
        (made orthogonal to D), v is up in that view."""
        D = Vector(D).normalized()
        U = Vector(u_hint)
        U = (U - D * U.dot(D)).normalized()
        Z = Vector((0, 0, 1))
        V = (Z - D * Z.dot(D) - U * Z.dot(U))
        if V.length < 1e-6:
            V = D.cross(U)
        return Frame(origin, U, V.normalized(), D)

    @staticmethod
    def side(x_out, right=True):
        """Side view frame: u = y (forward), v = z, projecting inward from x = +-x_out."""
        s = 1 if right else -1
        return Frame((s * x_out, 0, 0), (0, 1, 0), (0, 0, 1), (-s, 0, 0))

    @staticmethod
    def front(y_out):
        """Front view: u = x, v = z, projecting backward from y = y_out."""
        return Frame((0, y_out, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0))

    @staticmethod
    def rear(y_out):
        return Frame((0, y_out, 0), (-1, 0, 0), (0, 0, 1), (0, 1, 0))

    @staticmethod
    def top(z_out):
        return Frame((0, 0, z_out), (1, 0, 0), (0, 1, 0), (0, 0, -1))


class RadialFrame(Frame):
    def __init__(self, cx, cy, r0, phi0, sign, far):
        self.c, self.r0, self.phi0, self.sign, self.far = Vector((cx, cy, 0)), r0, phi0, sign, far
        a = phi0
        out = Vector((math.sin(a), math.cos(a), 0))
        self.U = Vector((math.cos(a), -math.sin(a), 0)) * sign
        self.V = Vector((0, 0, 1))
        self.D = -out
        self.o = self.c + out * far

    def ray(self, u, v):
        a = self.phi0 + self.sign * u / self.r0
        out = Vector((math.sin(a), math.cos(a), 0))
        return self.c + out * self.far + Vector((0, 0, v)), -out


def _project(surf, frame, uv, offset, back):
    p, d = frame.ray(*uv)
    loc, n = surf.hit(p, d, back)
    if loc is None:
        return None, None
    if n.dot(d) > 0:
        n = -n
    return loc, n


def patch(name, surf, frame, outline, mat="slot_head", offset=0.003, raise_=0.0, density=0.04,
          skirt_mat=None, back=1.5, smooth_angle=50.0, bulge=0.0):
    """Conformed patch: a 2D outline (u, v) triangulated with interior points every
    `density` metres, projected onto surf along frame.D and lifted by offset along
    the surface normal. raise_ > 0 adds a side skirt so the patch reads as a raised
    lens or panel; bulge adds a dome (max height at the centre)."""
    outline = [tuple(p) for p in outline]
    ring = resample(outline, density, closed=True)
    us = [p[0] for p in ring]
    vs = [p[1] for p in ring]
    pts = list(ring)
    u = min(us) + density * 0.5
    while u < max(us):
        v = min(vs) + density * 0.5
        while v < max(vs):
            pts.append((u, v))
            v += density
        u += density
    n_ring = len(ring)
    edges = [(i, (i + 1) % n_ring) for i in range(n_ring)]
    out = geometry.delaunay_2d_cdt([Vector(p) for p in pts], edges, [list(range(n_ring))], 1, 1e-6)
    cverts, _, cfaces, orig_verts = out[0], out[1], out[2], out[3]
    # distance to boundary for the bulge
    def bdist(p):
        best = 1e9
        for a, b in zip(ring, ring[1:] + ring[:1]):
            a, b = Vector(a), Vector(b)
            ab = b - a
            t = max(0.0, min(1.0, (Vector(p) - a).dot(ab) / max(ab.length_squared, 1e-12)))
            best = min(best, (a + ab * t - Vector(p)).length)
        return best
    maxd = max((bdist(v) for v in cverts), default=1.0) or 1.0
    verts3, ok = [], []
    for v in cverts:
        loc, n = _project(surf, frame, (v.x, v.y), offset, back)
        if loc is None:
            verts3.append(None)
            continue
        h = offset + raise_ + bulge * math.sin(min(1.0, bdist(v) / maxd) * math.pi / 2)
        verts3.append((loc + n * h, loc + n * offset))
    faces, fm = [], []
    flip = frame.U.cross(frame.V).dot(frame.D) > 0
    vlist = []
    index = {}
    def vid(k, low=False):
        key = (k, low)
        if key not in index:
            index[key] = len(vlist)
            vlist.append(verts3[k][1 if low else 0])
        return index[key]
    edge_count = {}
    for f in cfaces:
        if any(verts3[k] is None for k in f):
            continue
        f = list(f)[::-1] if flip else list(f)
        faces.append(tuple(vid(k) for k in f))
        fm.append(mat)
        for a, b in zip(f, f[1:] + f[:1]):
            key = (min(a, b), max(a, b))
            edge_count[key] = edge_count.get(key, []) + [(a, b)]
    if raise_ > 0:
        for key, uses in edge_count.items():
            if len(uses) != 1:
                continue
            a, b = uses[0]
            faces.append((vid(b), vid(a), vid(a, True), vid(b, True)))
            fm.append(skirt_mat or mat)
    if not faces:
        raise RuntimeError(f"patch {name}: nothing hit the surface")
    return mesh_object(name, vlist, faces, fm, smooth_angle=smooth_angle)


def strip(name, surf, frame, polyline, width, mat="trim_black", offset=0.002, step=0.04,
          closed=False, back=1.5, raise_=0.0, smooth_angle=60.0):
    """Thin band following a 2D polyline in frame space, conformed to surf.
    Used for panel gaps, seals, chrome lines, DRL strips."""
    pts = [Vector(p) for p in resample(polyline, step, closed=closed)]
    m = len(pts)
    rows = []
    for k in range(m):
        a = pts[k - 1] if (k > 0 or closed) else pts[k]
        b = pts[(k + 1) % m] if (k < m - 1 or closed) else pts[k]
        t = (b - a)
        t = t.normalized() if t.length > 1e-9 else Vector((1, 0))
        nrm2 = Vector((-t.y, t.x))
        row = []
        for s in (-0.5, 0.5):
            q = pts[k] + nrm2 * width * s
            loc, n = _project(surf, frame, (q.x, q.y), offset, back)
            row.append(None if loc is None else loc + n * (offset + raise_))
        rows.append(row)
    verts, faces = [], []
    flip = frame.U.cross(frame.V).dot(frame.D) > 0
    rng = range(m if closed else m - 1)
    for k in rng:
        r0, r1 = rows[k], rows[(k + 1) % m]
        if None in r0 or None in r1:
            continue
        base = len(verts)
        verts += [r0[0], r0[1], r1[1], r1[0]]
        f = (base, base + 3, base + 2, base + 1)
        faces.append(f[::-1] if flip else f)
    if not faces:
        raise RuntimeError(f"strip {name}: nothing hit the surface")
    obj = mesh_object(name, verts, faces, mat, smooth_angle=None)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(obj.data)
    bm.free()
    smooth(obj, smooth_angle)
    return obj
