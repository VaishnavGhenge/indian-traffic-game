"""Entry point: blender --background --factory-startup --python art/blender/run.py --
    --kind swift --out /tmp/swift.glb [--previews art/previews] [--spec '{...}'] [--samples 96]"""

import argparse
import importlib
import json
import os
import sys

# keep __pycache__ out of the repo
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import lib  # noqa: E402


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--kind", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--previews", default="")
    ap.add_argument("--spec", default="{}")
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--blend", default="", help="also save the built scene as .blend (debugging)")
    ap.add_argument("--fast", action="store_true", help="skip the AO bake (flat AO) for quick looks")
    ap.add_argument("--angles", default="", help="comma list of preview angles (default all)")
    a = ap.parse_args(argv)

    lib.reset_scene()
    mod = importlib.import_module(f"vehicles.{a.kind}")
    v = lib.Vehicle(a.kind, json.loads(a.spec))
    mod.build(v)
    if a.blend:
        import bpy
        bpy.ops.wm.save_as_mainfile(filepath=a.blend)
    v.finish(a.out, a.previews or None, samples=a.samples, fast=a.fast,
             angles=[x for x in a.angles.split(",") if x] or None)


try:
    main()
except Exception:
    import traceback
    traceback.print_exc()
    sys.exit(1)
