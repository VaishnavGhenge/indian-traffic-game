"""Porsche 911 GT3 (992), from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "porsche"


SOURCE = Source(
    name="porsche",
    interior=r"InteriorA|InteriorTilli|ManufacturerP",
    tiles={r"LightA": 768, r"Wheel1A": 512, r"BadgeA": 256, r"Coloured": 512},
    rules=[
        (r"2022Paint_", None, "slot_paint"),
        (r"LightA", lambda x, y, z: abs(x) > 0.85, "blink@tex"),
        (r"LightA", lambda x, y, z: y > 1.9, "blink@tex"),
        (r"LightA", lambda x, y, z: y > 1.3, "slot_head@tex"),
        (r"LightA", lambda x, y, z: y < -1.3 and abs(x) > 0.72, "blink@tex"),
        (r"LightA", lambda x, y, z: y < -1.3, "slot_brake@tex"),
        (r"RED_GLASS", None, "slot_brake@0.4"),
    ],
)


def build(v):
    build_source(v, SOURCE)
