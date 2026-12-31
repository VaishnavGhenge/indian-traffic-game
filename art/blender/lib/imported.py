"""Turns a downloaded car model (art/sources.json) into the vehicle contract.

A vehicle script calls build(v, Source(...)). The steps, all in metres with the front at +Y:
  load      import the .glb, turn it, scale it to the spec length, weld it to one triangle mesh
  wheels    find the four tyres, move everything that turns with them to wheel nodes
  materials source materials -> slots, flat materials or tiles of one shared atlas
  cull      drop triangles that no outside viewpoint can see
  LODs      LOD0 (hero), LOD1 (traffic), LOD2 (distance), wheels in two levels
"""

import json
import math
import os
import re
import struct
from dataclasses import dataclass, field

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

from .core import tri_count
from .materials import SLOTS, get_material

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
MODELS = os.path.join(ROOT, "art", "studio", "models")


@dataclass
class Source:
    name: str                      # art/studio/models/<name>/<name>.glb
    # (material regex, test(x, y, z) or None, target); the first match wins. A target is a
    # material name, None (left out), "blink" (left or right by side), "<slot>@tex" (keeps the
    # source texture, tinted by the lamp) or "<slot>@<alpha>" (a see-through lens).
    rules: list = field(default_factory=list)
    yaw: float = 180.0
    drop: str = r"$^"              # materials left out
    drop_objects: str = r"$^"
    static: str = r"[Cc]alip"      # inside a wheel, but does not turn with it
    interior: str = r"$^"          # gets its own small share of the triangles
    glass: str = r"$^"             # see-through for the visibility test, besides alpha < 1
    tiles: dict = field(default_factory=dict)  # material regex -> atlas tile size in pixels
    tile: int = 256
    atlas: int = 2048
    body_tris: int = 42000
    interior_tris: int = 5000
    wheel_tris: int = 3200
    lod1_tris: int = 10500
    lod2_tris: int = 2600
    max_height: float = 0.0        # faces above this are dropped (aerials), metres
    smooth: float = 38.0
    width: float = 1.0             # narrows a source that is modelled too wide for its length
    edit: object = None            # fn(soup) for one-off fixes before the wheels are split


BODY, INSIDE, WHEEL = 0, 1, 2


class Soup:
    """Welded triangles in numpy: verts, tris, uv per corner, material index and part per
    triangle (part: BODY, INSIDE, or WHEEL + n)."""

    def __init__(self, verts, tris, uv, mat, names, part=None):
        self.verts, self.tris, self.uv, self.mat, self.names = verts, tris, uv, mat, names
        self.part = np.zeros(len(tris), int) if part is None else part

    def take(self, keep):
        return Soup(self.verts, self.tris[keep], self.uv[keep], self.mat[keep], self.names, self.part[keep])

    @staticmethod
    def concat(soups):
        at = np.cumsum([0] + [len(s.verts) for s in soups])
        return Soup(np.concatenate([s.verts for s in soups]),
                    np.concatenate([s.tris + o for s, o in zip(soups, at)]),
                    np.concatenate([s.uv for s in soups]), np.concatenate([s.mat for s in soups]),
                    soups[0].names, np.concatenate([s.part for s in soups]))

    @property
    def centres(self):
        return self.verts[self.tris].mean(axis=1)

    def match(self, pattern):
        rx = re.compile(pattern)
        ok = np.array([bool(rx.search(n)) for n in self.names] or [False])
        return ok[self.mat]

    def components(self):
        """Connected component label per triangle."""
        label = np.arange(len(self.verts))
        a, b, c = self.tris.T
        while True:
            m = np.minimum(np.minimum(label[a], label[b]), label[c])
            new = label.copy()
            # Hook each vertex's root, then flatten: a few rounds even for long strips.
            for i in (a, b, c):
                np.minimum.at(new, label[i], m)
                np.minimum.at(new, i, m)
            while True:
                flat = new[new]
                if np.array_equal(flat, new):
                    break
                new = flat
            if np.array_equal(new, label):
                return label[a]
            label = new


def _path(src):
    return os.path.join(MODELS, src.name, src.name + ".glb")


def _load(src):
    path = _path(src)
    if not os.path.exists(path):
        raise FileNotFoundError(f"{path}: run node art/fetch-models.mjs {src.name}")
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.update()
    # Source names such as "chrome" must not be taken for this library's own materials.
    for m in list(bpy.data.materials):
        m.name = "in:" + m.name
    verts, tris, uvs, mats, names = [], [], [], [], []
    index = {}
    offset = 0
    turn = np.array(Matrix.Rotation(math.radians(src.yaw), 3, "Z"))
    dep = bpy.context.evaluated_depsgraph_get()
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        if re.search(src.drop_objects, o.name):
            continue
        me = o.evaluated_get(dep).to_mesh()
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        if not nt:
            continue
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        w = np.array(o.matrix_world)
        co = (co.reshape(-1, 3) @ w[:3, :3].T + w[:3, 3]) @ turn.T
        t = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("vertices", t)
        l = np.empty(nt * 3, np.int32)
        me.loop_triangles.foreach_get("loops", l)
        mi = np.empty(nt, np.int32)
        me.loop_triangles.foreach_get("material_index", mi)
        t = t.reshape(-1, 3)
        l = l.reshape(-1, 3)
        if np.linalg.det(w[:3, :3]) < 0:
            t, l = t[:, ::-1], l[:, ::-1]
        uv = np.zeros((nt, 3, 2), np.float32)
        if me.uv_layers:
            raw = np.empty(len(me.loops) * 2, np.float32)
            me.uv_layers[0].data.foreach_get("uv", raw)
            uv = raw.reshape(-1, 2)[l]
        slots = [m.name if m else "none" for m in me.materials] or ["none"]
        for n in slots:
            if n not in index:
                index[n] = len(names)
                names.append(n)
        remap = np.array([index[n] for n in slots])
        verts.append(co)
        tris.append(t + offset)
        uvs.append(uv)
        mats.append(remap[np.clip(mi, 0, len(slots) - 1)])
        offset += len(co)
    s = Soup(np.concatenate(verts), np.concatenate(tris), np.concatenate(uvs), np.concatenate(mats), names)
    for o in list(bpy.context.scene.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return s.take(~s.match(src.drop))


def _weld(s, tol):
    key = np.round(s.verts / tol).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    t = inv.reshape(-1)[s.tris]
    ok = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])
    out = Soup(s.verts[first], t[ok], s.uv[ok], s.mat[ok], s.names)
    # Exact duplicates (the same triangle twice) flicker and waste budget.
    _, uniq = np.unique(np.sort(out.tris, axis=1), axis=0, return_index=True)
    return out.take(np.sort(uniq))


def _bounds(s, mask=None):
    v = s.verts[(s.tris if mask is None else s.tris[mask]).reshape(-1)]
    return v.min(axis=0), v.max(axis=0)


def _axis(tris):
    """Rotation that turns a tyre's own axle onto X (sources often have steer or camber built in)."""
    e1, e2 = tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]
    w = np.linalg.norm(np.cross(e1, e2), axis=1)
    c = tris.mean(axis=1)
    c = c - (c * w[:, None]).sum(axis=0) / w.sum()
    _, vec = np.linalg.eigh((c * w[:, None]).T @ c)
    axis = vec[:, 0] * np.sign(vec[0, 0])
    return np.array(Vector(axis).rotation_difference(Vector((1, 0, 0))).to_matrix())


@dataclass
class Axle:
    name: str
    centre: np.ndarray
    radius: float
    half: float          # half the tyre's width
    turn: np.ndarray     # straightens the wheel


def _axles(s, comp):
    """FL, FR, RL, RR: the biggest round piece standing on the ground at each corner. Cabins
    are full of other round parts (steering wheels, window glass), hence the position tests."""
    ids, inv = np.unique(comp, return_inverse=True)
    pts = s.verts[s.tris]
    lo = np.full((len(ids), 3), np.inf)
    hi = -lo
    np.minimum.at(lo, inv, pts.min(axis=1))
    np.maximum.at(hi, inv, pts.max(axis=1))
    d = hi - lo
    ok = (abs(d[:, 1] - d[:, 2]) < 0.1 * d[:, 1]) & (d[:, 1] > 0.42) & (d[:, 1] < 0.9) & (d[:, 0] < 0.55)
    mid = (lo + hi) / 2
    size = pts.reshape(-1, 3).max(axis=0) - pts.reshape(-1, 3).min(axis=0)
    ok &= (abs(lo[:, 2]) < 0.09) & (abs(mid[:, 0]) > 0.28 * size[0]) & (abs(mid[:, 1]) > 0.18 * size[1])
    out = []
    for tag, front in (("F", True), ("R", False)):
        for side, left in (("L", True), ("R", False)):
            here = np.flatnonzero(ok & ((mid[:, 1] > 0) == front) & ((mid[:, 0] < 0) == left))
            if not len(here):
                raise ValueError(f"no {tag}{side} wheel found")
            big = here[np.argmax(d[here, 2])]
            # Tread and side walls can be separate pieces: together they give the axis and width.
            same = here[(np.hypot(*(mid[here, 1:] - mid[big, 1:]).T) < 0.03) & (d[here, 2] > 0.8 * d[big, 2])]
            tyre = pts[np.isin(inv, same)]
            turn = _axis(tyre)
            flat = tyre.reshape(-1, 3) @ turn.T
            a, b = flat.min(axis=0), flat.max(axis=0)
            out.append(Axle(tag + side, turn.T @ ((a + b) / 2), max(b[1] - a[1], b[2] - a[2]) / 2, (b[0] - a[0]) / 2, turn))
    for a, b in (out[:2], out[2:]):
        if abs(a.radius / b.radius - 1) > 0.03 or np.abs(a.centre[1:] - b.centre[1:]).max() > 0.04 or abs(a.centre[0] + b.centre[0]) > 0.06:
            raise ValueError(f"{a.name} and {b.name} do not match: {a.centre} r {a.radius:.3f}, {b.centre} r {b.radius:.3f}")
    return out


def _tag_parts(s, src, axles, comp):
    """Sets s.part and straightens the wheels. A connected piece turns with a wheel when all of
    it lies in the tyre's cylinder."""
    ids, inv = np.unique(comp, return_inverse=True)
    static = s.match(src.static)
    s.part[s.match(src.interior)] = INSIDE
    for w, ax in enumerate(axles):
        p = (s.verts[s.tris] - ax.centre) @ ax.turn.T
        inside = (np.hypot(p[..., 1], p[..., 2]).max(axis=1) <= ax.radius * 1.015) & (abs(p[..., 0]).max(axis=1) <= ax.half * 1.45)
        outside = np.zeros(len(ids), bool)
        np.logical_or.at(outside, inv, ~inside)
        here = ~outside[inv]
        v = np.unique(s.tris[here])
        s.verts[v] = (s.verts[v] - ax.centre) @ ax.turn.T + ax.centre
        fixed = np.zeros(len(ids), bool)
        np.logical_or.at(fixed, inv, static)
        s.part[here & ~fixed[inv]] = WHEEL + w


# ---------------------------------------------------------------- materials

def _principled(mat):
    if not mat or not mat.use_nodes:
        return None
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def _find_image(sock, depth=0):
    """(image, colour factor) feeding a colour socket, through the importer's mix nodes."""
    if not sock.is_linked or depth > 6:
        return None, None
    node = sock.links[0].from_node
    if node.type == "TEX_IMAGE":
        return node.image, None
    factor = None
    for i in node.inputs:
        if i.type == "RGBA" and not i.is_linked and node.type == "MIX":
            factor = tuple(i.default_value)[:3]
    for i in node.inputs:
        if i.is_linked:
            img, f = _find_image(i, depth + 1)
            if img:
                return img, f or factor
    return None, None


def _value(sock, default):
    return default if sock.is_linked else float(sock.default_value)


@dataclass
class Look:
    color: tuple
    rough: float
    metal: float
    alpha: float
    image: object = None
    cut: bool = False   # the texture's alpha cuts holes (grilles, badges)


def _file_materials(path):
    """name -> glTF material, for names used once. The importer turns vertex colours into node
    chains that hide the plain factors, so those are read from the file."""
    with open(path, "rb") as f:
        head = f.read(20)
        gltf = json.loads(f.read(struct.unpack("<I", head[12:16])[0]))
    names = [m.get("name", "") for m in gltf.get("materials", [])]
    return {"in:" + m["name"]: m for m in gltf.get("materials", []) if names.count(m.get("name", "")) == 1}


def _transformed(uv, m):
    """KHR_texture_transform (scale and offset), in Blender's bottom-up v."""
    info = (m or {}).get("pbrMetallicRoughness", {}).get("baseColorTexture", {})
    k = info.get("extensions", {}).get("KHR_texture_transform")
    if not k:
        return uv
    (sx, sy), (ox, oy) = k.get("scale", [1, 1]), k.get("offset", [0, 0])
    return np.stack([uv[..., 0] * sx + ox, 1 - ((1 - uv[..., 1]) * sy + oy)], axis=-1)


def _look(name, file):
    mat = bpy.data.materials.get(name)
    b = _principled(mat)
    if b is None:
        return Look((0.5, 0.5, 0.5), 0.6, 0.0, 1.0)
    base = b.inputs["Base Color"]
    img, factor = _find_image(base)
    color = tuple(base.default_value)[:3] if not base.is_linked else (factor or (1, 1, 1))
    a = b.inputs["Alpha"]
    if name in file:
        m = file[name]
        pbr = m.get("pbrMetallicRoughness", {})
        f = pbr.get("baseColorFactor", [1, 1, 1, 1])
        see_through = m.get("alphaMode", "OPAQUE") != "OPAQUE"
        return Look(tuple(f[:3]), pbr.get("roughnessFactor", 1.0) if not b.inputs["Roughness"].is_linked else 0.45,
                    pbr.get("metallicFactor", 1.0) if not b.inputs["Metallic"].is_linked else 0.2,
                    f[3] if see_through else 1.0, img, see_through and img is not None)
    alpha = 1.0 if a.is_linked else float(a.default_value)
    return Look(color, _value(b.inputs["Roughness"], 0.45), _value(b.inputs["Metallic"], 0.2), alpha, img, a.is_linked)


def _pixels(img, size):
    """RGBA, sRGB, row 0 at v = 0."""
    copy = img.copy()
    copy.scale(size[0], size[1])
    px = np.empty(size[0] * size[1] * 4, np.float32)
    copy.pixels.foreach_get(px)
    bpy.data.images.remove(copy)
    return px.reshape(size[1], size[0], 4)


class Atlas:
    """Tiles of the source textures, cropped to the part the model uses, in one image."""

    GUTTER = 4

    def __init__(self, size):
        self.size = size
        self.px = np.zeros((size, size, 4), np.float32)
        self.px[..., 3] = 1
        self.x = self.y = self.row = 0
        self.image = None

    def place(self, tile):
        h, w = tile.shape[:2]
        g = self.GUTTER
        if self.x + w + 2 * g > self.size:
            self.x, self.y, self.row = 0, self.y + self.row, 0
        if self.y + h + 2 * g > self.size:
            raise ValueError("atlas full: lower Source.tile or Source.tiles")
        x, y = self.x, self.y
        self.px[y:y + h + 2 * g, x:x + w + 2 * g] = np.pad(tile, ((g, g), (g, g), (0, 0)), mode="edge")
        self.x += w + 2 * g
        self.row = max(self.row, h + 2 * g)
        return x + g, y + g

    def finish(self, name):
        """Trims the unused rows; returns the size, which turns pixels into texture coordinates."""
        used = max(16, (self.y + self.row + 3) // 4 * 4)
        self.image.scale(self.size, used)
        self.image.pixels.foreach_set(self.px[:used].ravel())
        self.image.update()
        self.image.pack()
        print(f"ATLAS {name} {self.size} x {used}")
        return np.array([self.size, used], float)


def _mean(px):
    """Average colour, holes in the texture not counted."""
    a = np.maximum(px[..., 3:4], 1e-3)
    return (px[..., :3] * a).reshape(-1, 3).sum(axis=0) / a.sum()


def _srgb_to_linear(c):
    c = np.asarray(c, float)
    return np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)


def _flat_material(name, look):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    b = _principled(mat)
    b.inputs["Base Color"].default_value = (*look.color, 1)
    b.inputs["Metallic"].default_value = look.metal
    b.inputs["Roughness"].default_value = look.rough
    mat.use_backface_culling = True
    if look.alpha < 1:
        b.inputs["Alpha"].default_value = look.alpha
        mat.surface_render_method = "BLENDED"
    return mat


def _atlas_material(name, look, image):
    mat = _flat_material(name, look)
    nt = mat.node_tree
    if not any(n.type == "TEX_IMAGE" for n in nt.nodes):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "UVMap"
        nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        nt.links.new(tex.outputs["Color"], _principled(mat).inputs["Base Color"])
    return mat


def _assign(s, src, atlas, name, file):
    """Rewrites s.mat / s.names to final materials and s.uv to atlas coordinates."""
    c = s.centres
    atlas_name, names, final = name, [], np.full(len(s.tris), -1)
    uv = s.uv.copy()
    mapped = np.zeros(len(s.tris), bool)

    def slot(n):
        if n not in names:
            names.append(n)
        return names.index(n)

    for m, source in enumerate(s.names):
        faces = np.flatnonzero(s.mat == m)
        if not len(faces):
            continue
        look = _look(source, file)
        target = np.full(len(faces), "", object)
        for pattern, test, to in src.rules:
            if not re.search(pattern, source):
                continue
            hit = target == ""
            if test is not None:
                hit &= np.array([bool(test(*p)) for p in c[faces]])
            if to and to.startswith("blink"):
                left = c[faces][:, 0] < 0
                target[hit & left] = "slot_blinkL" + to[5:]
                target[hit & ~left] = "slot_blinkR" + to[5:]
            else:
                target[hit] = to
        for to in dict.fromkeys(target):
            sel = faces[target == to]
            if to is None:
                continue
            wants = look.image is not None and (to == "" or to.endswith("@tex"))
            textured, flat = wants, look
            if wants:
                t = _transformed(uv[sel], file.get(source))
                t = t - np.floor(t.mean(axis=1, keepdims=True))
                lo, hi = t.reshape(-1, 2).min(axis=0), t.reshape(-1, 2).max(axis=0)
                if (hi - lo > 1.3).any() or look.alpha < 1:
                    # A tiling texture (carbon, mesh, cloth): its average colour is what shows at a distance.
                    avg = _srgb_to_linear(_mean(_pixels(look.image, (16, 16))))
                    flat = Look(tuple(avg * np.array(look.color)), look.rough, look.metal, look.alpha)
                    textured = False
            if textured:
                size = min(next((v for k, v in src.tiles.items() if re.search(k, source)), src.tile), atlas.size - 2 * Atlas.GUTTER)
                lo, hi = np.maximum(lo, 0), np.minimum(hi, 1)
                iw, ih = look.image.size
                full = np.array([size, max(8, round(size * ih / max(iw, 1)))])
                full = np.minimum(full, [max(8, iw), max(8, ih)])
                px = _pixels(look.image, (int(full[0]), int(full[1])))
                a = np.floor(lo * full).astype(int)
                b = np.maximum(np.ceil(hi * full).astype(int), a + 1)
                tile = px[a[1]:b[1], a[0]:b[0]].copy()
                if not look.cut:
                    tile[..., 3] = 1
                if tuple(look.color) != (1, 1, 1):
                    f = np.array(look.color)
                    tile[..., :3] *= np.where(f > 0.0031308, 1.055 * f ** (1 / 2.4) - 0.055, 12.92 * f)
                x, y = atlas.place(tile)
                uv[sel] = np.clip(t, 0, 1) * full - a + [x, y]
                mapped[sel] = True
                r, k = round(look.rough * 15), round(look.metal * 15)
                name = (to[:-4] + "@atlas" if to else f"atlas_{r}_{k}") + ("_cut" if look.cut else "")
                _atlas_material(name, Look((1, 1, 1), look.rough, look.metal, 1), atlas.image)
            elif to:
                name, _, how = to.partition("@")
                if how and how != "tex":
                    base = SLOTS[name]
                    name = f"{name}@{how}"
                    _flat_material(name, Look(base["color"], base["roughness"], base["metallic"], float(how)))
                else:
                    get_material(name)
            else:
                name = "src_" + re.sub(r"[^A-Za-z0-9]+", "_", source[3:])[-40:]
                _flat_material(name, flat)
            final[sel] = slot(name)
    size = atlas.finish(atlas_name)
    uv[mapped] /= size
    keep = final >= 0
    return Soup(s.verts, s.tris[keep], uv[keep], final[keep], names, s.part[keep])


# ---------------------------------------------------------------- geometry

def _directions():
    """Viewpoints around the car, mostly level or above, a few from below for a car on its roof."""
    out = []
    for el, n in ((2, 16), (14, 16), (32, 12), (58, 8), (88, 1), (-35, 6), (-85, 1)):
        for i in range(n):
            a = 2 * math.pi * (i + 0.5 * (len(out) % 2)) / n
            e = math.radians(el)
            out.append(Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))))
    # Far-apart directions first, so visible faces are settled in a few rays.
    order = np.random.default_rng(3).permutation(len(out))
    return [out[i] for i in order]


def _cull(s, opaque):
    """Drops faces nobody can see and turns faces that only show their back."""
    if not len(s.tris):
        return s
    tree = BVHTree.FromPolygons(s.verts.tolist(), s.tris[opaque].tolist())
    dirs = _directions()
    p = s.verts[s.tris]
    n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    area = np.linalg.norm(n, axis=1)
    n /= np.maximum(area[:, None], 1e-12)
    mid = p.mean(axis=1)
    keep = np.zeros(len(s.tris), bool)
    flip = np.zeros(len(s.tris), bool)
    ray = tree.ray_cast
    for i in range(len(s.tris)):
        nv = Vector(n[i])
        spots = [Vector(mid[i])]
        if area[i] > 2e-3:
            spots += [Vector(mid[i] * 0.4 + q * 0.6) for q in p[i]]
        for sign in (1, -1):
            for o in spots:
                o = o + nv * (0.0015 * sign)
                if any(nv.dot(d) * sign > 0.05 and ray(o, d)[0] is None for d in dirs):
                    keep[i] = True
                    break
            if keep[i]:
                flip[i] = sign < 0
                break
    s.tris[flip] = s.tris[flip][:, ::-1]
    s.uv[flip] = s.uv[flip][:, ::-1]
    return s.take(keep)


def _object(s, name, smooth):
    used, inv = np.unique(s.tris.reshape(-1), return_inverse=True)
    me = bpy.data.meshes.new(name)
    t = inv.reshape(-1, 3)
    me.vertices.add(len(used))
    me.vertices.foreach_set("co", s.verts[used].astype(np.float32).ravel())
    me.loops.add(len(t) * 3)
    me.loops.foreach_set("vertex_index", t.ravel().astype(np.int32))
    me.polygons.add(len(t))
    me.polygons.foreach_set("loop_start", np.arange(0, len(t) * 3, 3, dtype=np.int32))
    for n in s.names:
        me.materials.append(bpy.data.materials.get(n) or get_material(n))
    me.polygons.foreach_set("material_index", s.mat.astype(np.int32))
    me.update(calc_edges=True)
    layer = me.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", s.uv.astype(np.float32).ravel())
    me.validate(clean_customdata=False)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(smooth))
    return o


def _apply(o, mod):
    with bpy.context.temp_override(object=o, active_object=o):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def _decimate(o, target, rim=0):
    """Collapse to `target` triangles. Beyond `rim` metres from the x axis the shape holds out longest: a tyre must stay round."""
    now = tri_count(o)
    if now > target:
        # Vertices where two materials meet count as nearly locked, so stripes, lamps and
        # window edges keep their outline.
        me = o.data
        shape = BVHTree.FromPolygons([w.co[:] for w in me.vertices], [p.vertices[:] for p in me.polygons])
        group = o.vertex_groups.new(name="free")
        first = {}
        border = set()
        for poly in me.polygons:
            for vi in poly.vertices:
                if first.setdefault(vi, poly.material_index) != poly.material_index:
                    border.add(vi)
        group.add([i for i in range(len(me.vertices)) if i not in border], 1.0, "REPLACE")
        if rim:
            edge = [w.index for w in me.vertices if math.hypot(w.co.y, w.co.z) > rim]
            group.add(edge, 0.12, "REPLACE")
            border.difference_update(edge)
        if border:
            group.add(list(border), 0.08, "REPLACE")
        mod = o.modifiers.new("d", "DECIMATE")
        mod.vertex_group = "free"
        mod.vertex_group_factor = 60.0
        mod.ratio = target / now
        mod.use_collapse_triangulate = True
        _apply(o, mod)
        o.vertex_groups.clear()
        # Collapsing thin parts can fling a corner far off the surface: put it back.
        for w in o.data.vertices:
            at, _, _, off = shape.find_nearest(w.co)
            if at is not None and off > 0.025:
                w.co = at
    return o


def _copy(o, name):
    c = o.copy()
    c.data = o.data.copy()
    c.name = c.data.name = name
    bpy.context.scene.collection.objects.link(c)
    return c


def _shade(o, smooth):
    """Normals weighted by face area, so big flat panels stay flat next to small bevels."""
    o.data.shade_smooth()
    o.data.set_sharp_from_angle(angle=math.radians(smooth))
    mod = o.modifiers.new("wn", "WEIGHTED_NORMAL")
    mod.keep_sharp = True
    mod.weight = 60
    _apply(o, mod)
    return o


def _join(objs, name):
    objs = [o for o in objs if o and len(o.data.polygons)]
    with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_editable_objects=objs):
        if len(objs) > 1:
            bpy.ops.object.join()
    objs[0].name = objs[0].data.name = name
    return objs[0]


def _glassy(names, src):
    out = []
    for n in names:
        b = _principled(bpy.data.materials.get(n))
        a = b.inputs["Alpha"] if b else None
        out.append(bool(re.search(src.glass, n)) or n.endswith("_cut") or (a is not None and not a.is_linked and a.default_value < 0.999))
    return np.array(out or [False])


def build(v, src):
    s = _load(src)
    lo, hi = _bounds(s)
    if src.edit:
        src.edit(s)
        lo, hi = _bounds(s)
    k = v.L / (hi[1] - lo[1])
    s.verts = (s.verts - [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]) * k * [src.width, 1, 1]
    s = _weld(s, 1e-4)
    comp = s.components()
    axles = _axles(s, comp)
    _tag_parts(s, src, axles, comp)
    ground = min(a.centre[2] - a.radius for a in axles)
    s.verts[:, 2] -= ground
    for a in axles:
        a.centre = a.centre - [0, 0, ground]
        tilt = math.degrees(math.acos(min(1, a.turn[0, 0])))
        print(f"AXLE {a.name} at {a.centre.round(3)} radius {a.radius:.3f} width {a.half * 2:.3f} straightened {tilt:.1f} deg")
    if src.max_height:
        s = s.take(s.verts[s.tris][..., 2].max(axis=1) <= src.max_height)
    print("SOURCE", len(s.tris), "triangles, scale", round(k, 4))

    atlas = Atlas(src.atlas)
    atlas.image = bpy.data.images.new("atlas", src.atlas, src.atlas)
    s = _assign(s, src, atlas, v.kind, _file_materials(_path(src)))
    glass = _glassy(s.names, src)

    # A first coarse pass keeps the visibility test quick on very dense sources.
    body = Soup.concat([_thin(s.take(s.part == part), limit, src.smooth) for part, limit in ((BODY, 170000), (INSIDE, 60000))])
    before = len(body.tris)
    body = _cull(body, ~glass[body.mat])
    is_in = body.part == INSIDE
    print("VISIBLE", before, "->", len(body.tris), "inside", int(is_in.sum()))

    outer = _decimate(_object(body.take(~is_in), "outer", src.smooth), src.body_tris)
    inner = _decimate(_object(body.take(is_in), "inner", src.smooth), src.interior_tris) if is_in.any() else None

    mid = [_decimate(_copy(outer, "mid"), src.lod1_tris - (900 if inner else 0))]
    far = [_decimate(_copy(mid[0], "far"), src.lod2_tris)]
    if inner:
        mid.append(_decimate(_copy(inner, "mid_in"), 900))
    for o in [outer, inner, *mid, *far]:
        if o:
            _shade(o, src.smooth)
    v.body(_join([outer, inner], "body"))
    v.lods = [_join(mid, "LOD1"), _join(far, "LOD2")]

    for i, a in enumerate(axles):
        name, c, r = a.name, a.centre, a.radius
        w = s.take(s.part == WHEEL + i)
        w = _thin(Soup(w.verts - c, w.tris, w.uv, w.mat, w.names, w.part), 30000, src.smooth)
        w = _cull(w, ~glass[w.mat])
        near = _decimate(_object(w, "w", src.smooth), src.wheel_tris)
        low = _shade(_decimate(_copy(near, "m"), 1100, r * 0.93), src.smooth)
        _shade(near, src.smooth)
        near.location = low.location = Vector(c)
        near["radius"] = float(r)
        low.name = low.data.name = f"midwheel_{name}"
        v.wheel(name, near, steer=name[0] == "F")
        v.mid_wheels.append(low)


def _thin(s, limit, smooth):
    """The soup decimated to at most `limit` triangles."""
    if len(s.tris) <= limit:
        return s
    part = s.part[0]
    o = _decimate(_object(s, "tmp", smooth), limit)
    me = o.data
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)

    def read(items, prop, n, kind):
        buf = np.empty(n, kind)
        items.foreach_get(prop, buf)
        return buf

    co = read(me.vertices, "co", len(me.vertices) * 3, np.float32).reshape(-1, 3).astype(float)
    tris = read(me.loop_triangles, "vertices", nt * 3, np.int32).reshape(-1, 3)
    loops = read(me.loop_triangles, "loops", nt * 3, np.int32)
    mat = read(me.loop_triangles, "material_index", nt, np.int32)
    uv = read(me.uv_layers[0].data, "uv", len(me.loops) * 2, np.float32).reshape(-1, 2)[loops].reshape(-1, 3, 2)
    bpy.data.objects.remove(o, do_unlink=True)
    return Soup(co, tris, uv, mat, s.names, np.full(nt, part))
