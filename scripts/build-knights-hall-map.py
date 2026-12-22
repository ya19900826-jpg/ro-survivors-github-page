"""Build the southern hall of Glast Heim Chivalry 1F from the local client data."""
from build_native_stage import import_native_stage
from build_pyramid_assets import MapCrop


# North-up GAT cells. Keep the two rows of pillars, central aisle and side
# lanes. The outer patrol route and corridors are scenery for the camera.
HALL = MapCrop(
    bounds=(76, 152, 224, 300),
    rooms=((108, 184, 192, 284),),
    start=(150, 254),
)

if __name__ == "__main__":
    # Rideword and Khalitzburg already have full sheets.
    # The extracted data has no external BGM directory. Share the castle theme.
    actors = ("raydric", "raydric_archer", "alice", "whisper_boss", "dark_illusion")
    import_native_stage("gl_knt01", "gl_knt01", [(name, name) for name in actors],
                        __doc__, crop=HALL, shared_bgm="glast")
