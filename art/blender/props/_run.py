"""Entry point: blender --background --factory-startup --python art/blender/props/_run.py --
    --name neem_tree --out /tmp/neem_tree.glb [--previews art/previews/props] [--samples 96] [--fast]"""

import argparse
import importlib
import os
import sys

# keep __pycache__ out of the repo
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import lib  # noqa: E402
from lib import prop_materials  # noqa: E402
from lib.props import Prop  # noqa: E402


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--previews", default="")
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--blend", default="", help="also save the built scene as .blend (debugging)")
    ap.add_argument("--fast", action="store_true", help="skip the AO bake (flat AO) for quick looks")
    ap.add_argument("--angles", default="", help="comma list of preview angles")
    a = ap.parse_args(argv)

    lib.reset_scene()
    mod = importlib.import_module(f"props.{a.name}")
    assert mod.NAME == a.name, f"{a.name}.py declares NAME = {mod.NAME!r}"
    for name, params in getattr(mod, "MATERIALS", {}).items():
        prop_materials.define(name, **params)
    prop_materials.install()
    p = Prop(a.name, mod.BUDGET)
    mod.build(p)
    if a.blend:
        import bpy
        bpy.ops.wm.save_as_mainfile(filepath=a.blend)
    p.finish(a.out, a.previews or None, samples=a.samples, fast=a.fast,
             angles=[x for x in a.angles.split(",") if x] or None)


try:
    main()
except Exception:
    import traceback
    traceback.print_exc()
    sys.exit(1)
