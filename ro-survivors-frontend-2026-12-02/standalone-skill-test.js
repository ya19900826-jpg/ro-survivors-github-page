import { uiText } from "./standalone-pt-br.js";
// Practice has no entry in the expedition catalog, no save key and no resume path.
export const SKILL_TEST = "skill_test";
const duration = 300, interval = 30, picks = 15, totalHp = 50000000;    //修改了 500000 變成 50000000 高 DPS 角色才不會太快打完
const slots = {potion:"藥水", elixir:"萬能藥", blessing:"祝福", dish:"料理", deity:"神器"};
const aspects = {dmg:"傷害", cd:"冷卻縮減", count:"數量", targets:"目標數量", area:"範圍",
  reach:"射程", pierce:"穿透", speed:"速度", duration:"持續時間"};
const number = value => Math.round(value).toLocaleString(uiText("zh-TW"));
const clock = seconds => Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
const targetLabel = count => count === 1 ? uiText("單體 · 1 隻") : uiText("群體 · 40 隻");

export function practiceStage({map, bgm}, count) {
  if (count !== 1 && count !== 40) throw Error("Invalid target count");
  return {map, bgm, runLength:duration, bosses:[], jobExp:0, charExp:0, mobExp:0,
    waves:[{from:0, to:duration, pool:["poring"], perSecond:0, maxAlive:count}]};
}

function chestValues(item) {
  const value = item.range[0];
  return Array(11).fill(item.unit ? Math.round(value) : value);
}

// Limit each roll to one candidate. This uses the same prerequisites, caps,
// composite upgrades and values as the normal skill without random retries.
export function practiceChoices(game) {
  const weapon = game.weapons[0];
  const candidates = new Set([...weapon.upgradeAspects(), ...weapon.effects.map(e => "effect:" + e.key)]);
  const old = game.upBanned.get(weapon.id);
  const choices = [];
  try {
    for (const key of candidates) {
      const blocked = new Set(candidates);
      blocked.delete(key);
      game.upBanned.set(weapon.id, blocked);
      const upgrade = weapon.rollTower(0, game);
      if (!upgrade) continue;
      const label = uiText(aspects[key]) ?? weapon.effects.find(e => "effect:" + e.key === key)?.label ?? key;
      choices.push({upgrade, label});
    }
  } finally {
    if (old) game.upBanned.set(weapon.id, old);
    else game.upBanned.delete(weapon.id);
  }
  return choices;
}

export function practiceBattle(Game, killEffects) {
  return class PracticeBattle extends Game {
    get isSkillTest() { return true; }
    snapshot() { throw Error("Practice battles cannot be saved"); }
    // Skills can request pickups outside the normal enemy death path.
    gainExp() {}
    collect() {}
    dropGem() {}
    dropPickup() {}
    dropMeat() {}
    spawnJewelPickup() {}
    tryOpenChest() {}
    zenyPayout() {}
    syncSkillDeity() {}
    hurtPlayer() {}

    prepare(config, items) {
      this.state = "levelup";
      this.localStageLoot = this.serverLoot = this.serverDrops = false;
      this.config = config;
      this.picks = [];
      this.total = 0;
      this.bins = Array(duration / interval).fill(0);
      this.basicAttack = null;
      this.resetSkill();
      for (const [slot, id] of Object.entries(config.items)) {
        if (!Object.hasOwn(slots, slot) || items[id]?.slot !== slot) throw Error("Invalid practice item");
        this.runItems.grant({slot, item:id, vals:chestValues(items[id]), quality:0});
      }
      if (this.skillDeitySkills().includes(config.skill)) {
        this.runItems.grant({slot:"skill", item:config.skill, vals:[1,1,1], quality:0});
      }
      this.recomputeStats();
      this.hp = this.stats.maxHp;
    }

    resetSkill() {
      this.weapons = [];
      this.slots = [];
      this.addWeapon(this.config.skill);
      for (const pick of this.picks) this.weapons[0].applyUpgrade(pick.upgrade);
      this.recomputeStats();
    }

    spawn() {
      let alive = 0;
      for (const enemy of this.enemies) if (!enemy.dead) alive++;
      for (let i = alive; i < this.config.count; i++) {
        const angle = i * 2.4, distance = 96 + 13 * Math.sqrt(i);
        const x = this.player.x + Math.cos(angle) * distance;
        const y = this.player.y + Math.sin(angle) * distance;
        const [px, py] = this.walk?.nearestWalkable(x, y) ?? [x, y];
        const enemy = super.spawnEnemy("poring", 1, false, {x:px, y:py});
        if (!enemy) break;
        enemy.maxHp = enemy.hp = totalHp / this.config.count;
        enemy.def = {...enemy.def, damage:0, exp:0};
        enemy.damage = 0;
      }
    }

    killEnemy(enemy, shatter = false) {
      if (enemy.killed) return;
      enemy.killed = true;
      if (!(this.timeStopUntil > this.time)) for (const effect of killEffects) effect(this, enemy);
      this.deathEffects(enemy, shatter);
      enemy.setState("dead");
      enemy.sprite.tint = 0xffffff;
      this.kills++;
    }

    recordHit(hp, amount) {
      const dealt = Math.min(hp, amount);
      if (this.state !== "playing" || !(dealt > 0)) return;
      this.total += dealt;
      const bin = Math.min(this.bins.length - 1, Math.floor(this.time / interval));
      this.bins[bin] += dealt;
    }

    step(dt) {
      super.step(dt);
      if (this.state !== "playing") return;
      this.hp = this.stats.maxHp;
      if (this.time >= duration - 1e-7) {
        this.state = "levelup";
        this.releaseKeys();
        this.showResults();
      } else if (this.nextReadout <= this.time) {
        this.nextReadout = this.time + 0.2;
        this.updateReadout();
      }
    }
  };
}

function element(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function button(text, click, cls = "ro-btn") {
  const el = element("button", cls, text);
  el.type = "button";
  el.onclick = click;
  return el;
}
function panel(title, onEscape) {
  const root = element("div","overlay skill-test");
  const box = element("section","ro-window practice-window");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", title);
  const body = element("div","ro-body practice-body");
  const footer = element("div","btn-row pad practice-actions");
  box.append(element("div","ro-title",title),body,footer);
  root.append(box);
  document.body.append(root);
  const keys = event => {
    if (event.key === "Escape") {
      event.stopImmediatePropagation();
      if (event.type === "keydown" && !event.repeat) onEscape?.();
    }
  };
  window.addEventListener("keydown", keys, true);
  for (const type of ["keydown","keyup","keypress"]) root.addEventListener(type, e => e.stopPropagation());
  function close() {
    window.removeEventListener("keydown", keys, true);
    root.remove();
  }
  return {body,footer,close};
}

function skillTitle(catalog, id) {
  const row = element("span","practice-skill");
  const icon = element("img");
  icon.alt = "";
  icon.src = catalog.icon(id);
  row.append(icon, element("b",null,catalog.translate(catalog.skills[id].name)));
  return row;
}

export function openPractice(catalog, launch) {
  const {skills, items, translate} = catalog;
  const {body, footer, close} = panel(uiText("技能測試場"), () => close());
  const config = {count:1, items:{}};
  const columns = element("div","practice-columns");
  const left = element("div","practice-left");
  const search = element("input","practice-search");
  search.type = "search";
  search.placeholder = uiText("搜尋技能名稱");
  search.setAttribute("aria-label", search.placeholder);
  const list = element("div","practice-list");
  const selected = element("div","practice-selection",uiText("請選擇一個技能"));
  const go = button(uiText("開始選卡"), () => { close(); launch(config); }, "ro-btn primary");
  go.disabled = true;
  let current;
  const ids = Object.keys(skills).filter(id => {
    const skill = skills[id];
    return skill.kind === "weapon" && skill.create && !skill.tags?.some(tag => tag === "basic" || tag === "buff");
  }).sort((a,b) => translate(skills[a].name).localeCompare(translate(skills[b].name),"zh-TW"));
  for (const id of ids) {
    const row = button("", () => {
      current?.setAttribute("aria-pressed","false");
      current = row;
      row.setAttribute("aria-pressed","true");
      config.skill = id;
      selected.replaceChildren(skillTitle(catalog,id));
      go.disabled = false;
    }, "practice-option");
    row.dataset.skill = id;
    row.setAttribute("aria-pressed","false");
    row.append(skillTitle(catalog,id));
    list.append(row);
  }
  const empty = element("p","practice-note",uiText("找不到符合的技能"));
  empty.hidden = true;
  search.oninput = () => {
    const term = search.value.toLowerCase().trim();
    for (const row of list.children) row.hidden = !(row.textContent + " " + row.dataset.skill).toLowerCase().includes(term);
    empty.hidden = !!list.querySelector("button:not([hidden])");
    list.scrollTop = 0;
  };
  left.append(search,list,empty);
  const right = element("div","practice-settings");
  const modes = element("div","practice-modes");
  for (const count of [1,40]) {
    const mode = button(targetLabel(count), () => {
      config.count = count;
      for (const el of modes.children) el.setAttribute("aria-pressed", String(el === mode));
    });
    mode.dataset.count = count;
    mode.setAttribute("aria-pressed", String(count === config.count));
    mode.append(element("small", null, uiText("每隻 ") + number(totalHp / count) + " HP"));
    modes.append(mode);
  }
  right.append(selected, modes, element("h3",null,uiText("寶箱道具 · 普通品質 +10")));
  for (const [slot,source] of Object.entries(slots)) {
    const label = uiText(source);
    const row = element("label","practice-item");
    const select = element("select");
    select.name = slot;
    select.add(new Option(uiText("不裝備"), ""));
    for (const [id,item] of Object.entries(items)) {
      if (item.slot === slot) select.add(new Option(translate(item.name), id));
    }
    const effect = element("small");
    select.onchange = () => {
      if (!select.value) {
        delete config.items[slot];
        effect.textContent = "";
        return;
      }
      config.items[slot] = select.value;
      const item = items[select.value];
      effect.textContent = catalog.itemText(item, chestValues(item)).replace(/<[^>]*>/g,"");
    };
    row.append(element("b",null,label),select,effect);
    right.append(row);
  }
  right.append(element("p","practice-note",uiText("沿用角色裝備與天賦。選擇 15 張普通升級卡後，對不攻擊的波利測試 5 分鐘。有專屬神祇的技能自動獲得神祇 +2。")));
  columns.append(left,right);
  body.append(columns);
  footer.append(element("span","practice-note",uiText("不存檔、不同步、無經驗與掉寶")),button(uiText("取消"), close),go);
  return close;
}

export function mountPractice(game, catalog, exit) {
  const {skill, count, items} = game.config;
  const name = catalog.translate(catalog.skills[skill].name);
  const cardPicks = game.picks;
  const readout = element("div", "practice-readout");
  let modal;
  game.cleanup.push(() => { modal?.close(); readout.remove(); });
  game.updateReadout = () => {
    readout.textContent = [clock(Math.ceil(duration - game.time)), uiText("總傷害 ") + number(game.total),
      "DPS " + number(game.total / Math.max(1,game.time)), uiText("擊殺 ") + game.kills].join("　");
  };
  function summary() {
    const tally = new Map();
    for (const {label} of cardPicks) tally.set(label, (tally.get(label) ?? 0) + 1);
    return [...tally].map(([key,n]) => key + " ×" + n).join("、");
  }
  function choose() {
    modal?.close();
    const choices = cardPicks.length < picks ? practiceChoices(game) : [];
    if (!choices.length) {
      game.releaseKeys();
      game.nextReadout = 0;
      game.state = "playing";
      document.body.append(readout);
      game.updateReadout();
      return;
    }
    modal = panel(uiText("選擇升級卡　") + (cardPicks.length + 1) + " / " + picks, exit);
    const options = element("div","practice-cards");
    for (const {upgrade, label} of choices) {
      const text = catalog.translate(label);
      const card = button("", () => {
        game.weapons[0].applyUpgrade(upgrade);
        cardPicks.push({label:text, upgrade});
        game.recomputeStats();
        choose();
      }, "practice-card");
      card.append(element("small",null,uiText("普通")),element("strong",null,text),
        element("span",null,catalog.cardText(game,upgrade)));
      options.append(card);
    }
    const undo = button(uiText("上一步"), () => { cardPicks.pop(); game.resetSkill(); choose(); });
    undo.disabled = !cardPicks.length;
    modal.body.append(skillTitle(catalog,skill), options, element("p","practice-note",summary() || uiText("每次選擇一張卡，選好後自動開始測試。")));
    modal.footer.append(button(uiText("放棄並返回廣場"),() => exit()),undo);
  }
  game.showResults = () => {
    readout.remove();
    modal = panel(uiText("技能測試結果"), exit);
    const metrics = {[uiText("總傷害")]:game.total, DPS:game.total / duration, [uiText("擊殺")]:game.kills};
    const stats = element("div","practice-stats");
    for (const [key,value] of Object.entries(metrics)) {
      const metric = element("div",null,key);
      metric.append(element("strong",null,number(value)));
      stats.append(metric);
    }
    const graph = element("div","practice-graph");
    const max = Math.max(1,...game.bins);
    game.bins.forEach((value,i) => {
      const col = element("div");
      col.title = i*interval + "–" + (i+1)*interval + uiText(" 秒　") + number(value);
      col.setAttribute("aria-label",col.title);
      const bar = element("i");
      bar.style.height = (value / max * 78) + "%";
      col.append(bar,element("small",null,String((i+1)*interval)));
      graph.append(col);
    });
    const gear = Object.values(items).map(id => catalog.translate(catalog.items[id].name) + " +10");
    if (game.runItems.deityLevel(skill)) gear.push(uiText("技能神祇 +2"));
    const desc = targetLabel(count) + uiText("波利 · 共 ") + number(totalHp) + uiText(" HP · 5 分鐘");
    const info = [uiText("升級卡　") + (summary() || uiText("無")),uiText("寶箱　") + (gear.join("、") || uiText("無"))];
    const text = [uiText("【技能測試】") + name + "　" + desc, ...info,
      ...Object.entries(metrics).map(([k,v]) => k + " " + number(v)), uiText("每 30 秒傷害　") + game.bins.map(number).join(" / ")].join("\n");
    const copy = button(uiText("複製結果"), async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = uiText("已複製");
      } catch {
        const area = element("textarea");
        area.readOnly = true;
        area.value = text;
        modal.body.append(area);
        area.select();
        copy.textContent = uiText("請手動複製");
        copy.disabled = true;
      }
    }, "ro-btn primary");
    modal.body.append(skillTitle(catalog,skill),element("p","practice-note",desc),stats,
      element("h3",null,uiText("每 30 秒傷害")),graph,...info.map(line => element("p","practice-note",line)));
    modal.footer.append(button(uiText("返回廣場"), () => exit()),button(uiText("再測一次"), () => exit(true)),copy);
  };
  choose();
}
