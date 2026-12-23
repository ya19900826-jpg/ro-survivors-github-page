// Goblin Camp Defense: the rules of the tower defense mini-game. Nothing here
// touches the DOM, the save or the survivor engine, so a battle can be replayed
// in a test. Positions and ranges are in tiles, times in seconds.
export const DEFENSE_ID = "goblin_defense";
export const SQUAD_LIMIT = 8;
export const DEPLOY_LIMIT = 7;
export const STEP = 1 / 30;

// S: enemy gate, C: the camp to defend, =: road (melee), #: high ground (ranged).
export const DEFENSE_MAP = Object.freeze([
  "..####......",
  "S=====##....",
  ".##.#=#.###.",
  "...#.======C",
  ".##.###=###.",
  "S=======#...",
  "..##.##.....",
]);
export const COLS = DEFENSE_MAP[0].length;
export const ROWS = DEFENSE_MAP.length;
export const tileAt = (x, y) => DEFENSE_MAP[y]?.[x] ?? ".";

const line = (...points) => {
  const steps = [points[0]];
  for (let i = 1; i < points.length; i++) {
    let [x, y] = points[i - 1];
    const [tx, ty] = points[i];
    while (x !== tx || y !== ty) {
      x += Math.sign(tx - x); y += Math.sign(ty - y);
      steps.push([x, y]);
    }
  }
  return Object.freeze(steps.map(Object.freeze));
};
// Flyers cross the map in a straight line and nobody can block them.
export const ROUTES = Object.freeze({
  north: line([0, 1], [5, 1], [5, 3], [11, 3]),
  south: line([0, 5], [7, 5], [7, 3], [11, 3]),
  northAir: Object.freeze([[0, 1], [11, 3]]),
  southAir: Object.freeze([[0, 5], [11, 3]]),
});

const row = (y, from, to) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y]);
// Each role faces right here; rotate() turns the pattern with the operator.
export const ROLES = Object.freeze({
  vanguard: { cost: 9, block: 1, high: false, hp: 1750, atk: 250, interval: 1.05, guard: .22, redeploy: 35, sp: 20, range: row(0, 0, 1) },
  guard: { cost: 16, block: 2, high: false, hp: 2300, atk: 330, interval: 1.25, guard: .25, redeploy: 45, sp: 26, range: [...row(0, 0, 1), [1, -1], [1, 1]], targets: 2 },
  defender: { cost: 18, block: 3, high: false, hp: 3600, atk: 230, interval: 1.35, guard: .5, redeploy: 45, sp: 24, range: row(0, 0, 1) },
  specialist: { cost: 11, block: 1, high: false, hp: 1650, atk: 300, interval: .9, guard: .18, redeploy: 18, sp: 14, range: row(0, 0, 1) },
  sniper: { cost: 12, block: 1, high: true, hp: 1300, atk: 250, interval: 1, guard: .12, redeploy: 45, sp: 22, range: [...row(-1, 0, 3), ...row(0, 0, 3), ...row(1, 0, 3)], air: true },
  caster: { cost: 19, block: 1, high: true, hp: 1250, atk: 360, interval: 2.2, guard: .1, redeploy: 45, sp: 32, range: [...row(-1, 0, 2), ...row(0, 0, 3), ...row(1, 0, 2)], air: true, splash: 1, magic: true },
  medic: { cost: 15, block: 1, high: true, hp: 1350, atk: 230, interval: 2.1, guard: .12, redeploy: 45, sp: 28, range: [...row(-1, 0, 3), ...row(0, 0, 3), ...row(1, 0, 3)], heals: true },
});

// Which role each job fights as, and the manual skill it brings.
const JOBS = {
  swordsman: ["vanguard", "bash"], merchant: ["vanguard", "crazy_uproar"],
  knight: ["guard", "bowling_bash"], blacksmith: ["guard", "bowling_bash"], monk: ["guard", "asura_strike"],
  taekwon: ["guard", "bowling_bash"], star_gladiator: ["guard", "bowling_bash"],
  crusader: ["defender", "auto_guard"],
  thief: ["specialist", "sonic_blow"], assassin: ["specialist", "sonic_blow"], rogue: ["specialist", "sonic_blow"],
  archer: ["sniper", "double_strafe"], hunter: ["sniper", "double_strafe"], bard: ["sniper", "double_strafe"],
  gunslinger: ["sniper", "double_strafe"], ninja: ["sniper", "double_strafe"],
  mage: ["caster", "storm_gust"], wizard: ["caster", "storm_gust"], sage: ["caster", "storm_gust"], soul_linker: ["caster", "storm_gust"],
  acolyte: ["medic", "sanctuary"], priest: ["medic", "sanctuary"], alchemist: ["medic", "sanctuary"],
};
export const jobRole = job => (JOBS[job] ?? JOBS.swordsman)[0];
export const jobSkill = job => (JOBS[job] ?? JOBS.swordsman)[1];

// Instant skills have no duration. The rest change the operator while active.
export const SKILLS = Object.freeze({
  bash: { points: 6, strike: 3 },
  crazy_uproar: { points: 12 },
  bowling_bash: { duration: 8, power: 1.6, sweep: true },
  asura_strike: { strike: 8 },
  auto_guard: { duration: 10, shield: .6 },
  sonic_blow: { strike: 5.5 },
  double_strafe: { duration: 10, shots: 2 },
  storm_gust: { duration: 3, pulses: 6, pulse: .9, slow: .5 },
  sanctuary: { duration: 8, heal: .55 },
});

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;

// Survivor attack power runs from 1 on a new character to well over 60 with
// refined gear, and HP from 130 to several thousand. A logarithm keeps every
// upgrade worth having without letting one character clear the map alone.
// A hired hand counts as 1; a new character starts below that.
export const attackRating = power => clamp(.6 + .7 * Math.log(Math.max(1, finite(power, 1))) / Math.log(14), .6, 2.2);
export const healthRating = hp => clamp(.7 + .6 * Math.log(Math.max(130, finite(hp, 130)) / 130) / Math.log(8), .7, 2);

function attackPower(role, stats) {
  const [power, skill] = ROLES[role].magic || ROLES[role].heals
    ? [stats.powerMagic, stats.skillMagic]
    : ROLES[role].air ? [stats.powerRanged, stats.skillRanged] : [stats.powerMelee, stats.skillMelee];
  return finite(power, 1) * finite(skill, 1) * finite(stats.damageMult, 1);
}

// `stats` is the game's own final character sheet: attributes, equipment,
// refinement, cards, jewels, talents and pet are already part of it.
export function operatorFrom({ id, name, job, stats = null }) {
  const role = jobRole(job), base = ROLES[role], s = stats ?? {};
  const own = !!stats;
  const armor = Math.max(0, finite(s.armor, 0));
  const taken = (1 - clamp(finite(s.damageReduction, 0), 0, .6))
    * (1 - Math.max(0, finite(s.def, 0)) / (Math.max(0, finite(s.def, 0)) + 80)) * (1 - armor / (armor + 60));
  const attack = own ? attackRating(attackPower(role, s)) : 1;
  return {
    id, name, job, role, own, skill: jobSkill(job),
    attack, health: own ? healthRating(s.maxHp) : 1,
    maxHp: Math.round(base.hp * (own ? healthRating(s.maxHp) : 1)),
    atk: Math.round(base.atk * attack),
    interval: base.interval / (1 + .6 * clamp(finite(s.haste, 0), 0, 1.5)),
    // Gear can remove up to half of what still gets through the role's guard.
    guard: 1 - (1 - base.guard) * Math.max(.5, .5 + .5 * taken),
    crit: own ? clamp(finite(s.critChance, 0), 0, .8) : .05,
    critMult: own ? clamp(finite(s.critMult, 1.6), 1, 3) : 1.6,
    double: clamp(finite(s.doubleChance, 0), 0, .5),
    pierce: clamp(finite(s.pierceChance, 0), 0, .8),
    flee: clamp(finite(s.flee, 0), 0, .5),
    lifesteal: clamp(finite(s.lifesteal, 0), 0, .1),
    spRate: 1 + .5 * clamp(finite(s.castHaste, 0), 0, 1) + clamp(finite(s.dex, 0), 0, 150) / 600,
    redeploy: base.redeploy / clamp(finite(s.speedMult, 1), 1, 1.6),
    cost: base.cost, block: base.block, high: base.high,
  };
}

// Mercenaries keep the mode open to an account with a single character.
export const MERCENARIES = Object.freeze([
  { id: "merc_swordsman", job: "swordsman", look: { gender: "f", hair: 2, hairColor: 1, cloth: 0 }, equip: { weapon: 1101 } },
  { id: "merc_crusader", job: "crusader", look: { gender: "m", hair: 5, hairColor: 2, cloth: 0 }, equip: { weapon: 1101, shield: 2101 } },
  { id: "merc_knight", job: "knight", look: { gender: "m", hair: 3, hairColor: 0, cloth: 0 }, equip: { weapon: 1163 } },
  { id: "merc_hunter", job: "hunter", look: { gender: "f", hair: 6, hairColor: 3, cloth: 0 }, equip: { weapon: 1701 } },
  { id: "merc_wizard", job: "wizard", look: { gender: "f", hair: 4, hairColor: 5, cloth: 0 }, equip: { weapon: 1601 } },
  { id: "merc_priest", job: "priest", look: { gender: "f", hair: 1, hairColor: 4, cloth: 0 }, equip: { weapon: 1501 } },
  { id: "merc_assassin", job: "assassin", look: { gender: "m", hair: 7, hairColor: 6, cloth: 0 }, equip: { weapon: 1250 } },
  { id: "merc_archer", job: "archer", look: { gender: "m", hair: 2, hairColor: 2, cloth: 0 }, equip: { weapon: 1701 } },
].map(Object.freeze));

// Own characters come first; mercenaries then cover the missing roles.
export function suggestSquad(operators) {
  const own = operators.filter(op => op.own).sort((a, b) => b.attack + b.health - a.attack - a.health).slice(0, SQUAD_LIMIT);
  const squad = [...own];
  const hired = operators.filter(op => !op.own);
  const wanted = ["vanguard", "sniper", "medic", "defender", "caster", "guard"];
  for (const role of wanted) {
    if (squad.length >= SQUAD_LIMIT) break;
    if (squad.some(op => op.role === role)) continue;
    const hire = hired.find(op => op.role === role);
    if (hire) squad.push(hire);
  }
  for (const op of hired) if (squad.length < SQUAD_LIMIT && !squad.includes(op)) squad.push(op);
  return squad.map(op => op.id);
}

// `monster` is the entry in the game whose name and sprite are used.
export const ENEMIES = Object.freeze({
  goblin: { monster: "goblin", hp: 900, atk: 170, speed: .82, interval: 1.6, armor: .05, leak: 1 },
  runner: { monster: "goblin_3", hp: 720, atk: 150, speed: 1.35, interval: 1.4, armor: 0, leak: 1 },
  bruiser: { monster: "goblin_5", hp: 2700, atk: 330, speed: .6, interval: 2, armor: .3, leak: 1 },
  archer: { monster: "goblin_archer", hp: 1150, atk: 210, speed: .68, interval: 2.2, armor: .05, leak: 1, reach: 2.3 },
  condor: { monster: "condor", hp: 850, atk: 0, speed: .85, interval: 2, armor: 0, leak: 1, air: true },
  steam: { monster: "goblin_steam", hp: 3200, atk: 290, speed: 1, interval: 1.6, armor: .35, leak: 1 },
  leader: { monster: "goblin_leader", hp: 21000, atk: 560, speed: .42, interval: 2.4, armor: .25, leak: 5, weight: 2, boss: true, slam: { every: 13, radius: 1.6, power: 1.1, warn: 1.2 } },
});

const wave = (t, kind, route, count = 1, gap = 1.5) => ({ t, kind, route, count, gap });
export const DEFENSE_WAVES = Object.freeze([
  wave(8, "goblin", "north", 3, 3), wave(24, "goblin", "south", 3, 3),
  wave(40, "runner", "north", 3, 1.6), wave(50, "goblin", "south", 4, 2.4),
  wave(66, "condor", "northAir", 3, 3), wave(74, "archer", "south", 2, 4), wave(80, "goblin", "north", 4, 2),
  wave(98, "bruiser", "north", 2, 6), wave(104, "runner", "south", 5, 1.4),
  wave(122, "condor", "southAir", 4, 2.4), wave(126, "archer", "north", 3, 3.4), wave(132, "bruiser", "south", 2, 6),
  wave(152, "goblin", "north", 6, 1.5), wave(156, "steam", "south", 2, 5), wave(166, "condor", "northAir", 3, 2),
  wave(182, "bruiser", "north", 3, 4.5), wave(186, "archer", "south", 4, 2.6), wave(196, "runner", "south", 5, 1.1),
  wave(214, "steam", "north", 3, 4.5), wave(218, "condor", "southAir", 5, 1.8), wave(228, "bruiser", "south", 3, 4),
  wave(246, "leader", "north"), wave(250, "goblin", "south", 6, 1.8), wave(258, "archer", "north", 3, 3),
  wave(266, "steam", "south", 2, 5), wave(274, "condor", "northAir", 4, 2),
].map(Object.freeze));

export const LIVES = 10;
export const starsFor = lives => lives >= LIVES ? 3 : lives >= 5 ? 2 : lives > 0 ? 1 : 0;

// 0 right, 1 down, 2 left, 3 up.
export const FACINGS = Object.freeze([[1, 0], [0, 1], [-1, 0], [0, -1]]);
export function rotate([x, y], facing) {
  return facing === 1 ? [-y, x] : facing === 2 ? [-x, -y] : facing === 3 ? [y, -x] : [x, y];
}
export function rangeTiles(role, x, y, facing) {
  return ROLES[role].range.map(cell => rotate(cell, facing)).map(([dx, dy]) => [x + dx, y + dy])
    .filter(([cx, cy]) => cx >= 0 && cy >= 0 && cx < COLS && cy < ROWS);
}

// Mulberry32: the same seed and inputs always give the same battle.
function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = state + 0x6d2b79f5 >>> 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const alive = unit => unit.hp > 0;

export class DefenseBattle {
  constructor(squad, { seed = 1, waves = DEFENSE_WAVES } = {}) {
    this.random = randomFrom(seed);
    this.time = 0;
    this.carry = 0;
    this.points = 12;
    this.lives = LIVES;
    this.state = "playing";
    this.kills = 0;
    this.leaked = 0;
    this.nextId = 1;
    this.enemies = [];
    this.pending = [];
    this.events = [];
    this.cards = squad.map(op => ({ op, unit: null, ready: 0, deploys: 0 }));
    this.queue = waves.flatMap(w => Array.from({ length: w.count }, (_, i) => ({ t: w.t + i * w.gap, kind: w.kind, route: w.route })))
      .sort((a, b) => a.t - b.t);
    this.total = this.queue.length;
  }

  get units() { return this.cards.flatMap(card => card.unit ? [card.unit] : []); }
  get deployed() { return this.cards.reduce((n, card) => n + (card.unit ? 1 : 0), 0); }
  emit(type, data) { this.events.push({ type, ...data }); }
  drain() { return this.events.splice(0); }
  card(id) { return this.cards.find(card => card.op.id === id); }
  // Coming back costs more, up to double, as in the genre.
  cost(card) { return Math.round(card.op.cost * (1 + .5 * Math.min(2, card.deploys))); }

  canPlace(id, x, y) {
    const card = this.card(id);
    return !!card && tileAt(x, y) === (card.op.high ? "#" : "=") && !this.units.some(unit => unit.x === x && unit.y === y);
  }

  // The reason a card can't be used yet, or null.
  blocked(id) {
    const card = this.card(id);
    if (!card || this.state !== "playing") return "over";
    if (card.unit) return "deployed";
    if (card.ready > this.time) return "cooldown";
    if (this.deployed >= DEPLOY_LIMIT) return "limit";
    if (this.points < this.cost(card)) return "points";
    return null;
  }

  deploy(id, x, y, facing = 0) {
    if (this.blocked(id) || !this.canPlace(id, x, y)) return null;
    const card = this.card(id), { op } = card, role = ROLES[op.role];
    this.points -= this.cost(card);
    const unit = {
      id: this.nextId++, card, op, x, y, facing, hp: op.maxHp, maxHp: op.maxHp, spent: this.cost(card),
      sp: SKILLS[op.skill].duration ? role.sp * .45 : role.sp * .3, spMax: role.sp, active: 0, pulse: 0, pulsesLeft: 0,
      wait: .45, blocking: [], cells: new Set(rangeTiles(op.role, x, y, facing).map(cell => cell.join())),
    };
    card.unit = unit;
    card.deploys++;
    this.emit("deploy", { unit });
    return unit;
  }

  leave(unit, reason) {
    const { card } = unit;
    if (card.unit !== unit) return;
    card.unit = null;
    card.ready = this.time + card.op.redeploy;
    for (const enemy of unit.blocking) enemy.blocker = null;
    unit.blocking = [];
    this.emit(reason, { unit });
  }

  retreat(id) {
    const unit = this.card(id)?.unit;
    if (!unit || this.state !== "playing") return false;
    this.points = Math.min(99, this.points + Math.floor(unit.spent / 2));
    this.leave(unit, "retreat");
    return true;
  }

  useSkill(id) {
    const unit = this.card(id)?.unit;
    if (!unit || this.state !== "playing" || unit.active > 0 || unit.sp < unit.spMax) return false;
    const skill = SKILLS[unit.op.skill];
    // Don't throw a finisher away on an empty tile.
    const target = skill.strike ? this.targets(unit).sort((a, b) => b.hp - a.hp)[0] : null;
    if (skill.strike && !target && !skill.points) return false;
    unit.sp = 0;
    if (skill.points) this.points = Math.min(99, this.points + skill.points);
    if (target) this.strike(unit, target, skill.strike);
    if (skill.duration) {
      unit.active = skill.duration;
      unit.pulsesLeft = skill.pulses ?? Math.floor(skill.duration);
      unit.pulse = 0;
    }
    this.emit("skill", { unit, target });
    return true;
  }

  inRange(unit, target) {
    // Enemies count on the tile under their feet, blocked ones always do.
    return unit.cells.has(Math.round(target.x) + "," + Math.round(target.y)) || unit.blocking.includes(target);
  }

  targets(unit) {
    const role = ROLES[unit.op.role];
    return this.enemies.filter(enemy => alive(enemy) && (!enemy.def.air || role.air) && this.inRange(unit, enemy));
  }

  // Blocked enemies first, flyers first for archers, then whoever is closest to the camp.
  pick(unit, count) {
    const archer = unit.op.role === "sniper";
    const score = enemy => (unit.blocking.includes(enemy) ? 1000 : 0) + (archer && enemy.def.air ? 500 : 0) - enemy.left;
    return this.targets(unit).sort((a, b) => score(b) - score(a) || a.id - b.id).slice(0, count);
  }

  strike(unit, enemy, power, { quiet = false } = {}) {
    if (!alive(enemy)) return 0;
    const { op } = unit;
    const crit = this.random() < op.crit;
    const armor = ROLES[op.role].magic || this.random() < op.pierce ? 0 : enemy.def.armor;
    const damage = Math.max(1, Math.round(op.atk * power * (crit ? op.critMult : 1) * (1 - armor) * (.95 + this.random() * .1)));
    enemy.hp -= damage;
    if (op.lifesteal > 0 && unit.hp > 0) unit.hp = Math.min(unit.maxHp, unit.hp + damage * op.lifesteal);
    this.emit("hit", { unit, enemy, damage, crit, quiet });
    if (!alive(enemy)) this.kill(enemy, unit);
    return damage;
  }

  kill(enemy, unit) {
    this.kills++;
    this.release(enemy);
    // Vanguards earn deployment points by fighting, not just by standing there.
    if (unit?.op.role === "vanguard") this.points = Math.min(99, this.points + 1);
    this.emit("kill", { enemy, unit });
  }

  release(enemy) {
    if (enemy.blocker) enemy.blocker.blocking = enemy.blocker.blocking.filter(other => other !== enemy);
    enemy.blocker = null;
  }

  heal(unit, target, amount) {
    const value = Math.min(Math.round(amount), Math.ceil(target.maxHp - target.hp));
    if (value <= 0) return;
    target.hp += value;
    this.emit("heal", { unit, target, amount: value });
  }

  hurt(unit, enemy, amount) {
    if (!alive(unit) || unit.card.unit !== unit) return;
    if (this.random() < unit.op.flee) return this.emit("miss", { unit, enemy });
    const skill = SKILLS[unit.op.skill];
    const shield = unit.active > 0 && skill.shield ? 1 - skill.shield : 1;
    const damage = Math.max(1, Math.round(amount * (1 - unit.op.guard) * shield));
    unit.hp -= damage;
    this.emit("hurt", { unit, enemy, damage });
    if (unit.hp <= 0) this.leave(unit, "fall");
  }

  // Resolve a blow when its animation or projectile lands.
  later(delay, run) { this.pending.push({ at: this.time + delay, run }); }

  updateUnit(unit, dt) {
    const { op } = unit, role = ROLES[op.role], skill = SKILLS[op.skill];
    if (unit.active > 0) {
      unit.active = Math.max(0, unit.active - dt);
      unit.pulse -= dt;
      if (unit.pulsesLeft > 0 && unit.pulse <= 0 && (skill.pulses || skill.heal)) {
        unit.pulsesLeft--;
        unit.pulse += skill.pulses ? skill.duration / skill.pulses : 1;
        if (skill.pulse) for (const enemy of this.targets(unit)) {
          enemy.slowUntil = this.time + 1.2; enemy.slow = skill.slow;
          this.strike(unit, enemy, skill.pulse, { quiet: true });
        }
        if (skill.heal) for (const ally of this.units) if (this.inRange(unit, ally)) this.heal(unit, ally, op.atk * skill.heal);
      }
      if (unit.active === 0) this.emit("skillEnd", { unit });
    } else unit.sp = Math.min(unit.spMax, unit.sp + dt * op.spRate);

    unit.wait -= dt;
    if (unit.wait > 0) return;
    if (role.heals) {
      const target = this.units.filter(ally => ally.hp < ally.maxHp && this.inRange(unit, ally))
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (!target) return;
      unit.wait += op.interval;
      if (unit.wait < 0) unit.wait = op.interval;
      const amount = op.atk * (this.random() < op.crit ? op.critMult : 1);
      this.emit("cast", { unit, target });
      this.later(.35, () => { if (unit.card.unit === unit && target.card.unit === target) this.heal(unit, target, amount); });
      return;
    }
    const active = unit.active > 0;
    const chosen = this.pick(unit, active && skill.sweep ? 99 : role.targets ?? 1);
    if (!chosen.length) return;
    unit.wait = op.interval;
    const power = active ? skill.power ?? 1 : 1;
    const shots = (active ? skill.shots ?? 1 : 1) + (this.random() < op.double ? 1 : 0);
    this.emit("attack", { unit, targets: chosen, shots });
    for (const target of chosen) for (let shot = 0; shot < shots; shot++) {
      const flight = role.air ? distance(unit, target) / 11 : 0;
      this.later(.22 + flight + shot * .12, () => {
        if (!alive(target)) return;
        const x = target.x, y = target.y;
        this.strike(unit, target, power);
        if (role.splash) for (const other of this.enemies) {
          if (other !== target && alive(other) && Math.hypot(other.x - x, other.y - y) <= role.splash) this.strike(unit, other, power * .7);
        }
      });
    }
  }

  spawn({ kind, route }) {
    const def = ENEMIES[kind], path = ROUTES[route];
    const enemy = { id: this.nextId++, kind, def, path, leg: 0, x: path[0][0], y: path[0][1], hp: def.hp, maxHp: def.hp,
      wait: 0, blocker: null, slowUntil: 0, slow: 0, dx: 1, dy: 0, left: 0, slam: def.slam?.every ?? 0, warn: 0, pause: 0,
      // Spread a pack slightly so its members stay readable. Purely visual.
      drift: (this.random() - .5) * .34 };
    enemy.left = this.remaining(enemy);
    this.enemies.push(enemy);
    this.emit("spawn", { enemy });
    return enemy;
  }

  remaining(enemy) {
    let total = 0, from = enemy;
    for (let i = enemy.leg + 1; i < enemy.path.length; i++) {
      const to = { x: enemy.path[i][0], y: enemy.path[i][1] };
      total += distance(from, to); from = to;
    }
    return total;
  }

  updateEnemy(enemy, dt) {
    const { def } = enemy;
    enemy.wait -= dt;
    if (def.slam) {
      if (enemy.warn > 0) {
        enemy.warn -= dt;
        if (enemy.warn <= 0) {
          this.emit("slam", { enemy });
          for (const unit of this.units) if (distance(unit, enemy) <= def.slam.radius) this.hurt(unit, enemy, def.atk * def.slam.power);
          enemy.slam = def.slam.every;
        }
        return;
      }
      enemy.slam -= dt;
      if (enemy.slam <= 0 && this.units.some(unit => distance(unit, enemy) <= def.slam.radius)) {
        enemy.warn = def.slam.warn;
        this.emit("warn", { enemy });
        return;
      }
    }
    if (enemy.blocker) {
      if (enemy.wait <= 0) {
        const unit = enemy.blocker;
        enemy.wait = def.interval;
        this.emit("bite", { enemy, unit });
        this.later(.28, () => { if (alive(enemy)) this.hurt(unit, enemy, def.atk); });
      }
      return;
    }
    if (def.reach && enemy.wait <= 0) {
      const unit = this.units.filter(ally => distance(ally, enemy) <= def.reach).sort((a, b) => distance(a, enemy) - distance(b, enemy))[0];
      if (unit) {
        enemy.wait = def.interval;
        enemy.pause = .5;
        this.emit("shoot", { enemy, unit });
        this.later(.3 + distance(unit, enemy) / 11, () => this.hurt(unit, enemy, def.atk));
      }
    }
    if (enemy.pause > 0) { enemy.pause -= dt; return; }
    let step = def.speed * (enemy.slowUntil > this.time ? 1 - enemy.slow : 1) * dt;
    while (step > 0 && enemy.leg < enemy.path.length - 1) {
      const [tx, ty] = enemy.path[enemy.leg + 1], gap = Math.hypot(tx - enemy.x, ty - enemy.y);
      if (gap > 1e-9) { enemy.dx = (tx - enemy.x) / gap; enemy.dy = (ty - enemy.y) / gap; }
      if (gap > step) { enemy.x += enemy.dx * step; enemy.y += enemy.dy * step; step = 0; }
      else { enemy.x = tx; enemy.y = ty; enemy.leg++; step -= gap; }
    }
    enemy.left = this.remaining(enemy);
    if (!def.air) {
      const weight = def.weight ?? 1;
      for (const unit of this.units) {
        const held = unit.blocking.reduce((n, other) => n + (other.def.weight ?? 1), 0);
        if (held + weight <= Math.max(unit.op.block, unit.blocking.length ? 0 : weight) && distance(unit, enemy) < .5) {
          enemy.blocker = unit;
          unit.blocking.push(enemy);
          enemy.wait = Math.max(enemy.wait, .3);
          break;
        }
      }
    }
    if (enemy.leg >= enemy.path.length - 1) {
      enemy.hp = 0;
      this.leaked++;
      this.lives = Math.max(0, this.lives - def.leak);
      this.release(enemy);
      this.emit("leak", { enemy });
    }
  }

  step(dt) {
    this.time += dt;
    this.points = Math.min(99, this.points + dt);
    while (this.queue.length && this.queue[0].t <= this.time) this.spawn(this.queue.shift());
    for (const unit of this.units) if (unit.card.unit === unit) this.updateUnit(unit, dt);
    for (const enemy of this.enemies) if (alive(enemy)) this.updateEnemy(enemy, dt);
    const due = this.pending.filter(task => task.at <= this.time);
    this.pending = this.pending.filter(task => task.at > this.time);
    for (const task of due) task.run();
    this.enemies = this.enemies.filter(alive);
    if (this.lives <= 0) this.finish("lost");
    else if (!this.queue.length && !this.enemies.length) this.finish("won");
  }

  finish(state) {
    this.state = state;
    this.stars = state === "won" ? starsFor(this.lives) : 0;
    this.emit("finish", { state, stars: this.stars });
  }

  // Fixed steps, whatever the frame rate or the chosen speed.
  advance(seconds) {
    this.carry += seconds;
    while (this.carry >= STEP && this.state === "playing") {
      this.carry -= STEP;
      this.step(STEP);
    }
  }
}
