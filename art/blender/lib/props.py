"""Roadside props: trees, lamps, barriers, signs, buildings.

Run through `node art/build-props.mjs [name ...]`, which calls
`blender --background --factory-startup --python art/blender/props/_run.py -- ...`
for each art/blender/props/<name>.py and optimises the result with gltf-transform.

PROPS CONTRACT (tests/art-props.mjs checks it; the runtime is written against it)

File
  public/models/props/<name>.glb, one per art/blender/props/<name>.py.

Space
  Metres. Origin on the ground plane (y = 0 in glTF) at the centre of the base
  footprint. The front, the side a driver sees (sign face, lamp outreach towards
  the road, shop front), points to +Y in Blender, which is -Z in the glTF; +Y is up.
  Nothing hangs below y = 0 by more than 0.05 m (foundations are cut at ground level).
  Tiling segments (guard_rail, jersey_barrier) run along X from -tile/2 to +tile/2,
  so copies placed every extras.tile metres along the road join without gaps.

Nodes
  <name>  root node, extras { prop, budget, triangles: {LOD0, LOD1}, tint: [...],
          tile?: metres, lights?: [[x, y, z], ...] (glTF coordinates of lamp heads),
          sign?: {material, width, height, count?, widths?} (board size in metres; shop
                 rows have one board per shop, widths lists each, width is the widest) }
  LOD0    full detail, one mesh (one primitive per material)
  LOD1    far version, 10 to 60 percent of LOD0 triangles, same footprint

Budgets (LOD0 triangles; each script sets BUDGET, the test checks the cap per class)
  trees 3000, shrubs and small props (signs, km stone, barrier, rail, lamp) 1000,
  gantry and billboard 3500, buildings and dhaba 5000.

Ambient occlusion
  COLOR_0 on every primitive, in [floor, 1]. Solid parts are baked with Cycles
  (lib/bake.py); leaf cards get an analytic canopy term (inside and underside darker),
  since Cycles would treat the cards as opaque sheets. The runtime multiplies it into
  the base colour.

Materials (matched by name at runtime)
  Tintable slots (base colour or tint supplied per instance):
    slot_foliage  leaf cards, alpha-tested (alphaMode MASK, cutoff 0.5, double-sided).
                  The texture carries the leaf colour; the runtime multiplies a tint
                  into baseColorFactor (white = as authored). Card normals are custom,
                  bent out of the canopy; cards face away from the canopy centre.
    slot_bloom    flower cards (gulmohar), same rules as slot_foliage.
    slot_paint    painted surfaces the runtime may recolour: building walls, km stone
                  cap, dhaba trim. UVs are box-projected in metres, so a tiling texture
                  (public/textures/plaster_*) can be multiplied in.
    slot_sign     sign and billboard faces, gantry board, shop signboards: UV 0..1
                  across each board, so the runtime can map a label or advert.
    slot_head     lamp emitters (street lamp luminaire underside): glow at night.
  Fixed materials keep their glTF PBR values: prop_materials.PROP_FIXED (bark,
  concrete, steel_galv, sign_*, tin_roof, shutter, glass_dark, ...) and any of the
  vehicle materials in materials.SLOTS / materials.FIXED (tarp, reflector_amber ...).
  No alpha-blended materials: glass is opaque (glass_dark).
  Concrete, plaster, brick and steel faces carry box-projected UVs in metres, matching
  public/textures/<name>_*.webp sizes in textures.json.

A prop script (art/blender/props/<name>.py) defines
  NAME = "<name>"
  BUDGET = <LOD0 triangle budget>
  def build(p: Prop) -> None
and adds parts with p.solid(obj, lod1=...) and p.cards(obj, lod1=...). Extra LOD1-only
geometry (simplified canopies) goes through p.lod1_solid(obj) / p.lod1_cards(obj).
lod1 is 'keep', 'drop', 'decimate' (shared ratio towards p.lod1_ratio) or a fixed
float ratio, as in lib/lod.py. Cards must already carry AO (prop_shapes.canopy_ao or
set_ao) and are never decimated.
"""

import json
import math
import os
import time

import bpy

from .core import apply_transform, join, tri_count
from . import bake, lod, export, preview
from . import prop_materials

GROUND_CLIP = -0.05
CLASS_BUDGET = {"tree": 3000, "small": 1000, "structure": 3500, "building": 5000}
TINT_SLOTS = ("slot_foliage", "slot_bloom", "slot_paint", "slot_sign", "slot_head")


class Prop:
    def __init__(self, name, budget):
        self.name = name
        self.budget = budget
        self.parts = []        # (obj, lod1 mode, kind) kind: 'solid' | 'card'
        self.lod1_extra = []   # (obj, kind)
        self.lod1_ratio = 0.3
        self.ao_distance = 1.0
        self.ao_floor = 0.35
        self.tile = None
        self.extras = {}
        self.preview_paint = "#d9cdb2"
        self.preview_angles = ("front3q", "rear3q", "side")
        self.preview_exposure = -0.7
        self.preview_zoom = 0.72   # < 1 frames the prop tighter than lib/preview.py does for vehicles
        self.stats = {}

    def solid(self, obj, lod1="decimate"):
        assert lod1 in ("decimate", "keep", "drop") or (isinstance(lod1, float) and 0 < lod1 <= 1)
        self.parts.append((obj, lod1, "solid"))
        return obj

    def cards(self, obj, lod1="keep"):
        assert lod1 in ("keep", "drop")
        assert obj.data.color_attributes.get(bake.AO_ATTR) is not None, f"{obj.name}: cards need AO first"
        self.parts.append((obj, lod1, "card"))
        return obj

    def lod1_solid(self, obj):
        self.lod1_extra.append((obj, "solid"))
        return obj

    def lod1_cards(self, obj):
        assert obj.data.color_attributes.get(bake.AO_ATTR) is not None, f"{obj.name}: cards need AO first"
        self.lod1_extra.append((obj, "card"))
        return obj

    # ------------------------------------------------------------------ pipeline

    def _join(self, objs, name):
        objs = [o for o in objs if o is not None]
        if not objs:
            return None
        out = join(objs, name)
        out.data.name = name
        return out

    def finish(self, out_path, preview_dir=None, samples=96, fast=False, angles=None):
        for o, _, _ in self.parts:
            apply_transform(o)
        for o, _ in self.lod1_extra:
            apply_transform(o)
        # trunks, roots and footings are cut at the ground so nothing hangs below it
        for o in [o for o, _, k in self.parts if k == "solid"] + [o for o, k in self.lod1_extra if k == "solid"]:
            for v in o.data.vertices:
                if v.co.z < GROUND_CLIP:
                    v.co.z = GROUND_CLIP
        solids = [(o, m) for o, m, k in self.parts if k == "solid"]
        cards = [(o, m) for o, m, k in self.parts if k == "card"]
        if os.environ.get("ART_DEBUG"):
            per = {}
            for o, m, k in self.parts:
                key = o.name.split(".")[0] + ":" + str(m)
                per[key] = per.get(key, 0) + tri_count(o)
            print("PARTS " + json.dumps(dict(sorted(per.items(), key=lambda kv: -kv[1]))))

        lod0_tris = sum(tri_count(o) for o, _, _ in self.parts)
        target = int(lod0_tris * self.lod1_ratio)

        # LOD1 copies are made before the LOD0 parts are joined.
        l1_cards = [lod.make_lod1(cards, 0, "LOD1_cards")] if any(m != "drop" for _, m in cards) else []
        l1_cards += [o for o, k in self.lod1_extra if k == "card"]
        l1_cards = self._join(l1_cards, "LOD1_cards")
        card_tris = tri_count(l1_cards) if l1_cards else 0
        extra_solid = [o for o, k in self.lod1_extra if k == "solid"]
        solid_target = max(64, target - card_tris - sum(tri_count(o) for o in extra_solid))
        l1_solid = [lod.make_lod1(solids, solid_target, "LOD1_solid")] if any(m != "drop" for _, m in solids) else []
        l1_solid = self._join(l1_solid + extra_solid, "LOD1_solid")

        l0_solid = self._join([o for o, _ in solids], "LOD0_solid")
        l0_cards = self._join([o for o, _ in cards], "LOD0_cards")

        t0 = time.time()
        if fast:
            bake.flat_ao([o for o in (l0_solid, l1_solid) if o])
        else:
            if l0_solid:
                bake.bake_ao([l0_solid], distance=self.ao_distance, floor=self.ao_floor, samples=samples,
                             hide=[o for o in (l1_solid, l1_cards) if o])
            if l1_solid:
                bake.bake_ao([l1_solid], distance=self.ao_distance, floor=self.ao_floor, samples=samples,
                             hide=[o for o in (l0_solid, l0_cards) if o])
        bake_s = time.time() - t0

        lod0 = self._join([l0_solid, l0_cards], "LOD0")
        lod1 = self._join([l1_solid, l1_cards], "LOD1")
        for o in (lod0, lod1):
            me = o.data
            me.color_attributes.active_color = me.color_attributes[bake.AO_ATTR]
            me.color_attributes.render_color_index = me.color_attributes.find(bake.AO_ATTR)

        tris = {"LOD0": tri_count(lod0), "LOD1": tri_count(lod1)}
        root = bpy.data.objects.new(self.name, None)
        bpy.context.scene.collection.objects.link(root)
        for o in (lod0, lod1):
            o.parent = root
        used = sorted({m.name for o in (lod0, lod1) for m in o.data.materials if m is not None})
        root["prop"] = self.name
        root["budget"] = self.budget
        root["triangles"] = tris
        root["tint"] = [m for m in TINT_SLOTS if m in used]
        if self.tile:
            root["tile"] = self.tile
        for k, v in self.extras.items():
            root[k] = v

        export.export_glb(out_path, root)

        self.stats = {"prop": self.name, "triangles": tris, "budget": self.budget,
                      "bake_seconds": round(bake_s, 2), "bounds": export.bounds([lod0]),
                      "materials": used}
        if preview_dir:
            t1 = time.time()
            # lib/preview.py lights vehicles (mostly dark paint) brightly; light concrete and
            # white paint clip under it, so props render a little darker
            bpy.context.scene.view_settings.exposure = self.preview_exposure
            framing = dict(self.stats["bounds"])
            framing["size"] = [x * self.preview_zoom for x in framing["size"]]
            preview.render(self.name, preview_dir, [lod0], self.preview_paint, framing,
                           angles=angles or list(self.preview_angles))
            self.stats["preview_seconds"] = round(time.time() - t1, 2)
        print("STATS " + json.dumps(self.stats))
        return self.stats


def to_gltf(p):
    """Blender (x, y, z) -> glTF (x, z, -y)."""
    return [round(p[0], 4), round(p[2], 4), round(-p[1], 4)]


def setup():
    prop_materials.install()
