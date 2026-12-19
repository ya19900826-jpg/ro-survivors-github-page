// Share the same grouping rule at build time and at runtime. A selected
// advanced character may use a different job's weapon or mounted body.
export function poseGroup(file) {
  if (!file.endsWith(".json")) return null;
  if (file.startsWith("parts/cart/")) return "cart";
  const job = /^parts\/(?:body|equip\/(?:wpn|sh))_(.+?)_[mf](?:\.|_)/.exec(file);
  if (job) return job[1];
  const accessory = /^parts\/(?:equip\/)?(head|acc)_(.+)_([mf])\.json$/.exec(file);
  if (!accessory) return null;
  // Headgear outgrew one motion pack: two buckets by item ID keep each under budget.
  const bucket = accessory[1] === "acc" && /^\d+$/.test(accessory[2]) ? Number(accessory[2]) % 2 : "";
  return accessory[1] + bucket + "_" + accessory[3];
}

// A slot only needs a canvas and the same frame/anchor metadata as the
// character renderer. No GPU textures or combat sheets are allocated here.
export function decodePreviewPart({frames, actions, rows, rgb}, dye = 0) {
  const palette = atob(rgb), row = Math.min(Math.max(0,dye),rows-1);
  const start = row * (palette.length / rows);
  const canvas = document.createElement("canvas");
  canvas.width = frames.reduce((n,[w]) => n+w,0);
  canvas.height = Math.max(...frames.map(frame => frame[1]));
  const ctx = canvas.getContext("2d");
  let left = 0;
  const rects = frames.map(([w,h,ox,oy,data]) => {
    const indices = atob(data), image = ctx.createImageData(w,h);
    for (let i = 0; i < indices.length; i++) {
      const index = indices.charCodeAt(i);
      if (!index) continue;
      const color = start + (index-1)*3;
      image.data[i*4] = palette.charCodeAt(color);
      image.data[i*4+1] = palette.charCodeAt(color+1);
      image.data[i*4+2] = palette.charCodeAt(color+2);
      image.data[i*4+3] = 255;
    }
    ctx.putImageData(image,left,0);
    const frame = {x:left,y:0,w,h,ox,oy};
    left += w;
    return frame;
  });
  return {canvas, frames:rects, actions, action(name) { return actions[name] ?? actions.idle; }};
}

export function createCharacterPreviews(index, valid, load) {
  if (!valid(index?.roster)) return null;
  const pending = new Map();
  function read(pack, priority) {
    if (!valid(pack)) return Promise.resolve(null);
    if (!pending.has(pack)) {
      pending.set(pack, load(pack,priority).then(data => {
        if (!data?.parts) pending.delete(pack);
        return data?.parts;
      }));
    }
    return pending.get(pack);
  }
  async function part(pack, file, row) {
    const source = (await read(pack,"auto"))?.[file];
    if (!source) throw Error("Missing character preview: " + file);
    return decodePreviewPart(source,row);
  }
  return {
    warm: () => read(index.roster,"low"),
    idle: (file,row) => part(index.roster,file,row),
    motion: (file,row) => part(index.poses?.[poseGroup(file)],file,row),
  };
}

// Slots are rebuilt on selection, move, rename and import. Never update a
// previous canvas if its images finish loading after it has been replaced.
export async function renderCharacterSlot(canvas, selected, previews, job, look, gear, renderer) {
  const {compose, bounds, draw, animate} = renderer;
  const {headTop,headMid,headLow,cart} = gear;
  const standing = {headTop,headMid,headLow,cart};
  function paint(parts, action) {
    const box = bounds(parts,[action],0);
    canvas.width = Math.max(90,2*Math.ceil(Math.max(-box.x0,box.x1))+8);
    canvas.height = Math.max(105,Math.ceil(box.y1-box.y0)+8);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const frame = ms => {
      ctx.clearRect(0,0,canvas.width,canvas.height);
      draw(ctx,parts,action,0,Math.floor(ms/110),canvas.width/2,canvas.height-4-box.y1);
    };
    frame(0);
    canvas.dataset.pose = action;
    canvas.removeAttribute("aria-busy");
    if (action !== "idle") animate(canvas,frame);
  }
  canvas.setAttribute("aria-busy","true");
  const stance = parts => parts.weapon || parts.shield ? "ready" : "walk";
  if (previews) {
    try {
      const idle = await compose(job,look,standing,previews.idle);
      if (!canvas.isConnected) return;
      paint(idle,"idle");
      if (selected) {
        // A slow or missing weapon must never hide an already visible character.
        const pose = await compose(job,look,{...gear,falcon:false},previews.motion);
        if (canvas.isConnected) paint(pose,stance(pose));
      }
      return;
    } catch {
      if (canvas.dataset.pose === "idle") return;
    }
  }
  // Legacy manifests, unsupported compression or a damaged roster pack.
  try {
    const parts = await compose(job,look,selected ? gear : standing);
    if (canvas.isConnected) paint(parts,selected ? stance(parts) : "idle");
  } catch {
    // The original loader also expects every optional item to succeed.
    try {
      const base = await compose(job,look,{});
      if (canvas.isConnected) paint(base,"idle");
    } catch {
      canvas.removeAttribute("aria-busy");
      canvas.dataset.pose = "unavailable";
    }
  }
}
