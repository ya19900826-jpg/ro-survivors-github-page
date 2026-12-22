import { addGearDrops } from "./gear.js";

export const API_VERSION = 1;
const events = ["ready", "town", "battle"];
const validId = id => typeof id === "string" && /^[a-z][a-z0-9_-]*$/.test(id) && !(id in Object.prototype);

function ordered(modules) {
  const byId = new Map(), visiting = new Set(), result = new Set();
  for (const mod of modules) {
    if (!validId(mod?.id) || byId.has(mod.id)) throw Error(`Invalid or duplicate extension: ${mod?.id}`);
    if (mod.apiVersion !== API_VERSION) throw Error(`Unsupported extension API: ${mod.id}`);
    if (mod.requires !== undefined && !Array.isArray(mod.requires)) throw Error(`Invalid dependencies: ${mod.id}`);
    byId.set(mod.id, mod);
  }
  function visit(id) {
    const mod = byId.get(id);
    if (!mod) throw Error(`Missing extension: ${id}`);
    if (result.has(mod)) return;
    if (visiting.has(id)) throw Error(`Circular dependency: ${id}`);
    visiting.add(id);
    for (const dep of mod.requires ?? []) visit(dep);
    visiting.delete(id);
    result.add(mod);
  }
  for (const id of byId.keys()) visit(id);
  return [...result];
}

// Compile once. Registration errors are configuration errors, reported before
// mutating game tables. Hook failures are isolated to one running extension.
export function createRegistry(modules, report = console.error) {
  const list = ordered(modules);
  const monsters = new Map(), translations = new Map(), additions = new Map();
  const groundCoverage = new Map();
  const listeners = new Map(events.map(name => [name, []]));
  for (const mod of list) {
    for (const [skill, cover] of Object.entries(mod.groundCoverage ?? {})) {
      if (!validId(skill) || groundCoverage.has(skill) || !Number.isFinite(cover) || cover < 0 || cover > 1) {
        throw Error(`Invalid or duplicate ground coverage: ${skill} (${mod.id})`);
      }
      groundCoverage.set(skill, cover);
    }
    const own = new Set();
    for (const mob of mod.monsters ?? []) {
      if (!validId(mob?.id) || monsters.has(mob.id) || typeof mob.name !== "string" || !mob.name ||
          !["level", "hp", "speed", "damage", "exp", "radius"].every(key => Number.isFinite(mob[key]) && mob[key] >= 0) ||
          !mob.hp || !mob.radius) throw Error(`Invalid or duplicate monster: ${mob?.id} (${mod.id})`);
      monsters.set(mob.id, mob);
      own.add(mob.id);
    }
    for (const [target, source] of Object.entries(mod.gearSources ?? {})) {
      if (!own.has(target) || !validId(source)) throw Error(`Invalid gear source: ${target} (${mod.id})`);
    }
    for (const [target, rows] of Object.entries(mod.gearExtras ?? {})) {
      if (!Object.hasOwn(mod.gearSources ?? {}, target) || !Array.isArray(rows) ||
          rows.some(row => !Number.isSafeInteger(row?.id) || row.id <= 0 || !Number.isFinite(row.rate) || row.rate <= 0)) {
        throw Error(`Invalid additional gear drops: ${target} (${mod.id})`);
      }
    }
    for (const [target, rows] of Object.entries(mod.gearDrops ?? {})) {
      if (!own.has(target) || Object.hasOwn(mod.gearSources ?? {}, target) || !Array.isArray(rows) ||
          rows.some(row => !Number.isSafeInteger(row?.id) || row.id <= 0 || !Number.isFinite(row.rate) || row.rate <= 0)) {
        throw Error(`Invalid gear drops: ${target} (${mod.id})`);
      }
    }
    for (const { stage, wave, monster } of mod.soloWaves ?? []) {
      if (!validId(stage) || !Number.isSafeInteger(wave) || wave < 0 || !own.has(monster) || monsters.get(monster).boss) {
        throw Error(`Invalid solo wave: ${stage} (${mod.id})`);
      }
      if (!additions.has(stage)) additions.set(stage, []);
      additions.get(stage).push({ wave, monster });
    }
    for (const [lang, table] of Object.entries(mod.translations ?? {})) {
      if (!translations.has(lang)) translations.set(lang, new Map());
      const dest = translations.get(lang);
      for (const [key, value] of Object.entries(table)) {
        if (!key || typeof value !== "string" || dest.has(key)) throw Error(`Invalid or duplicate translation: ${lang}/${key}`);
        dest.set(key, value);
      }
    }
    for (const [name, run] of Object.entries(mod.hooks ?? {})) {
      if (!listeners.has(name) || typeof run !== "function") throw Error(`Invalid hook: ${mod.id}/${name}`);
      listeners.get(name).push({ id: mod.id, run });
    }
  }

  function invoke(id, name, fn, context) {
    try {
      const result = fn(context);
      if (typeof result === "function") return result;
      if (result?.then) Promise.resolve(result).catch(error => report(id, name, error));
    } catch (error) { report(id, name, error); }
  }

  const registry = {
    ids: Object.freeze(list.map(mod => mod.id)),
    translate: (lang, key) => translations.get(lang)?.get(key),
    // Zero keeps the original hit circle at the random impact point.
    groundHitRadius(skill, area, tickRadius) {
      const cover = groundCoverage.get(skill);
      return cover ? Math.max(tickRadius, (area + tickRadius) * cover) : 0;
    },
    validateContent(stages, sprites) {
      for (const [id, mob] of monsters) {
        if (!Object.hasOwn(sprites, mob.sprite ?? id)) throw Error(`Missing sprite for monster: ${id}`);
      }
      for (const [stage, extra] of additions) {
        for (const { wave } of extra) {
          if (!Array.isArray(stages[stage]?.waves?.[wave]?.pool)) {
            throw Error(`Unknown solo wave: ${stage}/${wave}`);
          }
        }
      }
    },
    installMonsters(table) {
      for (const id of monsters.keys()) {
        if (Object.hasOwn(table, id) && table[id] !== monsters.get(id)) throw Error(`Monster already registered: ${id}`);
      }
      for (const [id, mob] of monsters) table[id] = mob;
    },
    installGear(table, equipment) {
      const staged = { ...table };
      for (const mod of list) addGearDrops(staged, mod.gearSources ?? {}, mod.gearDrops, mod.gearExtras);
      // Check both explicit drops and copied tables against the actual gear
      // registry. A manifest item may be an icon or consumable, not equipment.
      for (const id of monsters.keys()) {
        for (const row of staged[id] ?? []) {
          if (!Object.hasOwn(equipment, row.id)) throw Error(`Unknown gear ID ${row.id} for ${id}`);
        }
      }
      for (const id of monsters.keys()) if (Object.hasOwn(staged, id)) table[id] = staged[id];
    },
    installContent({ stages, sprites, definitions, drops, equipment }) {
      registry.validateContent(stages, sprites);
      const staged = { ...definitions };
      registry.installMonsters(staged);
      registry.installGear(drops, equipment);
      for (const id of monsters.keys()) definitions[id] = staged[id];
    },
    soloStage(id, stage) {
      const extra = additions.get(id);
      if (!extra) return stage;
      const waves = stage.waves.slice();
      for (const { wave, monster } of extra) {
        if (!waves[wave]) throw Error(`Unknown wave: ${id}/${wave}`);
        waves[wave] = { ...waves[wave], pool: [...waves[wave].pool, monster] };
      }
      return { ...stage, waves };
    },
    mount(name, data) {
      const cleanups = [];
      const context = Object.freeze({ ...data });
      for (const { id, run } of listeners.get(name)) {
        const dispose = invoke(id, name, run, context);
        if (dispose) cleanups.push(() => invoke(id, name, dispose));
      }
      return () => { while (cleanups.length) cleanups.pop()(); };
    },
  };
  return Object.freeze(registry);
}
