"""Narrow shophouse still being built upwards, as so many are: one open shop, a finished
first floor, and a second floor that is only RCC columns with rebar and part brick walls."""

from lib.prop_buildings import Shophouse

NAME = "building_c"
BUDGET = 5000


def build(p):
    Shophouse(p, width=5.2, depth=9.5, shops=["open"], uppers=[["window"], ["wall"]], seed=13,
              side_mat="brick", paint="#e8a68c", tank=True, open_top=True, rebar=False).build()
