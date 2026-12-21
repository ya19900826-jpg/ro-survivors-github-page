import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const root = new URL("../", import.meta.url);
const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", root), "utf8");
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: root });
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error("Local server timeout")), 15000);
    server.stdout.on("data", chunk => {
      const address = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (address) { clearTimeout(timeout); resolve(address[0]); }
    });
    server.once("error", reject);
  });
  browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ locale: "zh-TW", serviceWorkers: "block", viewport: { width: 1200, height: 850 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => localStorage.setItem("ro-survivors:settings", JSON.stringify({ lang: "zh-TW", muted: true })));
  await page.route("**/*", route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript",
    body: main + `
      import {progressStorage as fixtureProgress} from "../save-storage.js";
      window.stockTest = {
        make() {
          const inventory = Array.from({ length: 6000 }, (_, index) => ({
            uid: "test-" + index, itemId: 1105, tier: index < 100 ? 2 : 1, quality: 4,
            affixes: [], cards: Array(ig(1105, 4)).fill(null)
          }));
          inventory[1].safe = true;
          inventory[2].cards[0] = 4115;
          for (const item of inventory.slice(0, 60)) item.isNew = true;
          Yo({ ...Pt(), inventory, cards: { 4115: 5 } });
          io({ ...OI("swordsman"), starterGiven: true, id: "seller", name: "測試商人", slot: 0, job: "swordsman",
            look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 }, record: II(), createdAt: Date.now(),
            equipped: { weapon: inventory[0].uid } });
          st("seller");
        },
        panel: () => A3("seller"),
        openDancer() {
          const archer = { ...OI("archer"), id: "performer", name: "測試舞者", slot: 1, job: "archer",
            jobLevel: 50, look: { gender: "f", hair: 1, hairColor: 0, cloth: 0 }, record: II(), createdAt: Date.now() };
          // A suspended expedition defers conversion of older second-job saves.
          kI(archer.id, { v: 1, stage: "prontera", time: 83 });
          io({ ...archer, promotion: "bard" });
          Yo({ ...Pt(), kafra: 50000 });
          const purchase = createStandaloneCollectionStore(collectionAdapters).buyGear(archer.id, 1954);
          const stash = Pt();
          Yo({ ...stash, inventory: stash.inventory.filter(entry => entry.uid !== purchase.item.uid) });
          if (!Jv().has(1954)) throw Error("A purchased whip must unlock before the wardrobe opens");
          const dancer = st(archer.id);
          for (const id of [1950, 1954, 1958, 1964, 1901]) {
            const item = { ...Lh(id, ig(id, 4)), uid: "gear-" + id, quality: 4, tier: 4, affixes: [], isNew: true };
            if (id === 1950) item.cards[0] = 4115;
            dancer.inventory.push(item);
          }
          // Simulate inventory already present in a save from before whip skins.
          jw(xa(Ir), { ...Pt(), inventory: dancer.inventory });
          A3(dancer.id);
          const bard = { ...dancer, look: { gender: "m" } };
          return [archer, { ...archer, promotion: "hunter" }, bard, dancer].map(hero =>
            [Ao(hero, Ae[1950]), Ao(hero, Ae[1901])]);
        },
        dancerState() {
          const hero = st("performer");
          return [hero.job, hero.jobLevel, Qs(hero).weapon, Ah(hero.id)];
        },
        advanceDancer() {
          td("performer");
          const hero = st("performer");
          hero.advancedJob = "gypsy";
          io(hero);
          A3(hero.id);
        },
        async whipState() {
          const hero = st("performer"), gear = Qs(hero), look = characterSpriteLook(hero);
          const parts = await Ta(Cn(hero), look, gear);
          const cards = id => hero.inventory.find(item => item.uid === "gear-" + id).cards.filter(Boolean);
          return {
            equipped: hero.equipped.weapon, attack: K5(hero).atk, cards: [cards(1950), cards(1958)],
            display: gear.weapon, shared: Yf(hero).equip.weapon, advanced: !!look.advancedOutfit,
            directions: Array.from({length: 8}, (_, dir) => RE(parts, "ready", dir, 0, 0).layers)
              .filter(layers => layers.some(layer => layer.role === "weapon")).length
          };
        },
        blockWrites(store) {
          const original = fixtureProgress.setItem;
          this.restoreWrites = () => { fixtureProgress.setItem = original; };
          fixtureProgress.setItem = function(key, value) {
            if (key.endsWith("ro-survivors." + store + ".v1")) throw new DOMException("full", "QuotaExceededError");
            return original.call(this, key, value);
          };
        },
        equipShield() {
          const hero = st("seller"), shield = Lh(2103);
          hero.inventory.push(shield);
          hero.equipped.shield = shield.uid;
          io(hero);
          jE([2107]);
        },
        saveOutfit: () => v9(st("seller")),
        restoreOutfit: preset => w9(st("seller"), preset),
        swapShield() {
          const hero = st("seller"), shield = Lh(2102);
          hero.inventory.push(shield);
          X5(hero, shield.uid, "shield");
          io(hero);
          return hero.equipped.shield === shield.uid;
        },
        oldSwitch() {
          const hero = st("seller");
          hero.look.hideShield = true;
          io(hero);
        },
        async shieldState() {
          const hero = st("seller"), gear = Qs(hero);
          const parts = await Ta(Cn(hero), characterSpriteLook(hero), gear);
          const poses = Array.from({length: 8}, (_, dir) => RE(parts, "ready", dir, 0, 0).layers);
          return {
            equipped: hero.equipped, def: K5(hero).def, score: hl(hero), shieldSkill: NA(hero),
            weapons: poses.filter(layers => layers.some(layer => layer.role === "weapon")).length,
            shields: poses.filter(layers => layers.some(layer => layer.role.startsWith("shield"))).length,
            shared: Yf(hero).equip.shield ?? null,
            hidden: Yf(hero).hideShield === true,
            legacy: "hideShield" in hero.look,
            stance: !!parts.shield,
          };
        },
        snapshot() {
          const { inventory, cards, kafra } = Pt();
          return { count: inventory.length, first: inventory.slice(0, 3).map(item => item.uid),
            kafra, cards: cards[4115], unit: Vd(4115), proceeds: inventory.slice(2, 100).reduce((sum, gear) => sum + Kd(gear), 0) };
        }
      };`
  }));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator("#sp-play:enabled").waitFor({ timeout: 90000 });
  const click = selector => page.locator(selector).click();
  const count = selector => page.locator(selector).count();
  const snapshot = () => page.evaluate(() => window.stockTest.snapshot());
  await page.evaluate(() => window.stockTest.make());
  const before = await snapshot();
  assert.equal(before.count, 6000);
  await click("#sp-play");
  await page.locator("#charselect:not(.hidden)").waitFor();
  assert.ok(await page.evaluate(() => {
    const top = id => document.getElementById(id).getBoundingClientRect().top;
    return Math.abs(top("btn-vendor") - top("btn-play")) < 2;
  }), "desktop actions fit in one row");
  await page.locator("#btn-vendor").press("Enter");
  await page.locator("#shop:not(.hidden)").waitFor();
  assert.ok(await page.locator("#charselect").isHidden());
  assert.ok(await page.locator("#lobby-ui").isHidden());
  await page.keyboard.press("Escape");
  await page.locator("#charselect:not(.hidden)").waitFor();
  assert.ok(await page.locator("#btn-vendor").evaluate(el => el === document.activeElement));
  await page.evaluate(() => window.stockTest.panel());
  assert.equal(await count("#cp-inventory .item-cell"), 0, "do not build a hidden backpack");
  await click('#charpanel [data-slot="weapon"]');
  assert.equal(await count("#cp-eq-list .cand"), 24);
  const top = () => page.locator("#cp-eq-list .cand").first().getAttribute("data-uid");
  const first = await top();
  await click("#cp-eq-list-pages [data-next]");
  assert.notEqual(await top(), first);
  await click('#charpanel [data-tab="inv"]');
  assert.equal(await count("#cp-inventory .item-cell"), 48);
  await page.locator("#cp-only-new").check();
  const firstCell = page.locator("#cp-inventory .item-cell").first();
  await firstCell.click();
  await click("#cp-inventory-pages [data-next]");
  const nextUid = await firstCell.getAttribute("data-uid");
  await firstCell.click();
  assert.equal(await page.locator("#cp-inventory .sel").getAttribute("data-uid"), nextUid);
  await page.locator("#cp-only-new").uncheck();
  await click("#cp-inventory-pages [data-next]");
  await page.locator("#cp-inventory .item-cell").first().click();
  assert.equal(await count("#cp-inventory .sel"), 1);
  assert.equal(await page.locator("#cp-inventory-pages select").evaluate(s => s.selectedIndex), 1);
  await click('#cp-inv-tier [data-t="2"]');
  assert.equal(await page.locator("#cp-inventory-pages select").evaluate(s => s.selectedIndex), 0);
  await page.locator("#cp-inventory-pages select").selectOption({ index: 2 });
  assert.equal(await count("#cp-inventory .item-cell"), 4);
  await click("#cp-back");

  await click("#btn-vendor");
  const grid = "#shop-items";
  const quality = '#shop-quality [data-q="all"]';
  assert.equal(await count(grid + " .item-cell"), 48);
  await click(grid + " .safe");
  await click(grid + " .worn");
  assert.ok(await page.locator("#shop-sell-btn").isDisabled());
  const item = await page.locator('#shop-items [data-uid="test-2"]').elementHandle();
  await item.click();
  assert.ok(await item.evaluate(cell => cell.isConnected && cell.classList.contains("picked")), "selection keeps existing icons");
  assert.equal(await item.evaluate(cell => getComputedStyle(cell, "::before").content), '"✓"');
  await click("#shop-items-pages [data-next]");
  await click('#shop-items [data-uid="test-49"]');
  await click("#shop-items-pages [data-prev]");
  assert.equal(await count(grid + " .picked"), 1);
  await click('#shop-quality [data-q="none"]');
  await click('#shop-filters [data-f="weapon"]');
  await click('#shop-tiers [data-t="2"]');
  assert.equal(await page.locator(quality + " small").textContent(), "98");
  await click('#shop-quality [data-q="4"]');
  assert.equal(await count(grid + " .picked"), 46);
  await page.locator("#shop-items-pages select").selectOption({ index: 2 });
  assert.equal(await count(grid + " .picked"), 4);
  await click(quality);
  assert.ok(await page.locator("#shop-sell-btn").isDisabled());
  await click(quality);
  await click("#shop-sell-btn");
  await click("#npc-options button:first-of-type");
  assert.deepEqual(await snapshot(), before, "cancel leaves the account intact");
  await click("#shop-sell-btn");
  await click("#npc-options button.primary");
  const after = await snapshot();
  assert.equal(after.count, before.count - 98);
  assert.deepEqual(after.first, ["test-0", "test-1", "test-100"]);
  assert.equal(after.kafra, before.kafra + before.proceeds);
  assert.equal(after.cards, before.cards + 1);
  assert.equal(await count(grid + " .item-cell"), 2, "clamp to the last available page");
  assert.ok(await page.locator("#shop-items-pages").isHidden());

  await click('#shop-tiers [data-t="2"]');
  await click('#shop-filters [data-f="cards"]');
  const card = '#shop-items [data-card="4115"]';
  await click(card);
  await click(card);
  assert.equal(await page.locator(card + " .qty").textContent(), "2/6");
  await click("#shop-sell-btn");
  await click("#npc-options button.primary");
  const sold = await snapshot();
  assert.equal(sold.cards, 4);
  assert.equal(sold.kafra, after.kafra + 2 * after.unit);
  await click("#shop-close");
  await page.setViewportSize({ width: 390, height: 844 });
  await click("#btn-vendor");
  assert.equal(await count("#shop-items-pages"), 1);
  await click("#shop-items-pages [data-next]");
  assert.equal(await count(grid + " .item-cell"), 48);
  assert.equal(await count(grid + " .picked"), 0);
  await click("#shop-close");
  assert.ok(await page.locator("#charselect").isVisible());
  assert.ok(await page.locator("#lobby-ui").isHidden());

  await page.evaluate(() => { window.stockTest.equipShield(); window.stockTest.panel(); });
  const equipTab = '#charpanel [data-tab="equip"]';
  const openShields = async () => {
    await click('#charpanel [data-tab="cos"]');
    await click('#cp-cos-filters [data-s="shield"]');
  };
  const eye = page.getByRole("switch", { name: "顯示盾牌" });
  const current = page.locator('#cp-cos [data-cos="null"]');
  const apply = page.locator("#cp-cos-detail [data-cos-use]");
  const shieldState = () => page.evaluate(() => window.stockTest.shieldState());
  const visible = await shieldState();
  assert.equal(visible.shields, 8);
  assert.equal(visible.weapons, 8);
  assert.equal(visible.shieldSkill, true);
  assert.equal(visible.shared, 2103);
  assert.ok(visible.stance && !visible.hidden && !visible.legacy);
  assert.equal(await count("#cp-shield-visibility"), 0);
  await openShields();
  assert.equal(await count("#cp-cos button, #cp-cos [data-cos='0']"), 0, "no extra row in the shield grid");
  assert.equal(await count("#cp-tab-cos .cos-detail .box-title #cp-cos-shield-eye"), 1);
  assert.equal(await eye.getAttribute("aria-checked"), "true");
  assert.equal(await eye.getAttribute("title"), "隱藏盾牌");
  assert.equal(await apply.count(), 0, "the eye needs no apply button");
  await click('#cp-cos-filters [data-s="weapon"]');
  assert.equal(await count("#cp-cos-shield-eye"), 0);
  await click('#cp-cos [data-cos="1950"].cos-todo');
  assert.match(await page.locator("#cp-cos-detail").innerText(), /收藏商店/);
  assert.ok(await apply.isDisabled());
  await click('#cp-cos-filters [data-s="head_top"]');
  assert.equal(await count("#cp-cos-shield-eye"), 0);
  assert.equal(await count('#cp-cos [data-cos="0"]'), 1, "headgear can still be hidden");
  await click('#cp-cos-filters [data-s="shield"]');
  const bounds = await eye.boundingBox(), preview = await page.locator("#cp-tab-cos .cos-detail").boundingBox();
  assert.ok(bounds.width >= 44 && bounds.height >= 44, "mobile tap target");
  assert.ok(Math.abs(preview.x + preview.width - bounds.x - bounds.width) <= 6 && Math.abs(preview.y - bounds.y) <= 6);
  await click('#cp-cos [data-cos="2107"]');
  assert.deepEqual(await shieldState(), visible, "preview does not apply the skin");
  await eye.click();
  const hidden = { ...visible, shields: 0, shared: null, hidden: true };
  assert.deepEqual(await shieldState(), hidden);
  assert.equal(await eye.getAttribute("aria-checked"), "false");
  assert.equal(await eye.getAttribute("title"), "顯示盾牌");
  await eye.click();
  assert.deepEqual(await shieldState(), visible, "the eye never commits a previewed skin");
  await click(equipTab);
  assert.equal(await eye.count(), 0);
  await openShields();
  assert.equal(await current.evaluate(el => el.classList.contains("equipped")), true);
  await eye.click();
  assert.deepEqual(await shieldState(), hidden);
  const preset = await page.evaluate(() => window.stockTest.saveOutfit());
  assert.equal(preset.w.hideShield, true, "a preset retains the hidden state");

  await page.setViewportSize({width: 1200, height: 850});
  await click(equipTab);
  await click('#cp-slots-right [data-slot="shield"]');
  await click("#cp-unequip");
  await click("#cp-eq-list .cand-eq");
  assert.deepEqual(await shieldState(), hidden, "re-equipping keeps the preference");
  await page.reload({waitUntil: "domcontentloaded", timeout: 60000});
  await page.locator("#sp-play:enabled").waitFor({timeout: 90000});
  await click("#sp-play");
  await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(() => window.stockTest.panel());
  await openShields();
  assert.equal(await eye.getAttribute("aria-checked"), "false");
  assert.deepEqual(await shieldState(), hidden);
  await eye.press("Space");
  assert.deepEqual(await shieldState(), visible);
  await click('#cp-cos [data-cos="2107"]');
  await apply.click();
  const mirror = { ...visible, shared: 2107 };
  assert.deepEqual(await shieldState(), mirror);
  await eye.click();
  const hiddenMirror = await page.evaluate(() => window.stockTest.saveOutfit());
  assert.deepEqual(hiddenMirror.w, { shield: 2107, hideShield: true });
  await eye.press("Enter");
  assert.deepEqual(await shieldState(), mirror, "show restores the previously applied skin");
  await current.click();
  await apply.click();
  assert.deepEqual(await shieldState(), visible);

  const restore = async outfit => {
    await click(equipTab);
    await page.evaluate(saved => window.stockTest.restoreOutfit(saved), outfit);
    await openShields();
  };
  await restore(hiddenMirror);
  assert.deepEqual(await shieldState(), hidden);
  await eye.click();
  assert.deepEqual(await shieldState(), mirror);
  await restore({ ...preset, w: { shield: 0 } });
  assert.deepEqual(await shieldState(), hidden, "older hidden presets still work");
  await eye.click();
  assert.deepEqual(await shieldState(), visible);
  await page.evaluate(() => window.stockTest.oldSwitch());
  assert.deepEqual(await shieldState(), hidden, "the previous equipment switch is migrated into the wardrobe");
  await click(equipTab);
  await openShields();
  assert.equal(await eye.getAttribute("aria-checked"), "false");
  await eye.click();
  assert.deepEqual(await shieldState(), visible, "old saves can show the shield again");
  await eye.click();
  assert.ok(await page.evaluate(() => window.stockTest.swapShield()), "a different shield is equipped");
  const swapped = await shieldState();
  assert.equal(swapped.shields, 0);
  assert.equal(swapped.hidden, true);
  assert.equal(swapped.shieldSkill, true);
  await click("#cp-back");
  const permissions = await page.evaluate(() => window.stockTest.openDancer());
  assert.match(await page.locator("#cp-title").innerText(), /舞孃/);
  assert.deepEqual(permissions, [[false, false], [false, false], [false, true], [true, false]]);
  await click('#charpanel [data-slot="weapon"]');
  assert.equal(await count('#cp-eq-list [data-uid^="gear-"] .cand-eq'), 4);
  await click('#cp-eq-list [data-uid="gear-1954"] .cand-eq');
  const dancerState = () => page.evaluate(() => window.stockTest.dancerState());
  const pending = { v: 1, stage: "prontera", time: 83 };
  assert.deepEqual(await dancerState(), ["archer", 50, 1954, pending]);
  await click('#charpanel [data-tab="inv"]');
  await click('#cp-inv-filters [data-f="weapon"]');
  await page.locator("#cp-only-mine").check();
  assert.equal(await count('#cp-inventory [data-uid="gear-1901"]'), 0);
  await page.locator("#cp-only-new").check();
  assert.equal(await count('#cp-inventory [data-uid^="gear-"]'), 3);
  await click('#cp-inventory [data-uid="gear-1950"]');
  assert.equal(await count('#cp-inventory .sel[data-uid="gear-1950"]'), 1);
  assert.equal(await count('#cp-inventory .sel .new-tag'), 0);
  const detail = await page.locator("#cp-inv-detail").innerText();
  assert.match(detail, /舞孃/);
  assert.doesNotMatch(detail, /吟遊詩人/);
  await click('#cp-inv-detail [data-equip-slot="weapon"]');
  assert.deepEqual(await dancerState(), ["archer", 50, 1950, pending]);
  await click('#cp-inventory [data-uid="gear-1964"]');
  assert.equal(await count('#cp-inventory [data-uid="gear-1950"]'), 0);
  await click('#cp-inventory [data-uid="gear-1958"]');
  assert.equal(await count("#cp-inventory .item-cell"), 1, "keep the last selected new item available");
  const whipState = () => page.evaluate(() => window.stockTest.whipState());
  const originalWhip = await whipState();
  assert.equal(originalWhip.equipped, "gear-1950");
  assert.ok(Number.isFinite(originalWhip.attack));
  assert.equal(originalWhip.directions, 8);
  assert.deepEqual(originalWhip.cards, [[4115], []]);
  const failWrite = async (store, action) => {
    await page.evaluate(key => window.stockTest.blockWrites(key), store);
    try {
      await action();
      assert.match(await page.locator("#npc-text").innerText(), /無法儲存/);
      await click("#npc-options button.primary");
    } finally {
      await page.evaluate(() => window.stockTest.restoreWrites());
    }
  };
  const transfer = async () => {
    await click('#cp-inv-detail [data-equip-slot="weapon"]');
    await click("#npc-options button.primary");
  };
  for (const store of ["characters", "account"]) {
    await failWrite(store, transfer);
    assert.deepEqual(await whipState(), originalWhip, "failed switch preserves weapon and fitted cards");
  }
  await transfer();
  const equipped = await whipState();
  assert.equal(equipped.equipped, "gear-1958");
  assert.deepEqual(equipped.cards, [[], [4115]]);
  await page.locator("#cp-only-new").uncheck();
  assert.equal(await count('#cp-inventory [data-uid^="gear-"]'), 4);
  const openWhips = async () => {
    await click('#charpanel [data-tab="cos"]');
    await click('#cp-cos-filters [data-s="weapon"]');
  };
  await openWhips();
  await click('#cp-cos [data-cos="1950"]');
  await failWrite("cosmetics", () => apply.click());
  assert.deepEqual(await whipState(), equipped);
  for (const advanced of [false, true]) {
    if (advanced) {
      await click("#cp-back");
      await page.evaluate(() => window.stockTest.advanceDancer());
      await openWhips();
    }
    const baseline = await whipState();
    assert.equal(baseline.advanced, advanced);
    for (const id of [1950, 1954, 1958, 1964]) {
      await click('#cp-cos [data-cos="' + id + '"]:not(.locked)');
      await apply.click();
      assert.deepEqual(await whipState(), { ...baseline, display: id, shared: id, directions: 8 });
    }
    await current.click();
    await apply.click();
    assert.deepEqual(await whipState(), baseline);
  }
  assert.deepEqual(errors, []);
  console.log("Inventory, equipment, shield visibility, whips, wardrobe, save failures and shop passed.");
} finally {
  await browser?.close();
  server.kill();
}
