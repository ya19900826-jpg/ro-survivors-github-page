"""Build the cell block of Glast Heim Underprison F2 from the local client data."""
import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image

from build_native_stage import import_native_stage
from build_pyramid_assets import ASSETS, MapCrop, dump, source_metadata
from ro_asset_packing import save_png
from ro_client_assets import Client


# North-up GAT cells. Keep the walled cell block in the middle of gl_prison1:
# the cells along its north and west walls and the open yard. The ring
# corridor and the side wings stay as scenery: the battle keeps the hero and the
# monsters 14 cells inside the map edge, so the crop leaves 16 around the yard.
CELL_BLOCK = MapCrop(
    bounds=(80, 10, 190, 124),
    rooms=((96, 26, 174, 108),),
    start=(132, 102),
)

CHAIN = "data/texture/trea-mchain1.bmp"
SOUNDS = {"whip": "data/wav/attack_whip.wav", "chain": "data/wav/se_chain_1.wav"}


def import_zealotus_effects(source):
    """Add the chain and whip used by Zealotus's skills to the imported stage."""
    client = Client(source)
    chain = ASSETS/"fxtex/tex_prison_chain.png"
    # The straight chain in the prop texture hangs down; the game draws it rightward.
    links = client.image(CHAIN, transparent=True).crop((8, 0, 15, 98)).transpose(Image.Transpose.ROTATE_90)
    save_png(links, chain, source_metadata(CHAIN))
    outputs = [chain]
    manifest_path = ASSETS/"manifest.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["fxTextures"]["tex_prison_chain"] = "fxtex/tex_prison_chain.png"
    for name, wav in SOUNDS.items():
        key = f"gl_prison1_{name}"
        path = ASSETS/f"sounds/gl_prison1/{key}.wav"
        path.write_bytes(client.read(wav))
        manifest["sounds"][key] = path.relative_to(ASSETS).as_posix()
        outputs.append(path)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+"\n")
    report_path = ASSETS/"maps/gl_prison1/import-provenance.json"
    report = json.loads(report_path.read_text())
    added = {path.relative_to(ASSETS).as_posix(): path.read_bytes() for path in outputs}
    used = {item["file"] for item in client.used.values()}
    report["sources"] = [item for item in report["sources"] if item["file"] not in used] + list(client.used.values())
    report["outputs"] = [item for item in report["outputs"] if item["file"] not in added] + [
        {"file": file, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()} for file, data in added.items()]
    dump(report_path, report)


if __name__ == "__main__":
    # Hunter Fly (Labyrinth) and Cramp already have full sheets.
    # The extracted data has no external BGM directory. Share the castle theme.
    actors = (("skel_prisoner", "skel_prisoner"), ("zombie_prisoner", "zombie_prisoner"),
              ("injustice", "injustice"), ("rybio", "rybio"), ("phendark", "phendark"),
              ("zealotus", "zherlthsh"))
    import_native_stage("gl_prison1", "gl_prison1", actors, __doc__, crop=CELL_BLOCK, shared_bgm="glast")
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    import_zealotus_effects(parser.parse_args().source.resolve())
