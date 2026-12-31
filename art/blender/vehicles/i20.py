"""Hyundai i20 N Rally1, from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "i20"


SOURCE = Source(
    name="i20",
    drop=r"none$|CAR_METAL",
    max_height=1.52,
    body_tris=46000,
    atlas=2048,
    interior=r"cockpit|cabin2|internal2|dials|puma_main|engine",
    tiles={r"external_car_paint": 1400, r"external_dynamic": 640, r"external_wing": 512},
    rules=[
        (r"external_dynamic", lambda x, y, z: y > 1.38 and z > 0.6 and abs(x) > 0.72, "blink@tex"),
        (r"external_dynamic", lambda x, y, z: y > 1.38 and z > 0.6 and abs(x) > 0.35, "slot_head@tex"),
        (r"external_dynamic", lambda x, y, z: y < -1.38 and z > 0.7 and abs(x) > 0.74, "blink@tex"),
        (r"external_dynamic", lambda x, y, z: y < -1.38 and z > 0.7, "slot_brake@tex"),
    ],
)


def build(v):
    build_source(v, SOURCE)
