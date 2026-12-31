"""Red Bull RB19 (2023), from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "f1"


SOURCE = Source(
    name="f1",
    tile=2040,
    body_tris=60000, wheel_tris=4000, lod1_tris=14000, lod2_tris=3600,
    rules=[
        # The rain light on the crash structure is the only lamp a Formula 1 car has.
        (r"Full_Body", lambda x, y, z: y < -2.35 and abs(x) < 0.07 and 0.28 < z < 0.46, "slot_brake"),
    ],
)


def build(v):
    build_source(v, SOURCE)
