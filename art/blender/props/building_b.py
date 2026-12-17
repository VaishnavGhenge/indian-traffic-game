"""Three-storey roadside building (G+2): three shops (one open with stock on the shelves),
two floors of windows with sunshades, stair room on the roof with the water tank on top."""

from lib.prop_buildings import Shophouse

NAME = "building_b"
BUDGET = 5000


def build(p):
    Shophouse(p, width=8.8, depth=11.0, shops=["open", "closed", "closed"],
              uppers=[["window", "window", "window"], ["window", "balcony", "window"]], seed=12,
              side_mat="plaster", paint="#a8c6a0", mumty=True).build()
