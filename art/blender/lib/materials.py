"""Material library. Names are part of the runtime contract (see __init__)."""

import bpy

# Slot materials: base colour is replaced per instance at runtime.
SLOTS = {
    "slot_paint": dict(color=(0.75, 0.77, 0.80), metallic=0.25, roughness=0.36),
    "slot_helmet": dict(color=(0.8, 0.8, 0.8), metallic=0.1, roughness=0.3),
    "slot_jacket": dict(color=(0.3, 0.3, 0.35), metallic=0.0, roughness=0.85),
    "slot_brake": dict(color=(0.45, 0.03, 0.03), metallic=0.0, roughness=0.18),
    "slot_blinkL": dict(color=(0.95, 0.45, 0.05), metallic=0.0, roughness=0.2),
    "slot_blinkR": dict(color=(0.95, 0.45, 0.05), metallic=0.0, roughness=0.2),
    "slot_head": dict(color=(0.86, 0.88, 0.9), metallic=0.1, roughness=0.08),
}

# Fixed materials keep these glTF PBR values.
FIXED = {
    "glass": dict(color=(0.04, 0.055, 0.065), metallic=0.0, roughness=0.04, alpha=0.6),
    "chrome": dict(color=(0.92, 0.92, 0.93), metallic=1.0, roughness=0.12),
    "rubber": dict(color=(0.03, 0.03, 0.032), metallic=0.0, roughness=0.92),
    "trim_black": dict(color=(0.022, 0.022, 0.025), metallic=0.0, roughness=0.55),
    "trim_gloss": dict(color=(0.012, 0.012, 0.014), metallic=0.0, roughness=0.12),
    "plastic_grey": dict(color=(0.22, 0.23, 0.24), metallic=0.0, roughness=0.6),
    "interior": dict(color=(0.06, 0.06, 0.065), metallic=0.0, roughness=0.85),
    "plate": dict(color=(0.9, 0.9, 0.88), metallic=0.0, roughness=0.45),
    "plate_yellow": dict(color=(0.95, 0.72, 0.05), metallic=0.0, roughness=0.45),
    "alloy": dict(color=(0.62, 0.63, 0.65), metallic=1.0, roughness=0.3),
    "alloy_dark": dict(color=(0.16, 0.17, 0.18), metallic=0.8, roughness=0.38),
    "steel_wheel": dict(color=(0.42, 0.43, 0.45), metallic=0.6, roughness=0.45),
    "steel_bare": dict(color=(0.5, 0.5, 0.52), metallic=0.85, roughness=0.5),
    "chassis": dict(color=(0.035, 0.035, 0.04), metallic=0.4, roughness=0.65),
    "lamp_clear": dict(color=(0.82, 0.83, 0.85), metallic=0.3, roughness=0.06),
    "tail_red": dict(color=(0.4, 0.02, 0.025), metallic=0.0, roughness=0.15),
    "reflector_amber": dict(color=(0.85, 0.38, 0.02), metallic=0.0, roughness=0.25),
    "tarp": dict(color=(0.09, 0.22, 0.42), metallic=0.0, roughness=0.88),
    "cargo_wood": dict(color=(1, 1, 1), metallic=0.0, roughness=0.75, texture="wood_planks"),
    "cargo_decor": dict(color=(1, 1, 1), metallic=0.0, roughness=0.55, texture="truck_decor"),
    "lamp_lens": dict(color=(0.1, 0.1, 0.11), metallic=0.0, roughness=0.02, alpha=0.1),
    "paint_white": dict(color=(0.80, 0.81, 0.80), metallic=0.1, roughness=0.32),
    "livery_blue": dict(color=(0.015, 0.16, 0.42), metallic=0.2, roughness=0.35),
    "livery_yellow": dict(color=(0.92, 0.58, 0.04), metallic=0.1, roughness=0.35),
    "dest_led": dict(color=(0.95, 0.45, 0.04), metallic=0.0, roughness=0.3),
    "skin": dict(color=(0.34, 0.16, 0.085), metallic=0.0, roughness=0.6),
    "denim": dict(color=(0.028, 0.033, 0.052), metallic=0.0, roughness=0.85),
}

ALL = {**SLOTS, **FIXED}


def get_material(name):
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    if name not in ALL:
        raise KeyError(f"unknown material {name!r}; add it to materials.FIXED")
    p = ALL[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    c = p["color"]
    bsdf.inputs["Base Color"].default_value = (c[0], c[1], c[2], 1.0)
    bsdf.inputs["Metallic"].default_value = p["metallic"]
    bsdf.inputs["Roughness"].default_value = p["roughness"]
    mat.diffuse_color = (c[0], c[1], c[2], 1.0)
    mat.use_backface_culling = True  # exported as doubleSided: false
    if p.get("alpha", 1.0) < 1.0:
        bsdf.inputs["Alpha"].default_value = p["alpha"]
        mat.surface_render_method = "BLENDED"
        mat.use_backface_culling = False
    if "texture" in p:
        from .textures import get_texture
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = get_texture(p["texture"])
        tex.interpolation = "Linear"
        # an explicit UV map keeps the link valid after meshes are joined
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "UVMap"
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat
