"""Shared Blender library for the game's vehicle models.

Run through `node art/build.mjs [kind ...]`, which calls
`blender --background --factory-startup --python art/blender/run.py -- ...`
for each kind and then optimises the result with gltf-transform.

VEHICLE CONTRACT (the runtime is written against this; do not change it
without changing the runtime and tests/art-models.mjs)

File
  public/models/vehicles/<kind>.glb, one per key of TD_VEHICLE_SPECS
  (src/topdown/TopDownTypes.ts). Overall bounds must match the spec length
  and width within 5 percent, height within 5 percent (two-wheelers: the
  rider may reach 1.75 m).

Space
  Metres. In Blender the front points to +Y and Z is up, so in the glTF the
  front is -Z and +Y is up. Origin on the ground plane under the centre of
  the footprint. The vehicle's left is -X in both.

Imported cars (art/sources.json, lib/imported.py)
  Converted from downloaded models, so they also have: mirrors outside the spec
  width, LOD2 for the far distance, midwheel_<pos> wheels to go with LOD1, up to
  60k triangles, textures packed in atlases (atlas_*), source materials (src_*)
  and slots that keep their own texture or tint (slot_head@atlas).

Nodes
  <kind>      root node, extras { "kind": "<kind>", "triangles": {LOD0, LOD1, wheels} }
  LOD0        full detail body (everything except wheels), one mesh
  LOD1        about 20 to 25 percent of LOD0 triangles, for distance
  wheel_<pos> one node per wheel or dual-wheel set (FL, FR, RL, RR, R2L ...).
              Node origin is the axle centre, rotation identity, so the
              runtime spins it about its local X axis. Extras
              { "steer": bool, "radius": metres }. Wheel meshes are part of
              the file. After meshopt quantisation a wheel node may carry a
              uniform scale and a translation offset along X only, so the
              runtime should only write rotation on wheel nodes.

Budgets (LOD0 triangles, wheels excluded)
  cars 12k, two-wheelers with rider 10k, auto rickshaw 10k, buses and trucks 20k.

Materials (matched by name at runtime)
  Slot materials, base colour replaced per instance at runtime:
    slot_paint, slot_helmet, slot_jacket, slot_brake, slot_blinkL,
    slot_blinkR, slot_head (lamps glow when on).
  Fixed materials keep their glTF PBR values: glass, chrome, rubber,
    trim_black, plastic_grey, interior, plate, plus the extras in
    materials.FIXED (alloy, lamp_clear, cargo_wood ...).

Ambient occlusion
  Baked with Cycles into the colour attribute "AO", exported as COLOR_0 on
  LOD0, LOD1 and wheels. Remapped to [AO_FLOOR, 1] so creases never go black.
  The runtime multiplies it into the base colour.

A vehicle script (art/blender/vehicles/<kind>.py) defines
  KIND = "<kind>"
  def build(v: Vehicle) -> None
and adds parts with v.body(obj, lod1="keep"|"decimate"|"drop"|<ratio>) and
v.wheel("FL", obj, steer=True, radius=r). Everything else (bake, join, LOD1,
export, previews) is done by run.py. LOD1 is decimated part by part (see lod.py):
if the build reports LOD1 above about 25 percent, flag small details 'drop'.
Thin extrusions and humped lofts (canopies, tarps) should be 'keep', since
edge collapse throws their vertices outward.
"""

from .core import *  # noqa: F401,F403
from .shapes import *  # noqa: F401,F403
from .materials import get_material, SLOTS, FIXED  # noqa: F401
from .wheels import make_wheel, tyre_radius  # noqa: F401
from .vehicle import Vehicle  # noqa: F401
from . import car  # noqa: F401
