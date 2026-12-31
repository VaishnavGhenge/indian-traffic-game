"""Eevee preview renders: art/previews/<kind>_<angle>.png.
Runs after export, so changes made here to materials never reach the .glb."""

import math
import os

import bpy
from mathutils import Vector

ANGLES = ("front3q", "rear3q", "side", "chase")


def _hex(c):
    c = c.lstrip("#")
    srgb = [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in srgb)


def _ao_into_materials(paint):
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue
        if mat.name == "slot_paint":
            bsdf.inputs["Base Color"].default_value = (*paint, 1.0)
        base = bsdf.inputs["Base Color"]
        attr = nt.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "AO"
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        sock = lambda coll, name: next(x for x in coll if x.name == name and x.type == "RGBA")
        mix.inputs["Factor"].default_value = 1.0
        a, b = sock(mix.inputs, "A"), sock(mix.inputs, "B")
        if base.is_linked:
            nt.links.new(base.links[0].from_socket, a)
        else:
            a.default_value = base.default_value
        nt.links.new(attr.outputs["Color"], b)
        nt.links.new(sock(mix.outputs, "Result"), base)


def _world(scene):
    world = scene.world or bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    # vertical gradient: light grey-blue sky over a darker horizon, like an overcast studio
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.45
    ramp.color_ramp.elements[0].color = (0.32, 0.33, 0.35, 1)
    ramp.color_ramp.elements[1].position = 0.75
    ramp.color_ramp.elements[1].color = (0.78, 0.84, 0.92, 1)
    mapr = nt.nodes.new("ShaderNodeMapRange")
    mapr.inputs["From Min"].default_value = -1
    mapr.inputs["From Max"].default_value = 1
    nt.links.new(coord.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], mapr.inputs["Value"])
    nt.links.new(mapr.outputs["Result"], ramp.inputs["Fac"])
    bg.inputs["Strength"].default_value = 1.0
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def _light(scene):
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 3.2
    sun.angle = math.radians(3)
    o = bpy.data.objects.new("sun", sun)
    o.rotation_euler = (math.radians(50), 0, math.radians(150))
    scene.collection.objects.link(o)
    fill = bpy.data.lights.new("fill", "AREA")
    fill.energy = 900
    fill.size = 8
    f = bpy.data.objects.new("fill", fill)
    f.location = (-6, 6, 7)
    f.rotation_euler = (math.radians(-45), math.radians(-35), 0)
    scene.collection.objects.link(f)


def _ground(scene):
    me = bpy.data.meshes.new("pv_ground")
    s = 200
    me.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)])
    g = bpy.data.objects.new("pv_ground", me)
    mat = bpy.data.materials.new("pv_ground")
    mat.use_nodes = True
    b = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.11, 0.11, 0.115, 1)
    b.inputs["Roughness"].default_value = 0.85
    me.materials.append(mat)
    scene.collection.objects.link(g)


def _camera(scene, name, loc, target, lens):
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    cam.clip_end = 500
    o = bpy.data.objects.new(name, cam)
    o.location = loc
    d = Vector(target) - Vector(loc)
    o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(o)
    return o


def render(kind, out_dir, objs, paint_hex, bounds, res=(1200, 760), samples=48, angles=None):
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    try:
        scene.eevee.taa_render_samples = samples
        scene.eevee.use_raytracing = True
    except Exception:
        pass
    for vt in ("Khronos PBR Neutral", "AgX", "Standard"):
        try:
            scene.view_settings.view_transform = vt
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.image_settings.file_format = "PNG"
    _ao_into_materials(_hex(paint_hex))
    _world(scene)
    _light(scene)
    _ground(scene)
    # hide LOD1 in the previews
    for o in bpy.data.objects:
        if o.name.startswith(("LOD1", "LOD2", "midwheel_")):
            o.hide_render = True

    size = Vector(bounds["size"])
    L, W, H = size.y, size.x, size.z
    tgt = Vector((0, 0, H * 0.42))
    radius = 0.5 * size.length
    lens = 50
    vfov = 2 * math.atan(36 * res[1] / res[0] / 2 / lens)
    dist = radius / math.sin(vfov / 2) * 0.92

    def orbit(az, el, d=dist):
        a, e = math.radians(az), math.radians(el)
        return tgt + Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e))) * d

    shots = {
        "front3q": (orbit(38, 14), tgt, lens),
        "rear3q": (orbit(-142, 16), tgt, lens),
        "side": (orbit(90, 3, dist * 0.95), tgt, lens),
        "chase": ((0, -(L / 2 + 8.0), 5.0), (0, L * 0.1, H * 0.35), 35),
        # close-ups for checking details (not rendered by default)
        "front": (orbit(0, 6, dist * 0.8), tgt, lens),
        "rear": (orbit(180, 8, dist * 0.8), tgt, lens),
        "top": (orbit(90, 80, dist * 1.1), (0, 0, 0), lens),
        "front3q_close": (orbit(30, 8, dist * 0.6), (0, L * 0.3, H * 0.45), lens),
        "rear3q_close": (orbit(-150, 10, dist * 0.6), (0, -L * 0.3, H * 0.5), lens),
    }
    shots = {k: shots[k] for k in (angles or ANGLES)}
    paths = []
    for name, (loc, target, ln) in shots.items():
        cam = _camera(scene, "cam_" + name, loc, target, ln)
        scene.camera = cam
        p = os.path.join(out_dir, f"{kind}_{name}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)
    return paths
