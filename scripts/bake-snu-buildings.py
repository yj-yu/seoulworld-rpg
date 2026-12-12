"""Bake the Gwanak buildings from a local yj-yu/gwanak-rpg checkout.

Run python3 scripts/bake-snu-buildings.py PATH_TO_GWANAK with numpy, playwright,
Chromium and Korean fonts. The original Three.js generators produce both the near
geometry and canvas maps. The library's GLSL finishes become static vertex colors.
The source contains estimated details. See each generator for its references.
"""
import base64
import json
import shutil
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT.parent / "public"
ZONE = PUBLIC / "zones/snu.json"
MODEL = "zones/snu-buildings.glb"
MODELS = {
    "admin-hall": ["60"], "moa": ["151"], "central-library": ["62", "62-1"],
    "museum": ["70"], "kyujanggak": ["103"],
}
HELPERS = ["three.min", "building-geometry", "facade-opening", "facade-instances", "sign-lettering"]


def capture(root, campus):
    groups = {}
    with sync_playwright() as engine:
        browser = engine.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
        for name, ids in MODELS.items():
            page = browser.new_page(viewport={"width": 1440, "height": 960})
            errors = []
            page.on("pageerror", lambda exc: errors.append(exc.stack))
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "warning" and "deprecated" not in msg.text else None)
            for helper in HELPERS:
                page.add_script_tag(path=root / (helper + ".js"))
            page.add_script_tag(path=ROOT / "lib/snu-building-snapshot.js")
            page.evaluate("args => prepare(...args)", [campus, ids])
            page.add_script_tag(path=root / (name + ".js"))
            parts = page.evaluate("capture()")
            page.close()
            if errors or set(ids) != {g["dong"] for g in parts}:
                raise RuntimeError((name, errors))
            for g in parts:
                v = np.frombuffer(base64.b64decode(g.pop("raw")), "<f4").reshape(-1, 8)
                if not np.isfinite(v).all():
                    raise ValueError(name)
                key = tuple(g.get(k) for k in ("dong", "pic", "rough", "metal", "alpha", "opacity"))
                groups.setdefault(key, (g, []))[1].append(v)
        browser.close()
    return groups


class Glb:
    def __init__(self, sha):
        source = "yj-yu/gwanak-rpg@" + sha
        self.doc = dict(
            asset=dict(version="2.0", generator="KO-OP campus baker",
                       extras=dict(source=source, generators=list(MODELS))),
            scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], materials=[],
            accessors=[], bufferViews=[], images=[], textures=[],
        )
        self.blob = bytearray()
        self.textures = {}

    def add(self, key, obj):
        self.doc[key].append(obj)
        return len(self.doc[key]) - 1

    def view(self, data, target=None):
        view = dict(buffer=0, byteOffset=len(self.blob), byteLength=len(data))
        if target:
            view["target"] = target
        self.blob.extend(data)
        self.blob.extend(bytes(-len(self.blob) % 4))
        return self.add("bufferViews", view)

    def accessor(self, a, kind, component, position=False):
        target = 34963 if kind == "SCALAR" else 34962
        item = dict(bufferView=self.view(a.tobytes(), target), componentType=component, count=len(a), type=kind)
        if kind == "VEC4":
            item.update(normalized=True)
        if position:
            item.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        return self.add("accessors", item)

    def texture(self, pic):
        if pic not in self.textures:
            mime, body = pic.split(",", 1)
            image = self.add("images", dict(bufferView=self.view(base64.b64decode(body)), mimeType=mime[5:].split(";")[0]))
            self.textures[pic] = self.add("textures", dict(source=image))
        return self.textures[pic]

    def mesh(self, g, arrays):
        # Millimetre grid, 8-bit linear colours, weld shared vertices and drop degenerate triangles.
        v = np.vstack(arrays)
        v[:, :3] = np.round(v[:, :3], 3)
        v[:, 3:6] = np.clip(np.rint(v[:, 3:6] * 255), 0, 255)
        a, b, c = v.reshape(-1, 3, 8)[:, :, :3].transpose(1, 0, 2)
        v = v.reshape(-1, 3, 8)[np.any(np.cross(b - a, c - a), axis=1)].reshape(-1, 8)
        verts, idx = np.unique(v, axis=0, return_inverse=True)
        if len(verts) >= 65536:
            raise ValueError("Split oversized material batch " + g["dong"])
        attrs = dict(POSITION=self.accessor(verts[:, :3], "VEC3", 5126, True))
        if not np.all(verts[:, 3:6] == 255):
            color = np.column_stack([verts[:, 3:6], np.full(len(verts), 255)]).astype("u1")
            attrs["COLOR_0"] = self.accessor(color, "VEC4", 5121)
        pbr = dict(roughnessFactor=g["rough"], metallicFactor=g["metal"], baseColorFactor=[1, 1, 1, g["opacity"]])
        if g.get("pic"):
            pbr["baseColorTexture"] = dict(index=self.texture(g["pic"]))
            attrs["TEXCOORD_0"] = self.accessor(verts[:, 6:8], "VEC2", 5126)
        label = f"snu_{g['dong']}_{len(self.doc['nodes'])}"
        mat = dict(name=label, pbrMetallicRoughness=pbr, doubleSided=True)
        if g["alpha"]:
            mat.update(alphaMode="MASK", alphaCutoff=g["alpha"])
        elif g["opacity"] < 1:
            mat.update(alphaMode="BLEND")
        if g["off"]:
            mat.update(extras=dict(off=g["off"]))
        indices = self.accessor(idx.ravel().astype("<u2"), "SCALAR", 5123)
        prim = dict(attributes=attrs, indices=indices, material=self.add("materials", mat))
        mesh = self.add("meshes", dict(primitives=[prim]))
        node = dict(name=label, mesh=mesh, extras=dict(dong=g["dong"], at=g["at"]))
        self.doc["scenes"][0]["nodes"].append(self.add("nodes", node))

    def encode(self):
        self.doc["buffers"] = [dict(byteLength=len(self.blob))]
        raw = json.dumps(self.doc, separators=(",", ":")).encode()
        raw += b" " * (-len(raw) % 4)
        header = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(self.blob) + len(raw), len(raw), b"JSON")
        return header + raw + struct.pack("<I4s", len(self.blob), b"BIN\0") + self.blob


def main(root):
    sha = subprocess.check_output(["git", "-C", root, "rev-parse", "HEAD"], text=True).strip()
    campus = json.loads((root / "campus.json").read_text())
    zone = json.loads(ZONE.read_text())
    ids = {dong for parts in MODELS.values() for dong in parts}
    names = [b["n"] for b in campus["b"] if b["d"] in ids]
    if campus["origin"] != zone["origin"] or len(names) != len(ids):
        raise ValueError("Campus data changed")
    baked = Glb(sha)
    for group, arrays in capture(root, campus).values():
        baked.mesh(group, arrays)
    result = baked.encode()
    (PUBLIC / MODEL).write_bytes(result)
    zone["detail"] = dict(model=MODEL, names=names, sha=sha)
    ZONE.write_text(json.dumps(zone, ensure_ascii=False, separators=(",", ":")))
    print(MODEL, len(result), "bytes", len(baked.doc["meshes"]), "meshes")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
