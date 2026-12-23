import {uiText} from "./standalone-pt-br.js";
import {PARTY_LIMIT, RAID_LIMIT} from "./standalone-party-protocol.js";

// This script is built per run and never registered in the expedition catalogue.
export const RAID_NAME = "大型遠征・黑暗之王";
// Hidden for now: set to true to list it in the special dungeons again.
export const RAID_OPEN = false;
export const RAID_CARDS = 10;
// Fixed five-player tuning. Only the spawn formation depends on the roster.
// Keep the three-player damage budget per slot and raise incoming hits by 25%.
const MAX_HP = 2_000_000;
const BASE_DAMAGE = 200;
export const SHIELD_HP = 80_000;
const WINDUP = 2;
const swordJobs = new Set(["swordsman","knight","crusader"]);
const attacks = {
  heavy: { name: "重擊", factor: 2.2 },
  wave: { name: "全場震波", factor: .8 },
  rupture: { name: "破盾失敗・暗影爆發", factor: 2.6 },
};

// The five walkable cells are within party healing range. Everyone derives
// the same formation from the ready roster, even if a slot was vacated.
function raidStart(members, mid) {
  if (!members || members.length <= PARTY_LIMIT) return [149,249];
  const front = members.filter(m => m.raidTank);
  const order = [...front, ...members.filter(m => !m.raidTank)];
  const spots = [[149,248],[147,249],[151,249],[145,251],[153,251]];
  return spots[order.findIndex(m => m.mid === mid)] ?? [149,249];
}

export function darkLordStage(members, mid) {
  return {
    raid: true, map: "gl_chyard", bgm: "glast_heim", start: raidStart(members,mid), mvpAt: [150,242],
    runLength: 300, mvpTime: 300, jobCap: 50,
    waves: [{from:0, to:300, pool:["skeleton"], perSecond:0, maxAlive:0}],
    bosses: [{t:0, id:"dark_lord"}],
    bossStats: {dark_lord:{level:56, hp:MAX_HP, damage:BASE_DAMAGE, exp:0}},
  };
}

export function raidTankOption(checked = false, locked = false) {
  return `<label class="raid-tank-option"><input type="checkbox" data-raid-tank${checked ? " checked" : ""}${locked ? " disabled" : ""}>
    <b>${uiText("坦克姿態")}</b><small>${uiText("傷害 −20% · 承傷 −15% · 仇恨 ×5")}</small></label>`;
}

export function raidJobHint(character) {
  const job = character?.promotion ?? character?.job;
  if (job === "crusader") return uiText("挑釁鎖定 5 秒。持盾時，自動防禦格擋成功可增加仇恨。");
  if (swordJobs.has(job)) return uiText("挑釁鎖定 5 秒，霸體期間仇恨 ×3。");
  if (job === "blacksmith") return uiText("大聲吶喊鎖定 5 秒，仇恨 ×3。負重量上升減傷時 ×5。");
  if (job === "monk") return uiText("連環全身掌和猛龍誇強命中時仇恨 ×3。");
  if (job === "acolyte" || job === "priest") return uiText("開場帶治癒術，靠近隊友可一起補血。");
  if (job === "alchemist") return uiText("開場帶藥水投擲，留意隊友血量。");
  return uiText("全職業皆可開啟坦克姿態，讓王更容易鎖定你。");
}

export function raidSkills(job, shield = false) {
  if (job === "crusader" && shield) return ["provoke","endure","auto_guard"];
  if (swordJobs.has(job)) return ["provoke","endure"];
  if (job === "blacksmith") return ["crazy_uproar","enlarge_weight"];
  if (job === "monk") return ["heal","chain_combo"];
  if (["acolyte","priest"].includes(job)) return ["heal"];
  if (job === "alchemist") return ["potion_pitcher"];
  return [];
}

const living = mate => mate?.avatar?.player && !mate.down && mate.hp > 0;
const validAmount = n => Number.isFinite(n) && n > 0 && n <= 1e12;
const active = (g, key, skill) => {
  const buff = g.buffs.get(key);
  return buff?.skill === skill && buff.until > g.time;
};

// One authoritative clock and shield. Replicas send unabsorbed attacks, never
// speculative HP or kills. Repeated world frames carry the last impact ID so
// the same attack cannot land twice. Timers use encounter seconds for takeover.
export class DarkLordRaid {
  constructor(game, effects = {}, {job, tanks = []} = {}) {
    this.game = game;
    this.effects = effects;
    this.job = job;
    this.compact = game.standaloneParty?.room.members.length > PARTY_LIMIT;
    this.tanks = new Set(tanks);
    this.compactRoster = this.compact || effects.phone === true;
    this.shoutUntil = 0;
    this.threat = new Map();
    this.support = new Map();
    this.pending = 0;
    this.taunt = "";
    this.hitId = 0;
    this.state = {
      time:0, target:0, forced:0, until:0, shout:0, heavy:8, wave:15, barrier:22,
      shield:0, expires:0, stun:0, cast:"", at:0, victim:0,
      hit:0, attack:"", struck:0, hitAt:0,
    };
  }
  get me() { return this.game.coop?.me ?? 0; }
  get replica() { return !!this.game.coop?.replica; }
  get tank() { return this.tanks.has(this.me); }
  // Reuse the native party frame and its revive progress. Only the local
  // presentation changes, so remote movement, buffs and healing still run.
  updateRow(mate, width) {
    const {avatar, row, down} = mate;
    row.hidden = !avatar.player;
    if (!avatar.player) return;
    if (!mate.raidRow) {
      row.parentElement.classList.add("raid-compact");
      avatar.label.classList.add("raid-ally");
      row.classList.toggle("raid-tank", this.tanks.has(avatar.id));
      const job = row.querySelector(".rp-name small").textContent;
      row.innerHTML = '<b></b><small></small><span></span><i role="progressbar"></i>';
      const [name, role, status, fill] = row.children;
      name.textContent = avatar.name;
      role.textContent = this.tanks.has(avatar.id) ? uiText("坦克") : job;
      row.title = avatar.name + " · " + job;
      mate.raidRow = {status, fill};
    }
    const {status, fill} = mate.raidRow;
    const percent = Math.round(parseFloat(width));
    const value = down ? uiText("救援 ") + percent + "%" : mate.busy ? uiText("選卡中") : "";
    if (status.textContent !== value) status.textContent = value;
    const health = down ? "down" : mate.hp <= mate.mhp * .3 ? "low" : mate.hp <= mate.mhp * .6 ? "wounded" : "healthy";
    if (row.dataset.health !== health) {
      row.dataset.health = avatar.label.dataset.health = health;
      fill.setAttribute("aria-label", avatar.name + (down ? uiText("救援進度") : uiText("血量")));
    }
    if (mate.raidRow.percent !== percent) {
      mate.raidRow.percent = percent;
      fill.style.setProperty("--raid-fill", percent + "%");
      fill.setAttribute("aria-valuenow", String(percent));
    }
    row.classList.toggle("down", down);
    row.classList.toggle("targeted", !down && this.state.target === avatar.id);
    const player = this.game.player;
    const distance = Math.hypot(avatar.x-player.x, avatar.y-player.y);
    avatar.player.view.alpha = down ? 1 : Math.min(1, Math.max(.12, distance / 84));
    avatar.label.classList.toggle("stacked", distance < 65 && !down);
  }
  outgoing(amount) {
    return this.tank && amount > 0 ? Math.max(1, Math.round(amount * .8)) : amount;
  }
  get taken() { return this.tank ? .85 : 1; }
  get boss() { return this.game.bosses.find(b => b.def.id === "dark_lord" && !b.dead && !b.removed); }
  get ready() {
    const g = this.game;
    return !g.pendingLevelUps && g.state === "playing" &&
      (!g.coop || (g.coop.started && [...g.coop.mates.values()].every(m => !m.busy)));
  }
  actor(id) {
    if (id === this.me) return this.game.player.dead ? null : this.game.player;
    const mate = this.game.coop?.mates.get(id);
    return living(mate) ? mate.avatar : null;
  }
  select() {
    const s = this.state;
    if (s.until > s.time && this.actor(s.forced)) return s.target = s.forced;
    s.until = 0;
    let top = -1;
    for (const id of [s.target, this.me, ...(this.game.coop?.mates.keys() ?? [])]) {
      if (!this.actor(id)) { this.threat.delete(id); continue; }
      const value = this.threat.get(id) ?? 0;
      if (value > top) { top = value; s.target = id; }
    }
    return s.target;
  }
  target() {
    const id = this.replica ? this.state.target : this.select();
    const player = this.actor(id);
    return player ? {mid:id, pos:() => this.actor(id) ?? player} : null;
  }
  add(id, amount) {
    if (!validAmount(amount) || !this.actor(id)) return;
    this.threat.set(id, (this.threat.get(id) ?? 0) + amount * (this.tanks.has(id) ? 5 : 1));
  }
  provoke(id = this.me, skill = "provoke") {
    if (!this.boss || !this.actor(id)) return;
    const look = this.game.standaloneParty?.room.members.find(member => member.mid === id)?.look;
    const job = id === this.me ? this.job : look?.promotion ?? look?.job;
    if (job && (skill === "crazy_uproar" ? job !== "blacksmith" : !swordJobs.has(job))) return;
    if (this.replica) { this.taunt = skill; return; }
    const s = this.state;
    this.threat.set(id, Math.max(0, ...this.threat.values()) + 1);
    s.target = s.forced = id;
    s.shout = Number(skill === "crazy_uproar");
    s.until = s.time + 5;
    if (s.cast === "heavy") s.victim = id;
  }
  shout() {
    if (this.job !== "blacksmith" || !this.boss) return;
    this.shoutUntil = this.game.time + 5;
    this.provoke(this.me, "crazy_uproar");
  }
  block(amount, attacker) {
    if (this.job === "crusader" && attacker && attacker === this.boss) this.credit(this.me, amount * 10);
  }
  // Sample buffs on the actual hit. A single network tick can combine different
  // skills or straddle buff expiry. The host applies stance once to all credit.
  multiplier(source) {
    const g = this.game;
    if (this.job === "blacksmith") {
      if (active(g, "brace", "enlarge_weight")) return 5;
      if (this.shoutUntil > g.time) return 3;
    }
    if (this.job === "monk" && (source === "chain_combo" || source === "combo_finish")) return 3;
    return active(g, "reduction", "endure") ? 3 : 1;
  }
  credit(id, amount) {
    if (!validAmount(amount)) return;
    if (this.replica) this.support.set(id, (this.support.get(id) ?? 0) + amount);
    else this.add(id, amount);
  }
  // Called where the heal actually lands, after distance, alive and HP caps.
  supportThreat(amount, id = this.me) {
    if (!this.boss || !validAmount(amount)) return;
    this.credit(id, amount * .5 * (id === this.me ? this.multiplier() : 1));
  }
  damage(amount, id = this.me, source) {
    if (!validAmount(amount)) return 0;
    const factor = id === this.me ? this.multiplier(source) : 1;
    if (this.replica) {
      this.pending += amount;
      if (factor > 1) this.credit(id, amount * (factor - 1));
      return 0;
    }
    const s = this.state;
    this.add(id, amount * factor);
    if (!s.shield) return amount;
    const absorbed = Math.min(s.shield, amount);
    s.shield -= absorbed;
    if (!s.shield) this.finishShield(true);
    return amount - absorbed;
  }
  takeDamage() {
    const pending = this.pending;
    this.pending = 0;
    return pending;
  }
  takeReport() {
    if (!this.taunt && !this.support.size) return;
    const report = {taunt:this.taunt, support:[...this.support]};
    this.taunt = "";
    this.support.clear();
    return report;
  }
  receive(id, report) {
    if (this.replica || !this.boss || !report || !this.actor(id)) return;
    if (report.taunt === "provoke" || report.taunt === "crazy_uproar") this.provoke(id, report.taunt);
    if (Array.isArray(report.support)) for (const row of report.support.slice(0,RAID_LIMIT)) {
      if (Array.isArray(row) && Number.isSafeInteger(row[0])) this.add(row[0], row[1]);
    }
  }
  finishShield(success) {
    const s = this.state;
    s.shield = 0;
    s.stun = success ? s.time + 5 : 0;
    const resume = s.time + (success ? 5 : 0);
    s.heavy = resume + 8;
    s.wave = resume + 15;
    s.barrier = resume + 22;
    if (!success) this.impact("rupture");
  }
  impact(kind) {
    const s = this.state;
    s.attack = kind;
    s.struck = kind === "heavy" ? s.victim : 0;
    s.hitAt = s.time;
    s.hit++;
    s.cast = "";
    this.applyImpact();
  }
  applyImpact() {
    const s = this.state, g = this.game, boss = this.boss;
    if (this.hitId >= s.hit || !boss) return;
    this.hitId = s.hit;
    if (s.time - s.hitAt > 1 || g.player.dead || (s.attack === "heavy" && s.struck !== this.me)) return;
    if (!attacks[s.attack]) return;
    this.effects.strike?.(s.attack, g.player);
    g.hurtPlayer(Math.round(boss.damage * this.impactFactor(s.attack)), boss, false, s.attack !== "heavy");
  }
  impactFactor(kind) { return attacks[kind].factor; }
  // Native boss brain interface. No regular Dark Lord spells in this encounter.
  update(game, dt) {
    const s = this.state, boss = this.boss;
    if (this.replica || !boss) return;
    s.time += dt;
    this.select();
    if (s.shield) {
      if (s.time >= s.expires) this.finishShield(false);
    } else if (s.time >= s.stun) {
      if (s.cast) {
        if (s.cast === "heavy" && !this.actor(s.victim)) s.victim = s.target;
        if (s.time >= s.at) this.impact(s.cast);
      } else if (s.time >= s.barrier) {
        s.shield = SHIELD_HP;
        s.expires = s.time + 10;
      } else if (s.time >= Math.min(s.heavy,s.wave) - WINDUP) {
        s.cast = s.heavy <= s.wave ? "heavy" : "wave";
        s.at = s.time + WINDUP;
        s.victim = s.target;
        s[s.cast] = s.at + (s.cast === "heavy" ? 8 : 15);
        boss.setState("attack");
      }
    }
    if (s.shield || s.time < s.stun || s.cast) boss.busyUntil = game.time + .1;
    this.render();
  }
  frame() {
    return {...this.state, threat:[...this.threat]};
  }
  sync(frame) {
    if (!this.replica || !frame || !Array.isArray(frame.threat)) return;
    const s = this.state;
    for (const key of Object.keys(s)) {
      if (typeof s[key] === "number" ? !Number.isFinite(frame[key]) : !["","heavy","wave","rupture"].includes(frame[key])) return;
    }
    if (frame.time < s.time) return;
    for (const key of Object.keys(s)) s[key] = frame[key];
    this.threat.clear();
    for (const row of frame.threat.slice(0,RAID_LIMIT)) {
      if (Array.isArray(row) && Number.isSafeInteger(row[0]) && validAmount(row[1])) this.threat.set(row[0],row[1]);
    }
    this.applyImpact();
    this.render();
  }
  nameOf(id) { return id === this.me ? uiText("你") : this.game.coop?.mates.get(id)?.avatar.name ?? uiText("隊友"); }
  render() {
    const s = this.state;
    if (!this.boss || !this.effects.status) return;
    const name = id => this.nameOf(id);
    const left = end => Math.max(0,end - s.time).toFixed(1) + uiText(" 秒");
    const lock = uiText(s.shout ? "吶喊" : "挑釁");
    const threat = uiText("仇恨  ") + name(s.target) + (s.until > s.time ? " · " + lock + " " + left(s.until) : "");
    let label = "", kind = "normal", fill = 0;
    if (s.shield) {
      kind = "shield";
      fill = s.shield / SHIELD_HP;
      label = uiText("擊破護盾  ") + Math.ceil(s.shield).toLocaleString() + " · " + left(s.expires);
    } else if (s.stun > s.time) {
      kind = "stun";
      fill = (s.stun - s.time) / 5;
      label = uiText("破盾成功！暈眩 ") + left(s.stun);
    } else if (s.cast) {
      kind = "danger";
      fill = 1 - (s.at - s.time) / WINDUP;
      label = (s.cast === "heavy" ? uiText("重擊") + " → " + name(s.victim) : uiText("全場震波")) + " · " + left(s.at);
    } else if (s.hit && s.time - s.hitAt < 1.4) {
      kind = "danger";
      label = uiText(attacks[s.attack]?.name ?? "");
    } else {
      label = uiText("下次護盾 ") + left(s.barrier);
    }
    this.effects.status(threat, label, kind, fill, this.boss, this.tank);
  }
}

// Threat shared by the large expeditions: the boss follows whoever leads the
// list, and taunts, healing and wounds feed it.
export function threatBattle(Game) {
  return class ThreatBattle extends Game {
    bossTarget() { return this.raid.target(); }
    chaseTarget(enemy) {
      const target = enemy === this.raid.boss ? this.bossTarget() : null;
      if (!target) return super.chaseTarget(enemy);
      enemy.netTo = target.mid;
      return target.pos();
    }
    applyStatus(enemy, status) {
      super.applyStatus(enemy, status);
      if (status.src === "provoke" && status.mark && enemy === this.raid.boss) this.raid.provoke();
    }
    addChargeBuff(effect, amount, skill, ...rest) {
      super.addChargeBuff(effect, amount, skill, ...rest);
      if (effect === "targets" && skill === "crazy_uproar") this.raid?.shout();
    }
    receiveParty(effect, x, y, source) {
      this.healer = source;
      try { super.receiveParty(effect, x, y); }
      finally { this.healer = undefined; }
    }
    healPlayer(amount) {
      const before = this.hp;
      super.healPlayer(amount);
      this.raid?.supportThreat(this.hp - before, this.healer);
    }
    hurtPlayer(...args) {
      const before = this.hp;
      super.hurtPlayer(...args);
      if (!args[1] || args[1] === this.raid.boss) this.raid.supportThreat(before - this.hp);
    }
  };
}

// All native overrides are confined to this run. In particular the original
// Castle boss AI, drops, party multiplier and story hooks are unchanged.
export function raidBattle(Game, nextExp, effects) {
  return class RaidBattle extends threatBattle(Game) {
    prepareRaid(job, tanks) {
      this.localStageLoot = this.serverLoot = this.serverDrops = false;
      this.raid = new DarkLordRaid(this, effects(this), {job, tanks});
      this.grantSkills(raidSkills(job, this.loadout.shield));
      this.level += RAID_CARDS;
      this.expNext = nextExp(this.level);
      this.pendingLevelUps = RAID_CARDS;
      this.recomputeStats();
      this.hp = this.stats.maxHp;
    }
    setDifficulty() {
      super.setDifficulty({count:1, hp:1, damage:1, speed:1, events:1, pace:1});
      this.mobHp = this.mobDmg = 1;
    }
    step(dt) {
      if (!this.coop && this.state === "playing" && this.pendingLevelUps) this.openLevelUp();
      super.step(dt);
      if (this.coop?.started && !this.nextBoss && !this.pendingLevelUps && !this.waitingForRaid) {
        this.waitingForRaid = true;
        this.events.onAnnounce(uiText("等待隊友選完升級卡"));
      }
    }
    spawn(dt) {
      if (!this.nextBoss && this.raid.ready) super.spawn(dt);
    }
    spawnEnemy(...args) {
      const enemy = super.spawnEnemy(...args);
      // The native spawner applies ordinary party multipliers first.
      if (enemy) {
        enemy.hp = enemy.maxHp = MAX_HP;
        enemy.damage = BASE_DAMAGE;
      }
      return enemy;
    }
    bossBrain() { return this.raid; }
    takeDealt() { return this.raid.takeDamage(); }
    netKilled() {} // Only the host can decide if a hit passed the shield.
    netHit(enemy, amount, id) {
      if (enemy.dead || enemy !== this.raid.boss || !validAmount(amount)) return;
      enemy.hp -= this.raid.damage(amount, id);
      if (!this.raid.compact) this.addNumber(Math.round(amount), enemy.x, enemy.y, 40, 0xcfaaff, 1.1);
      if (enemy.hp < 1) this.killEnemy(enemy);
    }
    killEnemy(enemy) {
      if (enemy.killed || this.raid.replica) return;
      enemy.killed = true;
      this.replicaDeath(enemy);
      this.payKill(enemy);
      // Leave time to relay the kill before "over", without the loot phase.
      this.netVictory(1.5);
      this.closeAt = this.lootUntil;
      this.coop?.victory(1.5);
    }
    netVictory(seconds) {
      this.lootUntil = this.time + seconds;
      this.raid.effects.destroy();
      this.events.onAnnounce(uiText("討伐成功！黑暗之王已倒下"));
    }
    dropGem() {}
    dropPickup() {}
    dropMeat() {}
    spawnJewelPickup() {}
    zenyPayout() {}
  };
}

export function raidHud(name = () => uiText("黑暗之王")) {
  const root = document.createElement("div");
  root.id = "dark-lord-raid";
  root.hidden = true;
  root.innerHTML = `<header><b>${uiText("黑暗之王")}</b><progress max="1" aria-label="${uiText("頭目 HP")}"></progress><small></small></header><div><span></span><strong></strong></div><progress max="1"></progress>`;
  document.getElementById("hud").append(root);
  const title = root.querySelector("b");
  const threat = root.querySelector("span"), warning = root.querySelector("strong"), bar = root.querySelector(":scope > progress");
  const hp = root.querySelector("header progress"), total = root.querySelector("small");
  return {
    phone: document.documentElement.classList.contains("phone-ui"),
    destroy: () => root.remove(),
    status(text, label, kind, fill, boss, tank) {
      root.hidden = false;
      const heading = name(boss) + (tank ? uiText(" · 坦克姿態") : "");
      if (title.textContent !== heading) title.textContent = heading;
      if (root.dataset.phase !== kind) root.dataset.phase = kind;
      if (threat.textContent !== text) threat.textContent = text;
      if (warning.textContent !== label) warning.textContent = label;
      hp.hidden = total.hidden = !boss;
      hp.value = boss ? boss.hp / boss.maxHp : 0;
      const ratio = Math.ceil(hp.value * 100) + "%";
      if (total.textContent !== ratio) total.textContent = ratio;
      bar.hidden = kind === "normal";
      bar.value = fill;
    },
  };
}
