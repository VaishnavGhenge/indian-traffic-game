"""Hyundai Creta (2020), from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "creta"


SOURCE = Source(
    name="creta",
    interior=r"inner_map|chair_map|door_map",
    tiles={r"lights": 768},
    rules=[
        (r"carpaint", None, "slot_paint"),
        (r"lights", lambda x, y, z: abs(x) < 0.25 and (y > 2.14 if y > 0 else 0.7 < z < 0.9), "plate"),
        (r"lights", lambda x, y, z: y > 1.7 and abs(x) > 0.55 and z < 0.5, "blink@tex"),
        (r"lights", lambda x, y, z: y > 1.7 and abs(x) > 0.55, "slot_head@tex"),
        (r"lights", lambda x, y, z: y < -1.7 and abs(x) > 0.5 and z < 0.6, "blink@tex"),
        (r"lights", lambda x, y, z: y < -1.7, "slot_brake@tex"),
    ],
)


def build(v):
    build_source(v, SOURCE)
