"""Import Lutie Field (xmas_fild01) terrain, props, monsters and BGM from an extracted RO client.

python3 scripts/build-xmas-map.py --source /path/to/RAGNAROK_261002-assets
Build dependencies: Pillow and numpy. Runtime needs only the exported web assets.
"""
from build_native_stage import import_native_stage

# Lutie Field, the snowfield around the town where Lutie's monsters live (the town
# map itself has none).
MAP = "xmas_fild01"
FOLDER = "xmas"
# Regulars are Lutie Field / Toy Factory residents from the client's navigation data
# (navi_mob_tw.lub). Bosses: Stormy Knight (Toy Factory MVP), Ice Cave residents and
# the client's Christmas event variants. A source with a
# NPCs come from data/sprite/npc/ (the Santa NPC); monsters from data/sprite/몬스터/.
MONSTERS = (("cookie_xmas", "cookie_xmas"), ("marin", "marin"), ("garm_baby", "garm_baby"), ("cookie", "cookie"),
            ("cruiser", "xm_cruiser"), ("mystcase", "xm_mystcase"),
            ("xmas_jakk", "jakk_xmas"), ("ice_titan", "ice_titan"), ("snowier", "snowier"), ("antonio", "antonio"),
            ("xmas_goblin", "gobline_xmas"), ("xmas_orc", "orc_xmas"), ("knight_of_windstorm", "knight_of_windstorm"),
            ("garm", "garm"))
NPCS = (("npc_santa", "4_m_santa"),)
# Night lights: the star on the field's decorated tree and the wreaths on the two houses.
# (One light per prop: the tree's eight ornaments stacked on the star wash it out.)
LIGHTS = ("xmas_별.rsm", "xmas_리스2.rsm")


def main():
    # Santa stands still facing the plaza: one direction keeps his eagerly loaded sheet small.
    import_native_stage(MAP, FOLDER, MONSTERS, __doc__, npcs=NPCS, light_models=LIGHTS, front_npcs=("npc_santa",))


if __name__ == "__main__":
    main()
