"""Maruti Suzuki Swift (2021), from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "swift"


SOURCE = Source(
    name="swift",
    max_height=1.56,
    interior=r"Dash_|Roof_(Black|Beige|Chrome|Metal|Plastic|pedal|Seat)|roof_Carpet|Door_|Console_|SW_|Seat|Sticker|Ornamelta|in:material",
    tiles={r"HeadLight|R_Light_Metal": 512},
    rules=[
        (r"CarPaint_2|Door_carPaint", None, "slot_paint"),
        (r"HeadLight", lambda x, y, z: abs(x) > 0.86, "blink@tex"),
        (r"HeadLight", lambda x, y, z: y > 1.3 and 0.6 < z < 0.95 and abs(x) > 0.4, "slot_head@tex"),
        (r"Orange_glass", None, "blink"),
        (r"R_Light_Metal", lambda x, y, z: z < 0.87 and abs(x) > 0.6, "blink@tex"),
        (r"R_Light_Metal", None, "slot_brake@tex"),
        (r"Red_Glass", None, "slot_brake@0.45"),
    ],
)


def build(v):
    build_source(v, SOURCE)
