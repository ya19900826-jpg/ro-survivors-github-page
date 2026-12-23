import {uiText} from "./standalone-pt-br.js";
import {DarkLordRaid, threatBattle} from "./standalone-dark-lord-raid.js";
import {ABYSS_FLOORS, abyssLevel} from "./standalone-abyss-lake.js";

// Abyss Lake as a large expedition: three floors, one boss each, and the same
// fight for one to five players. Unlike the Dark Lord trial it is a regular
// expedition in every other way: monsters, level-ups, loot, EXP and clear credit.
// The game loads this file when a run starts. Menus read standalone-abyss-lake.js.
export const FLOOR_SECS = 180;       // monsters only, then the floor boss
export const BOSS_SECS = 300;        // to beat each boss before the meteor rain
export const FLOOR_BREAK = 8;        // to rest and collect after a boss falls
const SHIELD = Object.freeze({first: 25, every: 45, seconds: 10, share: .04, stun: 5});
const RUPTURE = 2.6;

export class AbyssRaid extends DarkLordRaid {
  constructor(game, effects, options) {
    super(game, effects, options);
    // Everything found here is kept, even after a defeat.
    this.rewards = true;
    this.scale = abyssLevel();
    this.floor = 0;
    this.remote = 0;
    this.state = {
      time:0, target:0, forced:0, until:0, shout:0, barrier:0, shield:0, expires:0, stun:0,
      cast:"", at:0, victim:0, hit:0, attack:"", struck:0, hitAt:0,
      floor:0, floorAt:0, moveAt:0,
    };
  }
  get loot() { return this.scale.loot; }
  get boss() { return this.game.bosses.find(b => !b.dead && !b.removed); }
  get floorTime() { return this.state.time - this.state.floorAt; }
  get shieldHp() { return Math.round((this.boss?.maxHp ?? 0) * SHIELD.share); }
  // A teammate's own stance and buffs were already counted on their screen.
  outgoing(amount) { return this.remote ? amount : super.outgoing(amount); }
  damage(amount, id = this.me, source, enemy = this.boss) {
    if (!enemy || enemy !== this.boss) return amount;
    if (this.remote) id = this.remote;
    // Without a shield a replica predicts boss HP like in any party run.
    if (this.replica && !this.state.shield) {
      const factor = this.multiplier(source);
      if (factor > 1) this.credit(id, amount * (factor - 1));
      return amount;
    }
    return super.damage(amount, id, source);
  }
  finishShield(success) {
    const s = this.state;
    s.shield = 0;
    s.stun = success ? s.time + SHIELD.stun : 0;
    s.barrier = s.time + SHIELD.every;
    if (!success) this.impact("rupture");
  }
  impactFactor() { return RUPTURE; }
  // The bosses keep their own skills, so this clock runs beside their brains.
  tick(dt) {
    const s = this.state, g = this.game, boss = this.boss;
    s.time += dt;
    if (boss) {
      this.select();
      if (!s.barrier) s.barrier = s.time + SHIELD.first;
      if (s.shield) {
        if (s.time >= s.expires) this.finishShield(false);
      } else if (s.time >= s.barrier && s.time >= s.stun) {
        s.shield = this.shieldHp;
        s.expires = s.time + SHIELD.seconds;
      }
      if (s.shield || s.time < s.stun) boss.busyUntil = g.time + .1;
    } else if (g.nextBoss > s.floor && s.floor < ABYSS_FLOORS.length - 1) {
      if (!s.moveAt) {
        Object.assign(s, {moveAt:s.time + FLOOR_BREAK, barrier:0, shield:0, stun:0, until:0});
        this.threat.clear();
        g.floorCleared();
      } else if (s.time >= s.moveAt) {
        Object.assign(s, {floor:s.floor + 1, floorAt:s.time, moveAt:0});
        this.enterFloor();
      }
    }
    this.render();
  }
  enterFloor() {
    if (this.floor === this.state.floor) return;
    this.floor = this.state.floor;
    this.game.enterFloor(ABYSS_FLOORS[this.floor]);
  }
  sync(frame) {
    const s = this.state, moving = s.moveAt;
    if (!Number.isSafeInteger(frame?.floor) || !ABYSS_FLOORS[frame.floor]) return;
    super.sync(frame);
    if (!this.replica) return;
    if (!moving && s.moveAt) this.game.floorCleared();
    this.enterFloor();
  }
  render() {
    const s = this.state, name = uiText(ABYSS_FLOORS[s.floor].title);
    if (!this.effects.status) return;
    const left = end => Math.max(0, end - s.time).toFixed(1) + uiText(" 秒");
    const boss = this.boss;
    if (!boss) {
      const cleared = this.game.nextBoss > s.floor, spawn = s.floorAt + FLOOR_SECS;
      return this.effects.status(name, s.moveAt ? uiText("前往下一層 ") + left(s.moveAt)
        : cleared ? uiText("討伐成功！") : uiText("頭目出現 ") + left(spawn), cleared ? "stun" : "normal",
        cleared ? 1 : this.floorTime / FLOOR_SECS, null, this.tank);
    }
    const locked = s.until > s.time;
    const threat = uiText("仇恨  ") + this.nameOf(s.target) + (locked ? " · " + uiText(s.shout ? "吶喊" : "挑釁") + " " + left(s.until) : "");
    if (s.shield) {
      const shield = Math.ceil(s.shield).toLocaleString();
      this.effects.status(threat, uiText("擊破護盾  ") + shield + " · " + left(s.expires), "shield", s.shield / this.shieldHp, boss, this.tank);
    } else if (s.stun > s.time) {
      this.effects.status(threat, uiText("破盾成功！暈眩 ") + left(s.stun), "stun", (s.stun - s.time) / SHIELD.stun, boss, this.tank);
    } else if (s.hit && s.time - s.hitAt < 1.4) {
      this.effects.status(threat, uiText("破盾失敗・深淵爆發"), "danger", 1, boss, this.tank);
    } else {
      this.effects.status(threat, uiText("下次護盾 ") + left(s.barrier), "normal", 0, boss, this.tank);
    }
  }
}

// Every override is confined to this run.
export function abyssBattle(Game, effects) {
  return class AbyssBattle extends threatBattle(Game) {
    prepareRaid(job, tanks) {
      this.raid = new AbyssRaid(this, effects(this), {job, tanks});
      // Each boss waits for its floor instead of a fixed minute of the run.
      this.script = {...this.script, bosses:this.script.bosses.map(boss => ({...boss, t:Infinity}))};
      this.recomputeStats();
      this.hp = this.stats.maxHp;
    }
    // The run sets its difficulty after preparing the raid, so the level goes in here.
    setDifficulty(diff) {
      super.setDifficulty(diff);
      if (!this.raid) return;
      this.raid.scale = abyssLevel(this.difficulty);
      this.mobDmg *= this.raid.scale.damage;
    }
    // Monsters stay at the strength of the floor however long its boss lasts.
    get waveTime() {
      if (!this.raid) return super.waveTime;
      return this.raid.state.floor * FLOOR_SECS + Math.max(0, Math.min(FLOOR_SECS - .01, this.raid.floorTime));
    }
    // Only a floor boss puts the party on the clock.
    get timeUp() {
      if (!this.raid || this.coop?.replica || this.mvpUntil >= 0) return super.timeUp;
      const s = this.raid.state;
      return this.time + Math.max(1, s.moveAt ? s.moveAt - s.time : FLOOR_SECS - this.raid.floorTime);
    }
    takeHost() {
      super.takeHost();
      this.hostLag = 0;
    }
    step(dt) {
      const before = this.time;
      super.step(dt);
      if (this.raid && this.time > before && !this.raid.replica && this.state !== "over") this.raid.tick(this.time - before);
    }
    spawn(dt) {
      const {raid, nextBoss} = this;
      if (raid.state.moveAt) return;
      if (nextBoss === raid.state.floor && raid.floorTime >= FLOOR_SECS) this.script.bosses[nextBoss].t = -Infinity;
      super.spawn(dt);
      if (this.nextBoss > nextBoss) this.mvpUntil = this.time + BOSS_SECS;
    }
    floorCleared() {
      this.mvpUntil = -1;
      this.meteorsOn = false;
      this.fadeMobs();
      this.vacuum();
      this.events.onAnnounce(uiText("頭目已倒下！{0} 秒後前往下一層", FLOOR_BREAK));
    }
    enterFloor({title, start}) {
      const {cell} = this.raid.effects, {player} = this;
      this.mvpUntil = -1;
      this.movePath = null;
      this.arrivedAt = this.time;
      // Spread the party around the arrival point, the same way on every screen. The
      // floors are not connected, so a search from the old one would never get here.
      const mids = [this.raid.me, ...(this.coop?.mates.keys() ?? [])].sort((a, b) => a - b);
      const turn = mids.indexOf(this.raid.me) / mids.length * Math.PI * 2, gap = mids.length > 1 ? 1.5 : 0;
      player.x = (start[0] + .5 + Math.cos(turn) * gap) * cell;
      player.y = (start[1] + .5 + Math.sin(turn) * gap) * cell;
      if (this.pet) [this.pet.x, this.pet.y] = [player.x, player.y];
      this.walk?.updateFlow(player.x, player.y);
      // Whatever is still on its way to the hero comes along.
      for (const item of this.pickups) if (!item.dead) [item.x, item.y] = [player.x + 40, player.y];
      if (!this.raid.replica) {
        for (const enemy of this.enemies) if (!enemy.dead && !enemy.removed) this.vanishEnemy(enemy);
        this.openingDue = true;
      }
      this.raid.effects.arrive?.(player);
      this.events.onAnnounce(uiText(title));
    }
    // Hits reported by teammates keep their sender for the threat list.
    fromMate(id, run) {
      this.raid.remote = id;
      try { run(); } finally { this.raid.remote = 0; }
    }
    netHit(enemy, amount, id) { this.fromMate(id, () => super.netHit(enemy, amount)); }
    netKilled(enemy, id) {
      // A shielded boss can't have fallen on anyone's screen.
      if (enemy !== this.raid.boss || !this.raid.state.shield) this.fromMate(id, () => super.netKilled(enemy));
    }
    takeDealt(enemy) {
      const hidden = enemy === this.raid.boss ? this.raid.takeDamage() : 0;
      return super.takeDealt(enemy) + hidden;
    }
  };
}
