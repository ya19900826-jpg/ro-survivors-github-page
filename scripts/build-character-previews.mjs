// The slot picker only faces forward. Keep palette indices and frame offsets
// so a haircut, dye or hat renders identically to the full character sheet.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { PNG } from "pngjs";
import { poseGroup } from "../ro-survivors-frontend-2026-12-02/standalone-character-previews.js";

function compactPart(info, image, palette, idle) {
  if (palette.width !== 256) throw Error("Unexpected character palette width");
  const frames = [], actions = {}, seen = new Map(), colors = new Map();
  function crop(id) {
    if (id < 0) return id;
    if (seen.has(id)) return seen.get(id);
    const [x, y, w, h, ox, oy] = info.frames[id];
    const pixels = Buffer.alloc(w * h);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const pos = ((y + row) * image.width + x + col) * 4;
        if (!image.data[pos + 3]) continue;
        const color = image.data[pos];
        if (!colors.has(color)) colors.set(color, colors.size + 1);
        pixels[row * w + col] = colors.get(color);
      }
    }
    if (colors.size > 255) throw Error("Too many visible colors in a character preview");
    const index = frames.push([w,h,ox,oy,pixels.toString("base64")]) - 1;
    seen.set(id, index);
    return index;
  }
  // The cart uses its first walking frame even while standing still.
  const names = idle ? [info.image.startsWith("cart") ? "walk" : "idle"] : ["walk","ready"];
  for (const name of names) {
    const action = info.actions[name];
    if (!action) continue;
    const front = idle ? action.dirs[0].slice(0,1) : action.dirs[0];
    actions[name] = { delay: action.delay, dirs: [front.map(([id,x,y]) => [crop(id),x,y])] };
  }
  if (!frames.length) return null;
  // Store RGB only for the colors used by these frames. Index zero is transparent.
  const rgb = [];
  for (let row = 0; row < palette.height; row++) {
    for (const key of colors.keys()) {
      const start = (row * 256 + key) * 4;
      rgb.push(...palette.data.subarray(start,start+3));
    }
  }
  return { frames, actions, rows: palette.height, rgb: Buffer.from(rgb).toString("base64") };
}

export async function buildCharacterPreviews(assets, emit) {
  const dir = path.join(assets,"parts"), still = {}, motions = new Map();
  for (const name of (await readdir(dir,{recursive:true})).sort()) {
    const file = "parts/" + name.split(path.sep).join("/");
    const group = poseGroup(file);
    if (!group) continue;
    const info = JSON.parse(await readFile(path.join(dir,name)));
    // Full-colour parts (truecolor headgear) have no palette to compact; the slot
    // falls back to the regular part loader for them, as for any missing preview.
    if (!info.palette) continue;
    const png = async key => PNG.sync.read(await readFile(path.join(dir,path.dirname(name),key)));
    const image = await png(info.image), palette = await png(info.palette);
    const first = compactPart(info,image,palette,true);
    if (first) still[file] = first;
    if (!motions.has(group)) motions.set(group,{});
    const motion = compactPart(info,image,palette,false);
    if (motion) motions.get(group)[file] = motion;
  }
  const roster = await emit("roster", { parts: still }), poses = {};
  for (const [group,parts] of motions) poses[group] = await emit("pose",{parts});
  return {roster,poses};
}
