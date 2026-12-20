"""Build the game's wearable appearance tables from the supplied Taiwanese PC client.

Requires Python (numpy, Pillow) and Node. Only data tables, SPR and ACT are read.
Run with --source <extracted client> [--item-info <System/iteminfo_new.lub>].
"""
import argparse
from collections import Counter
from functools import lru_cache
import hashlib
from itertools import combinations_with_replacement
import json
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image

from build_pyramid_assets import ASSETS, dump, source_metadata
from ro_asset_packing import pack_sprite_atlas, save_png
from ro_character_sprites import ACTIONS, render_pose
from ro_client_assets import read_actions, read_sprite_indexed
from ro_lua_tables import read_lua_tables


# The advanced jobs have their own shield timelines. Their weapons, including
# the two Peco poses, are filed under the corresponding second job.
FOLDERS = {
    "swordsman": "검사", "mage": "마법사", "archer": "궁수", "acolyte": "성직자",
    "thief": "도둑", "merchant": "상인", "taekwon": "태권소년", "ninja": "닌자",
    "gunslinger": "건너", "knight": "기사", "knight_peco": "페코페코_기사",
    "crusader": "크루세이더", "crusader_peco": "신페코크루세이더",
    "wizard": "위저드", "sage": "세이지", "hunter": "헌터", "bard": "바드",
    "priest": "프리스트", "monk": "몽크", "assassin": "어세신", "rogue": "로그",
    "blacksmith": "제철공", "alchemist": "연금술사", "star_gladiator": "권성",
    "soul_linker": "소울링커", "paladin": "팔라딘", "professor": "프로페서",
    "high_priest": "하이프리스트", "sniper": "스나이퍼", "lord_knight": "로드나이트",
    "high_wizard": "하이위저드", "clown": "클라운", "gypsy": "집시",
    "champion": "챔피온", "assassin_cross": "어쌔신크로스", "stalker": "스토커",
    "whitesmith": "화이트스미스", "creator": "크리에이터",
}
BASE = {
    "paladin": "crusader", "professor": "sage", "high_priest": "priest", "sniper": "hunter",
    "lord_knight": "knight", "lord_knight_peco": "knight_peco", "paladin_peco": "crusader_peco",
    "high_wizard": "wizard", "clown": "bard", "gypsy": "bard", "champion": "monk",
    "assassin_cross": "assassin", "stalker": "rogue", "whitesmith": "blacksmith", "creator": "alchemist",
}
SHIELDS = {1: "가드", 2: "버클러", 3: "쉴드", 4: "미러쉴드"}
SUFFIX = {
    "검": "sword", "권총": "pistol", "너클": "knuckle", "단검": "dagger", "도끼": "axe",
    "라이플": "rifle", "롯드": "rod", "샷건": "shotgun", "수리검": "huuma", "악기": "instrument",
    "양손검": "2hsword", "양손도끼": "2haxe", "양손창": "2hspear", "창": "spear",
    "채찍": "whip", "책": "book", "카타르_카타르": "katar", "클럽": "mace", "활": "bow",
    "단검_단검": "dagger_dagger", "단검_검": "dagger_sword", "검_검": "sword_sword",
    "가드": "2101", "버클러": "2103", "쉴드": "2105", "미러쉴드": "2107",
}
TARGET = ASSETS / "parts/equip"


def sha(data):
    return hashlib.sha256(data).hexdigest()


class Sources:
    def __init__(self, root, item_info):
        self.roots = [root / d for d in ("grf-content/data0", "grf-content/data", "event-content")]
        self.info = read_lua_tables(item_info.read_bytes(), "utf-8")["tbl"]
        table = Path("data/luafiles514/lua files/datainfo/weapontable.lub")
        data = next(base / table for base in reversed(self.roots) if (base / table).exists())
        tables = read_lua_tables(data.read_bytes())
        self.names = tables["WeaponNameTable"]
        self.types = tables["Expansion_Weapon_IDs"]
        self.hashes = {p.name: sha(p.read_bytes()) for p in (item_info, data)}

    @lru_cache(None)
    def pairs(self, job, gender, shield):
        folder = "무희" if (job, gender) == ("bard", "f") else FOLDERS[job]
        sex = {"m": "남", "f": "여"}[gender]
        prefix = f"{folder}_{sex}_"
        directory = Path("data/sprite") / ("방패" if shield else "인간족") / folder
        files = {}
        for base in self.roots:
            for path in (base / directory).glob(prefix + "*"):
                files[path.name[len(prefix):]] = path
        pairs = {k[:-4]: (v, files[k[:-4] + ".act"]) for k, v in sorted(files.items())
                 if k.endswith(".spr") and k[:-4] + ".act" in files}
        # The female swordsman's generic ACT has only 40 actions. The 1158
        # pair uses the identical SPR and includes the complete 104 actions.
        if not shield and (job, gender) == ("swordsman", "f"):
            if identity(pairs["양손검"])[0] != identity(pairs["1158"])[0]:
                raise ValueError("Unexpected female swordsman two-handed sword")
            pairs["양손검"] = pairs["1158"]
        return pairs

    def select(self, item, pairs):
        number = item["id"]
        view = self.info.get(number, {}).get("ClassNum")
        if item["slot"] == "shield":
            name = SHIELDS[view]
            return name if name in pairs else SHIELDS[1]
        # An item-specific pair can exist even for a generic ClassNum (e.g. 1128).
        # For expanded views the table also gives the ordinary weapon type.
        if view is None and number not in (1663, 13435):
            raise ValueError(f"Unrecognized PC item {number}")
        keys = [str(number)]
        if view is not None:
            keys.append(self.names[view].lstrip("_"))
            if view in self.types:
                keys.append(self.names[self.types[view]].lstrip("_"))
        keys.append(item["wtype"])
        return next((key for key in keys if key in pairs), None)


@lru_cache(None)
def identity(pair):
    return tuple(sha(path.read_bytes()) for path in pair)


def indexed_part(pair):
    indices, palette = read_sprite_indexed(pair[0].read_bytes())
    palette[:, 3] = 255
    palette[0, 3] = 0
    images = []
    for pixels in indices:
        rgba = np.zeros((*pixels.shape, 4), dtype=np.uint8)
        rgba[:, :, 0] = pixels
        rgba[:, :, 3] = np.where(pixels > 0, 255, 0)
        images.append(Image.fromarray(rgba))
    actions, _ = read_actions(pair[1].read_bytes(), include_anchors=True)
    if len(actions) != 8 * len(ACTIONS):
        raise ValueError(f"Incomplete ACT {pair[1]}")
    rendered, lookup, exported = [], {}, {}
    for group, name in enumerate(ACTIONS):
        directions = []
        for action in actions[group * 8:group * 8 + 8]:
            poses = []
            for (layers, _), anchors in zip(action["frames"], action["anchors"]):
                if not any(layer["index"] >= 0 for layer in layers):
                    poses.append([-1, 0, 0])
                    continue
                image, origin = render_pose(images, layers)
                key = (image.size, origin, image.tobytes())
                if key not in lookup:
                    lookup[key] = len(rendered)
                    rendered.append((image, origin))
                x, y = anchors[0][1:3] if anchors else (0, 0)
                poses.append([lookup[key], x, y])
            directions.append(poses)
        exported[name] = {"delay": actions[group * 8]["delay"], "dirs": directions, "sounds": {}}
    return rendered, exported, Image.fromarray(palette.reshape(1, 256, 4))


def matches(path, rendered, actions, palette, keep_ready=False):
    """Compare visible poses independently of the atlas layout and frame numbering."""
    if not path.exists():
        return False
    data = json.loads(path.read_text())
    if not all((path.parent / data[k]).exists() for k in ("image", "palette")):
        return False
    sheet = Image.open(path.parent / data["image"]).convert("RGBA")
    colors = Image.open(path.parent / data["palette"]).convert("RGBA")
    if colors.tobytes() != palette.tobytes():
        # Unused palette entries may differ in older client exports.
        for index in np.unique(np.asarray(sheet)[:, :, 0]):
            if index and colors.getpixel((int(index), 0)) != palette.getpixel((int(index), 0)):
                return False
    frames = []
    for x, y, w, h, ox, oy in data["frames"]:
        frames.append(((w, h), (ox, oy), sheet.crop((x, y, x+w, y+h)).tobytes()))
    expected = [(im.size, origin, im.tobytes()) for im, origin in rendered]
    for name, action in actions.items():
        previous = data["actions"][name]["dirs"]
        if len(previous) != 8:
            return False
        if keep_ready and name == "ready":
            if not all(any(i >= 0 for i, *_ in direction) for direction in previous):
                return False
            continue
        for old, new in zip(previous, action["dirs"]):
            if len(old) != len(new):
                return False
            for (i, ox, oy), (j, nx, ny) in zip(old, new):
                if i >= 0 and (ox, oy) != (nx, ny):
                    return False
                if (i < 0) != (j < 0) or (i >= 0 and frames[i] != expected[j]):
                    return False
    return True


def sync_part(path, pair, check):
    rendered, actions, palette = indexed_part(pair)
    # The generic Bard/Dancer and Rogue bows only provide attack poses in
    # this PC build. Preserve the existing web ready pose and check the rest.
    keep_ready = not any(i >= 0 for d in actions["ready"]["dirs"] for i, *_ in d)
    if matches(path, rendered, actions, palette, keep_ready):
        return
    if keep_ready:
        raise ValueError(f"Missing or incompatible ready-pose supplement for {path.name}")
    if check:
        raise ValueError(f"Rebuild {path.name}")
    sheet, frames, _ = pack_sprite_atlas(rendered, share_mirrors=False)
    meta = source_metadata(pair[0].stem + ".spr / .act")
    save_png(sheet, path.with_suffix(".png"), meta)
    save_png(palette, path.with_suffix(".pal.png"), meta)
    dump(path, {"image": path.stem + ".png", "palette": path.stem + ".pal.png",
                "palettes": 1, "frames": frames, "actions": actions})


def build(source, manifest, catalog, check):
    equipment = manifest["equipment"]
    # Prefer the original website's filenames for bit-identical SPR+ACT pairs.
    # This keeps slot variants, e.g. 1207/1208, from shipping duplicate art.
    paths, parts = {}, {}
    counts = Counter()

    def resolve(category, job, gender, key, pairs):
        shield = category == "shields"
        owner = job.removesuffix("_peco") if shield else BASE.get(job, job)
        prefix = "sh" if shield else "wpn"
        pair = pairs[key]
        signature = (owner, gender, category, identity(pair))
        if signature not in paths:
            aliases = [key] + [k for k in pairs if k != key and k.isdigit()
                               and identity(pairs[k]) == signature[-1]]
            candidates = [TARGET / f"{prefix}_{owner}_{gender}_{SUFFIX.get(k, k)}.json" for k in aliases]
            path = next((p for p in candidates if p.is_file()), candidates[0])
            paths[signature] = path
            if path in parts and identity(parts[path]) != identity(pair):
                raise ValueError(f"Conflicting sources for {path}")
            parts[path] = pair
        return paths[signature].relative_to(ASSETS).as_posix()

    tables = {k: {} for k in ("weapons", "shields", "dual")}
    for job, genders in manifest["characters"]["bodies"].items():
        base = BASE.get(job, job)
        playable = base.removesuffix("_peco")
        for gender in genders:
            counts["bodies"] += 1
            weapons = source.pairs(base, gender, False)
            shields = source.pairs(job.removesuffix("_peco"), gender, True)
            # An owned skin of the same weapon type can be worn even when the
            # job cannot equip that particular item (e.g. thief + crossbow).
            types = {i["wtype"] for i in catalog["equipment"] if i["slot"] == "weapon"
                     and playable in i["jobs"] and i.get("gender", gender) == gender}
            rows = {k: {} for k in tables}
            for item in catalog["equipment"]:
                shield = item["slot"] == "shield"
                if not shield and item["wtype"] not in types:
                    continue
                category, pairs = ("shields", shields) if shield else ("weapons", weapons)
                key = source.select(item, pairs)
                if not key and playable in ("taekwon", "star_gladiator") and item["wtype"] == "너클":
                    counts["unarmed"] += 1
                    continue
                if key not in pairs:
                    raise ValueError(f"No native pair for {job}/{gender}/{item['id']}")
                rows[category][str(item["id"])] = resolve(category, job, gender, key, pairs)
            offhands = catalog["offhandTypes"].get(playable, [])
            for first, second in combinations_with_replacement(offhands, 2):
                key = first + "_" + second
                rows["dual"][key] = resolve("dual", job, gender, key, weapons)
            for category, row in rows.items():
                if row:
                    tables[category].setdefault(job, {})[gender] = row
                    counts[category] += len(row)

    for path, pair in parts.items():
        sync_part(path, pair, check)
    for category, table in tables.items():
        # Keep the published job order stable to avoid rewriting unrelated rows.
        order = dict.fromkeys([*equipment[category], *table])
        equipment[category] = {job: table[job] for job in order if job in table}
    print(dict(counts), len(parts), "distinct sheets")
    print(source.hashes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--item-info", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    path = ASSETS / "manifest.json"
    original = path.read_text()
    manifest = json.loads(original)
    catalog = json.loads(subprocess.check_output(["node", Path(__file__).with_name("equipment-catalog.mjs")]))
    info = args.item_info or args.source / "client-resources/app/System/iteminfo_new.lub"
    build(Sources(args.source, info), manifest, catalog, args.check)
    result = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    if args.check:
        if result != original:
            raise ValueError("Equipment mappings are out of date")
    elif result != original:
        path.write_text(result)


if __name__ == "__main__":
    main()
