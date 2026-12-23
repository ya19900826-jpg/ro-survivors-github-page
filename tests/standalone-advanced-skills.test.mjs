import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { advancedDamageScale, advancedSkillFor, advancedSkillsFor, advancedTalentIdFor, advancedTalentIdsFor,
  isAdvancedSkill, registerAdvancedSkills, skillCardDamageMultiplier,
  registerAdvancedTalents } from
  "../ro-survivors-frontend-2026-12-02/standalone-advanced-skills.js";

const routes = [
  ["knight", "lord_knight"], ["crusader", "paladin"], ["wizard", "high_wizard"],
  ["sage", "professor"], ["hunter", "sniper"], ["bard", "clown", "m"], ["bard", "gypsy", "f"],
  ["priest", "high_priest"], ["monk", "champion"], ["assassin", "assassin_cross"],
  ["rogue", "stalker"], ["blacksmith", "whitesmith"], ["alchemist", "creator"],
];
const character = ([job, advancedJob, gender = "m"]) => ({ job, advancedJob, look: { gender } });

test("skill damage follows the source weapon's card rank and caps at ten cards in all shared battle modes", () => {
  const second = new Set(["bowling_bash", "storm_gust"]);
  const modes = [{}, {standaloneParty: {room: {mode: "coop"}}}, {endless: {}},
    {pvp: {}}, {pvp: {duel: true}}, {guildWar: {}}];
  for (const [cards, normal, advanced] of [[0, 1.05, 1.10], [1, 1.07, 1.14], [5, 1.15, 1.30],
    [9, 1.23, 1.46], [10, 1.25, 1.50], [15, 1.25, 1.50]]) {
    for (const [src, expected] of [["bowling_bash", normal], ["storm_gust", normal],
      ["advanced_spiral", advanced], ["advanced_magic_crasher", advanced], ["coldbolt", 1]]) {
      const weapons = [{id: "bash", rank: 11}, {id: src, rank: cards + 1, level: 8}];
      for (const mode of modes) {
        const mult = skillCardDamageMultiplier({...mode, weapons}, {src}, second);
        assert.ok(Math.abs(mult - expected) < 1e-12, `${src} at ${cards} cards: ${mult}`);
      }
    }
  }
});

test("card bonuses skip final hits and unrelated sources, and support saved weapons without rank", () => {
  const second = new Set(["bowling_bash"]);
  for (const src of ["bowling_bash", "advanced_spiral"]) {
    const weapons = [{id: src, rank: 11}];
    assert.equal(skillCardDamageMultiplier({weapons}, {src, final: true}, second), 1);
  }
  const src = "bowling_bash";
  assert.equal(skillCardDamageMultiplier({weapons: []}, {src}, second), 1.05);
  assert.equal(skillCardDamageMultiplier({weapons: [{id: src, level: 6}]}, {src}, second), 1.15);
  for (const src of [undefined, "atk_fist", "advanced_unknown"]) {
    assert.equal(skillCardDamageMultiplier({weapons: []}, {src}, second), 1);
  }
});

test("advanced attacks use the 1.5 damage scale and their own raise, apart from the ten exclusions", () => {
  const excluded = new Set(["ganbantein", "gravity", "napalm_vulcan", "magic_crasher", "soul_drain",
    "soul_rend", "acid_bomb", "sphere_mine", "martyr", "preserve"].map(id => "advanced_" + id));
  const attacks = new Map(routes.flatMap(route => advancedSkillsFor(character(route)).map((skill, index) =>
    [skill.id, { skill, weapon: fixture(route, 0, index).weapon }])).filter(([, { skill }]) => skill.damage));
  assert.equal(attacks.size, 41);
  for (const [id, { weapon }] of attacks) {
    assert.equal(weapon.dmgScale, advancedDamageScale(id), id);
    if (excluded.has(id)) assert.equal(weapon.dmgScale, 1, id);
    else assert.ok(weapon.dmgScale >= 1.5 && weapon.dmgScale <= 3, id);
  }
  for (const [id, scale] of [["spiral", 2.55], ["shield_chain", 2.85], ["pressure", 1.5], ["basilica", 1.95]]) {
    assert.ok(Math.abs(advancedDamageScale("advanced_" + id) - scale) < 1e-12, id);
  }
});

function fixture(route, roll = 0, index = null) {
  const registry = {};
  registerAdvancedSkills(registry, class {
    constructor(id) { this.level = 1; this.id = id; }
    mod() { return { dmg: 0, area: 0, duration: 0, hit: { src: this.id } }; }
  }, {
    text: (_english, chinese) => chinese, ring() {}, decal() {}, sound() {}, random: () => roll,
  });
  const skill = index === null ? advancedSkillFor(character(route)) : advancedSkillsFor(character(route))[index];
  const weapon = registry[skill.id].create();
  const enemy = (x, y, boss = false) => ({ x, y, damage: 60, hiddenUntil: 0, def: { radius: 12, boss } });
  const [target, nearby, far, flank] = [enemy(90, 0), enemy(104, 32), enemy(380, 0, true), enemy(108, 170)];
  const hits = [], statuses = [], buffs = [], scheduled = [], heals = [];
  const game = {
    player: { x: 0, y: 0, cast() {} }, hp: 1000, time: 1, stats: { maxHp: 1000, areaMult: 1 },
    weapons: [], basicAttack: "fixture-basic", buffs: new Map(),
    enemiesInRadius: (x, y, r) => [target, nearby, far, flank].filter(e => Math.hypot(e.x - x, e.y - y) <= r),
    damageEnemy: (enemy, damage, status) => hits.push({ enemy, damage, ...status }),
    applyStatus: (enemy, status) => statuses.push({ enemy, ...status }),
    addBuff(key, value, duration, source) {
      buffs.push([key, value, duration, source]);
      this.buffs.set(key, { value, until: this.time + duration, skill: source });
    },
    addChargeBuff(key, value, source) {
      buffs.push([key, value, source]);
      this.buffs.set(key, { value, until: Infinity, skill: source });
    },
    buffValue(key) { return this.buffs.get(key)?.value ?? 0; },
    healPlayer(amount) { heals.push(amount); },
    hidePlayer(duration) { this.hiddenUntil = this.time + duration; },
    schedule: (delay, fn) => scheduled.push({ delay, fn }),
    fxRoom: () => true,
  };
  const run = () => {
    assert.equal(weapon.fire(game), true);
    scheduled.sort((a, b) => a.delay - b.delay).forEach(({ fn }) => fn());
  };
  return { weapon, definition: registry[skill.id], game, run, hits, statuses, buffs, heals, target, nearby, far, flank };
}

test("each Glast Heim promotion unlocks one matching skill with an available icon", () => {
  const { icons } = JSON.parse(readFileSync(new URL(
    "../ro-survivors-frontend-2026-12-02/assets/manifest.json", import.meta.url,
  )));
  const ids = new Set();
  for (const route of routes) {
    const hero = character(route);
    const { id, icon } = advancedSkillFor(hero);
    assert.ok(isAdvancedSkill(id));
    assert.ok(icons[icon], icon);
    assert.equal(advancedSkillFor({ ...hero, advancedJob: undefined }), undefined);
    assert.equal(advancedSkillFor({ ...hero, dev: true }), undefined);
    ids.add(id);
  }
  assert.equal(ids.size, routes.length);
  assert.equal(advancedSkillFor({ job: "bard", advancedJob: "clown", look: { gender: "f" } }), undefined);
  assert.equal(advancedSkillFor({ job: "star_gladiator", advancedJob: "lord_knight" }), undefined);
});

test("each advancement has six early five-rank talents that modify its own skills", () => {
  const talents = {};
  const jobs = [...new Set(routes.map(([id]) => id)), "soul_linker"].map(id => ({ id }));
  registerAdvancedTalents(talents, jobs, english => english);
  assert.equal(Object.keys(talents).length, 73);
  for (const route of routes) {
    const hero = character(route);
    const skill = advancedSkillFor(hero);
    const talent = talents[advancedTalentIdFor(hero)];
    assert.equal(talent.job, hero.job);
    assert.equal(talent.advanced, true);
    assert.equal(talent.branch, skill.branch);
    assert.equal(talent.row, skill.row);
    assert.equal(talent.col, 4);
    assert.equal(talent.maxRank, 5);
    assert.equal(talent.mod.skill, skill.id);
    assert.equal(talent.mod.per.cd, 0.03);
    assert.equal(advancedTalentIdFor({ ...hero, advancedJob: undefined }), undefined);
  }
  assert.equal(talents["advanced_assumptio.mastery"].mod.per.duration, 0.1);
  for (const route of routes) {
    const skills = advancedSkillsFor(character(route));
    const ids = advancedTalentIdsFor(character(route));
    assert.equal(ids.length, 6);
    assert.equal(new Set(ids).size, 6);
    for (let branch=0;branch<3;branch++) {
      const nodes=ids.map(id=>talents[id]).filter(talent=>talent.branch===branch);
      assert.deepEqual(nodes.map(talent=>talent.row), [0,1]);
    }
    assert.deepEqual(ids.map(id => talents[id].mod.skill), skills.map(skill => skill.id));
    assert.ok(ids.every(id => talents[id].desc(1).includes(talents[id].name)));
  }
});

test("every route unlocks exactly six original PC skill names and each skill has a gameplay effect", () => {
  const { icons } = JSON.parse(readFileSync(new URL(
    "../ro-survivors-frontend-2026-12-02/assets/manifest.json", import.meta.url,
  )));
  const all = new Set();
  for (const route of routes) {
    const skills = advancedSkillsFor(character(route));
    assert.equal(skills.length, 6);
    assert.equal(new Set(skills.map(skill => skill.source)).size, 6);
    for (const [index, skill] of skills.entries()) {
      assert.ok(icons[skill.icon], skill.icon);
      assert.ok(skill.name[1]?.length > 0);
      const f = fixture(route, 0.5, index);
      assert.ok(f.definition.desc(1).length > 10, skill.id);
      assert.ok(f.definition.details().includes(String(skill.cooldown)), skill.id);
      f.game.hp = 500;
      f.run();
      assert.ok(f.hits.length || f.buffs.length || f.heals.length || f.game.hiddenUntil, skill.id);
      all.add(skill.source);
    }
  }
  assert.equal(all.size, 73);
  assert.equal(advancedSkillFor(character(routes[0])).name[1], "螺旋擊刺");
  assert.equal(advancedSkillFor(character(routes[4])).name[1], "銳利射擊");
  assert.equal(advancedSkillFor(character(routes[9])).name[1], "心靈震波");
  const sniper = fixture(routes[4]);
  assert.match(sniper.definition.desc(1), /貫穿箭/);
  assert.match(sniper.definition.desc(1), /15 個百分點/);
  assert.match(sniper.definition.details(), /單次基礎傷害 210.9 ·/);
  assert.match(sniper.definition.details(), /基礎冷卻 7.5 秒/);
});

test("all thirteen skills cast their advertised damage, control or protection", () => {
  const outcomes = routes.map(route => {
    const f = fixture(route, 0.5);
    f.run();
    assert.ok(f.hits.every(hit => hit.src === f.weapon.id && hit.damage > 0), route.join("/"));
    assert.ok(f.hits.length || f.buffs.length, route.join("/"));
    return f;
  });
  const [knight, paladin, wizard, sage, sniper, clown, gypsy, priest, monk, assassin, rogue, smith, creator] = outcomes;
  assert.equal(knight.hits.length, 5);
  assert.ok(knight.hits.every(hit => hit.enemy === knight.target));
  assert.equal(paladin.game.hp, 950);
  assert.equal(wizard.hits.filter(hit => hit.enemy === wizard.target).length, 4);
  assert.ok(sage.hits.every(hit => hit.blind > 0 && hit.slow > 0));
  assert.ok(sniper.hits.some(hit => hit.enemy === sniper.far && hit.critBonus === 0.15));
  assert.ok(!sniper.hits.some(hit => hit.enemy === sniper.flank));
  assert.equal(clown.statuses[0].enemy, clown.target);
  assert.equal(clown.hits.filter(hit => hit.enemy === clown.target).length, 2);
  assert.ok(gypsy.hits.every(hit => hit.slow === 2));
  assert.deepEqual(priest.buffs, [["advancedWard", 0.3, 5, priest.weapon.id]]);
  assert.ok(monk.hits.every(hit => hit.stun > 0));
  assert.ok(assassin.hits.find(hit => hit.enemy === assassin.target).damage >
    assassin.hits.find(hit => hit.enemy === assassin.nearby).damage);
  assert.ok(rogue.hits.every(hit => hit.mark === 0.15));
  assert.ok(smith.hits.every(hit => hit.weaken === 0.2));
  assert.equal(creator.hits.filter(hit => hit.enemy === creator.target).length, 4);
});

test("solid walls block a shot and remote visuals cannot apply effects or spend life", () => {
  const sniper = fixture(routes[4]);
  sniper.game.walk = { lineClear: (_x, _y, targetX) => targetX < 200 };
  sniper.run();
  assert.ok(!sniper.hits.some(hit => hit.enemy === sniper.far));

  const paladin = fixture(routes[1]);
  paladin.game.hp = 350;
  assert.equal(paladin.weapon.fire(paladin.game), false);
  assert.equal(paladin.weapon.fire(paladin.game, { kind: "enemy", e: paladin.target }, true), true);
  assert.equal(paladin.game.hp, 350);
  assert.deepEqual(paladin.hits, []);

  const priest = fixture(routes[7]);
  assert.equal(priest.weapon.fire(priest.game, { kind: "self", r: 0 }, true), true);
  assert.deepEqual(priest.buffs, []);
});

test("Aliza scales advanced skill healing and shared amounts once, independently of meat bonuses", () => {
  for (const [job, id, base] of [
    ["priest", "advanced_meditatio", 100],
    ["alchemist", "advanced_slim_pitcher", 120],
  ]) {
    const route = routes.find(([name]) => name === job);
    const index = advancedSkillsFor(character(route)).findIndex(skill => skill.id === id);
    for (const multiplier of [1, 1.06]) {
      const f = fixture(route, 0, index), packets = [];
      f.game.hp = 100;
      f.game.stats.potionMult = 1.5;
      f.game.stats.skillHealMult = multiplier;
      f.game.standaloneParty = {};
      f.game.shareParty = effect => packets.push(effect);
      f.run();
      assert.deepEqual(f.heals, [base * multiplier]);
      if (id === "advanced_slim_pitcher") {
        assert.equal(packets.length, 1);
        assert.equal(packets[0].heal, f.heals[0]);
      } else {
        assert.equal(f.game.buffValue("regen"), 5 * multiplier);
        assert.equal(packets.length, 0);
      }
    }
  }
});

test("Martyr adds two base damage per HP spent without a cap", () => {
  for (const { maxHp, spent, damage } of [
    { maxHp: 1000, spent: 50, damage: 178 },
    { maxHp: 10000, spent: 500, damage: 1078 },
    { maxHp: 1000000, spent: 50000, damage: 100078 },
  ]) {
    const f = fixture(routes[1]);
    f.game.stats.maxHp = maxHp;
    f.game.hp = maxHp / 2;
    const previousHp = f.game.hp;
    f.run();
    assert.equal(previousHp - f.game.hp, spent);
    assert.ok(Math.abs(f.hits.find(hit => hit.enemy === f.target).damage - damage) < 1e-8);
    assert.ok(Math.abs(f.hits.find(hit => hit.enemy === f.nearby).damage - damage * 0.7) < 1e-8);
  }
  const f = fixture(routes[1]);
  assert.match(f.definition.desc(), /每消耗 1 HP，追加 2 點基礎傷害，無上限/);
});

test("Martyr's spent-HP damage benefits from mastery while free casts gain no HP contribution", () => {
  const enhanced = fixture(routes[1]);
  enhanced.weapon.mod = () => ({ dmg: 0.4, area: 0, duration: 0, hit: { src: enhanced.weapon.id } });
  enhanced.run();
  assert.equal(enhanced.game.hp, 950);
  assert.ok(Math.abs(enhanced.hits.find(hit => hit.enemy === enhanced.target).damage - 178 * 1.4) < 1e-8);

  const free = fixture(routes[1]);
  free.game.god = true;
  free.run();
  assert.equal(free.game.hp, 1000);
  assert.equal(free.hits.find(hit => hit.enemy === free.target).damage, 78);
});

test("advanced nodes reserve a column beyond existing native talents", () => {
  const talents = {native:{job:"assassin",col:4.5,row:1,branch:0}};
  registerAdvancedTalents(talents,[{id:"assassin"}],english=>english);
  assert.ok(advancedTalentIdsFor(character(routes[9])).every(id=>talents[id].col===6));
});
