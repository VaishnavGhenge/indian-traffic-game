"""Toyota Fortuner Legender (2020), from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "fortuner"


SOURCE = Source(
    name="fortuner",
    drop=r"edge_color|in:material$",
    rules=[
        (r"parts16SG|pPlane13SG", None, "slot_paint"),
        (r"front_reflectorSG", lambda x, y, z: y > 1.5 and z > 0.88 and abs(x) > 0.4, "slot_head"),
        (r"front_button1SG", lambda x, y, z: y > 1.9 and z < 0.6, "blink"),
        (r"front_cover_partSG", lambda x, y, z: y < -1.9 and 1.12 < z < 1.19, "blink"),
        (r"polySurface3216SG", None, "slot_brake@0.75"),
    ],
)


def build(v):
    build_source(v, SOURCE)
