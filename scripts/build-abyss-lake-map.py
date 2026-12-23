"""Build the three floors of Abyss Lake Underground Cave and its dragons from the local client data."""
from build_native_stage import import_native_stage
from build_pyramid_assets import FloorPlan


if __name__ == "__main__":
    # The three native maps share one canvas, 20 GAT cells apart. ABYSS_FLOORS in
    # standalone-abyss-lake.js uses the same GAT corners. The hero starts in the hall of floor 1.
    plan = FloorPlan(420, 160, (("abyss_01", 0, 5), ("abyss_02", 160, 5), ("abyss_03", 320, 30)), (150, 140))
    # The extracted data has no external BGM directory. Share the Geffen Dungeon theme.
    actors = (("novus", "novus"), ("novus_yellow", "novus_"), ("ferus", "ferus"), ("ferus_green", "ferus_"),
              ("acidus", "acidus"), ("acidus_silver", "acidus_"), ("dragon_egg", "dragon_egg"),
              ("hydrolancer", "hydro"), ("detale", "detale"))
    import_native_stage("abyss_lake", "abyss_03", actors, __doc__, shared_bgm="geffen_dungeon", drop_black=True, plan=plan)
