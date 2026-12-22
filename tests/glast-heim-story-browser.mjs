import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = new URL("../", import.meta.url);
const results = new URL("test-results/glast-story/", repo);
const darkLordLine = "可惜。我還想看看，國王肯不肯拿普隆德拉的王冠，換他女兒平安回家。";
await mkdir(results, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: fileURLToPath(repo) });
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Game server did not start")), 90000);
    server.stdout.on("data", bytes => {
      const match = String(bytes).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    });
    server.once("error", reject);
  });
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({
    ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    headless: true, args: ["--enable-unsafe-swiftshader"],
  });
  const context = await browser.newContext({ serviceWorkers: "block", locale: "zh-TW", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error); });
  page.on("console", message => {
    if (message.text().includes("Glast Heim scene failed")) errors.push(message.text());
  });
  const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", repo), "utf8");
  const rolls = [
    ["ge() < bossChance", "(window.glastGearRoll ?? ge()) < bossChance"],
    ["ge() < ry(id, rate, false)", "(window.glastGearRoll ?? ge()) < ry(id, rate, false)"],
    ["o&&ge()<u&&", "o&&(window.glastCardDropRoll??ge())<u&&"],
    ["chance <= 0 || ge() >= chance", "chance <= 0 || (window.glastMeteorRoll??ge()) >= chance"],
    ["t.stun&&ge()<(t.stunChance??1)", "t.stun&&(window.glastStunRoll??ge())<(t.stunChance??1)"],
  ];
  const instrumented = rolls.reduce((source, [original, replacement]) => {
    assert.equal(source.split(original).length, 2, `the test controls one roll matching ${original}`);
    return source.replace(original, replacement);
  }, main);
  const hook = `
    const fixtureGearscore = hl;
    const fixtureScores = new Map();
    hl = character => fixtureScores.get(character.id) ?? fixtureGearscore(character);
    const spoken = [];
    const say = GlastHeimStory.prototype.say;
    GlastHeimStory.prototype.say = function (speaker, line) {
      spoken.push({ speaker, line, sprite: this.speakers[speaker]?.sprite });
      return say.call(this, speaker, line);
    };
    window.glastTest = {
      spoken,
      make(id, job, unlocked, slot = 0, { jobLevel = 50, gearscore = 460 } = {}) {
        const character = {
          ...OI(job), id, name: "古城試玩" + slot, slot, job,
          promotion: job, look: {gender:"m",hair:1,hairColor:0,cloth:0},
          record: II(), createdAt: Date.now(), level: 60, jobLevel, jobExp: 0,
          mvpsDefeated: unlocked ? ["baphomet"] : [],
        };
        fixtureScores.set(id, gearscore);
        io(character);
        return character;
      },
      setGearscore(id, gearscore) {
        fixtureScores.set(id, gearscore);
      },
      async tryEnterGlast(id) {
        await Zi(st(id), undefined, An, "glast_heim");
        return !!W?.glastStory;
      },
      open(id = "glast-browser") {
        cl();
        Gt.hide();
        OV(id);
        return We.findIndex(stage => stage.id === "glast_heim");
      },
      saved: id => st(id),
      setupSpecialization() {
        const character = st("glast-browser");
        const nodes = [0, 1, 2].map(branch => Object.values(It).find(talent =>
          talent.job === "knight" && talent.branch === branch && talent.row === 0 && talent.learn));
        character.spec = 0;
        character.talents[nodes[0].id] = 1;
        io(character);
        qw(300);
        return nodes.map(({id,learn}) => ({id,learn}));
      },
      openTalents(id = "glast-browser") {
        LG(id, {onBack() {}});
      },
      specializationState() {
        const c = st("glast-browser");
        return {
          primary:c.spec, secondary:c.secondarySpec,
          talents:c.talents, available:UP(c.job,c.jobLevel,c.talents,c.job),
          learned:yg(c).learned,
          masteryDamage:yg(c).mods.advanced_spiral?.dmg,
        };
      },
      roundTripSpecializationPreset() {
        const original = st("glast-browser");
        const config = v9(original);
        const copy = { ...original, talents: {}, spec: undefined, secondarySpec: undefined };
        w9(copy,config);
        return { primary:copy.spec, secondary:copy.secondarySpec, talents:copy.talents };
      },

      world: () => W, character: () => st("glast-browser"), max: Wi, jobName: Ju,
      throneRequested: () => re.mapLoads.has(GLAST_EPILOGUE_MAP),
      tryDarkLordCard() {
        const game = W, hero = st("glast-browser");
        const shoes = { uid: "glast-card-shoes", itemId: 2404, quality: 1, refine: 0, affixes: [], cards: [4168] };
        const { loadout, god, schedule, enemiesInRadius, damageEnemy } = game;
        game.loadout = yg({ ...hero, inventory: [...hero.inventory, shoes], equipped: { ...hero.equipped, shoes: shoes.uid } });
        game.recomputeStats();
        const chance = game.stats.ext.darkLordMeteorChance;
        const slots = game.slots.length;
        const target = game.spawnEnemy("zombie", 1, false, { x: game.player.x + 45, y: game.player.y });
        target.maxHp = target.hp = 1e6;
        game.pickShieldUntil = 0;
        game.god = false;
        window.glastMeteorRoll = .1;
        game.hurtPlayer(1, target, true);
        const failedRoll = !game.darkLordMeteor;
        window.glastMeteorRoll = 0;
        game.god = true;
        game.hurtPlayer(1, target, true);
        const immune = !game.darkLordMeteor;
        game.god = false;

        const impacts = [];
        let hit;
        game.schedule = (delay, callback) => impacts.push(callback);
        game.enemiesInRadius = () => [target];
        game.damageEnemy = function (enemy, damage, options) {
          if (options.src === "meteor_storm") hit = options;
          return damageEnemy.call(this, enemy, damage, options);
        };
        window.glastStunRoll = 0;
        const hp = game.hp;
        game.hurtPlayer(1, target, true);
        const meteor = game.darkLordMeteor;
        const result = {
          card: dg.dark_lord, slot: Zt[4168].compound, chance, failedRoll, immune,
          lostHp: hp - game.hp, addedSlots: game.slots.length - slots,
          level: meteor?.level, aimedAtAttacker: meteor?.shot?.x === target.x && meteor?.shot?.y === target.y,
          impacts: impacts.length,
        };
        for (const impact of impacts.slice()) impact();
        result.stunChance = hit?.stunChance;
        result.stunned = target.stunUntil >= game.time + 1.19;

        Object.assign(game, { loadout, god, schedule, enemiesInRadius, damageEnemy });
        game.recomputeStats();
        delete window.glastMeteorRoll;
        delete window.glastStunRoll;
        return result;
      },
      seedRewards() {
        const { x, y } = W.player;
        const item = 2107, card = dg.poring, egg = Object.values($n).find(pet => pet.egg)?.egg;
        const jewel = f_({color: "g", what: "str", quality: 0});
        if (!card || !egg || !na(jewel)) throw new Error("Invalid test rewards");
        W.dropPickup("loot", x + 900, y, 0, item, 1, "dark_lord");
        W.dropPickup("card", x + 900, y, 0, card, 1);
        W.dropPickup("egg", x + 900, y, 0, egg, 1);
        W.spawnJewelPickup(x + 900, y, jewel, "dark_lord");
        return { item, card, egg, jewel };
      },
      async launch(stage, saved) {
        const hero = st("glast-browser");
        cl();
        Gt.hide();
        await Zi(st(hero.id), saved, An, stage);
        W.god = true;
        W.autoPick = W.autoChest = true;
        await W.world3d.whenReady();
      },
    };
  `;
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: instrumented + hook }));
  await page.route("**/extensions/local.js", route => route.fulfill({ contentType: "text/javascript", body: `
    import { fieldStudy } from "./examples/field-study.js";
    export const localExtensions = [{ ...fieldStudy, soloWaves: [{ stage: "glast_heim", wave: 0, monster: "study_blob" }] }];
  ` }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.glastTest && !document.querySelector("#sp-play").disabled, null, { timeout: 90000 });
  const storyButton = page.locator("#stg-story");
  const skipButton = page.locator("#stg-skip");
  const departButton = page.locator("#stg-go");
  const requirements = page.locator("#stg-detail .stg-reqs");
  const openGlast = async id => {
    const index = await page.evaluate(id => window.glastTest.open(id), id);
    await page.locator("#stg-pages button").nth(1).click();
    await page.locator(`#stg-list .stg-card[data-i="${index}"]`).click();
  };
  await page.evaluate(() => window.glastTest.make("glast-browser", "knight", false));
  await openGlast();
  const bosses = [
    // Each pair is [max HP, attack] at the default sliders.
    { id: "skeleton_general", level: 54, easy: [700000, 35], normal: [980000, 49], strong: [1715000, 74] },
    { id: "abysmal_knight", level: 55, easy: [850000, 36], normal: [1190000, 51], strong: [2082500, 77] },
    { id: "dark_lord", level: 56, easy: [1900000, 49], normal: [2660000, 68], strong: [4655000, 102] },
  ];
  const cards = page.locator("#stg-detail .stg-boss");
  assert.deepEqual(await cards.evaluateAll(rows => rows.map(row => row.dataset.mob)), bosses.map(b => b.id));
  for (const [index, { level, easy, normal }] of bosses.entries()) {
    const card = cards.nth(index);
    assert.ok((await card.locator("small").innerText()).endsWith(`${3 * (index + 1)}:00`));
    await card.hover();
    const tip = page.locator("#skill-tip");
    assert.match(await tip.locator(".st-head small").innerText(), new RegExp(`\\b${level}\\b`));
    const hp = await tip.locator(".st-boss-hp span").allTextContents();
    assert.deepEqual(hp.slice(1).map(tag => Number(tag.replace(/\D/g, ""))), [easy[0], normal[0]]);
    assert.doesNotMatch(await tip.innerText(), /320,000|71,250/);
  }
  assert.equal(await storyButton.isDisabled(), true, "Baphomet still gates the story");
  assert.equal(await skipButton.isVisible(), false);
  await page.evaluate(() => window.glastTest.make("glast-browser", "knight", true, 0, { jobLevel: 49 }));
  await openGlast();
  assert.equal(await storyButton.isDisabled(), true, "Job 49 cannot start the story even with GS 460");
  assert.equal(await page.evaluate(() => window.glastTest.tryEnterGlast("glast-browser")), false);
  await page.locator("#npc-options button.primary").click();
  await page.evaluate(() => window.glastTest.make("glast-browser", "knight", true, 0, { gearscore: 200 }));
  await openGlast();
  assert.equal(await storyButton.isVisible(), true);
  assert.equal(await storyButton.isEnabled(), true, "Job 50 can start the story below GS 460");
  assert.match(await requirements.textContent(), /50/);
  assert.doesNotMatch(await requirements.textContent(), /460|Gearscore|裝備分數/);
  assert.equal(await skipButton.isVisible(), false, "the first character cannot skip");
  assert.equal(await departButton.isDisabled(), true);
  await page.screenshot({ path: fileURLToPath(new URL("stage-story.png", results)) });
  await storyButton.click();
  const waitForSpeech = async () => {
    await page.waitForFunction(() => window.glastTest.world()?.glastStory?.sayDone, null, { timeout: 120000 });
  };
  await waitForSpeech();
  assert.equal(await page.evaluate(() => window.glastTest.world().script.waves[0].pool.includes("study_blob")),
    false, "story escort waves must ignore solo mods");
  await page.evaluate(() => {
    const game = window.glastTest.world();
    game.god = game.autoPick = game.autoChest = true;
  });
  const outside = await page.evaluate(() => {
    const { world } = window.glastTest;
    const game = world(), story = game.glastStory;
    return {
      state: game.state, time: game.time, beforeGate: game.player.y > story.entry.y,
      actors: story.actors.length, wagon: !!story.wagon, princess: !!story.princess,
    };
  });
  assert.deepEqual(outside, { state: "cutscene", time: 0, beforeGate: true, actors: 3, wagon: false, princess: false });
  await page.waitForFunction(() => !window.glastTest.world().glastStory.typing);
  await page.screenshot({ path: fileURLToPath(new URL("opening-outside.png", results)) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: fileURLToPath(new URL("opening-outside-mobile.png", results)) });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    window.glastDrive = setInterval(() => {
      const story = window.glastTest.world()?.glastStory;
      if (story?.phase === "arrival" && story.princess && story.sayDone) {
        clearInterval(window.glastDrive);
        return;
      }
      story?.advance();
    }, 140);
  });
  await page.waitForFunction(() => {
    const story = window.glastTest.world()?.glastStory;
    return story?.princess && story.sayDone && !story.typing;
  });
  const wagon = await page.evaluate(() => {
    const game = window.glastTest.world(), story = game.glastStory;
    return {
      meshes: story.wagon.children.length, doorAngle: story.wagonDoor.rotation.y,
      occupants: story.actors.filter(actor => actor === story.princess || actor.x === story.prison.x && actor.y === story.prison.y)
        .map(actor => actor.sprite.sheet.id),
      advanced: !!window.glastTest.character().advancedJob,
    };
  });
  assert.ok(wagon.meshes > 0, "the native wagon has rendered meshes");
  assert.equal(wagon.doorAngle, 0);
  assert.deepEqual(wagon.occupants, ["npc_princess_traveler"]);
  assert.equal(wagon.advanced, false);
  await page.screenshot({ path: fileURLToPath(new URL("opening.png", results)) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: fileURLToPath(new URL("opening-mobile.png", results)) });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    window.glastDrive = setInterval(() => {
      const story = window.glastTest.world()?.glastStory;
      if (story?.phase !== "confrontation") story?.advance();
    }, 140);
  });
  await page.waitForFunction(() => window.glastTest.world()?.state === "playing" && window.glastTest.world().glastStory?.target);
  const introduction = await page.evaluate(() => window.glastTest.spoken);
  assert.deepEqual(introduction.slice(0, 3).map(({ speaker }) => speaker), ["haru", "lain", "selene"]);
  assert.match(introduction[0].line, /獸人村找到押送令|transfer order in the Orc Village/);
  assert.ok(introduction.some(({ speaker, line }) => speaker === "princess" && /鐘每響一次|Every time that bell rings/.test(line)));
  assert.ok(introduction.some(({ speaker, line }) => speaker === "lain" && line.startsWith("掩護我們開門")));
  await page.evaluate(() => {
    const game = window.glastTest.world();
    const target = game.glastStory.target;
    game.moveTo(target.x, target.y);
  });
  await page.waitForFunction(() => window.glastTest.world()?.glastStory?.wagonDoor?.rotation.y > 1.7, null, { timeout: 15000 });
  await page.waitForFunction(() => window.glastTest.world()?.glastStory?.phase === "escort");
  const escort = await page.evaluate(() => {
    const game = window.glastTest.world(), story = game.glastStory;
    const { escortGoal: gate, escortRing: ring } = story;
    return {
      easy: game.difficulty.easy,
      time: game.time, deadline: story.escortDeadline, playerY: game.player.y, princessY: story.princess.y,
      wagonDistance: Math.hypot(story.princess.x - story.prison.x, story.princess.y - story.prison.y),
      gateX: gate.x, gateY: gate.y, quest: document.getElementById("quest-text").textContent,
      ring: [ring.w, ring.h, ring.x, ring.y],
      ringDepthTest: ring.mat.depthTest,
      ringRenderOrder: ring.mesh.renderOrder,
      ringFloor: ring.floor,
      gateFloor: game.world3d.heightAt(gate.x, gate.y),
      gateReachable: game.walk.lineClear(gate.x, gate.y - ring.h / 2, gate.x, gate.y),
    };
  });
  assert.equal(escort.easy, 1);
  assert.match(escort.quest, /三分鐘內護送公主踏進南門光圈|Escort the princess into the south gate ring within 3 minutes/);
  assert.deepEqual(escort.ring.slice(0, 2), [212, 212], "the marker fits the stone landing");
  assert.deepEqual(escort.ring.slice(2), [escort.gateX, escort.gateY]);
  assert.deepEqual([escort.gateX, escort.gateY], [147.75 * 32, 275.875 * 32], "the marker is centered on the stone landing south of the gap");
  assert.ok(escort.gateReachable, "the landing is accessible through the doorway");
  assert.equal(escort.ringFloor, escort.gateFloor, "the ring is anchored to the gate floor");
  assert.equal(escort.ringDepthTest, false, "gate rubble cannot hide parts of the ring");
  assert.equal(escort.ringRenderOrder, 10, "characters and combat effects render below the ring");
  assert.ok(escort.deadline - escort.time > 179 && escort.deadline - escort.time <= 180);
  assert.ok(escort.wagonDistance <= 128, "the escort starts near the northern wagon");
  assert.equal(await page.locator("#picker").isVisible(), false);
  assert.ok(await page.evaluate(() => window.glastTest.world().enemies.filter(enemy => !enemy.dead).length >= 14),
    "the opening escort wave has more enemies");
  await page.waitForFunction(() => window.glastTest.world().enemies.some(enemy => enemy.elite && !enemy.dead), null, { timeout: 14000 });
  assert.ok(await page.evaluate(() => {
    const game = window.glastTest.world();
    const elite = game.enemies.find(enemy => enemy.elite && !enemy.dead);
    const before = game.pickups.filter(drop => drop.kind === "chest").length;
    game.killEnemy(elite);
    return game.pickups.filter(drop => drop.kind === "chest").length === before + 1;
  }), "an early escort elite drops a run chest");


  await page.keyboard.down("ArrowDown");
  try {
    await page.waitForFunction(before => window.glastTest.world().player.y > before + 22, escort.playerY, { timeout: 8000 });
  } finally {
    await page.keyboard.up("ArrowDown");
  }
  await page.screenshot({ path: fileURLToPath(new URL("escort.png", results)) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: fileURLToPath(new URL("escort-mobile.png", results)) });
  await page.setViewportSize({ width: 1280, height: 900 });
  const walkSouth = () => page.evaluate(() => {
    const game = window.glastTest.world();
    const { x, y } = game.glastStory.escortGoal;
    game.moveTo(x, y);
  });
  await walkSouth();
  await page.waitForFunction(before => window.glastTest.world().glastStory.princess.y > before + 130, escort.princessY);
  const stride = await page.evaluate(() => {
    const game = window.glastTest.world(), story = game.glastStory, npc = story.princess;
    const guide = story.guideLegs(game.player, story.escortGoal)[0];
    return {
      x:npc.x, y:npc.y, time:game.time, action:npc.sprite.actionName,
      safeGuide:guide.every((point,index) => !index ||
        game.walk.lineClear(guide[index-1].x,guide[index-1].y,point.x,point.y)),
    };
  });
  assert.equal(stride.action, "walk");
  assert.equal(stride.safeGuide, true);
  await page.waitForFunction(before => window.glastTest.world().time > before + 0.42, stride.time);
  const travel = await page.evaluate(before => {
    const game = window.glastTest.world(), npc = game.glastStory.princess;
    return Math.hypot(npc.x-before.x,npc.y-before.y)/(game.time-before.time);
  }, stride);
  assert.ok(travel > 50 && travel <= 76, `expected half-speed escort, saw ${travel}`);
  await page.screenshot({ path: fileURLToPath(new URL("princess-walking.png", results)) });
  const midEscort = await page.evaluate(() => {
    const game = window.glastTest.world();
    if (game.bosses.some(enemy => enemy.def.id === "dark_lord")) throw new Error("Dark Lord spawned before the evacuation");
    return game.snapshot();
  });
  assert.equal(midEscort.glastRoute.phase, "escort");
  await page.evaluate(snapshot => window.glastTest.launch("glast_heim", snapshot), midEscort);
  assert.equal(await page.evaluate(() => window.glastTest.world().glastStory.escortDeadline), escort.deadline,
    "resuming does not restart the three minutes");
  const ringRadius = escort.ring[0] / 2;
  await page.evaluate(radius => {
    const game = window.glastTest.world(), story = game.glastStory;
    const { escortGoal: gate, princess, escortRing } = story;
    const distanceFromGate = ({ x, y }) => Math.hypot(x - gate.x, y - gate.y);
    const previousFollow = story.followPrincess.bind(story);
    const previousEvacuation = story.evacuate.bind(story);
    story.followPrincess = dt => {
      // Let her reach the circle normally, then put the player outside before the check.
      if (distanceFromGate(princess) <= radius) {
        game.movePath = null;
        [game.player.x, game.player.y] = game.walk.nearestWalkable(gate.x, gate.y + radius + 96);
      }
      previousFollow(dt);
    };
    story.evacuate = () => {
      window.glastEscortFinish = {
        princessDistance: distanceFromGate(princess), playerDistance: distanceFromGate(game.player),
        disposed: escortRing.disposed && story.escortRing === null,
      };
      return previousEvacuation();
    };
  }, ringRadius);
  // SwiftShader can take several wall-clock seconds per simulated second.
  // Keep the in-game escort deadline and the full-size screenshots intact.
  const screenshotSize = page.viewportSize();
  const walkingSize = { width: 640, height: 450 };
  await page.setViewportSize(walkingSize);
  await walkSouth();
  await page.waitForFunction(radius => {
    const { escortGoal, princess } = window.glastTest.world().glastStory;
    return Math.hypot(princess.x - escortGoal.x, princess.y - escortGoal.y) <= radius + 160;
  }, ringRadius, { timeout: 300000 });
  await page.setViewportSize(screenshotSize);
  await page.screenshot({ path: fileURLToPath(new URL("escort-destination.png", results)) });
  // Wait for the princess to enter the ring before timing the dialogue.
  await page.setViewportSize(walkingSize);
  await page.waitForFunction(() => window.glastEscortFinish);
  await page.waitForFunction(line =>
    document.getElementById("story-text").textContent === line, darkLordLine);
  await page.setViewportSize(screenshotSize);
  await page.screenshot({ path: fileURLToPath(new URL("dark-lord-dialogue.png", results)) });
  await page.keyboard.press("Space");
  await page.waitForFunction(() => {
    const game = window.glastTest.world();
    return game?.glastStory?.phase === "duel" && game.state === "playing";
  }, null, { timeout: 20000 });
  const finish = await page.evaluate(() => window.glastEscortFinish);
  assert.ok(finish.princessDistance <= ringRadius && finish.playerDistance > ringRadius,
    "only the princess has to enter the marked area");
  assert.equal(finish.disposed, true);
  const duel = await page.evaluate(afterIntroduction => {
    const game = window.glastTest.world(), story = game.glastStory;
    const boss = game.bosses.find(enemy => enemy.def.id === "dark_lord");
    return {
      time: game.time, boss: boss?.def.id, hp: boss?.maxHp, damage: boss?.damage,
      companyGone: [story.haru.p.view, story.lain.p.view, story.selene.p.view, story.princess.view].every(view => view.alpha === 0),
      beforeDuel: window.glastTest.spoken.slice(afterIntroduction),
    };
  }, introduction.length);
  assert.equal(duel.boss, "dark_lord");
  assert.ok(Math.abs(duel.hp - 190000) <= 1);
  assert.equal(duel.damage, 5);
  assert.equal(duel.companyGone, true);
  assert.ok(duel.time < escort.deadline);
  assert.deepEqual(duel.beforeDuel.map(entry => entry.speaker), ["haru", "princess", "lain", "darkLord"]);
  assert.match(duel.beforeDuel.find(entry => entry.speaker === "lain").line, /^不好，是黑暗之王！/);
  assert.equal(duel.beforeDuel.at(-1).line, darkLordLine);
  assert.ok(duel.beforeDuel.every(({ line }) => !/押送令|transfer order/i.test(line)));
  await page.evaluate(() => {
    const game = window.glastTest.world();
    const boss = game.bosses.find(enemy => enemy.def.id === "dark_lord");
    const brain = game.bossBrains.get(boss);
    const meteor = brain.skills.find(skill => skill.name === "Meteoros oscuros");
    const silence = brain.skills.find(skill => skill.name === "Silencio de área");
    if (!meteor || !silence) throw new Error("The Easy story duel is missing a boss spell");
    game.bossBrains.delete(boss);
    boss.busyUntil = game.time + 30;
    window.glastMagic = { meteorDamage: [], silence, boss };
    const hurt = game.hurtPlayer.bind(game);
    game.hurtPlayer = (damage, source, raw) => {
      if (source === boss) window.glastMagic.meteorDamage.push(damage);
      return hurt(damage, source, raw);
    };
    meteor.run(game, boss, { aim: () => ({ x: game.player.x, y: game.player.y }), rnd: () => 0.5 });
  });
  await page.waitForFunction(() => window.glastMagic.meteorDamage.length > 0, null, { timeout: 8000 });
  assert.equal(await page.evaluate(() => window.glastMagic.meteorDamage[0]), duel.damage * 1.9);
  const outsidePulse = await page.evaluate(() => {
    const game = window.glastTest.world();
    const { boss, silence } = window.glastMagic;
    [game.player.x, game.player.y] = game.walk.nearestWalkable(boss.x, boss.y + 470);
    silence.run(game, boss);
    return game.time + 1.55;
  });
  await page.waitForFunction(time => window.glastTest.world().time >= time, outsidePulse);
  assert.equal(await page.evaluate(() => window.glastTest.world().buffValue("silence")), 0);
  await page.evaluate(() => {
    const game = window.glastTest.world();
    const { boss, silence } = window.glastMagic;
    [game.player.x, game.player.y] = game.walk.nearestWalkable(boss.x, boss.y + 125);
    silence.run(game, boss);
  });
  await page.locator('#buffs [data-buff="dark_lord_silence"]').waitFor({ timeout: 8000 });
  await page.waitForFunction(() => {
    const game = window.glastTest.world();
    return game.silenceMark?.visible && game.silenceMark.y < 0 && game.player.view.children.includes(game.silenceMark);
  });
  await page.screenshot({ path: fileURLToPath(new URL("dark-lord-silence.png", results)) });
  const silenced = await page.evaluate(() => {
    const game = window.glastTest.world();
    return { value: game.buffValue("silence"), remaining: game.snapshot().silenceLeft };
  });
  assert.equal(silenced.value, 1);
  assert.ok(silenced.remaining > 0 && silenced.remaining <= 3);
  await page.waitForFunction(() => {
    const game = window.glastTest.world();
    return !game.buffValue("silence") && !game.silenceMark.visible;
  }, null, { timeout: 9000 });
  await page.waitForFunction(() => window.glastTest.throneRequested());
  const oldDuelSave = await page.evaluate(() => {
    const save = window.glastTest.world().snapshot();
    save.bosses = save.bosses.map(boss =>
      boss.id === "dark_lord" ? { ...boss, maxHp: 760000, hp: 380000 } : boss);
    return save;
  });
  await page.evaluate(snapshot => window.glastTest.launch("glast_heim", snapshot), oldDuelSave);
  const resumedDuel = await page.evaluate(() => {
    const boss = window.glastTest.world().bosses.find(enemy => enemy.def.id === "dark_lord");
    return { hp: boss.hp, maxHp: boss.maxHp, damage: boss.damage };
  });
  assert.equal(resumedDuel.maxHp, 190000);
  assert.equal(resumedDuel.hp, resumedDuel.maxHp / 2, "older saves preserve the boss's remaining health percentage");
  assert.equal(resumedDuel.damage, duel.damage);

  const { save, defeatedAt, rewards, drops } = await page.evaluate(() => {
    const game = window.glastTest.world();
    const boss = game.bosses.find(enemy => enemy.def.id === "dark_lord");
    if (!boss) throw new Error("Dark Lord did not spawn");
    const treasure = () => game.pickups.filter(drop =>
      ["loot", "card", "egg"].includes(drop.kind) || drop.kind === "drop" && drop.value === 2);
    // Even a guaranteed successful gear roll must not drop treasure in the story.
    window.glastGearRoll = 0;
    const guard = game.spawnEnemy("khalitzburg", 1, false, { x: boss.x, y: boss.y });
    game.killEnemy(guard);
    game.killEnemy(boss);
    const drops = treasure().map(drop => drop.kind);
    // Test that rewards already on the ground in old saved games still settle.
    const rewards = window.glastTest.seedRewards();
    return { save: game.snapshot(), defeatedAt: game.time, rewards, drops };
  });
  assert.ok(save.mvpsKilled.includes("dark_lord"));
  assert.deepEqual(drops, [], "the escort enemies and the boss do not drop treasure");

  await page.waitForFunction(() => window.glastTest.world()?.glastStory?.phase === "ending", null, { timeout: 4000 });
  assert.ok(await page.evaluate(before => window.glastTest.world().time - before < 1, defeatedAt),
    "story takes over on the next tick without a loot countdown");
  assert.equal(await page.evaluate(() => window.glastTest.world().glastStory.rescued), true,
    "victory starts the return to Prontera immediately");
  const assertRewards = (checkpoint) => {
    assert.equal(checkpoint.runLoot.filter(item => item.id === rewards.item).length, 1);
    assert.equal(checkpoint.runCards.filter(card => card === rewards.card).length, 1);
    assert.equal(checkpoint.runEggs.filter(egg => egg === rewards.egg).length, 1);
    assert.equal(checkpoint.runJewels.filter(jewel => jewel === rewards.jewel).length, 1);
  };
  const victory = await page.evaluate(() => window.glastTest.world().snapshot());
  assertRewards(victory);
  // Loading the throne room is asynchronous. The immediate transition to
  // the ending was checked above using the game's own clock.
  await waitForSpeech();

  // A save from the old 15-second loot window should start the ending as soon
  // as it is resumed, with the original pickups still credited once.
  await page.evaluate(snapshot => window.glastTest.launch("glast_heim", snapshot), {
    ...save, glastRoute: undefined, closeAt: save.time + 15, bosses: [],
  });
  await page.waitForFunction(() => window.glastTest.world()?.glastStory?.phase === "ending", null, { timeout: 4000 });
  assert.ok(await page.evaluate(before => window.glastTest.world().time - before < 1, defeatedAt));
  assertRewards(await page.evaluate(() => window.glastTest.world().snapshot()));
  // A save made during the ending already contains the credited rewards.
  await page.evaluate(snapshot => window.glastTest.launch("glast_heim", snapshot), victory);
  await page.waitForFunction(() => window.glastTest.world()?.glastStory?.phase === "ending", null, { timeout: 4000 });
  assertRewards(await page.evaluate(() => window.glastTest.world().snapshot()));
  await page.waitForFunction(() => !document.querySelector("#picker").classList.contains("hidden"), null, { timeout: 45000 });
  const whenPicking = await page.evaluate(() => {
    const { world, character } = window.glastTest;
    const game = world();
    return {
      rescued: game.glastStory.rescued, ranked: !!character().advancedJob,
      map: game.world3d.map.name, gameover: !document.querySelector("#gameover").classList.contains("hidden"),
      title: document.querySelector("#pk-title").textContent,
    };
  });
  assert.deepEqual({ ...whenPicking, title: "" }, { rescued: true, ranked: false, map: "prt_throne", gameover: false, title: "" });
  assert.match(whenPicking.title, /進階二轉|Advanced second job/);
  const ending = await page.evaluate(() => window.glastTest.spoken);
  assert.ok(ending.some(({ speaker, line }) => speaker === "haru" && /公主平安到南門|The princess is here/.test(line)));
  assert.ok(ending.some(({ speaker, line }) => speaker === "haru" &&
    line === "公主、Lain、Selene……你也回來了。人都到齊了。"));
  assert.ok(ending.some(({ speaker, line }) => speaker === "selene" &&
    line.startsWith("冒險者，最後一聲鐘響過後，")));
  assert.ok(ending.some(({ speaker, line, sprite }) => speaker === "princess" && sprite === "npc_princess_traveler" &&
    /你也跟我們一起走吧|Come with us/.test(line)));
  assert.ok(ending.some(({ speaker, line, sprite }) => speaker === "princess" && sprite === "npc_princess" &&
    /押送令正本|original transfer order/.test(line)));
  const checkpoint = await page.evaluate(() => window.glastTest.world().snapshot());
  assert.equal(checkpoint.stage, "glast_heim");
  assert.ok(checkpoint.mvpsKilled.includes("dark_lord"));
  const promotion = page.locator('#pk-cards .pk-card:not([tabindex="-1"])');
  await promotion.waitFor({ state: "visible" });
  assert.match(await promotion.textContent(), /螺旋擊刺|Spiral Pierce/);
  await page.waitForTimeout(700);
  await page.screenshot({ path: fileURLToPath(new URL("promotion.png", results)) });
  await page.keyboard.press("1");
  await page.locator("#gameover:not(.hidden)").waitFor({ timeout: 30000 });

  const outcome = await page.evaluate(() => {
    const { character, max, jobName } = window.glastTest;
    const hero = character();
    return { rescued: hero.glastRescued, advanced: hero.advancedJob, job: hero.job, max: max(hero), jobName: jobName(hero), clear: hero.stagesCleared.includes("glast_heim"), level: hero.jobLevel };
  });
  assert.deepEqual({ ...outcome, jobName: "" }, { rescued: true, advanced: "lord_knight", job: "knight", max: 100, clear: true, level: 50, jobName: "" });
  assert.match(outcome.jobName, /騎士領主|Lord Knight/);
  assert.equal(await page.evaluate(() => window.glastTest.world().look.look.advancedOutfit), true,
    "the new outfit appears during awakening");

  const nextChapter = page.locator("#npc-dialog:not(.hidden) #npc-options button.primary");
  if (await nextChapter.isVisible()) await nextChapter.click();
  await page.locator("#btn-restart").click();
  await page.locator("#loading").waitFor({ state: "hidden" });
  const nodes = await page.evaluate(() => window.glastTest.setupSpecialization());
  const readSpec = () => page.evaluate(() => window.glastTest.specializationState());
  const initialSpec = await readSpec();
  assert.equal(initialSpec.primary, 0);
  assert.equal(initialSpec.secondary, undefined);
  await page.evaluate(() => window.glastTest.openTalents());
  await page.locator('#charpanel [data-tab="talents"]').click();
  assert.equal(await page.locator('#cp-trees .tree-col.t0 .spec-btn').count(), 0);
  await page.locator('#cp-trees .tree-col.t1 .spec-btn').click();
  await page.locator("#npc-options button.primary").click();
  assert.equal(await page.locator("#cp-trees .tree-col.t2.off-spec").count(), 1);
  assert.equal(await page.locator("#cp-trees .spec-btn").count(), 0);
  await page.locator(`#cp-trees .talent[data-t="${nodes[1].id}"]`).click();
  const dualSpec = await readSpec();
  assert.deepEqual(dualSpec.talents, { [nodes[0].id]: 1, [nodes[1].id]: 1 });
  assert.equal(dualSpec.primary, 0);
  assert.equal(dualSpec.secondary, 1);
  assert.equal(dualSpec.available, initialSpec.available - 1);
  assert.ok(nodes.slice(0, 2).every(node => dualSpec.learned.includes(node.learn)));
  assert.ok(!dualSpec.learned.includes(nodes[2].learn));
  assert.deepEqual(await page.evaluate(() => window.glastTest.roundTripSpecializationPreset()), {
    primary:0, secondary:1, talents:dualSpec.talents,
  });
  await page.screenshot({path:fileURLToPath(new URL("dual-specializations.png", results))});
  await page.locator("#cp-back").click();
  await page.evaluate(() => window.glastTest.openTalents());
  await page.locator('#charpanel [data-tab="talents"]').click();
  assert.equal(await page.locator("#cp-trees .tree-col.t1 .spec-tag").textContent(), "第二專精");
  const mastery = page.locator('.tree-col.t1 [data-t="advanced_spiral.mastery"]');
  assert.equal(await mastery.locator(".rank").textContent(), "0/5");
  await mastery.click();
  const withMastery = await readSpec();
  assert.equal(withMastery.available, dualSpec.available - 1);
  assert.equal(withMastery.masteryDamage, 0.08);
  assert.equal(withMastery.talents["advanced_spiral.mastery"], 1);
  assert.deepEqual(await page.evaluate(() => window.glastTest.roundTripSpecializationPreset()), {
    primary:0, secondary:1, talents:withMastery.talents,
  });
  await page.locator("#cp-spec-reset").click();
  await page.locator("#npc-options button.primary").click();
  const resetSpec = await readSpec();
  assert.equal(resetSpec.primary, undefined);
  assert.equal(resetSpec.secondary, undefined);
  assert.equal(resetSpec.available, initialSpec.available + 1);
  assert.deepEqual(resetSpec.talents, {});
  // Integrated advanced nodes reset with their branch and unlock again when that branch is selected.
  await page.locator('#cp-trees .tree-col.t1 .spec-btn').click();
  await page.locator("#npc-options button.primary").click();
  await mastery.click();
  await mastery.click();
  assert.equal(await mastery.locator(".rank").textContent(), "2/5");
  assert.equal((await readSpec()).masteryDamage, 0.16);
  await page.locator("#cp-back").click();
  await openGlast();
  assert.equal(await storyButton.isDisabled(), true);
  assert.equal(await skipButton.isVisible(), false);
  assert.equal(await departButton.isDisabled(), true, "normal Glast Heim still requires GS 460");
  assert.match(await requirements.textContent(), /460/);
  await page.evaluate(() => window.glastTest.setGearscore("glast-browser", 460));
  await openGlast();
  assert.equal(await departButton.isEnabled(), true);
  await departButton.click();
  await page.locator("#npc-text .diff").waitFor();
  await page.locator("#npc-options button.primary").click();
  await page.waitForFunction(() => window.glastTest.world()?.stageId === "glast_heim");
  assert.equal(await page.evaluate(() => window.glastTest.world().script.waves[0].pool.includes("study_blob")),
    true, "regular expeditions should still include solo mods after the story");
  assert.deepEqual(await page.evaluate(() => {
    const game = window.glastTest.world();
    return { story: !!game.glastStory, cap: game.charExp.jobCap, outfit: game.look.look.advancedOutfit };
  }), { story: false, cap: 100, outfit: true });
  await page.evaluate(() => {
    const game = window.glastTest.world();
    game.autoPick = false;
    game.pendingLevelUps = 1;
    game.openLevelUp();
  });
  const skillCard = page.locator('#pk-cards .pk-card:not([tabindex="-1"])')
    .filter({ hasText: /螺旋擊刺|Spiral Pierce/ });
  await skillCard.waitFor({ state: "visible" });
  // The three-card picker ignores input during its opening animation.
  await page.waitForTimeout(850);
  await page.keyboard.press(await skillCard.locator(".pk-key").textContent());
  await page.waitForFunction(() => window.glastTest.world()?.skillLevel("advanced_spiral") === 1);
  await page.evaluate(() => {
    const game = window.glastTest.world();
    const { x, y } = game.player;
    const target = game.spawnEnemy("zombie", 1, false, { x, y });
    target.hp = target.maxHp = 1e6;
    target.stunUntil = game.time + 5;
    game.god = true;
  });
  await page.waitForFunction(() => window.glastTest.world().dmgLog.has("advanced_spiral"), null, { timeout: 10000 });
  const advancedSave = await page.evaluate(() => {
    const game = window.glastTest.world();
    const card = game.upgradeChoices().find(pick => pick.id === "advanced_spiral");
    if (!card) throw new Error("Expected a normal upgrade card for Spiral Thrust");
    game.weapons.find(weapon => weapon.id === card.id).applyUpgrade(card.upgrade);
    return game.snapshot();
  });
  await page.evaluate(snapshot => window.glastTest.launch("glast_heim", snapshot), advancedSave);
  assert.equal(await page.evaluate(() => window.glastTest.world().skillLevel("advanced_spiral")), 2);
  assert.deepEqual(await page.evaluate(() => window.glastTest.tryDarkLordCard()), {
    card: 4168, slot: "shoes", chance: .1, failedRoll: true, immune: true,
    lostHp: 1, addedSlots: 0, level: 5, aimedAtAttacker: true, impacts: 6,
    stunChance: .1, stunned: true,
  });
  const regularVictory = await page.evaluate(() => {
    const game = window.glastTest.world();
    game.player.dead = false;
    game.god = true;
    game.setDifficulty({ ...game.difficulty, easy: 1 });
    game.autoPick = true;
    game.debugStart(540, true);
    game.step(0.01);
    const boss = game.bosses.find(enemy => enemy.def.id === "dark_lord");
    window.glastCardDropRoll = 0;
    game.killEnemy(boss);
    game.step(0.01);
    return { remaining: game.closeAt - game.time, hasStory: !!game.glastStory, hp: boss.maxHp, damage: boss.damage,
      gear: game.runLoot.length + game.pickups.filter(drop => drop.kind === "loot").length,
      card: game.pickups.some(drop => drop.kind === "card" && drop.ref === 4168) };
  });
  assert.equal(regularVictory.remaining, 15);
  assert.equal(regularVictory.hasStory, false);
  assert.ok(Math.abs(regularVictory.hp - 1900000) <= 1);
  assert.ok(Math.abs(duel.hp - regularVictory.hp * 0.1) <= 1);
  assert.equal(duel.damage, Math.round(regularVictory.damage * 0.1));
  assert.ok(regularVictory.gear > 0, "ordinary Easy combat still drops gear");
  assert.equal(regularVictory.card, false, "Easy combat does not drop MVP cards");
  assert.ok(await page.evaluate(() => {
    const game = window.glastTest.world();
    game.setDifficulty({ ...game.difficulty, easy: 0 });
    const boss = game.spawnBoss("dark_lord", game.player.x, game.player.y);
    game.killEnemy(boss);
    delete window.glastCardDropRoll;
    return game.pickups.some(drop => drop.kind === "card" && drop.ref === 4168);
  }), "Dark Lord drops his MVP card on Standard");
  await page.evaluate(() => { delete window.glastGearRoll; });
  // A pre-swap run that already saw the knight must not spawn a second one.
  for (const defeated of [false, true]) {
    const knight = { id: "abysmal_knight", ...advancedSave.player, hp: 490000, maxHp: 980000 };
    const oldRun = {
      ...advancedSave, time: 240, nextBoss: 1, bosses: defeated ? [] : [knight],
      killsBy: defeated ? [[knight.id, 1]] : [],
    };
    const resumed = await page.evaluate(async save => {
      await window.glastTest.launch("glast_heim", save);
      const game = window.glastTest.world();
      game.walk.updateFlow(game.player.x, game.player.y);
      game.time = game.waveTime = 360;
      game.spawn(.05);
      return game.bosses.map(b => [b.def.id, b.def.level, b.hp, b.maxHp, b.damage]);
    }, oldRun);
    const general = ["skeleton_general", 55, 1190000, 1190000, 51];
    assert.deepEqual(resumed, defeated ? [general] : [["abysmal_knight", 54, 490000, 980000, 49], general]);
  }
  // Compare the picker to scheduled spawns without picking upgrades between bosses.
  for (const mode of ["easy", "normal", "strong"]) {
    const spawned = await page.evaluate(async mode => {
      await window.glastTest.launch("glast_heim");
      const game = window.glastTest.world();
      game.setDifficulty({ ...game.difficulty, easy: Number(mode === "easy"), bossUp: Number(mode === "strong") });
      game.walk.updateFlow(game.player.x, game.player.y);
      return [180, 360, 540].map(time => {
        game.time = game.waveTime = time;
        game.spawn(.05);
        const boss = game.bosses.at(-1);
        return [boss.def.id, boss.def.level, boss.hp, boss.maxHp, boss.damage];
      });
    }, mode);
    assert.deepEqual(spawned, bosses.map(b => [b.id, b.level, b[mode][0], ...b[mode]]), mode);
  }
  await page.evaluate(() => window.glastTest.launch("labyrinth"));
  assert.equal(await page.evaluate(() => !!window.glastTest.world().glastStory), false);
  await page.evaluate(() => window.glastTest.make("glast-browser-skip", "wizard", true, 1, { jobLevel: 49 }));
  await openGlast("glast-browser-skip");
  assert.equal(await skipButton.isVisible(), false, "Job 49 cannot skip the story even if another character has finished it");
  await page.evaluate(() => window.glastTest.make("glast-browser-skip", "wizard", true, 1, { gearscore: 200 }));
  await openGlast("glast-browser-skip");
  assert.equal(await skipButton.isVisible(), true);
  assert.match((await skipButton.textContent()) ?? "", /跳過劇情|Skip story/);
  await page.screenshot({ path: fileURLToPath(new URL("stage-skip.png", results)) });
  await skipButton.click();
  await page.locator("#npc-options button").first().click();
  assert.equal(await page.evaluate(() => !!window.glastTest.saved("glast-browser-skip").glastRescued), false);
  await openGlast("glast-browser-skip");
  await skipButton.click();
  await page.locator("#npc-options button.primary").click();
  await promotion.waitFor({ state: "visible" });
  await page.waitForTimeout(700);
  await page.keyboard.press("1");
  await page.waitForFunction(() => window.glastTest.saved("glast-browser-skip")?.glastRescued);
  assert.deepEqual(await page.evaluate(() => {
    const hero = window.glastTest.saved("glast-browser-skip");
    return { advanced: hero.advancedJob, jobLevel: hero.jobLevel, jobExp: hero.jobExp, exp: hero.exp, clear: hero.stagesCleared.includes("glast_heim") };
  }), { advanced: "high_wizard", jobLevel: 50, jobExp: 0, exp: 0, clear: true });
  assert.deepEqual(errors, []);
  console.log("Glast Heim: three-minute north-to-south escort, departure before the solo duel, Dark Lord spells, save continuity, advancement and dual specializations passed");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  let timer;
  await Promise.race([
    browser?.close(),
    new Promise(resolve => { timer = setTimeout(resolve, 10000); }),
  ]);
  clearTimeout(timer);
  server.kill();
}
process.exit(process.exitCode ?? 0);
