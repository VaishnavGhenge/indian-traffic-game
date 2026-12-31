"""Ferrari 488 Pista (2019), from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "ferrari"


SOURCE = Source(
    name="ferrari",
    interior=r"interior|Interior|color1|COL_INT|engine|M_0021|M_0137",
    tiles={r"Lights": 768, r"Wheel": 384},
    rules=[
        (r"Paint1", None, "slot_paint"),
        (r"GlassAmber", None, "blink"),
        (r"Lights", lambda x, y, z: y > 1.3 and abs(x) > 0.79, "blink@tex"),
        (r"Lights", lambda x, y, z: y > 1.3, "slot_head@tex"),
        (r"Lights", lambda x, y, z: y < -1.5, "slot_brake@tex"),
        (r"GlassRed", None, "slot_brake@0.65"),
    ],
)


def build(v):
    build_source(v, SOURCE)
