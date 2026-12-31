"""BMW M5 CS (2022), from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "m5"


SOURCE = Source(
    name="m5cs",
    interior=r"InteriorA|InteriorTilli|EngineA|ManufacturerP",
    tiles={r"LightA": 768, r"Wheel1A": 512, r"BadgeA": 256},
    rules=[
        (r"2022Paint_", None, "slot_paint"),
        (r"LightA", lambda x, y, z: abs(x) > 0.93 and abs(y) < 1.2, "blink@tex"),
        (r"LightA", lambda x, y, z: abs(x) > 0.76 and abs(y) > 1.5, "blink@tex"),
        (r"LightA", lambda x, y, z: y > 1.5, "slot_head@tex"),
        (r"LightA", lambda x, y, z: y < -1.5, "slot_brake@tex"),
        (r"RED_GLASS", None, "slot_brake@0.4"),
    ],
)


def build(v):
    build_source(v, SOURCE)
