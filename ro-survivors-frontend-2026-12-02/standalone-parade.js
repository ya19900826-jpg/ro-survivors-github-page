export const paradeRoster = [{id:"goblin",weight:5,speed:50},
  {id:"goblin_2",weight:5,speed:45},
  {id:"goblin_3",weight:4,speed:43},
  {id:"goblin_4",weight:4,speed:47},
  {id:"goblin_5",weight:4,speed:45},
  {id:"goblin_archer",weight:3,speed:27},
  {id:"steam_goblin",weight:2,speed:56},
  {id:"kobold",weight:4,speed:45},
  {id:"kobold_2",weight:3,speed:41},
  {id:"kobold_3",weight:3,speed:47},
  {id:"kobold_archer",weight:2,speed:27},
  {id:"petite",weight:3,speed:38},
  {id:"petite_sky",weight:2,speed:52},
  {id:"argos",weight:2,speed:50},
  {id:"argiope",weight:2,speed:34},
  {id:"goblin_king",weight:1,speed:50,size:1.3,mvp:true},
  {id:"goblin_leader",weight:1,speed:52,size:1.3,mvp:true},
  {id:"kobold_leader",weight:1,speed:50,size:1.3,mvp:true}];
export const profilePortraits = ['poring','drops','poporing'];

// Fetch one lightweight sheet immediately. Expand the pool as groups appear,
// so leaving the title does not download every monster's full combat atlas.
export function createParadePool(roster, load, random = Math.random) {
  const sheets = new Map();
  const remaining = [...roster];
  let loading = false;

  async function extend() {
    if (loading || !remaining.length) return;
    loading = true;
    const index = sheets.size ? Math.floor(random() * remaining.length) : 0;
    const [monster] = remaining.splice(index, 1);
    try {
      sheets.set(monster.id, await load(monster.id));
    } catch {
      // Decorative artwork must never block play, even offline.
    } finally {
      loading = false;
    }
    if (!sheets.size && remaining.length) return extend();
  }
  return { sheets, extend };
}

// Title artwork only needs a single walking direction, and the profile
// picker uses one still. Never request a complete combat atlas for these.
export async function loadParadeSheet(id) {
  const response = await fetch("assets/parade/" + id + ".json", { priority: "low" });
  if (!response.ok) throw Error("Missing parade artwork: " + id);
  const { frames, actions, images, image } = await response.json();
  // A fork's own sprite has no cropped copy; read its full sheet instead.
  if (image) {
    const img = new Image();
    img.src = "assets/" + image;
    await img.decode();
    return { img, json: { frames, actions } };
  }
  const img = document.createElement("canvas");
  img.width = Math.max(...frames.map(frame => frame[0] + frame[2]));
  img.height = Math.max(...frames.map(frame => frame[3]));
  const ctx = img.getContext("2d");
  await Promise.all(images.map(async (data, i) => {
    const part = new Image();
    part.src = "data:image/webp;base64," + data;
    await part.decode();
    ctx.drawImage(part, frames[i][0], 0);
  }));
  return { img, json: { frames, actions } };
}
