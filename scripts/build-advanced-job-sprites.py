"""Import original advanced job bodies and Peco variants from the extracted RO client.

Requires Pillow and numpy. Uses the same client overlay, ACT reader and lossless
atlas packing as the existing native sprite importers.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image

from build_pyramid_assets import ASSETS, dump, source_metadata
from ro_asset_packing import pack_sprite_atlas, save_png
from ro_character_sprites import ACTIONS, render_pose
from ro_client_assets import Client, read_actions, read_sprite_indexed


JOBS = {
    "lord_knight": "로드나이트",
    "lord_knight_peco": "로드페코",
    "paladin_peco": "페코팔라딘",
    "high_wizard": "하이위저드",
    "clown": "클라운",
    "gypsy": "집시",
    "champion": "챔피온",
    "assassin_cross": "어쌔신크로스",
    "stalker": "스토커",
    "whitesmith": "화이트스미스",
    "creator": "크리에이터",
}


def build_body(client, job, source_name, gender, target):
    sex = "남" if gender == "m" else "여"
    source = f"data/sprite/인간족/몸통/{sex}/{source_name}_{sex}"
    indices, palette = read_sprite_indexed(client.read(source + ".spr"))
    actions, _ = read_actions(client.read(source + ".act"), include_anchors=True)
    if len(actions) != len(ACTIONS) * 8:
        raise ValueError(f"Unexpected character action count: {source}")
    # Red stores the original SPR index. The existing loader resolves the palette.
    images = []
    for pixels in indices:
        rgba = np.zeros((*pixels.shape, 4), dtype=np.uint8)
        rgba[:, :, 0] = pixels
        rgba[:, :, 3] = np.where(pixels > 0, 255, 0)
        images.append(Image.fromarray(rgba))
    rendered, lookup, exported = [], {}, {}
    for group, name in enumerate(ACTIONS):
        directions = []
        for direction in range(8):
            action = actions[group * 8 + direction]
            poses = []
            for (layers, _), anchors in zip(action["frames"], action["anchors"]):
                image, origin = render_pose(images, layers)
                key = (image.size, origin, hashlib.sha256(image.tobytes()).digest())
                if key not in lookup:
                    lookup[key] = len(rendered)
                    rendered.append((image, origin))
                if len(anchors) != 1:
                    raise ValueError(f"Expected one head attachment: {source}, {name}")
                _, x, y, _ = anchors[0]
                poses.append([lookup[key], x, y])
            directions.append(poses)
        exported[name] = {"delay": actions[group * 8]["delay"], "dirs": directions}

    sheet, frames, _ = pack_sprite_atlas(rendered, share_mirrors=False)
    colors = []
    # Clown is called 클라운 in sprites and 크라운 in palettes.
    palette_name = "크라운" if job == "clown" else source_name
    for number in range(4):
        path = f"data/palette/몸/{palette_name}_{sex}_{number}.pal"
        raw = client.read(path) if path.casefold() in client.files else palette.tobytes()
        colors.append(np.frombuffer(raw, dtype=np.uint8).reshape(256, 4).copy())
        colors[-1][:, 3] = 255
        colors[-1][0, 3] = 0
    name = f"body_{job}_{gender}"
    meta = source_metadata(source + ".spr / .act")
    save_png(sheet, target / f"{name}.png", meta)
    save_png(Image.fromarray(np.stack(colors)), target / f"{name}.pal.png", meta)
    dump(target / f"{name}.json", {
        "image": f"{name}.png", "palette": f"{name}.pal.png", "palettes": len(colors),
        "frames": frames, "actions": exported,
    })
    return {"job": job, "gender": gender, "source": source, "frames": len(frames),
            "atlasSize": list(sheet.size), "palettes": len(colors)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    args = parser.parse_args()
    client = Client(args.source.resolve())
    manifest_path = ASSETS / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    target = ASSETS / "parts"
    reports = []
    for job, name in JOBS.items():
        genders = ("m",) if job == "clown" else ("f",) if job == "gypsy" else ("m", "f")
        for gender in genders:
            report = build_body(client, job, name, gender, target)
            reports.append(report)
            manifest["characters"]["bodies"].setdefault(job, {})[gender] = {
                "json": f"parts/body_{job}_{gender}.json", "palettes": report["palettes"],
            }
    # Equipment has its own importer. Advanced shields can have job-specific ACT files.
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    outputs = []
    for report in reports:
        for suffix in (".json", ".png", ".pal.png"):
            path = target / f"body_{report['job']}_{report['gender']}{suffix}"
            outputs.append({"file": path.relative_to(ASSETS).as_posix(),
                            "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})
    dump(target / "advanced-jobs-provenance.json", {
        "bodies": reports, "sources": client.used, "outputs": outputs,
        "notes": "Native SPR indices and palettes, ACT timing, transforms and head attachments. "
                 "Clown uses the male body and Gypsy the female body in the original client.",
    })
    print(json.dumps(reports, ensure_ascii=False))


if __name__ == "__main__":
    main()
