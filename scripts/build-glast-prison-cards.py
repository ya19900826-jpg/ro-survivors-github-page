"""Pack the six Glast Heim Underprison cards and the native sleep mark.

python3 scripts/build-glast-prison-cards.py --source /path/to/RAGNAROK_261002-assets
"""
import argparse
import json
from pathlib import Path

from build_pyramid_assets import ASSETS, build_sprite, source_metadata
from ro_asset_packing import save_png
from ro_client_assets import Client

CARDS = {
    4194: ("Rybio", "Armor", [
        "3% chance when physically hit to stun the attacker for 2 seconds.",
        "Base DEX 77 or higher raises the chance to 9%.",
    ]),
    4222: ("Skeleton Prisoner", "Armor", [
        "3% chance when physically hit to put the attacker to sleep for 3 seconds.",
        "Any damage wakes it.",
    ]),
    4268: ("Injustice", "Weapon", ["8% chance on a physical hit to cast Level 1 Sonic Blow on that enemy."]),
    4275: ("Zombie Prisoner", "Shoes", ["EXP from Undead monsters +10%."]),
    4277: ("Zealotus", "Shield", ["LUK +2.", "Arrow Vulcan and Dissonance damage +10%."]),
    4329: ("Phendark", "Weapon", [
        "Melee physical attacks absorb 1% of the damage dealt to Demi-Human monsters and players as HP.",
        "Shares the lifesteal cap.",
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
    report = build_sprite(client, "fx_sleep", ASSETS / "sprites", manifest,
                          source="data/sprite/이팩트/status-sleep", effect=True)
    print(json.dumps(report, ensure_ascii=False))
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
