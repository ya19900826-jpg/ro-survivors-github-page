// Store computed effects, not their application commands: reapplying poison or
// fire would multiply their damage bonuses again or restart their duration.
const clocks = ["slowUntil", "chillUntil", "freezeUntil", "stunUntil", "sleepUntil", "blindUntil",
  "weakUntil", "zenyMarkUntil", "vendMarkUntil", "preyUntil", "chainedUntil", "castLockUntil"];
const positive = value => Number.isFinite(value) && value >= 0 ? value : 0;
const remaining = (until, now) => positive(until - now);
const tick = value => Math.min(.5, positive(value));
const source = value => typeof value === "string" ? value : undefined;
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;

export function capturePyramidEffects(game, enemy) {
  if (game.stageId !== "pyramid") return;
  const saved = { v: 1 };
  const timers = Object.fromEntries(clocks.map(key => [key, remaining(enemy[key], game.time)]).filter(([, value]) => value > 0));
  if (Object.keys(timers).length) saved.clocks = timers;
  if (timers.weakUntil) saved.weak = Math.min(.75, positive(enemy.weak));
  if (timers.freezeUntil) saved.petrified = enemy.petrified === true;
  if (timers.blindUntil) saved.blindDir = Number.isFinite(enemy.blindDir) ? enemy.blindDir : 0;
  if (enemy.markUntil > game.time && Array.isArray(enemy.markSrcs)) {
    saved.marks = enemy.markSrcs.flatMap((name, index) => {
      const left = remaining(enemy.markEnds[index], game.time), value = enemy.markVals[index];
      return left > 0 && Number.isFinite(value) && value >= 0 ? [{ src: name, value, remaining: left }] : [];
    });
  }
  const poisons = [];
  for (const [key, poison] of enemy.poisons?.entries?.() ?? []) {
    const charges = (poison.charges ?? []).flatMap(charge => {
      const left = remaining(charge.until, game.time);
      return left > 0 && Number.isFinite(charge.dps) && charge.dps >= 0
        ? [{ dps: charge.dps, remaining: left, secs: positive(charge.secs) || left }] : [];
    });
    if (charges.length) poisons.push({ key, src: source(poison.src), part: source(poison.part),
      stacks: count(poison.stacks), secs: positive(poison.secs), charges });
  }
  if (poisons.length || tick(enemy.poisonTick)) saved.poison = { tick: tick(enemy.poisonTick), dps: positive(enemy.poisonDps), sources: poisons };
  const bleedLeft = remaining(enemy.bleedUntil, game.time), wound = positive(enemy.wound);
  if (bleedLeft || wound || tick(enemy.bleedTick)) saved.bleed = { remaining: bleedLeft, dps: bleedLeft ? positive(enemy.bleedDps) : 0,
    tick: tick(enemy.bleedTick), src: source(enemy.bleedSrc?.src), part: source(enemy.bleedSrc?.part),
    wound, woundN: count(enemy.woundN) };
  const burnLeft = remaining(enemy.burnUntil, game.time);
  if (burnLeft || tick(enemy.burnTick) || positive(enemy.burnAcc)) saved.burn = { remaining: burnLeft, dps: burnLeft ? positive(enemy.burnDps) : 0, tick: tick(enemy.burnTick),
    acc: Math.min(1, positive(enemy.burnAcc)), src: source(enemy.burnSrc), noChain: enemy.burnNoChain === true };
  return Object.keys(saved).length > 1 ? saved : undefined;
}

export function restorePyramidEffects(game, enemy, saved) {
  if (game.stageId !== "pyramid" || saved?.v !== 1) return;
  for (const key of clocks) {
    const value = saved.clocks?.[key];
    if (Number.isFinite(value) && value >= 0) enemy[key] = value > 0 ? game.time + value : 0;
  }
  if (enemy.weakUntil > game.time && Number.isFinite(saved.weak)) enemy.weak = Math.min(.75, positive(saved.weak));
  if (enemy.freezeUntil > game.time) enemy.petrified = saved.petrified === true;
  if (enemy.blindUntil > game.time && Number.isFinite(saved.blindDir)) enemy.blindDir = saved.blindDir;
  if (Array.isArray(saved.marks) && typeof enemy.addMark === "function") {
    enemy.markSrcs = enemy.markVals = enemy.markEnds = null;
    enemy.markUntil = 0;
    for (const mark of saved.marks) {
      if (typeof mark?.src !== "string" || !Number.isFinite(mark.value) || mark.value < 0) continue;
      const left = positive(mark.remaining);
      if (left) enemy.addMark(mark.src, mark.value, game.time + left, game.time);
    }
  }
  if (Array.isArray(saved.poison?.sources)) {
    const restored = new Map();
    let until = 0;
    for (const poison of saved.poison.sources) {
      if (!Array.isArray(poison?.charges)) continue;
      const charges = poison.charges.flatMap(charge => {
        const left = positive(charge?.remaining);
        if (!left || !Number.isFinite(charge.dps) || charge.dps < 0) return [];
        return [{ dps: charge.dps, until: game.time + left, secs: positive(charge.secs) || left }];
      });
      if (!charges.length) continue;
      const end = Math.max(...charges.map(charge => charge.until));
      until = Math.max(until, end);
      const name = source(poison.src);
      restored.set(source(poison.key) ?? name ?? "?", { src: name, part: source(poison.part) ?? "Veneno",
        stacks: count(poison.stacks), secs: positive(poison.secs) || Math.max(...charges.map(charge => charge.secs)),
        dps: charges.reduce((sum, charge) => sum + charge.dps, 0), until: end, charges });
    }
    enemy.poisons = restored;
    enemy.poisonUntil = until;
    enemy.poisonTick = tick(saved.poison.tick);
    enemy.poisonDps = restored.size ? positive(saved.poison.dps) : 0;
    if (restored.size || enemy.poisonTick) game.dotSeen = true;
  }
  if (saved.bleed && typeof saved.bleed === "object") {
    const left = positive(saved.bleed.remaining);
    enemy.bleedUntil = left ? game.time + left : 0;
    enemy.bleedDps = left ? positive(saved.bleed.dps) : 0;
    enemy.bleedTick = tick(saved.bleed.tick);
    enemy.bleedSrc = { src: source(saved.bleed.src), part: source(saved.bleed.part) ?? "Sangrado" };
    enemy.wound = positive(saved.bleed.wound);
    enemy.woundN = count(saved.bleed.woundN);
    if (left || enemy.wound || enemy.bleedTick) game.dotSeen = true;
  }
  if (saved.burn && typeof saved.burn === "object") {
    const left = positive(saved.burn.remaining);
    enemy.burnUntil = left ? game.time + left : 0;
    enemy.burnDps = left ? positive(saved.burn.dps) : 0;
    enemy.burnTick = tick(saved.burn.tick);
    enemy.burnAcc = Math.min(1, positive(saved.burn.acc));
    enemy.burnSrc = source(saved.burn.src);
    enemy.burnNoChain = saved.burn.noChain === true;
    if (left || enemy.burnTick || enemy.burnAcc) game.dotSeen = true;
  }
}
