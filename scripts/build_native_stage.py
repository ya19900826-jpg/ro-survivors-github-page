"""Import a stage's native map, monsters and BGM from an extracted RO client.

Shared by build_orc_village_assets.py and build_labyrinth_assets.py.
Build dependencies: Pillow and numpy. Runtime needs only the exported web assets.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

from ro_client_assets import Client
from ro_asset_packing import shared_sound_files
from build_pyramid_assets import ASSETS, build_map, build_sprite, dump

def bgm_name(client, map_name):
    """Resolve the map's BGM through the client's own mp3nametable."""
    for table in ("data/mp3nametable.txt",):
        for line in client.read(table).decode("cp949", "replace").splitlines():
            parts = line.split("#")
            if len(parts) >= 2 and parts[0].casefold() == f"{map_name}.rsw":
                return Path(parts[1].replace("\\\\", "/").replace("\\", "/")).name
    raise KeyError(f"No BGM for {map_name}")


def import_native_stage(MAP, FOLDER, MONSTERS, description, *, crop=None, minimap_path=None, npcs=(), variants=None, light_models=(), front_npcs=(), shared_bgm=None, drop_black=False, plan=None):
    """MONSTERS: (asset id, client sprite name) pairs to import into sprites/FOLDER/.
    light_models: RSM file names whose instances light up at night (map.json "lights").
    front_npcs: NPC ids imported with only their front-facing direction (smaller startup sheet).
    plan: a FloorPlan that joins several native maps into MAP."""
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--source", type=Path, required=True)
    args = parser.parse_args()
    root = args.source.resolve()
    client = Client(root)
    manifest_path = ASSETS/"manifest.json"
    manifest = json.loads(manifest_path.read_text())
    # Resolve the audio before replacing any existing map or sprite folders.
    source_map = plan.floors[0][0] if plan else MAP
    track = bgm_name(client, source_map)
    bgm = {"track": track, "source": f"data/mp3nametable.txt → {source_map}.rsw"}
    if shared_bgm:
        bgm_file = manifest["bgm"][shared_bgm]
        bgm_bytes = (ASSETS/bgm_file).read_bytes()
        bgm = {"shared": shared_bgm, "source": bgm_file, "nativeTrack": track}
    else:
        bgm_file = f"bgm/{FOLDER}.mp3"
        bgm_source = root/"extracted/app/BGM"/track
        bgm_bytes = bgm_source.read_bytes()
    for category, folder in (("sprites", f"sprites/{FOLDER}/"), ("sounds", f"sounds/{FOLDER}/")):
        manifest[category] = {key: value for key, value in manifest[category].items()
                              if not value.startswith(folder) and not (category == "sounds" and key.startswith(FOLDER+"_"))}
    sound_files = shared_sound_files(ASSETS, manifest)
    (ASSETS.parent.parent/"test-results").mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=f"{FOLDER}-import-", dir=ASSETS.parent.parent/"test-results") as temporary:
        stage = Path(temporary)
        (stage/f"sprites/{FOLDER}").mkdir(parents=True)
        report = build_map(client, stage/f"maps/{MAP}", name=MAP, map_id=MAP, crop=crop, minimap_path=minimap_path,
                           light_models=light_models, drop_black=drop_black, plan=plan)
        if variants:
            # Generate related maps in the same staging directory and provenance report.
            report["variants"] = variants(stage/f"maps/{MAP}")
            for key, variant in report["variants"].items():
                manifest["maps"][key] = f"maps/{MAP}/" + variant["file"]
        monsters = [build_sprite(client, name, stage/f"sprites/{FOLDER}", manifest, source=f"data/sprite/몬스터/{source}",
                                 sound_files=sound_files, folder=FOLDER, truecolor=True) for name, source in MONSTERS]
        actors = [build_sprite(client, name, stage/f"sprites/{FOLDER}", manifest, source=f"data/sprite/npc/{source}",
                               sound_files=sound_files, folder=FOLDER, truecolor=True, states=("idle",), front_only=name in front_npcs)
                  for name, source in npcs]
        for relative in [f"maps/{MAP}", f"sprites/{FOLDER}", f"sounds/{FOLDER}"]:
            src, dest = stage/relative, ASSETS/relative
            if dest.exists():
                shutil.rmtree(dest)
            if src.exists():
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copytree(src, dest)
    if not shared_bgm:
        (ASSETS/bgm_file).write_bytes(bgm_bytes)
        manifest["bgm"][FOLDER] = bgm_file
    manifest["maps"][MAP] = f"maps/{MAP}/map.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+"\n")
    outputs = []
    for folder in (f"maps/{MAP}", f"sprites/{FOLDER}", f"sounds/{FOLDER}"):
        for path in sorted((ASSETS/folder).rglob("*")) if (ASSETS/folder).exists() else []:
            if path.is_file() and path.name != "import-provenance.json":
                data = path.read_bytes()
                outputs.append({"file": path.relative_to(ASSETS).as_posix(), "bytes": len(data),
                                "sha256": hashlib.sha256(data).hexdigest()})
    shared = []
    audio = {"file": bgm_file, "bytes": len(bgm_bytes), "sha256": hashlib.sha256(bgm_bytes).hexdigest()}
    (shared if shared_bgm else outputs).append(audio)
    for relative in sorted({value for key, value in manifest["sounds"].items()
                            if key.startswith(FOLDER+"_") and not value.startswith(f"sounds/{FOLDER}/")}):
        data = (ASSETS/relative).read_bytes()
        shared.append({"file": relative, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    sources = list(client.used.values())
    if minimap_path:
        sources.append({"origin": "user-supplied screenshot", **next(
            item for item in outputs if item["file"] == f"maps/{MAP}/minimap.png")})
    if not shared_bgm:
        sources.append({**audio, "file": bgm_source.relative_to(root).as_posix()})
    dump(ASSETS/f"maps/{MAP}/import-provenance.json", {
        "installer": "RAGNAROK_261002.exe", "installerSHA256": "3d4202eb52b885b94b4e84b40ae5669b97d0c3649a8302f2246d0d1af0e1dc71",
        "map": report, "bgm": bgm,
        "monsters": monsters, **({"npcs": actors} if actors else {}),
        "sources": sources, "outputs": outputs, "sharedOutputs": shared, "missing": [],
        "notes": ("Native GND/RSW/GAT floors placed side by side, " if plan else "Native GND/RSW/GAT map, ") + ("user-supplied minimap" if minimap_path else "client minimap") +
                 (", shared BGM" if shared_bgm else ", the map's own BGM") +
                 ", SPR pixels (indexed and truecolor) and ACT timing. "
                 "Lossless packing only; no generated artwork or custom recoloring."
                 + (" Plain black ceiling masks are left out." if drop_black else "")})
    print(json.dumps({"map": report, "bgm": shared_bgm or track, "monsters": monsters}, ensure_ascii=False))

