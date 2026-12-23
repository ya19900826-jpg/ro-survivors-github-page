"""Pack the nine Abyss Lake cards.

python3 scripts/build-abyss-lake-cards.py --source /path/to/RAGNAROK_261002-assets
"""
import argparse
import json
from pathlib import Path

from build_pyramid_assets import ASSETS, source_metadata
from ro_asset_packing import save_png
from ro_client_assets import Client

CARDS = {
    4378: ("Gold Acidus", "Shoes", ["Max HP +8%."]),
    4379: ("Blue Acidus", "Headgear", ["Cooldown reduction +3%."]),
    4380: ("Red Ferus", "Weapon", ["Fire Pillar and Meteor Storm damage +8%."]),
    4381: ("Green Ferus", "Shoes", ["VIT +1.", "Max HP +5%."]),
    4382: ("Yellow Novus", "Armor", ["Max HP +60.", "HP regeneration +1 per second."]),
    4383: ("Novus", "Armor", ["5% chance when physically hit to blind the attacker for 3 seconds."]),
    4384: ("Hydrolancer", "Accessory", ["8% chance to cancel a magic hit."]),
    4385: ("Dragon Egg", "Accessory", ["EXP from Dragon monsters +10%."]),
    4386: ("Detardeurus", "Armor", [
        "Magic damage taken -10%.",
        "7% chance when hit by magic to become immune to magic damage for 4 seconds.",
    ]),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    client = Client(parser.parse_args().source.resolve())
    path = ASSETS / "manifest.json"
    manifest = json.loads(path.read_text())
    table = client.read("data/num2cardillustnametable.txt").decode("cp949", errors="replace")
    names = {k: v for k, v, *_ in (line.split("#") for line in table.splitlines() if "#" in line)}
    for number, (name, slot, effects) in CARDS.items():
        key = str(number)
        source = f"data/texture/유저인터페이스/cardbmp/{names[key]}.bmp"
        image = client.image(source)
        if image.size != (300, 400):
            raise ValueError("Unexpected card dimensions for " + key)
        save_png(image, ASSETS / f"cards/{key}.png", source_metadata(source))
        manifest["cards"][key] = {
            "name": name + " Card", "image": f"cards/{key}.png",
            "description": effects + ["_______________________", "Type: Card", "Compound on: " + slot, "Weight: 1"],
        }
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
