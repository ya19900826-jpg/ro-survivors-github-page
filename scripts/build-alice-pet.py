"""Pack the Alice, Aliza and Zealotus companions and their eggs from the Glast Heim client.

python3 scripts/build-alice-pet.py --source /path/to/RAGNAROK_261002-assets
"""
import argparse
import json
from pathlib import Path

from PIL import Image

from build_pyramid_assets import ASSETS, build_sprite, source_metadata
from ro_asset_packing import save_png
from ro_client_assets import Client


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    client = Client(parser.parse_args().source)
    path = ASSETS / "manifest.json"
    manifest = json.loads(path.read_text())

    # Alice, Aliza, Zealotus and Lunatic share the client's neutral egg. Verify the visible
    # pixels before sharing the icon in the inventory and on the ground.
    egg = "data/texture/유저인터페이스"
    icon = manifest["items"]["9004"]["icon"]
    native = client.image(f"{egg}/item/무속성알.bmp", transparent=True)
    shared = Image.open(ASSETS / icon).convert("RGBA")
    if native.size != shared.size or native.convert("RGBa").tobytes() != shared.convert("RGBa").tobytes():
        raise ValueError("The shared icon no longer matches Alice's neutral egg")

    source = f"{egg}/collection/무속성알.bmp"
    save_png(client.image(source), ASSETS / "items/9027_art.png", source_metadata(source))

    # petinfo.lub maps these pets to their monster sprites. Keep only companion
    # actions so town and expeditions don't need either full combat atlas.
    for name, monster in (("alice", "alice"), ("aliza", "aliza"), ("zealotus", "zherlthsh")):
        pet = name + "_pet"
        report = build_sprite(client, pet, ASSETS / "sprites", manifest,
                              source=f"data/sprite/몬스터/{monster}", folder="pets",
                              states=("idle", "walk"))
        print(json.dumps(report, ensure_ascii=False))
    manifest["items"]["9027"] = {
        "name": "Alice Egg", "slots": 0, "icon": icon, "art": "items/9027_art.png",
        "description": ["Alice's egg hatches at the end of the expedition.", "Type: Monster Egg"],
    }
    manifest["items"]["9120"] = {
        "name": "Aliza Egg", "slots": 0, "icon": icon, "art": "items/9027_art.png",
        "description": ["Aliza evolves from Alice at the Pet Keeper.", "Type: Monster Egg"],
    }
    manifest["items"]["9026"] = {
        "name": "Zealotus Egg", "slots": 0, "icon": icon, "art": "items/9027_art.png",
        "description": ["Zealotus's egg hatches at the end of the expedition.", "Type: Monster Egg"],
    }
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
