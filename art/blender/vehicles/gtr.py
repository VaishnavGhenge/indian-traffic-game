"""Nissan GT-R (2013), from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "gtr"


SOURCE = Source(
    name="gtr",
    interior=r"internal",
    tiles={r"phong5": 768, r"in:material": 512},
    rules=[
        (r"CarPaint", None, "slot_paint"),
        (r"in:plate", None, "plate"),
        (r"phong5", lambda x, y, z: y > 1.4 and abs(x) > 0.79, "blink@tex"),
        (r"phong5", lambda x, y, z: y > 1.4, "slot_head@tex"),
        (r"phong5", lambda x, y, z: y < -1.4 and z < 0.76, "blink@tex"),
        (r"phong5", lambda x, y, z: y < -1.4, "slot_brake@tex"),
        (r"red_glass", None, "slot_brake@0.7"),
    ],
)


def build(v):
    build_source(v, SOURCE)
