// Register reviewed, same-site MODs here. See docs/extensions.md.
import { p2p } from "./p2p/index.js";
import { market } from "./market/index.js";

// Fullarea v1. Each value is the fraction of the cast radius hit per tick.
const fullarea = {
  id: "fullarea", apiVersion: 1,
  groundCoverage: { storm_gust: 1, lord_of_vermilion: 1, meteor_storm: 1 },
};

const mods = [p2p, fullarea, market];
const query = new URLSearchParams(globalThis.location?.search);
const disabled = new Set(query.getAll("nomod"));
if (query.has("nop2p")) disabled.add("p2p");
export const localExtensions = mods.filter(mod => !disabled.has(mod.id));
