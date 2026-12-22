"""Pack the five new Chivalry cards from the supplied client.

python3 scripts/build-knights-hall-cards.py --source /path/to/RAGNAROK_261002-assets
"""
import argparse
import json
from pathlib import Path

from PIL import Image
from ro_asset_packing import save_png

ASSETS = Path(__file__).resolve().parents[1] / "ro-survivors-frontend-2026-12-02" / "assets"
CARDS = {
    4133: ("Raydric", "Garment", ["Take 20% less damage from Neutral monsters."]),
    4187: ("Raydric Archer", "Accessory", ["DEX +2.", "Basic attack speed +5%."]),
    4253: ("Alice", "Shield", [
        "Take 40% less physical damage from minibosses and MVPs.",
        "Take 40% more physical damage from normal and elite monsters.",
    ]),
    4303: ("Giant Whisper", "Garment", [
        "Dodge +2%.", "Base STR 80 or higher grants ATK +20.",
        "Base VIT 80 or higher grants Max HP +3%.", "Base LUK 80 or higher grants Critical Chance +3%.",
    ]),
    4169: ("Dark Illusion", "Headgear", [
        "Cast time -20%.",
        "With Dark Lord Card, Max HP +10%.",
    ]),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    data = parser.parse_args().source / "grf-content/data/data"
    ui = data / "texture/유저인터페이스"
    table = (data / "num2cardillustnametable.txt").read_text(encoding="cp949", errors="replace")
    names = {k: v for k, v, *_ in (line.split("#") for line in table.splitlines() if "#" in line)}
    path = ASSETS / "manifest.json"
    manifest = json.loads(path.read_text())
    manifest["cards"]["4185"]["description"] = [
        "INT +1.", "Acolyte classes gain an additional 1 INT and 1 Armor.",
        "_______________________", "Type: Card", "Compound on: Headgear", "Weight: 1",
    ]
    for number, (name, slot, effects) in CARDS.items():
        key = str(number)
        with Image.open(ui / "cardbmp" / (names[key] + ".bmp")) as image:
            if image.size != (300, 400):
                raise ValueError("Unexpected card dimensions for " + key)
            save_png(image, ASSETS / f"cards/{key}.png")
        manifest["cards"][key] = {
            "name": name + " Card", "image": f"cards/{key}.png",
            "description": effects + ["_______________________", "Type: Card", "Compound on: " + slot, "Weight: 1"],
        }
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
