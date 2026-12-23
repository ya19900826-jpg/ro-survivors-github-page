import {WORLD_BOSS_PACE} from "./standalone-world-boss-protocol.js";
import {validPvpMonster,PVP_TIMED_CHEST_LIMIT,pvpRoomLimit} from "./standalone-pvp-protocol.js";
export const PARTY_VERSION = 2;
export const PARTY_LIMIT = 3;
export const PARTY_MAX_PACKET = 262144;
export const PARTY_DEFAULT_TRIP = Object.freeze({ stage: "prontera", diff: Object.freeze({count:1,damage:1,hp:1,speed:1,events:1,pace:1}) });
export const PARTY_HOST_MESSAGES = new Set(["mobs", "cast", "t3", "chest", "bank", "win", "go", "roll", "rolled", "got", "over"]);
export const PARTY_TO_HOST = new Set(["hits", "take", "rollPick"]);
const kinds = new Set([...PARTY_HOST_MESSAGES, ...PARTY_TO_HOST, "me", "skills", "acts", "help", "inc", "bye"]);
const jobs = new Set(["novice","swordsman","mage","archer","acolyte","thief","merchant","taekwon","ninja","gunslinger","knight","crusader","wizard","sage","hunter","bard","priest","monk","assassin","rogue","blacksmith","alchemist","star_gladiator","soul_linker"]);
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = value => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e12;
export const partyText = (value, limit = 24) => typeof value === "string"
  ? Array.from(value.normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim()).slice(0, limit).join("") : "";
export const validRoomCode = value => typeof value === "string" && /^[A-Z2-9]{6}$/.test(value);

export function validateSharedPartyLoot(value) {
  if (!record(value) || typeof value.id !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(value.id)
    || !["loot","card","egg","meat"].includes(value.kind)) return null;
  if (!Number.isSafeInteger(value.ref) || value.ref < 0 || value.ref > 9999999
    || !finite(value.value) || value.value < 0 || value.value > 1e9
    || !Number.isInteger(value.quality) || value.quality < 0 || value.quality > 100) return null;
  if (value.kind !== "meat" && value.ref < 1) return null;
  return {id:value.id,kind:value.kind,ref:value.ref,value:value.value,quality:value.quality,
    ...(value.src ? {src:partyText(value.src,40)} : {})};
}

export function validatePartyProfile(value) {
  const name = partyText(value?.name,16), look = value?.look;
  if (!/^[\p{L}\p{N} _-]{2,16}$/u.test(name) || !record(look) || !jobs.has(look.job) || !["m", "f"].includes(look.gender)) return null;
  const result = {name, look:{job:look.job,gender:look.gender,equip:{}}};
  for (const [key, max] of [["hair",83],["hairColor",31],["cloth",255]]) {
    const n = look[key] ?? (key === "hair" ? 1 : 0);
    if (!Number.isInteger(n) || n < 0 || n > max) return null;
    result.look[key] = n;
  }
  if (look.promotion !== undefined) {
    if (!jobs.has(look.promotion)) return null;
    result.look.promotion = look.promotion;
  }
  if (look.peco === true) result.look.peco = true;
  if (look.advancedOutfit === true) result.look.advancedOutfit = true;
  if (look.hideShield === true) result.look.hideShield = true;
  if (look.pet !== undefined) {
    if (typeof look.pet !== "string" || !/^[a-z0-9_]{1,64}$/.test(look.pet)) return null;
    result.look.pet = look.pet;
  }
  for (const key of ["headTop","headMid","headLow","weapon","shield","offhand","cart"]) {
    const id = look.equip?.[key];
    if (id === undefined) continue;
    if (!Number.isSafeInteger(id) || id < (key === "cart" ? 0 : 1) || id > 9999999) return null;
    result.look.equip[key] = id;
  }
  return result;
}

// These expeditions share the tier 3+ difficulty checks. Glast Heim's rescue
// story stays in the solo picker, only its regular expedition is a party trip.
// The Snow Festival (xmas) runs its boss skills, ice and weather through the same
// replicated boss casts as the Lantern Festival.
const extraExpeditions = ["pyramid","orc_village","labyrinth","glast_heim","geffen_dungeon","gl_knt01","gl_prison1"];
// Festival boss balls carried in party battle packets: the Lantern Festival's 0–2 and
// the Snow Festival's 3–5 (standalone-xmas.js XMAS_BALL_IDS).
export const FESTIVAL_BALLS = Object.freeze([0,1,2,3,4,5]);
// Only green stat jewels drop in battle. Each row is one roll, including
// identical rolls, and the original position of its personal pickup.
export function validPartyJewels(rows) {
  return Array.isArray(rows) && rows.length <= 32 && rows.every(row =>
    Array.isArray(row) && row.length === 3 && typeof row[0] === "string"
    && /^g\.(str|agi|vit|int|dex|luk)\.[0-4]$/.test(row[0])
    && row.slice(1).every(n => Number.isSafeInteger(n) && Math.abs(n) <= 1000000));
}
export const PARTY_STAGES = Object.freeze(["prontera","sewer","sunken","byalan","payon","payon_cave","prt_castle","geffen","goblin_camp","goblin_throne","louyang","xmas",...extraExpeditions]);
const partyStages = new Set(PARTY_STAGES);
const challengeStages = new Set(["geffen","goblin_camp","goblin_throne",...extraExpeditions]);
const challengeKeys = ["bossUp","revenge","totem","caster"];
// Native party difficulty ceilings (solo allows higher values).
export const PARTY_DIFF_LIMITS = Object.freeze({count:3,damage:1.5,hp:2,speed:1.5,events:2});
// Battle speed multipliers the leader may choose (matches the solo x1/x2/x3 picker).
export const PARTY_PACES = Object.freeze([1,2,3]);
export const partyStageAllowed = stage => typeof stage === "string" && partyStages.has(stage);
// The world boss (Maya in Ant Hell, standalone-world-boss.js) can be hunted as a
// party. It is not an expedition stage: its trip always says world: 1 and runs at
// the fixed standard difficulty and world boss speed; only level-up banking and the
// card pick time are the leader's.
export const PARTY_WORLD_BOSS_STAGE = "ant_nest";
const STANDARD_DIFF = Object.freeze({count:1,damage:1,hp:1,speed:1,events:1,pace:1});

// Large expeditions: separate trips, never selectable by the ordinary/quick
// expedition picker. Their strength is the same for one to five players. The
// leader picks the level (0 easy, 1 standard, 2 hard) and speed of the Abyss Lake.
export const DARK_LORD_RAID = "dark_lord_raid";
export const ABYSS_RAID = "abyss_03";
export const RAID_STAGES = Object.freeze([DARK_LORD_RAID, ABYSS_RAID]);
export const isRaidStage = stage => RAID_STAGES.includes(stage);
export const RAID_LIMIT = 5;
// Only the approved raid trip unlocks the extra seats.
export function partyRoomLimit(room) {
  if (room.mode === "pvp") return pvpRoomLimit(room);
  return isRaidStage(room.trip?.stage) ? RAID_LIMIT : PARTY_LIMIT;
}
export function partyRoomMinimum(room) {
  if (room.mode === "pvp") return pvpRoomLimit(room);
  return isRaidStage(room.trip?.stage) ? 1 : 2;
}
export const RAID_LEVELS = Object.freeze([0,1,2]);
export const raidTrip = (stage, {pace = 1, raid = 1} = {}) => Object.freeze({stage,
  diff:stage === ABYSS_RAID ? Object.freeze({...STANDARD_DIFF, pace, raid}) : STANDARD_DIFF});
export const RAID_TRIP = raidTrip(DARK_LORD_RAID);

function worldBossTrip(value) {
  if (!record(value.diff) || value.diff.world !== 1) return null;
  const diff = {...STANDARD_DIFF, world:1, pace:WORLD_BOSS_PACE};
  if (value.diff.bank !== undefined) {
    if (![0,1].includes(value.diff.bank)) return null;
    diff.bank = value.diff.bank;
  }
  if (value.diff.pick !== undefined) {
    if (!finite(value.diff.pick) || value.diff.pick < 0.1 || value.diff.pick > 10) return null;
    diff.pick = value.diff.pick;
  }
  return {stage:PARTY_WORLD_BOSS_STAGE,diff};
}

// The shared-map world boss. A party enters it together, but the battle service
// hosts the fight: everyone runs their own game, so no choice here is the leader's.
export const PARTY_SHARED_BOSS_STAGE = "shared_boss";
const sharedBossTrip = value => value.diff?.world === 1
  ? {stage:PARTY_SHARED_BOSS_STAGE,diff:{...STANDARD_DIFF, world:1, pace:WORLD_BOSS_PACE}} : null;
export const PARTY_SHARED_BOSS_TRIP = Object.freeze(sharedBossTrip({diff:{world:1}}));

// Who may remove a member that dropped out: the leader, or while the leader is
// offline the first member who is not. members: [{mid, online}] in join order.
export const partyDecider = (leader, members) =>
  members.find(member => member.mid === leader)?.online ? leader : members.find(member => member.online)?.mid ?? 0;

export function validatePartyTrip(value) {
  if (record(value) && isRaidStage(value.stage)) {
    if (!record(value.diff)) return null;
    const {pace, raid} = value.diff, choice = value.stage === ABYSS_RAID;
    if (choice && !(PARTY_PACES.includes(pace) && RAID_LEVELS.includes(raid))) return null;
    const {diff} = raidTrip(value.stage, choice ? {pace, raid} : undefined);
    if (Object.keys(value.diff).length !== Object.keys(diff).length
        || !Object.entries(diff).every(([key, expected]) => value.diff[key] === expected)) return null;
    return {stage:value.stage, diff:{...diff}};
  }
  if (record(value) && value.stage === PARTY_WORLD_BOSS_STAGE) return worldBossTrip(value);
  if (record(value) && value.stage === PARTY_SHARED_BOSS_STAGE) return sharedBossTrip(value);
  if (!record(value) || !partyStageAllowed(value.stage) || !record(value.diff)) return null;
  const diff = {};
  for (const [key,max] of Object.entries(PARTY_DIFF_LIMITS)) {
    const number = value.diff[key];
    if (!finite(number) || number < 1 || number > max + 1e-9) return null;
    diff[key] = Math.round(number * 100) / 100;
  }
  for (const key of ["bank","easy"]) if (value.diff[key] !== undefined) {
    if (![0,1].includes(value.diff[key])) return null;
    diff[key] = value.diff[key];
  }
  for (const key of challengeKeys) if (value.diff[key] !== undefined) {
    if (![0,1].includes(value.diff[key])) return null;
    if (value.diff[key] === 1 && challengeStages.has(value.stage) && diff.easy !== 1) diff[key] = 1;
  }
  if (value.diff.pick !== undefined) {
    if (!finite(value.diff.pick) || value.diff.pick < 0.1 || value.diff.pick > 10) return null;
    diff.pick = value.diff.pick;
  }
  // The leader picks the battle speed for the whole party (same steps as solo).
  if (value.diff.pace !== undefined && !PARTY_PACES.includes(value.diff.pace)) return null;
  diff.pace = value.diff.pace ?? 1;
  return {stage:value.stage,diff};
}

function boundedJSON(value, depth = 0, budget = {left:40000}) {
  if (--budget.left < 0 || depth > 10) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return finite(value);
  if (typeof value === "string") return value.length <= 512;
  if (Array.isArray(value)) return value.length <= 4000 && value.every(entry => boundedJSON(entry, depth + 1, budget));
  if (!record(value)) return false;
  const keys = Object.keys(value);
  return keys.length <= 40 && keys.every(key => key.length <= 64 && !["__proto__","constructor","prototype"].includes(key) && boundedJSON(value[key],depth + 1,budget));
}

// Whole percentage points, from at most two cards on each accessory.
export function validStemWormPct(value) {
  return Number.isInteger(value) && value >= 0 && value <= 40 && value % 10 === 0;
}

export function validPartyEggNeeds(value) {
  return Array.isArray(value) && value.length <= 32
    && value.every(id => Number.isSafeInteger(id) && id > 0 && id <= 9999999);
}

export function validateBattleData(value) {
  if (!record(value) || !kinds.has(value.k) || !boundedJSON(value)) return false;
  if (["mobs","win","over"].includes(value.k)) {
    if (value.balls !== undefined && (!Array.isArray(value.balls) || value.balls.length > 32 || value.balls.some(ball => !FESTIVAL_BALLS.includes(ball)))) return false;
    if (value.jewels !== undefined && !validPartyJewels(value.jewels)) return false;
  }
  const lists = keys => keys.every(key => Array.isArray(value[key]));
  const rows = (key,min,max=16) => Array.isArray(value[key]) && value[key].every(row => Array.isArray(row) && row.length>=min && row.length<=max);
  const numbers = key => Array.isArray(value[key]) && value[key].every(finite);
  switch (value.k) {
    case "mobs": return rows("n",7) && value.n.every(row=>finite(row[0])&&typeof row[1]==="string"&&/^[a-z0-9_]{1,64}$/.test(row[1])&&row.slice(2).every(finite))
      && (value.rareMobRolled===undefined || value.rareMobRolled===true)
      && rows("u",5) && value.u.every(row=>row.slice(0,5).every(finite)&&row.slice(5).every(n=>n===null||finite(n))) && numbers("d") && numbers("g")
      && (value.pn===undefined || rows("pn",7)) && (value.pg===undefined || numbers("pg")) && (value.e===undefined || numbers("e")&&value.e.length===7)
      && (value.ps===undefined || rows("ps",8,9)&&value.ps.every(row=>row.every(n=>finite(n)&&n>=0)&&Number.isSafeInteger(row[0])&&row[0]>0&&[0,1].includes(row[5])&&Number.isSafeInteger(row[6])&&Number.isSafeInteger(row[7])&&(row.length===8||row[8]>0)))
      && (value.pb===undefined || rows("pb",6,6)&&value.pb.every(row=>Number.isSafeInteger(row[0])&&row[0]>0&&row[1]>0&&row.slice(1).every(n=>finite(n)&&n>=0&&n<=1e12)))
      && (value.pv===undefined || numbers("pv")&&value.pv.length<=1024&&value.pv.every(n=>Number.isSafeInteger(n)&&n>0))
      && (value.ptc===undefined || numbers("ptc")&&value.ptc.length<=PVP_TIMED_CHEST_LIMIT&&value.ptc.every(n=>Number.isSafeInteger(n)&&n>0&&n<=PVP_TIMED_CHEST_LIMIT))
      && (value.poc===undefined || numbers("poc")&&value.poc.length<=PVP_TIMED_CHEST_LIMIT&&value.poc.every(n=>Number.isSafeInteger(n)&&n>0))
      && (value.pnx===undefined || finite(value.pnx)&&Number.isSafeInteger(value.pnx)&&value.pnx>0)
      && (value.pk===undefined || Array.isArray(value.pk)&&value.pk.length<=256&&value.pk.every(k=>Number.isSafeInteger(k?.nid)&&k.nid>0&&validPvpMonster(k.monster)));
    case "hits": return lists(["h"]) && value.h.every(row => Array.isArray(row) && row.length === 2 && row.every(finite))
      && (value.c===undefined || rows("c",7)) && (value.x===undefined || numbers("x")) && (value.z===undefined || rows("z",3));
    case "me": return ["x","y","f","hp","mhp"].every(key => finite(value[key])) && Math.abs(value.x)<=1000000 && Math.abs(value.y)<=1000000
      && (value.sw === undefined || validStemWormPct(value.sw))
      && (value.needEggs === undefined || validPartyEggNeeds(value.needEggs))
      // A Mirror Image clone standing in for the sender.
      && (value.dc === undefined || numbers("dc") && value.dc.length === 2 && value.dc.every(n => Math.abs(n) <= 1000000));
    case "acts": return rows("a",3,3);
    case "skills": return lists(["s"]);
    case "help": return finite(value.x) && finite(value.y) && record(value.h) && typeof value.h.src === "string";
    case "cast": return ["nid","i","seed"].every(key => finite(value[key]));
    case "t3": return lists(["n"]) && [0,1].includes(value.w);
    case "take": return finite(value.nid) && (value.more === undefined || numbers("more"));
    case "got": return finite(value.to) && typeof value.kind === "string" && finite(value.value)
      && ["ref","quality"].every(key => value[key] === undefined || finite(value[key]));
    case "roll": return ["id","ref","quality","secs"].every(key => finite(value[key])) && ["loot","card","egg"].includes(value.kind);
    case "rollPick": return finite(value.id) && ["need","greed","pass"].includes(value.c);
    case "rolled": return finite(value.id) && finite(value.win) && rows("r",3,3);
    case "go": case "win": return finite(value.secs) && value.secs >= 0;
    case "chest": return finite(value.cost) && value.cost >= 0 && (value.pct===undefined || finite(value.pct)&&Number.isSafeInteger(value.pct)&&value.pct>0);
    case "over": return typeof value.win === "boolean";
    default: return true;
  }
}
