"""Lamborghini Aventador SVJ, from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "lambo"


SOURCE = Source(
    name="lambo",
    interior=r"in:int[A-Z]",
    rules=[
        (r"CARROSSERIE", None, "slot_paint"),
        (r"GlassRedLights", None, "slot_brake"),
        (r"Material\.004|MetalRedEngine", None, "tail_red"),
        (r"GlassOrangeLights", None, "blink"),
        (r"GlassWhite", None, "lamp_clear"),
        (r"LightEmissiveWhite|HdLightsLens", None, "slot_head"),
    ],
)


def build(v):
    build_source(v, SOURCE)
