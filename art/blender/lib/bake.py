"""Ambient occlusion baked with Cycles into the colour attribute "AO"
(exported as COLOR_0)."""

import bpy
import numpy as np

AO_ATTR = "AO"


def _cycles_setup(samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        scene.cycles.device = "GPU"
    except Exception:
        scene.cycles.device = "CPU"
    if scene.world is None:
        scene.world = bpy.data.worlds.new("World")
    return scene


def _ensure_attr(obj):
    me = obj.data
    attr = me.color_attributes.get(AO_ATTR)
    if attr is None:
        attr = me.color_attributes.new(AO_ATTR, "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = me.color_attributes.find(AO_ATTR)
    return attr


def bake_ao(objs, distance=0.5, floor=0.32, gamma=0.9, samples=96, extra_occluders=(), hide=(),
            ground=True, overlays=()):
    """Bake AO for objs. extra_occluders shade but are not baked; hide are excluded.
    overlays (opt-in, default none): thin parts laid on objs (trim, handles, strips, badges,
    mirror bases). They are hidden while objs bake, so they cast no streaks on the panels
    under them (vertex AO smears along long shell triangles), then baked with objs visible."""
    if overlays:
        kw = dict(distance=distance, floor=floor, gamma=gamma, samples=samples,
                  extra_occluders=extra_occluders, ground=ground)
        bake_ao(objs, hide=list(hide) + list(overlays), **kw)
        bake_ao(overlays, hide=hide, **kw)
        return
    objs = [o for o in objs if o.type == "MESH" and len(o.data.polygons)]
    if not objs:
        return
    scene = _cycles_setup(samples)
    scene.world.light_settings.distance = distance
    hidden = []
    for o in hide:
        if not o.hide_render:
            o.hide_render = True
            hidden.append(o)
    plane = None
    if ground:
        me = bpy.data.meshes.new("ao_ground")
        s = 60.0
        me.from_pydata([(-s, -s, -0.002), (s, -s, -0.002), (s, s, -0.002), (-s, s, -0.002)], [], [(0, 1, 2, 3)])
        plane = bpy.data.objects.new("ao_ground", me)
        scene.collection.objects.link(plane)
    for o in objs:
        _ensure_attr(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS", use_clear=True)
    for o in objs:
        attr = o.data.color_attributes[AO_ATTR]
        n = len(attr.data)
        buf = np.empty(n * 4, dtype=np.float32)
        attr.data.foreach_get("color", buf)
        c = buf.reshape(n, 4)
        ao = np.clip(c[:, 0], 0.0, 1.0) ** gamma
        v = floor + (1.0 - floor) * ao
        c[:, 0] = c[:, 1] = c[:, 2] = v
        c[:, 3] = 1.0
        attr.data.foreach_set("color", c.ravel())
    if plane is not None:
        bpy.data.objects.remove(plane, do_unlink=True)
    for o in hidden:
        o.hide_render = False


def flat_ao(objs):
    """AO of 1 everywhere (fast preview builds only)."""
    for o in objs:
        attr = _ensure_attr(o)
        n = len(attr.data)
        attr.data.foreach_set("color", np.ones(n * 4, dtype=np.float32))
