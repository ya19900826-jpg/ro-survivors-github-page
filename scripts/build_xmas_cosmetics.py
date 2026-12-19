"""Import the Snow Festival's gacha items from an extracted RO client: Christmas headgear as
cosmetics (male and female character parts), plus the gift balls and their fragments.

python3 scripts/build-xmas-cosmetics.py --source /path/to/RAGNAROK_261002-assets
Build dependencies: Pillow and numpy. Runtime needs only the exported web assets.

Names and sprite resource names come from the client's own System/iteminfo_new.lub (zh-TW),
read with ro_lua_tables (no client code runs). Headgear keeps the client palette and pixel
indices like the other character parts: each frame's origin is its ACT layer offset from the
image centre ((w+1)//2 - x, (h+1)//2 - y, after trimming transparent borders), and each action
entry carries the accessory's own ACT anchor, the convention of the game's shipped headgear
(checked against Sunglasses, 2201).
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image

from ro_client_assets import Client, Reader, read_actions, read_sprite, read_sprite_indexed
from ro_asset_packing import save_png
from ro_lua_tables import read_lua_tables
from build_pyramid_assets import ASSETS, dump, source_metadata

ACTIONS = ("idle", "walk", "sit", "pickup", "ready", "attack", "hurt", "freeze", "dead", "freeze2",
           "attack2", "attack3", "cast")
# (item id, slot, English name). Names in other languages live in standalone-xmas.js.
# Headgear with truecolor frames (the Christmas Wreath Hat, the Glowing Santa Poring) is exported
# as a full-colour part without a palette, which the game's part loader draws as is.
COSMETICS = (
    (2236, "head_top", "Santa's Hat"), (5381, "head_top", "Santa Poring Hat"), (5382, "head_top", "Bell Ribbon"),
    (5384, "head_top", "Pompom Santa Hat"), (5738, "head_top", "Snowman Hat"), (5742, "head_top", "Rudolph Santa Hat"),
    (18671, "head_top", "Rudolph Hairband"), (19413, "head_top", "Snowflake Tiara"), (19955, "head_top", "Mini Christmas Tree"),
    (19686, "head_top", "Santa Doll Hairband"), (19976, "head_top", "Cat Santa Hat"), (20222, "head_top", "Blue Pompom Santa Hat"),
    (31132, "head_top", "Christmas Wreath Hat"), (400232, "head_top", "Crushed Snowman"), (5811, "head_low", "Santa's Beard"),
    (31908, "head_top", "Antler Top Hat"), (400558, "head_top", "Snow Head"), (400585, "head_top", "Christmas Snowman Hat"),
    (19685, "head_top", "Glowing Santa Poring"), (20269, "head_top", "White Fox Ear Bell Ribbon"), (5610, "head_mid", "Ice Wing Ears"), (420428, "head_low", "Frosty Breath"),
    # Garm's Fang: the rare boss's collection (wolves, foxes and frost).
    (19543, "head_top", "Wolf Hood"), (31620, "head_top", "Snow Fox"), (400708, "head_top", "Wolf Officer Hat"),
    (31179, "head_mid", "Wolf Masquerade"), (20071, "head_low", "Warg in Mouth"), (18903, "head_low", "Frozen Rose"),
)
# Gacha materials: the gift balls, the fragments a duplicate cosmetic leaves, and the wish stocking.
MATERIALS = ((12355, "Christmas Gift"), (22685, "Stormy Knight's Gift"), (6098, "Snow Crystal"), (12812, "Frost Shard"),
             (7036, "Garm's Fang"), (6256, "Ice Fragment"), (7219, "Wish Stocking"))
ITEMINFO = "client-resources/app/System/iteminfo_new.lub"


def read_act(data):
    """ACT frames with their layers and anchors (the shared reader skips anchors)."""
    r = Reader(data)
    if r.take(2) != b"AC":
        raise ValueError("Expected ACT")
    minor, major = r.unpack("BB")
    version = (major, minor)
    if not (2, 0) <= version <= (2, 5):
        raise ValueError(f"Unsupported ACT {version}")
    count = r.one("H")
    r.take(10)
    actions = []
    for _ in range(count):
        frames = []
        for _ in range(r.one()):
            r.take(32)
            layers = []
            for _ in range(r.one()):
                x, y, index, mirror = r.unpack("4i")
                colour = r.unpack("4B")
                sx, = r.unpack("f")
                sy = r.one("f") if version >= (2, 4) else sx
                angle, kind = r.unpack("2i")
                if version >= (2, 5):
                    r.take(8)
                layers.append(dict(x=x, y=y, index=index, mirror=mirror, sx=sx, sy=sy, angle=angle, kind=kind, colour=colour))
            r.one("i")  # sound
            anchors = []
            if version >= (2, 3):
                anchors = [r.unpack("4i")[1:3] for _ in range(r.one())]
            frames.append((layers, anchors))
        actions.append(frames)
    return actions


def layer_pixels(pixels, layer):
    """The layer's indices after mirror, scale and rotation, and its origin inside them."""
    if layer["mirror"]:
        pixels = pixels[:, ::-1]
    if (layer["sx"], layer["sy"]) != (1, 1) or layer["angle"]:
        image = Image.fromarray(np.ascontiguousarray(pixels), "L")
        if (layer["sx"], layer["sy"]) != (1, 1):
            image = image.resize((max(1, round(pixels.shape[1] * abs(layer["sx"]))),
                                  max(1, round(pixels.shape[0] * abs(layer["sy"])))), Image.Resampling.NEAREST)
        if layer["angle"]:
            image = image.rotate(-layer["angle"], resample=Image.Resampling.NEAREST, expand=True)
        pixels = np.array(image)
    h, w = pixels.shape
    return pixels, (w + 1) // 2 - layer["x"], (h + 1) // 2 - layer["y"]


def compose(frames, layers):
    """All drawn layers of a frame in one indexed image (later layers on top), trimmed."""
    parts = []
    for layer in layers:
        if layer["index"] < 0:
            continue
        if layer["kind"]:
            raise ValueError("Truecolor headgear layers are not supported")
        parts.append(layer_pixels(frames[layer["index"]], layer))
    if not parts:
        return np.zeros((1, 1), dtype=np.uint8), 0, 0
    left = min(-ox for _, ox, _ in parts); top = min(-oy for _, _, oy in parts)
    right = max(p.shape[1] - ox for p, ox, _ in parts); bottom = max(p.shape[0] - oy for p, _, oy in parts)
    canvas = np.zeros((bottom - top, right - left), dtype=np.uint8)
    for pixels, ox, oy in parts:
        view = canvas[-oy - top:-oy - top + pixels.shape[0], -ox - left:-ox - left + pixels.shape[1]]
        np.copyto(view, pixels, where=pixels > 0)
    ys, xs = np.nonzero(canvas)
    if not len(xs):
        return np.zeros((1, 1), dtype=np.uint8), 0, 0
    y0, x0 = ys.min(), xs.min()
    return canvas[y0:ys.max() + 1, x0:xs.max() + 1], -left - x0, -top - y0


def rgba_layer(images, colours, layer):
    """A layer of a full-colour part: indexed (palette applied) or truecolor, tinted and transformed."""
    image = (colours if layer["kind"] else images)[layer["index"]].copy()
    if layer["mirror"]:
        image = image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    if layer["colour"] != (255, 255, 255, 255):
        tint = np.array(layer["colour"], dtype=np.uint16)
        image = Image.fromarray((np.asarray(image, dtype=np.uint16) * tint // 255).astype(np.uint8), "RGBA")
    if (layer["sx"], layer["sy"]) != (1, 1):
        image = image.resize((max(1, round(image.width * abs(layer["sx"]))), max(1, round(image.height * abs(layer["sy"])))),
                             Image.Resampling.NEAREST)
    if layer["angle"]:
        image = image.rotate(-layer["angle"], resample=Image.Resampling.NEAREST, expand=True)
    return image, (image.width + 1) // 2 - layer["x"], (image.height + 1) // 2 - layer["y"]


def compose_rgba(images, colours, layers):
    """All drawn layers of a frame alpha-composited in order, trimmed to the visible pixels."""
    parts = [rgba_layer(images, colours, layer) for layer in layers if layer["index"] >= 0]
    if not parts:
        return np.zeros((1, 1, 4), dtype=np.uint8), 0, 0
    left = min(-ox for _, ox, _ in parts); top = min(-oy for _, _, oy in parts)
    right = max(p.width - ox for p, ox, _ in parts); bottom = max(p.height - oy for p, _, oy in parts)
    canvas = Image.new("RGBA", (right - left, bottom - top))
    for image, ox, oy in parts:
        canvas.alpha_composite(image, (-ox - left, -oy - top))
    box = canvas.getbbox()
    if not box:
        return np.zeros((1, 1, 4), dtype=np.uint8), 0, 0
    return np.array(canvas.crop(box)), -left - box[0], -top - box[1]


def build_part(client, resource, gender, target, name):
    folder = "남" if gender == "m" else "여"
    source = f"data/sprite/악세사리/{folder}/{folder}_{resource}"
    sprite = client.read(source + ".spr")
    if struct.unpack("<HH", sprite[4:8])[1]:
        return build_rgba_part(client, sprite, source, target, name)
    frames, palette = read_sprite_indexed(sprite)
    act_bytes = client.read(source + ".act")
    actions = read_act(act_bytes)
    timing = [action["delay"] for action in read_actions(act_bytes)[0]]
    if len(actions) != len(ACTIONS) * 8:
        raise ValueError(f"{source}: expected {len(ACTIONS) * 8} actions, found {len(actions)}")
    cells, lookup, exported = [], {}, {}
    for a, action in enumerate(ACTIONS):
        dirs = []
        for d in range(8):
            sequence, last = [], (0, 0)
            for layers, anchors in actions[a * 8 + d]:
                pixels, ox, oy = compose(frames, layers)
                key = (pixels.shape, int(ox), int(oy), pixels.tobytes())
                if key not in lookup:
                    lookup[key] = len(cells)
                    cells.append((pixels, int(ox), int(oy)))
                anchor = tuple(anchors[0]) if anchors else last
                last = anchor
                sequence.append([lookup[key], int(anchor[0]), int(anchor[1])])
            dirs.append(sequence)
        exported[action] = {"delay": timing[a * 8], "dirs": dirs, "sounds": {}}
    width = 1024
    x = y = row = 0
    places = []
    for pixels, _, _ in cells:
        h, w = pixels.shape
        if x + w > width:
            x, y, row = 0, y + row + 1, 0
        places.append((x, y))
        x, row = x + w + 1, max(row, h)
    height = y + row
    image = np.zeros((max(1, height), width, 4), dtype=np.uint8)
    out = []
    for (pixels, ox, oy), (px, py) in zip(cells, places):
        h, w = pixels.shape
        view = image[py:py + h, px:px + w]
        view[..., 0] = pixels
        view[..., 3] = np.where(pixels > 0, 255, 0)
        out.append([px, py, w, h, ox, oy])
    colours = palette.copy()
    colours[:, 3] = 255
    colours[0, 3] = 0
    meta = source_metadata(source + ".spr / .act")
    save_png(Image.fromarray(image, "RGBA"), target / f"{name}.png", meta)
    save_png(Image.fromarray(colours.reshape(1, 256, 4), "RGBA"), target / f"{name}.pal.png", meta)
    dump(target / f"{name}.json", {"image": f"{name}.png", "palette": f"{name}.pal.png", "palettes": 1,
                                   "frames": out, "actions": exported})
    return {"source": source, "frames": len(out)}


def build_rgba_part(client, sprite, source, target, name):
    """A full-colour part (no palette): truecolor frames keep their own alpha."""
    images, colours = read_sprite(sprite, truecolor=True)
    act_bytes = client.read(source + ".act")
    actions = read_act(act_bytes)
    timing = [action["delay"] for action in read_actions(act_bytes)[0]]
    if len(actions) != len(ACTIONS) * 8:
        raise ValueError(f"{source}: expected {len(ACTIONS) * 8} actions, found {len(actions)}")
    cells, lookup, exported = [], {}, {}
    for a, action in enumerate(ACTIONS):
        dirs = []
        for d in range(8):
            sequence, last = [], (0, 0)
            for layers, anchors in actions[a * 8 + d]:
                pixels, ox, oy = compose_rgba(images, colours, layers)
                key = (pixels.shape, int(ox), int(oy), pixels.tobytes())
                if key not in lookup:
                    lookup[key] = len(cells)
                    cells.append((pixels, int(ox), int(oy)))
                anchor = tuple(anchors[0]) if anchors else last
                last = anchor
                sequence.append([lookup[key], int(anchor[0]), int(anchor[1])])
            dirs.append(sequence)
        exported[action] = {"delay": timing[a * 8], "dirs": dirs, "sounds": {}}
    width = 1024
    x = y = row = 0
    places = []
    for pixels, _, _ in cells:
        h, w = pixels.shape[:2]
        if x + w > width:
            x, y, row = 0, y + row + 1, 0
        places.append((x, y))
        x, row = x + w + 1, max(row, h)
    image = np.zeros((max(1, y + row), width, 4), dtype=np.uint8)
    out = []
    for (pixels, ox, oy), (px, py) in zip(cells, places):
        h, w = pixels.shape[:2]
        image[py:py + h, px:px + w] = pixels
        out.append([px, py, w, h, ox, oy])
    save_png(Image.fromarray(image, "RGBA"), target / f"{name}.png", source_metadata(source + ".spr / .act"))
    stale = target / f"{name}.pal.png"
    if stale.exists():
        stale.unlink()
    dump(target / f"{name}.json", {"image": f"{name}.png", "frames": out, "actions": exported})
    return {"source": source, "frames": len(out), "fullColour": True}


def build_icon(client, resource, item_id):
    source = f"data/texture/유저인터페이스/item/{resource}.bmp"
    save_png(client.image(source, transparent=True), ASSETS / f"items/{item_id}.png", source_metadata(source))
    return source


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    args = parser.parse_args()
    root = args.source.resolve()
    client = Client(root)
    info_bytes = (root / ITEMINFO).read_bytes()
    info = read_lua_tables(info_bytes, "utf-8")["tbl"]
    manifest_path = ASSETS / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    target = ASSETS / "parts/equip"
    report, outputs = [], []
    for item_id, slot, name in COSMETICS:
        entry = info[item_id]
        resource = entry["identifiedResourceName"]
        parts = {g: build_part(client, resource, g, target, f"acc_{item_id}_{g}") for g in ("m", "f")}
        icon = build_icon(client, resource, item_id)
        position = {"head_top": "Upper", "head_mid": "Middle", "head_low": "Lower"}[slot]
        manifest["equipment"]["headgear"][str(item_id)] = {g: f"parts/equip/acc_{item_id}_{g}.json" for g in ("m", "f")}
        manifest["items"][str(item_id)] = {"name": name, "slots": 0, "icon": f"items/{item_id}.png", "description": [
            "A Christmas costume from the Snow Festival in Lutie.", "_______________________",
            "Type: Costume", f"Position: {position}", "Weight: 0"]}
        report.append({"id": item_id, "slot": slot, "resource": resource, "zh": entry["identifiedDisplayName"],
                       "icon": icon, **{g: p for g, p in parts.items()}})
        for g in ("m", "f"):
            exts = (".json", ".png") if parts[g].get("fullColour") else (".json", ".png", ".pal.png")
            outputs += [f"parts/equip/acc_{item_id}_{g}{ext}" for ext in exts]
        outputs.append(f"items/{item_id}.png")
    for item_id, name in MATERIALS:
        entry = info[item_id]
        icon = build_icon(client, entry["identifiedResourceName"], item_id)
        manifest["items"][str(item_id)] = {"name": name, "slots": 0, "icon": f"items/{item_id}.png", "description": [
            "From the Snow Festival in Lutie: open it or trade it in with Santa Claus in the plaza.", "_______________________", "Weight: 0"]}
        report.append({"id": item_id, "material": name, "zh": entry["identifiedDisplayName"], "icon": icon})
        outputs.append(f"items/{item_id}.png")
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    files = [{"file": f, "bytes": (ASSETS / f).stat().st_size, "sha256": hashlib.sha256((ASSETS / f).read_bytes()).hexdigest()}
             for f in sorted(outputs)]
    sources = list(client.used.values())
    sources.append({"file": ITEMINFO, "bytes": len(info_bytes), "sha256": hashlib.sha256(info_bytes).hexdigest()})
    dump(ASSETS / "parts/equip/xmas-import-provenance.json", {
        "installer": "RAGNAROK_261002.exe", "installerSHA256": "3d4202eb52b885b94b4e84b40ae5669b97d0c3649a8302f2246d0d1af0e1dc71",
        "items": report, "sources": sources, "outputs": files,
        "notes": "Native SPR palette and pixel indices with ACT offsets and anchors (full-colour parts, without a palette, "
                 "for headgear with truecolor frames); client item icons with the magenta "
                 "key made transparent. Names and resources from iteminfo_new.lub. No generated artwork or recoloring."})
    print(json.dumps({"cosmetics": len(COSMETICS), "materials": len(MATERIALS), "outputs": len(files)}))


if __name__ == "__main__":
    main()
