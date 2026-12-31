"""Tata Nano, from a downloaded model: see art/sources.json."""

from lib.imported import Source, build as build_source

KIND = "nano"


SOURCE = Source(
    name="nano", yaw=-90.0, width=0.89, body_tris=48000,
    interior=r"lether|wood|sedacky|kuze|perfored|carpet|speaker|plastic_mat_red|radio|klima|displ",
    rules=[
        (r"carpaint", None, "slot_paint"),
        (r"chrome_orage", None, "blink"),
        (r"chrome_red", lambda x, y, z: z < 0.93 and abs(x) > 0.53, "blink"),
        (r"chrome_red", None, "slot_brake"),
        (r"chrome$|chrome\.", lambda x, y, z: y > 1.0 and abs(x) > 0.29 and z > 0.68, "slot_head"),
    ],
)


def build(v):
    build_source(v, SOURCE)
