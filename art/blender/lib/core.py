"""Scene, mesh and object helpers shared by every vehicle."""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

from .materials import get_material

__all__ = [
    "reset_scene", "link", "mesh_object", "bm_object", "set_materials",
    "smooth", "apply_modifiers", "apply_transform", "join", "mirrored",
    "with_mirror", "pair", "duplicate", "move", "rotate", "scale", "tri_count",
    "delete", "box_uv", "Vector", "Matrix", "lerp", "smoothstep", "clamp",
]


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, lo, hi):
    return max(lo, min(hi, x))


def smoothstep(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    return scene


def link(obj, collection=None):
    (collection or bpy.context.scene.collection).objects.link(obj)
    return obj


def set_materials(obj, face_mats):
    """face_mats: one material name, or one name per polygon."""
    me = obj.data
    if isinstance(face_mats, str):
        face_mats = [face_mats] * len(me.polygons)
    names = []
    for n in face_mats:
        if n not in names:
            names.append(n)
    me.materials.clear()
    for n in names:
        me.materials.append(get_material(n))
    index = {n: i for i, n in enumerate(names)}
    me.polygons.foreach_set("material_index", [index[n] for n in face_mats])
    me.update()


def mesh_object(name, verts, faces, mats="slot_paint", uvs=None, smooth_angle=35.0):
    """Create an object from python lists. uvs: per face, a list of (u, v) per corner."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.validate(clean_customdata=False)
    if uvs is not None:
        layer = me.uv_layers.new(name="UVMap")
        k = 0
        for poly, fuv in zip(me.polygons, uvs):
            for li, uv in zip(poly.loop_indices, fuv):
                layer.data[li].uv = uv
                k += 1
    obj = link(bpy.data.objects.new(name, me))
    set_materials(obj, mats)
    if smooth_angle is not None:
        smooth(obj, smooth_angle)
    return obj


def bm_object(name, bm, mats=None, smooth_angle=35.0):
    """Turn a bmesh into an object. Faces keep material_index; mats lists slot names."""
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = link(bpy.data.objects.new(name, me))
    if mats is not None:
        if isinstance(mats, str):
            set_materials(obj, mats)
        else:
            for n in mats:
                me.materials.append(get_material(n))
    if smooth_angle is not None:
        smooth(obj, smooth_angle)
    return obj


def smooth(obj, angle_deg=35.0):
    """Smooth shading with sharp edges above angle_deg (what the glTF normals will use)."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    lim = math.radians(angle_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) != 2:
            e.smooth = False
            continue
        try:
            e.smooth = e.calc_face_angle() <= lim
        except ValueError:
            e.smooth = False
    bm.to_mesh(me)
    bm.free()
    me.update()
    return obj


def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    for m in list(obj.modifiers):
        with bpy.context.temp_override(object=obj, active_object=obj):
            bpy.ops.object.modifier_apply(modifier=m.name)
    return obj


def apply_transform(obj):
    me = obj.data
    if me.users > 1:
        obj.data = me = me.copy()
    me.transform(obj.matrix_basis)
    obj.matrix_basis = Matrix.Identity(4)
    me.update()
    return obj


def move(obj, x=0.0, y=0.0, z=0.0):
    obj.data.transform(Matrix.Translation((x, y, z)))
    return obj


def rotate(obj, deg, axis="Z", pivot=(0, 0, 0)):
    p = Vector(pivot)
    m = Matrix.Translation(p) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-p)
    obj.data.transform(m)
    obj.data.update()
    return obj


def scale(obj, sx=1.0, sy=1.0, sz=1.0):
    obj.data.transform(Matrix.Diagonal((sx, sy, sz, 1.0)))
    if sx * sy * sz < 0:
        obj.data.flip_normals()
    obj.data.update()
    return obj


def duplicate(obj, name=None):
    new = obj.copy()
    new.data = obj.data.copy()
    new.name = name or obj.name + "_dup"
    for c in obj.users_collection:
        c.objects.link(new)
    return new


def mirrored(obj, name=None, axis="X", swap_lr=True):
    """Mirror copy across the YZ plane (default), with normals fixed. For X mirrors
    the left/right blinker slots are swapped (slot_blinkR <-> slot_blinkL)."""
    new = duplicate(obj, name or obj.name + "_m")
    s = {"X": (-1, 1, 1), "Y": (1, -1, 1), "Z": (1, 1, -1)}[axis]
    apply_transform(new)
    scale(new, *s)
    if swap_lr and axis == "X":
        swap = {"slot_blinkR": "slot_blinkL", "slot_blinkL": "slot_blinkR"}
        for i, m in enumerate(new.data.materials):
            if m is not None and m.name in swap:
                new.data.materials[i] = get_material(swap[m.name])
    return new


def pair(obj):
    """Return [obj, mirrored copy] for symmetric parts built on the right (+X) side."""
    return [obj, mirrored(obj)]


def with_mirror(obj, merge=0.0005):
    """Join obj with its X mirror and weld the seam."""
    m = mirrored(obj)
    out = join([obj, m], obj.name)
    if merge:
        bm = bmesh.new()
        bm.from_mesh(out.data)
        bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if abs(v.co.x) < merge * 4], dist=merge)
        bm.to_mesh(out.data)
        bm.free()
    return out


def join(objs, name):
    objs = [o for o in objs if o is not None]
    if not objs:
        return None
    for o in objs:
        apply_transform(o)
    if len(objs) == 1:
        objs[0].name = name
        return objs[0]
    target = objs[0]
    with bpy.context.temp_override(active_object=target, selected_editable_objects=objs, object=target):
        bpy.ops.object.join()
    target.name = name
    target.data.name = name
    return target


def delete(obj):
    me = obj.data if obj.type == "MESH" else None
    bpy.data.objects.remove(obj, do_unlink=True)
    if me is not None and me.users == 0:
        bpy.data.meshes.remove(me)


def tri_count(obj):
    me = obj.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def box_uv(obj, size=1.0, offset=(0.0, 0.0)):
    """Cube-projection UVs in metres / size, for tiling textures (wood, steel)."""
    me = obj.data
    layer = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 0:
                u, v = co.y, co.z
            elif ax == 1:
                u, v = co.x, co.z
            else:
                u, v = co.x, co.y
            layer.data[li].uv = (u / size + offset[0], v / size + offset[1])
    return obj
