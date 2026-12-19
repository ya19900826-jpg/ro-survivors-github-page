"""Pack the Garm Baby pet (Garm's egg, Snow Festival) from the native Garm Baby monster sprite.

The original client has no Garm Baby pet, so the pet uses the Lutie Field monster's own
idle and walk actions, like Maya's pet. Only the two follower states are packed so the
pet stays small in town.

python3 scripts/build-garm-pet.py --source /path/to/RAGNAROK_261002-assets
"""
import argparse
import json
from pathlib import Path

from build_pyramid_assets import ASSETS, build_sprite
from ro_asset_packing import shared_sound_files
from ro_client_assets import Client


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    client = Client(parser.parse_args().source.resolve())
    manifest = json.loads((ASSETS / "manifest.json").read_text())
    # The pet is keyed by the monster that drops its egg (Garm); its sheet lives beside the
    # other companions. Walk sounds reuse the Snow Festival's byte-identical copies.
    target = ASSETS / manifest["sprites"]["garm_pet"]
    report = build_sprite(client, target.stem, target.parent, manifest,
                          source="data/sprite/몬스터/garm_baby", folder="xmas",
                          sound_files=shared_sound_files(ASSETS, manifest),
                          states=("idle", "walk"))
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
