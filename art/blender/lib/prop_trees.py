"""Broadleaf tree builder shared by neem, banyan and gulmohar: a seeded branching
skeleton turned into bark tubes, plus alpha leaf cards at the branch ends."""

import math
from dataclasses import dataclass, field

import numpy as np
from mathutils import Vector

from .core import join
from .prop_shapes import tube, card_quads, canopy_normals, canopy_ao, fit_inside, frames


@dataclass
class Branch:
    pts: list
    radii: list
    level: int
    children: list = field(default_factory=list)

    def at(self, t):
        """Point, direction and radius at parameter t (0..1) along the branch."""
        n = len(self.pts) - 1
        x = min(max(t, 0.0), 1.0) * n
        i = min(int(x), n - 1)
        f = x - i
        p = self.pts[i].lerp(self.pts[i + 1], f)
        d = (self.pts[i + 1] - self.pts[i]).normalized()
        r = self.radii[i] + (self.radii[i + 1] - self.radii[i]) * f
        return p, d, r


def _dir(az, el):
    """Direction from azimuth and elevation above the horizon (radians)."""
    return Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))


def limb(rng, start, d0, length, r0, r1, segs, bend_up=0.0, droop=0.0, wobble=0.08, level=1):
    """A curved branch: starts along d0, bends towards +Z by bend_up and down by droop
    (both per unit length, as direction change), with small random wobble."""
    pts, radii = [Vector(start)], []
    d = Vector(d0).normalized()
    step = length / segs
    for k in range(segs):
        t = (k + 1) / segs
        d = (d + Vector((0, 0, bend_up - droop * t)) * step
             + Vector(rng.normal(0, wobble, 3)) * step).normalized()
        pts.append(pts[-1] + d * step)
    radii = [r0 + (r1 - r0) * (k / segs) ** 0.9 for k in range(segs + 1)]
    return Branch(pts, radii, level)


@dataclass
class TreeSpec:
    seed: int
    trunk_h: float           # height where the trunk splits
    trunk_r: float           # radius at breast height
    lean: float = 0.03
    limbs: int = 5
    limb_len: tuple = (3.0, 4.0)
    limb_el: tuple = (35, 60)      # elevation above horizon, degrees
    limb_bend: float = 0.05
    limb_droop: float = 0.0
    twigs: tuple = (3, 4)          # secondary branches per limb
    twig_len: tuple = (1.4, 2.2)
    twig_el: tuple = (10, 45)
    twig_droop: float = 0.0
    leader: bool = True            # trunk continues up as a limb
    card: float = 1.3              # leaf card size, metres
    card_aspect: float = 1.0       # card width / height
    cards_per_twig: int = 9
    cards_per_limb_tip: int = 6
    bloom_cards: int = 0           # extra flower cards spread over the crown top
    sides: tuple = (8, 5, 3)
    limb_segs: int = 5
    twig_segs: int = 2
    card_jitter: float = 0.35      # leaf clusters scatter this far around their twig point
    card_grid: tuple = (2, 2)
    card_cells: tuple = ((0, 0), (1, 0), (0, 1), (1, 1))
    flare: float = 0.45
    lod1_cards: float = 0.22       # share of card positions kept for the LOD1 canopy
    lod1_card_scale: float = 1.9


class Tree:
    def __init__(self, spec):
        self.s = spec
        self.rng = np.random.default_rng(spec.seed)
        self.trunk = None
        self.limbs = []
        self.twigs = []
        self.extra = []    # additional branches (aerial roots etc.) as (Branch, sides, lod1 mode)

    # ------------------------------------------------------------ skeleton

    def grow(self):
        s, rng = self.s, self.rng
        lean_az = rng.uniform(0, 2 * math.pi)
        top = Vector((math.cos(lean_az) * s.lean * s.trunk_h, math.sin(lean_az) * s.lean * s.trunk_h, s.trunk_h))
        tr = limb(rng, (0, 0, 0), top.normalized(), s.trunk_h * 1.02, s.trunk_r * 1.05, s.trunk_r * 0.72,
                  6, wobble=0.05, level=0)
        tr.pts[0] = Vector((0, 0, -0.05))
        self.trunk = tr
        n = s.limbs
        az0 = rng.uniform(0, 2 * math.pi)
        for i in range(n):
            if s.leader and i == 0:
                az, el = lean_az, math.radians(rng.uniform(70, 82))
            else:
                az = az0 + 2 * math.pi * i / n + rng.uniform(-0.35, 0.35)
                el = math.radians(rng.uniform(*s.limb_el))
            t0 = rng.uniform(0.78, 0.97)
            p, _, r = tr.at(t0)
            L = rng.uniform(*s.limb_len)
            br = limb(rng, p - _dir(az, el) * r * 0.5, _dir(az, el), L, r * rng.uniform(0.62, 0.78), 0.05, s.limb_segs,
                      bend_up=s.limb_bend, droop=s.limb_droop, wobble=0.12, level=1)
            self.limbs.append(br)
            for j in range(int(rng.integers(s.twigs[0], s.twigs[1] + 1))):
                t = rng.uniform(0.35, 0.92)
                q, d, rq = br.at(t)
                taz = math.atan2(d.y, d.x) + rng.choice([-1, 1]) * rng.uniform(0.5, 1.3)
                tel = math.radians(rng.uniform(*s.twig_el))
                tl = rng.uniform(*s.twig_len) * (1.15 - 0.4 * t)
                tw = limb(rng, q, (_dir(taz, tel) + d * 0.3).normalized(), tl, max(0.025, rq * 0.7), 0.012, s.twig_segs,
                          bend_up=0.04, droop=s.twig_droop, wobble=0.15, level=2)
                self.twigs.append(tw)
        return self

    # ------------------------------------------------------------ geometry

    def _flare(self, ring_count):
        s = self.s
        lobes = self.rng.uniform(0, 2 * math.pi)

        def f(i, k):
            t = i / max(ring_count - 1, 1)
            a = 2 * math.pi * k / s.sides[0] + lobes
            return 1.0 + s.flare * max(0.0, 1 - t * 4) ** 2 * (1 + 0.6 * math.cos(3 * a))
        return f

    def wood(self, p, lod1_twigs="drop"):
        """Bark tubes. Trunk and limbs are decimated into LOD1, twigs are dropped."""
        s = self.s
        tr = self.trunk
        trunk = tube("trunk", tr.pts, tr.radii, sides=s.sides[0], mat="bark", cap_end=True,
                     flare=self._flare(len(tr.pts)))
        p.solid(trunk, lod1="decimate")
        limbs = [tube(f"limb{i}", b.pts, b.radii, sides=s.sides[1], mat="bark", uv_around=0.4, uv_up=0.8)
                 for i, b in enumerate(self.limbs)]
        p.solid(join(limbs, "limbs"), lod1="decimate")
        if self.twigs:
            twigs = [tube(f"twig{i}", b.pts, b.radii, sides=s.sides[2], mat="bark", uv_around=0.3, uv_up=0.6)
                     for i, b in enumerate(self.twigs)]
            p.solid(join(twigs, "twigs"), lod1=lod1_twigs)
        for i, (b, sides, mode) in enumerate(self.extra):
            p.solid(tube(f"extra{i}", b.pts, b.radii, sides=sides, mat="bark", uv_around=0.3, uv_up=0.8), lod1=mode)

    def leaf_points(self):
        """(position, branch direction) for leaf clusters: along the outer part of every
        twig and at limb tips."""
        s, rng = self.s, self.rng
        out = []
        for tw in self.twigs:
            for k in range(s.cards_per_twig):
                t = 0.25 + 0.75 * (k + rng.uniform(0, 1)) / s.cards_per_twig
                q, d, _ = tw.at(t)
                out.append((q + Vector(rng.normal(0, s.card_jitter, 3)), d))
        for br in self.limbs:
            for k in range(s.cards_per_limb_tip):
                q, d, _ = br.at(rng.uniform(0.45, 1.0))
                out.append((q + Vector(rng.normal(0, s.card_jitter, 3)), d))
        return out

    def crown(self, pts):
        P = np.array([[q.x, q.y, q.z] for q, _ in pts])
        lo, hi = P.min(0), P.max(0)
        c = (lo + hi) / 2
        r = np.maximum((hi - lo) / 2 + self.s.card * 0.45, 0.5)
        return Vector(c), Vector(r)

    def _card(self, q, d, centre, size):
        rng = self.rng
        o = (q - centre)
        o = o.normalized() if o.length > 1e-6 else Vector((0, 0, 1))
        up = (d * 0.55 + o * 0.45 + Vector((0, 0, 0.3)) + Vector(rng.normal(0, 0.25, 3))).normalized()
        nrm = (o + Vector(rng.normal(0, 0.3, 3))).normalized()
        cells = self.s.card_cells
        return dict(pos=q, up=up, normal=nrm, h=size, w=size * self.s.card_aspect,
                    cell=cells[int(rng.integers(len(cells)))], flip=bool(rng.integers(2)), pivot=0.12)

    def leaves(self, p, mat="slot_foliage"):
        s, rng = self.s, self.rng
        pts = self.leaf_points()
        centre, radii = self.crown(pts)
        cards = [self._card(q, d, centre, s.card * rng.uniform(0.8, 1.2)) for q, d in pts]
        obj = card_quads("leaves", cards, mat, grid=s.card_grid)
        canopy_normals(obj, centre, radii, blend=0.75)
        canopy_ao(obj, centre, radii)
        p.cards(obj, lod1="drop")
        # LOD1: a sparser canopy of larger cards
        keep = [pt for pt in pts if rng.random() < s.lod1_cards]
        cards1 = [self._card(q, d, centre, s.card * s.lod1_card_scale * rng.uniform(0.9, 1.1)) for q, d in keep]
        obj1 = card_quads("leaves_lod1", cards1, mat, grid=s.card_grid)
        fit_inside(obj1, [obj], centre)
        canopy_normals(obj1, centre, radii, blend=0.8)
        canopy_ao(obj1, centre, radii)
        p.lod1_cards(obj1)
        self.centre, self.radii, self.leaf_obj = centre, radii, obj
        return centre, radii

    def blooms(self, p, count, size, mat="slot_bloom", lod1_share=0.3):
        """Flower cards on the upper, outer part of the crown (gulmohar)."""
        rng = self.rng
        c, r = self.centre, self.radii
        cards, cards1 = [], []
        for k in range(count):
            az = rng.uniform(0, 2 * math.pi)
            el = math.radians(rng.uniform(-5, 80))
            u = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
            q = c + Vector((u.x * r.x, u.y * r.y, u.z * r.z)) * rng.uniform(0.72, 0.95)
            up = (u + Vector((0, 0, 0.6)) + Vector(rng.normal(0, 0.3, 3))).normalized()
            nrm = (u + Vector(rng.normal(0, 0.4, 3))).normalized()
            card = dict(pos=q, up=up, normal=nrm, h=size * rng.uniform(0.85, 1.2), w=size, cell=(0, 0),
                        flip=bool(rng.integers(2)), pivot=0.3)
            cards.append(card)
            if rng.random() < lod1_share:
                cards1.append({**card, "h": card["h"] * 1.5, "w": card["w"] * 1.5})
        obj = card_quads("blooms", cards, mat, grid=(1, 1))
        canopy_normals(obj, c, r, blend=0.7)
        canopy_ao(obj, c, r, floor=0.6)
        p.cards(obj, lod1="drop")
        obj1 = card_quads("blooms_lod1", cards1, mat, grid=(1, 1))
        fit_inside(obj1, [obj, self.leaf_obj], c)
        canopy_normals(obj1, c, r, blend=0.7)
        canopy_ao(obj1, c, r, floor=0.6)
        p.lod1_cards(obj1)
