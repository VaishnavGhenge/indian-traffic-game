"""Collects a vehicle's parts and runs the shared pipeline:
AO bake -> LOD1 -> join -> root with extras -> export -> previews."""

import json
import math
import os
import time

import bpy

from .core import apply_transform, duplicate, join, tri_count
from . import bake, lod, export, preview

BUDGET = {"imported": 60000, "car": 12000, "two_wheeler": 10000, "auto": 10000, "heavy": 20000}


class Vehicle:
    def __init__(self, kind, spec):
        self.kind = kind
        self.spec = spec or {}
        self.parts = []    # (obj, lod1 mode)
        self.wheels = []   # (position, obj)
        # Imported models bring their own LOD1 and LOD2, and light wheels to go with LOD1.
        self.lods = []
        self.mid_wheels = []
        self.ao_distance = 0.5
        self.ao_floor = 0.32
        self.lod1_ratio = 0.22
        self.preview_paint = None
        # opt-in: fn(part name) -> True for thin overlay parts that must not occlude the
        # body in the AO bake (see bake.bake_ao overlays)
        self.ao_overlay = None
        self.stats = {}

    # dimensions from TD_VEHICLE_SPECS (passed in by build.mjs)
    @property
    def L(self):
        return self.spec.get("length")

    @property
    def W(self):
        return self.spec.get("width")

    @property
    def H(self):
        return self.spec.get("height")

    @property
    def budget(self):
        s = self.spec
        if s.get("isTwoWheeler"):
            return BUDGET["two_wheeler"]
        if s.get("isHeavy"):
            return BUDGET["heavy"]
        if self.mid_wheels:
            return BUDGET["imported"]
        if self.kind == "auto":
            return BUDGET["auto"]
        return BUDGET["car"]

    def body(self, obj, lod1="decimate"):
        """lod1: 'decimate' (simplified into LOD1), 'keep' (copied as is), 'drop' (LOD0 only),
        or a float: decimate this part with that fixed ratio."""
        assert lod1 in ("decimate", "keep", "drop") or (isinstance(lod1, float) and 0 < lod1 <= 1)
        self.parts.append((obj, lod1))
        return obj

    def wheel(self, pos, obj, steer=False):
        obj.name = f"wheel_{pos}"
        obj.data.name = f"wheel_{pos}"
        obj["steer"] = bool(steer)
        self.wheels.append((pos, obj))
        return obj

    def finish(self, out_path, preview_dir=None, samples=96, fast=False, angles=None):
        for o, _ in self.parts:
            apply_transform(o)
        wheels = [o for _, o in self.wheels]
        if os.environ.get("ART_DEBUG"):
            per = {}
            for o, m in self.parts:
                key = o.name.split(".")[0].removesuffix("_m") + ":" + str(m)
                per[key] = per.get(key, 0) + tri_count(o)
            print("PARTS " + json.dumps(dict(sorted(per.items(), key=lambda kv: -kv[1]))))

        lod0_tris = sum(tri_count(o) for o, _ in self.parts)
        lods = self.lods or [lod.make_lod1(self.parts, int(lod0_tris * self.lod1_ratio))]
        mids = self.mid_wheels

        # Cycles bakes object by object, so join the parts first (one BVH build).
        overlay = None
        if self.ao_overlay is not None and not fast:
            solid = [o for o, _ in self.parts if not self.ao_overlay(o.name)]
            thin = [o for o, _ in self.parts if self.ao_overlay(o.name)]
            bodies = [join(solid, "LOD0")]
            overlay = join(thin, "LOD0_overlay") if thin else None
        else:
            bodies = [join([o for o, _ in self.parts], "LOD0")]

        t0 = time.time()
        if fast:
            bake.flat_ao(bodies + lods + wheels + mids)
        else:
            common = dict(distance=self.ao_distance, floor=self.ao_floor, samples=samples)
            bake.bake_ao(bodies, extra_occluders=wheels, hide=lods + mids, overlays=[overlay] if overlay else (), **common)
            for one in lods:
                rest = [o for o in lods if o is not one]
                bake.bake_ao([one], extra_occluders=wheels, hide=bodies + rest + mids, **common)
            wheel_kw = dict(distance=min(0.25, self.ao_distance), floor=0.45, samples=samples, ground=False)
            bake.bake_ao(wheels, hide=bodies + lods + mids, **wheel_kw)
            if mids:
                bake.bake_ao(mids, hide=bodies + lods + wheels, **wheel_kw)
        bake_s = time.time() - t0
        if overlay is not None:
            bodies = [join([bodies[0], overlay], "LOD0")]

        lod0 = bodies[0]
        lod0.data.name = "LOD0"
        lod0_tris = tri_count(lod0)
        counts = {o.name: tri_count(o) for o in lods}
        wheel_tris = sum(tri_count(o) for o in wheels)

        root = bpy.data.objects.new(self.kind, None)
        bpy.context.scene.collection.objects.link(root)
        for o in [lod0, *lods, *wheels, *mids]:
            o.parent = root
        root["kind"] = self.kind
        root["triangles"] = {"LOD0": lod0_tris, **counts, "wheels": wheel_tris}

        export.export_glb(out_path, root)

        self.stats = {
            "kind": self.kind,
            "triangles": {"LOD0": lod0_tris, **counts, "wheels": wheel_tris},
            "budget": self.budget,
            "bake_seconds": round(bake_s, 2),
            "bounds": export.bounds([lod0] + wheels),
        }
        if preview_dir:
            t1 = time.time()
            paint = self.preview_paint or (self.spec.get("colors") or ["#c0c4c8"])[0]
            preview.render(self.kind, preview_dir, [lod0] + wheels, paint, self.stats["bounds"],
                           angles=angles)
            self.stats["preview_seconds"] = round(time.time() - t1, 2)
        print("STATS " + json.dumps(self.stats))
        return self.stats
