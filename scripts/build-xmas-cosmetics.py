"""Rebuild the Snow Festival cosmetics and gift-ball items from the extracted native client.

python3 scripts/build-xmas-cosmetics.py --source /path/to/RAGNAROK_261002-assets
Requires Pillow and numpy at build time only.
"""
from build_xmas_cosmetics import main

if __name__ == "__main__":
    main()
