"""Rebuild the Lutie Field (Christmas festival) web assets from the extracted native client.

python3 scripts/build-xmas-map.py --source /path/to/RAGNAROK_261002-assets
Requires Pillow and numpy at build time only.
"""
from build_xmas_assets import main

if __name__ == "__main__":
    main()
