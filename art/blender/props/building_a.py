"""Two-storey roadside shophouse (G+1): two shops, one shuttered and one half open,
a balcony and a window upstairs, exposed brick side walls, water tank on a stand."""

from lib.prop_buildings import Shophouse

NAME = "building_a"
BUDGET = 5000


def build(p):
    Shophouse(p, width=6.6, depth=9.0, shops=["closed", "half"], uppers=[["balcony", "window"]], seed=11,
              side_mat="brick", paint="#e6cf86").build()
