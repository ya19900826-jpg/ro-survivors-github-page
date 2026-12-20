// Read the same equipment and wardrobe definitions used by the game, including
// imported items and inherited job restrictions. No save or network is needed.
globalThis.document = {
  createElement: () => ({relList: {supports: () => true}, getContext: () => ({})}),
  addEventListener() {}, querySelectorAll: () => [],
};
globalThis.window = {addEventListener() {}, matchMedia: () => ({matches: false, addEventListener() {}})};
globalThis.localStorage = {getItem() {}, setItem() {}};
globalThis.location = new URL("http://localhost/");
const {bg: items, bS: costumes, bV: itemJobs, offhandTypes} =
  await import("../ro-survivors-frontend-2026-12-02/build/soul_linker-JI7_ZzFw.js");

const equipment = [];
for (const id of Object.keys({...items, ...costumes})) {
  const item = items[id] ?? costumes[id];
  const {slot, wtype, gender} = item;
  if (slot !== "weapon" && slot !== "shield") continue;
  equipment.push({id: Number(id), slot, wtype, gender, jobs: itemJobs(item) ?? []});
}
console.log(JSON.stringify({equipment, offhandTypes}));
