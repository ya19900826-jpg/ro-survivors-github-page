"""Import Pyramid 6F terrain, props and monster animations from an extracted RO client.

python3 scripts/build-pyramid-map.py --source /path/to/RAGNAROK_261002-assets
Build dependencies: Pillow and numpy. Runtime needs only the exported web assets.
"""
import argparse
from collections import deque
from dataclasses import dataclass
import hashlib
import json
import math
from pathlib import Path
import shutil
import tempfile

import numpy as np
from PIL import Image, ImageFilter, ImageOps
from PIL.PngImagePlugin import PngInfo

from ro_client_assets import Client, Reader, read_actions, read_model, read_sprite, read_world
from ro_asset_packing import pack_sprite_atlas, save_png, shared_sound_files

ASSETS = Path(__file__).resolve().parents[1] / "ro-survivors-frontend-2026-12-02/assets"
MONSTERS = ("mummy", "ancient_mummy", "isis", "matyr", "mimic", "osiris")


def dump(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n")


def source_metadata(source):
    info = PngInfo()
    origin = source.encode('unicode_escape').decode('ascii')
    info.add_text('impeccable:prompt',f'Origin: supplied RAGNAROK_261002.exe; {origin}. Native client artwork; format conversion and original ACT transforms only.')
    return info


def connected_mask(mask):
    """Keep the largest native component; never create passages through walls."""
    h,w = mask.shape
    seen,components = set(),[]
    for yy,xx in zip(*np.where(mask)):
        point = int(xx),int(yy)
        if point in seen:
            continue
        component,queue = [],deque([point])
        seen.add(point)
        while queue:
            x,y = queue.popleft()
            component.append((x,y))
            for nx,ny in ((x-1,y),(x+1,y),(x,y-1),(x,y+1)):
                if 0 <= nx < w and 0 <= ny < h and mask[ny,nx] and (nx,ny) not in seen:
                    seen.add((nx,ny))
                    queue.append((nx,ny))
        components.append(component)
    component = max(components,key=len)
    result = np.zeros_like(mask)
    for x,y in component:
        result[y,x] = 1
    return result,component,int(mask.sum())-len(component)


@dataclass(frozen=True)
class MapCrop:
    """Half-open, north-up GAT rectangles. Keep scenery around the playable rooms."""
    bounds: tuple
    rooms: tuple
    start: tuple

    def walkable(self, mask):
        kept = np.zeros_like(mask)
        for left, top, right, bottom in self.rooms:
            kept[top:bottom, left:right] = mask[top:bottom, left:right]
        x0, y0, x1, y1 = self.bounds
        return kept[y0:y1, x0:x1]

    def minimap(self, image, mask, gw, gh):
        # Keep the native entrance and fence artwork, hiding paths outside the rooms.
        x0, y0, x1, y1 = self.bounds
        scale = min(image.width/gw, image.height/gh)
        ox, oy = (image.width-gw*scale)/2, (image.height-gh*scale)/2
        result = image.crop((ox+x0*scale, oy+y0*scale, ox+x1*scale, oy+y1*scale))
        visible = Image.fromarray(mask*255).resize(result.size, Image.Resampling.NEAREST)
        visible = visible.filter(ImageFilter.MaxFilter(5))
        result.paste((0, 0, 0, 0), mask=ImageOps.invert(visible))
        return result

    def world(self, instances, fires, gw, gh, zoom):
        # RSW positions use the map centre, with positive Z pointing north.
        x0, y0, x1, y1 = self.bounds
        dx = (gw-x0-x1)*zoom/4
        dz = (y0+y1-gh)*zoom/4

        def inside(x, y, z):
            return x0 <= gw/2+2*x/zoom < x1 and y0 <= gh/2-2*z/zoom < y1

        def local(x, y, z):
            return x+dx, y, z+dz

        return ([{**m, "pos":local(*m["pos"])} for m in instances if inside(*m["pos"])],
                [local(*p) for p in fires if inside(*p)])


def without_black_faces(values, image):
    """Drop the triangles (x, y, z, u, v per corner) that only show black texels."""
    pixels = np.asarray(image.convert("RGB")).max(axis=2)
    h,w = pixels.shape
    faces = np.asarray(values,dtype="<f8").reshape(-1,3,5)
    steps = [(a/8,b/8) for a in range(9) for b in range(9-a)]
    weights = np.array([(a,b,1-a-b) for a,b in steps])
    uv = np.einsum("pc,fcd->fpd",weights,faces[:,:,3:])
    seen = pixels[np.floor(uv[...,1]*h).astype(int)%h, np.floor(uv[...,0]*w).astype(int)%w]
    return faces[seen.max(axis=1) >= 16].ravel().tolist()


@dataclass(frozen=True)
class Ground:
    """A GND 1.7 ground. Cube rows run from south to north."""
    width: int
    height: int
    zoom: float
    textures: list
    lightmaps: np.ndarray
    surfaces: list
    cubes: list


def read_ground(client, name):
    r = Reader(client.read(f"data/{name}.gnd"))
    if r.take(4) != b"GRGN" or r.unpack("BB") != (1,7):
        raise ValueError("Expected GND 1.7")
    width,height,zoom = r.unpack("IIf")
    count,length = r.unpack("II")
    textures = [r.string(length) for _ in range(count)]
    light_count,lw,lh,pixel = r.unpack("4I")
    if (lw,lh,pixel) != (8,8,1):
        raise ValueError("Unsupported GND lightmap layout")
    lightmaps = np.frombuffer(r.take(light_count*256),dtype=np.uint8).reshape(light_count,256)
    surfaces = [r.unpack("8fHH4B") for _ in range(r.one())]
    cubes = [r.unpack("4f3i") for _ in range(width*height)]
    if r.at != len(r.data):
        raise ValueError("Unexpected trailing GND data")
    return Ground(width,height,zoom,textures,lightmaps,surfaces,cubes)


GAT_CELL = np.dtype([("heights","<f4",4),("type","<u4")])


def read_collision(client, name, ground):
    """GAT cells as north-up rows."""
    gat = Reader(client.read(f"data/{name}.gat"))
    if gat.take(4) != b"GRAT" or gat.unpack("BB") != (1,2):
        raise ValueError("Expected GAT 1.2")
    gw,gh = gat.unpack("II")
    if (gw,gh) != (ground.width*2,ground.height*2):
        raise ValueError("Ground and collision dimensions differ")
    return np.frombuffer(gat.take(gw*gh*20),dtype=GAT_CELL).reshape(gh,gw)[::-1]


def walkable_cells(raw):
    return np.isin(raw["type"],[0,3,6]).astype(np.uint8)


@dataclass(frozen=True)
class FloorPlan:
    """Several native maps side by side on one canvas, like the client's own multi-floor maps.
    floors: (map name, left, top) in whole GND tiles, north-up. Nothing connects them: the game
    moves the players. The lighting of the last floor is used for all of them."""
    width: int
    height: int
    floors: tuple
    start: tuple

    def ground(self, client):
        parts = [read_ground(client,name) for name,_,_ in self.floors]
        if len({part.zoom for part in parts}) != 1:
            raise ValueError("Floors use different tile sizes")
        textures,lightmaps,surfaces = [],[],[]
        cubes = [(0.,0.,0.,0.,-1,-1,-1)]*(self.width*self.height)
        for part,(_,left,top) in zip(parts,self.floors):
            if left < 0 or top < 0 or left+part.width > self.width or top+part.height > self.height:
                raise ValueError("Floor outside the canvas")
            ids = [textures.index(t) if t in textures else textures.append(t) or len(textures)-1 for t in part.textures]
            first,light = len(surfaces),sum(map(len,lightmaps))
            surfaces += [(*s[:8],ids[s[8]],s[9]+light,*s[10:]) for s in part.surfaces]
            lightmaps.append(part.lightmaps)
            south = self.height-top-part.height
            for sy in range(part.height):
                row = part.cubes[sy*part.width:(sy+1)*part.width]
                at = (south+sy)*self.width+left
                cubes[at:at+part.width] = [(*c[:4],*(s+first if s >= 0 else -1 for s in c[4:])) for c in row]
        return parts,Ground(self.width,self.height,parts[0].zoom,textures,np.concatenate(lightmaps),surfaces,cubes)

    def collision(self, client, parts):
        """Merged cells, plus the largest connected room of every floor."""
        raw = np.zeros((self.height*2,self.width*2),dtype=GAT_CELL)
        raw["type"] = 1
        mask = np.zeros(raw.shape,dtype=np.uint8)
        connected,discarded = [],0
        for part,(name,left,top) in zip(parts,self.floors):
            area = slice(top*2,(top+part.height)*2),slice(left*2,(left+part.width)*2)
            raw[area] = read_collision(client,name,part)
            mask[area],cells,dropped = connected_mask(walkable_cells(raw[area]))
            connected += [(x+left*2,y+top*2) for x,y in cells]
            discarded += dropped
        if self.start not in connected:
            raise ValueError("Spawn outside the walkable floors")
        return raw,mask,connected,discarded

    def world(self, client, parts):
        instances,fires = [],[]
        for part,(name,left,top) in zip(parts,self.floors):
            models,flames,lighting = read_world(client.read(f"data/{name}.rsw"))
            # RSW positions use the map centre, with positive Z pointing north.
            dx = (left+(part.width-self.width)/2)*part.zoom
            dz = ((self.height-part.height)/2-top)*part.zoom
            move = lambda p: (p[0]+dx,p[1],p[2]+dz)
            instances += [{**item,"pos":move(item["pos"])} for item in models]
            fires += [move(p) for p in flames]
        return instances,fires,lighting

    def minimap(self, client, parts):
        scale = 512/max(max(part.width,part.height) for part in parts)
        result = Image.new("RGBA",(round(self.width*scale),round(self.height*scale)))
        for part,(name,left,top) in zip(parts,self.floors):
            image = client.image(minimap_file(name),transparent=True).convert("RGBA")
            image = image.resize((round(part.width*scale),round(part.height*scale)),Image.Resampling.LANCZOS)
            result.paste(image,(round(left*scale),round(top*scale)))
        return result


def minimap_file(name):
    return f"data/texture/유저인터페이스/map/{name}.bmp"


def build_map(client, target, name="moc_pryd06", map_id="pyramid", *, crop=None, minimap_path=None, light_models=(), drop_black=False, plan=None):
    """light_models: RSM file names whose instances become night lights (map.json "lights").
    drop_black: leave out ground, walls and model faces painted plain black. They fade rocks into a
    dark ceiling, but from this camera they cover the floor.
    plan: a FloorPlan that joins several native maps instead of reading `name`."""
    target.mkdir(parents=True)
    if plan and (crop or minimap_path):
        raise ValueError("A floor plan can't be cropped")
    parts,ground = plan.ground(client) if plan else (None,read_ground(client,name))
    width,height,zoom = ground.width,ground.height,ground.zoom
    textures,lightmaps,surfaces,cubes = ground.textures,ground.lightmaps,ground.surfaces,ground.cubes
    count = len(textures)
    images = [client.image("data/texture/"+file) for file in textures]
    tile = max(max(im.size) for im in images)+2
    cols = math.ceil(math.sqrt(count))
    side = 2**math.ceil(math.log2(cols*tile))
    atlas = Image.new("RGBA",(side,side),(0,0,0,255))
    for i,im in enumerate(images):
        x,y = (i%cols)*tile+1,(i//cols)*tile+1
        atlas.paste(im,(x,y))
        # Extrude borders to avoid filtering neighbouring atlas tiles.
        atlas.paste(im.crop((0,0,1,im.height)),(x-1,y))
        atlas.paste(im.crop((im.width-1,0,im.width,im.height)),(x+im.width,y))
        atlas.paste(im.crop((0,0,im.width,1)),(x,y-1))
        atlas.paste(im.crop((0,im.height-1,im.width,im.height)),(x,y+im.height))
    save_png(atlas.convert("RGB"),target/"atlas.png")
    if drop_black:
        black = {i for i,im in enumerate(images) if max(high for _,high in im.convert("RGB").getextrema()) == 0}
        cubes = [(*cube[:4],*(-1 if s >= 0 and surfaces[s][8] in black else s for s in cube[4:])) for cube in cubes]
    if crop:
        if any(v % 2 for v in crop.bounds):
            raise ValueError("GAT crop must align to whole GND tiles")
        left, top, right, bottom = (v//2 for v in crop.bounds)
        if not (0 <= left < right <= width and 0 <= top < bottom <= height):
            raise ValueError("Crop outside source map")
        cubes = [cubes[sy*width+x] for sy in range(height-bottom, height-top) for x in range(left,right)]
        width, height = right-left, bottom-top

    def uv(index, order):
        surface = surfaces[index]
        texture = surface[8]
        if texture >= len(images):
            raise ValueError("GND texture index out of range")
        x,y = (texture%cols)*tile+1,(texture//cols)*tile+1
        w,h = images[texture].size
        return [v for j in order for v in ((x+surface[j]*w)/side,(y+surface[j+4]*h)/side)]

    cells = np.full((height,width,8),np.nan,dtype="<f4")
    heights = np.empty((height,width,4),dtype="<f4")
    shadow = np.full((height*6,width*6),255,dtype=np.uint8)
    light = np.zeros((height*6,width*6,3),dtype=np.uint8)
    walls = []
    for sy in range(height):
        y = height-1-sy
        for x in range(width):
            cube = cubes[sy*width+x]
            heights[y,x] = [cube[2],cube[3],cube[0],cube[1]]
            if cube[4] >= 0:
                cells[y,x] = uv(cube[4],[2,3,0,1])
                lm = lightmaps[surfaces[cube[4]][9]]
                shadow[y*6:y*6+6,x*6:x*6+6] = lm[:64].reshape(8,8)[1:7,1:7][::-1]
                light[y*6:y*6+6,x*6:x*6+6] = lm[64:].reshape(8,8,3)[1:7,1:7][::-1]
            if cube[5] >= 0 and sy+1 < height:
                other = cubes[(sy+1)*width+x]
                walls.extend([x,y,cube[2],x+1,y,cube[3],x,y,other[0],x+1,y,other[1],*uv(cube[5],[0,1,2,3])])
            if cube[6] >= 0 and x+1 < width:
                other = cubes[sy*width+x+1]
                walls.extend([x+1,y+1,cube[1],x+1,y,cube[3],x+1,y+1,other[0],x+1,y,other[2],*uv(cube[6],[0,1,2,3])])
    cells.tofile(target/"cells.bin")
    heights.tofile(target/"heights.bin")
    np.asarray(walls,dtype="<f4").tofile(target/"walls.bin")
    save_png(Image.fromarray(shadow),target/"shadow.png")
    save_png(Image.fromarray(light),target/"light.png")

    if plan:
        raw,mask,connected,discarded = plan.collision(client,parts)
    else:
        raw = read_collision(client,name,ground)
        gh,gw = raw.shape
        walkable = walkable_cells(raw)
        if crop:
            walkable = crop.walkable(walkable)
            raw = raw[top*2:bottom*2, left*2:right*2]
        mask,connected,discarded = connected_mask(walkable)
    mask.tofile(target/"walk.bin")
    raw["heights"][:,:,[2,3,0,1]].astype("<f4").tofile(target/"altitude.bin")
    instances,fires,lighting = plan.world(client,parts) if plan else read_world(client.read(f"data/{name}.rsw"))
    if plan:
        start = plan.start
    elif crop:
        instances, fires = crop.world(instances, fires, gw, gh, zoom)
        start = crop.start[0]-left*2, crop.start[1]-top*2
        if start not in connected:
            raise ValueError("Spawn outside playable crop")
    else:
        start = min(connected,key=lambda p:(p[0]-gw*.5)**2+(p[1]-gh*.8)**2)
    minimap_info = {}
    if minimap_path:
        # The supplied screenshot covers the room, excluding the camera margin.
        (x0, y0, x1, y1), = crop.rooms
        minimap_info["minimapBounds"] = dict(x0=x0-left*2, y0=y0-top*2, x1=x1-left*2, y1=y1-top*2)
        minimap_source = "user-supplied screenshot"
        shutil.copyfile(minimap_path, target/"minimap.png")
    elif plan:
        minimap_source = " + ".join(minimap_file(floor) for floor,_,_ in plan.floors)
        save_png(plan.minimap(client,parts),target/"minimap.png",source_metadata(minimap_source))
    else:
        minimap_source = minimap_file(name)
        minimap = client.image(minimap_source,transparent=True)
        if crop:
            minimap = crop.minimap(minimap, mask, gw, gh)
        save_png(minimap,target/"minimap.png",source_metadata(minimap_source))
    gh, gw = mask.shape
    model_files = sorted({item["file"] for item in instances})
    model_data,models,texture_ids,images = [],[],{},{}
    (target/"models").mkdir()
    for file in model_files:
        meshes = []
        for texture,values in read_model(client.read("data/model/"+file)).items():
            if texture not in texture_ids:
                tid = texture_ids[texture] = len(texture_ids)
                images[texture] = client.image("data/texture/"+texture,transparent=True)
                save_png(images[texture],target/f"models/t{tid}.png")
            if drop_black:
                values = without_black_faces(values,images[texture])
                if not values:
                    continue
            meshes.append({"tex":texture_ids[texture],"offset":len(model_data),"count":len(values)//5})
            model_data.extend(values)
        models.append({"file":file,"meshes":meshes})
    np.asarray(model_data,dtype="<f4").tofile(target/"models.bin")
    dump(target/"models.json",{"textures":[f"models/t{i}.png" for i in range(len(texture_ids))],
         "models":models,"instances":[{"m":model_files.index(item["file"]),**{k:v for k,v in item.items() if k!="file"}} for item in instances],"light":lighting})
    dump(target/"map.json",{"name":map_id,"source":name,"models":"models.json","ambient":None,
         "collision":{"file":"walk.bin","w":gw,"h":gh},"altitude":{"file":"altitude.bin","w":gw,"h":gh},
         "width":width,"height":height,"zoom":zoom,"lightmapCell":6,"atlas":"atlas.png","cells":"cells.bin",
         "heights":"heights.bin","walls":"walls.bin","shadow":"shadow.png","light":"light.png","minimap":"minimap.png",
         "minimapSource":minimap_source, **minimap_info,
         "warps":[],"start":[start[0],start[1]],"fires":[{"x":(width*zoom/2+p[0])*64/zoom,
         "y":(height*zoom/2-p[2])*64/zoom,"h":-p[1]*64/zoom} for p in fires],
         **({"lights":[{"x":round((width*zoom/2+item["pos"][0])*64/zoom),"y":round((height*zoom/2-item["pos"][2])*64/zoom)}
                       for item in instances if item["file"].replace("\\","/").split("/")[-1] in light_models]} if light_models else {})})
    return {"source":name,"width":width,"height":height,"walkableCells":int(mask.sum()),
            **({"floors":[{"source":floor,"left":left*2,"top":top*2,"width":part.width*2,"height":part.height*2}
                          for part,(floor,left,top) in zip(parts,plan.floors)]} if plan else {}),
            **({"sourceBoundsGAT":crop.bounds,"playableRoomsGAT":crop.rooms} if crop else {}),
            "discardedDisconnectedCells":discarded,"models":len(models),"instances":len(instances)}


def build_sprite(client,name,target,manifest,source=None,effect=False,sound_files=None,
                 folder="pyramid",truecolor=False,states=None,front_only=False):
    """front_only keeps only the first (south-facing) direction: for NPCs that never turn.
    The lobby picks dirs[dir % len(dirs)], so a one-direction sheet works for any facing."""
    # Pet atlases sit directly in sprites/ while map actors are in sprites/<map>/.
    assets_root = target.parent if target.name == "sprites" else target.parent.parent
    source = source or f"data/sprite/몬스터/{name}"
    if truecolor:
        images,colour = read_sprite(client.read(source+'.spr'),truecolor=True)
    else:
        images,colour = read_sprite(client.read(source+'.spr')),[]
    actions,sounds = read_actions(client.read(source+'.act'))
    directions = 1 if effect else 8
    if states is None:
        states = ("a0",) if effect else ("idle","walk","attack","hurt","die")
    rendered,lookup,exported = [],{},{}
    for group,state in enumerate(states):
        dirs,events = [],{}
        for direction in range(1 if front_only else directions):
            action = actions[group*directions+direction]
            sequence = []
            for step,(layers,sound) in enumerate(action["frames"]):
                parts = []
                for layer in layers:
                    if layer["index"] < 0:
                        continue
                    if layer["kind"] and not truecolor:
                        raise ValueError("Unexpected truecolor ACT layer")
                    image = (colour if layer["kind"] else images)[layer["index"]].copy()
                    if layer["mirror"]:
                        image = ImageOps.mirror(image)
                    if layer["sx"] < 0:
                        image = ImageOps.mirror(image)
                    if layer["sy"] < 0:
                        image = ImageOps.flip(image)
                    image = image.resize((max(1,round(image.width*abs(layer["sx"]))),max(1,round(image.height*abs(layer["sy"])))),Image.Resampling.NEAREST)
                    if layer["color"] != (255,255,255,255):
                        image = Image.fromarray((np.asarray(image,dtype=np.uint16)*np.array(layer["color"],dtype=np.uint16)//255).astype(np.uint8))
                    if layer["angle"]:
                        image = image.rotate(-layer["angle"],resample=Image.Resampling.NEAREST,expand=True)
                    parts.append((image,layer["x"]-image.width//2,layer["y"]-image.height//2))
                left = min((p[1] for p in parts),default=0)
                top = min((p[2] for p in parts),default=0)
                right = max((p[1]+p[0].width for p in parts),default=1)
                bottom = max((p[2]+p[0].height for p in parts),default=1)
                image = Image.new("RGBA",(right-left,bottom-top))
                for part,x,y in parts:
                    image.alpha_composite(part,(x-left,y-top))
                bbox = image.getbbox() or (0,0,1,1)
                image = image.crop(bbox)
                anchor = (-left-bbox[0],-top-bbox[1])
                key = (image.size,anchor,hashlib.sha256(image.tobytes()).digest())
                if key not in lookup:
                    lookup[key] = len(rendered)
                    rendered.append((image,anchor))
                sequence.append(lookup[key])
                if 0 <= sound < len(sounds) and sounds[sound].lower().endswith('.wav'):
                    wav_source = 'data/wav/'+sounds[sound]
                    if wav_source.replace('\\','/').casefold() in client.files:
                        sound_id = folder + '_' + Path(sounds[sound].replace('\\','/')).stem
                        data = client.read(wav_source)
                        digest = hashlib.sha256(data).digest()
                        sound_path = sound_files.get(digest) if sound_files is not None else None
                        if sound_path is None:
                            sound_path = f"sounds/{folder}/{sound_id}.wav"
                            path = assets_root/sound_path
                            path.parent.mkdir(parents=True,exist_ok=True)
                            path.write_bytes(data)
                            if sound_files is not None:
                                sound_files[digest] = sound_path
                        manifest['sounds'][sound_id] = sound_path
                        events[str(step)] = sound_id
            dirs.append(sequence)
        exported[state] = {"delay":actions[group*directions]["delay"],"dirs":dirs,"sounds":events}
    sheet,frames,packed = pack_sprite_atlas(rendered)
    save_png(sheet,target/(name+'.png'),source_metadata(source+'.spr / .act'))
    dump(target/(name+'.json'),{"image":name+'.png',"frames":frames,"actions":exported})
    manifest['sprites'][name] = (target/(name+'.json')).relative_to(assets_root).as_posix()
    return {"id":name,"source":source,"sourceFrames":len(images),"compositedFrames":len(frames),
            "truecolorFrames":len(colour),"packedFrames":packed,"mirroredFrames":sum(len(frame)>7 for frame in frames),
            "atlasSize":list(sheet.size),"directions":1 if front_only else directions,"sourceActions":len(actions)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,required=True)
    args = parser.parse_args()
    client = Client(args.source.resolve())
    manifest_path = ASSETS/'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    for category,folder in (('sprites','sprites/pyramid/'),('sounds','sounds/pyramid/')):
        manifest[category] = {key:value for key,value in manifest[category].items()
                              if not value.startswith(folder) and not (category=='sounds' and key.startswith('pyramid_'))}
    sound_files = shared_sound_files(ASSETS,manifest)
    (ASSETS.parent.parent/'test-results').mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='pyramid-import-',dir=ASSETS.parent.parent/'test-results') as temporary:
        stage = Path(temporary)
        (stage/'sprites/pyramid').mkdir(parents=True)
        report = build_map(client,stage/'maps/pyramid')
        monsters = [build_sprite(client,name,stage/'sprites/pyramid',manifest,sound_files=sound_files) for name in MONSTERS]
        effects = [build_sprite(client,'fx_pyramid_blackbubble',stage/'sprites/pyramid',manifest,
                                source='data/sprite/이팩트/black_bubble/large/blackbubble_large',effect=True,sound_files=sound_files)]
        for relative in ['maps/pyramid','sprites/pyramid','sounds/pyramid']:
            src,dest = stage/relative,ASSETS/relative
            if not src.exists():
                continue
            if dest.exists():
                shutil.rmtree(dest)
            dest.parent.mkdir(parents=True,exist_ok=True)
            shutil.copytree(src,dest)
    manifest['maps']['pyramid'] = 'maps/pyramid/map.json'
    manifest_path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n")
    outputs = []
    for folder in ('maps/pyramid','sprites/pyramid','sounds/pyramid'):
        for path in sorted((ASSETS/folder).rglob('*')):
            if path.is_file() and path.name != 'import-provenance.json':
                data = path.read_bytes()
                outputs.append({"file":path.relative_to(ASSETS).as_posix(),"bytes":len(data),
                                "sha256":hashlib.sha256(data).hexdigest()})
    shared = []
    for relative in sorted({value for key,value in manifest['sounds'].items()
                            if key.startswith('pyramid_') and not value.startswith('sounds/pyramid/')}):
        data = (ASSETS/relative).read_bytes()
        shared.append({"file":relative,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()})
    dump(ASSETS/'maps/pyramid/import-provenance.json',{
        "installer":"RAGNAROK_261002.exe","installerSHA256":"3d4202eb52b885b94b4e84b40ae5669b97d0c3649a8302f2246d0d1af0e1dc71",
        "map":report,"monsters":monsters,"effects":effects,"sources":list(client.used.values()),
        "outputs":outputs,"sharedOutputs":shared,"missing":[],
        "notes":"Native GND/RSW/GAT map, client minimap, SPR pixels and ACT timing. Exact palette PNG, mirror/frame sharing and atlas packing are lossless; shared sounds are byte-identical to client sources. No generated artwork or custom recoloring."})
    print(json.dumps({"map":report,"monsters":monsters,"effects":effects},ensure_ascii=False))
