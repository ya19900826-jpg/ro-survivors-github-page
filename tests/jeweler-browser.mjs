import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

// A large bag must not freeze the socketing tab: one page of rows in the DOM,
// and one score per piece on each redraw.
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
      const originalScore = Xo;
      let scored = 0;
      Xo = (...args) => { scored++; return originalScore(...args); };
      window.jewelTest = {
        make(count) {
          const slots = ["weapon", "armor", "shield", "garment", "shoes", "accessory", "head_top"];
          const ids = Object.keys(Ae).map(Number).filter(id => slots.includes(Ae[id].slot) && !Ae[id].starter);
          const inventory = Array.from({ length: count + 50 }, (_, index) => {
            const itemId = ids[index % ids.length], quality = index % 5;
            return { ...Lh(itemId, ig(itemId, quality)), uid: "piece-" + index, itemId, quality,
              tier: index < count ? 3 : 2, affixes: [], cards: Array(ig(itemId, quality)).fill(null) };
          });
          Yo({ ...Pt(), inventory, jewels: { "g.str.4": 2, "g.vit.4": 2 } });
          const weapons = inventory.filter(item => Ae[item.itemId].slot === "weapon");
          io({ ...OI("swordsman"), starterGiven: true, id: "jeweler", name: "測試珠寶", slot: 0, job: "swordsman",
            look: { gender: "m", hair: 1, hairColor: 0, cloth: 0 }, record: II(), createdAt: Date.now(),
            equipped: { weapon: weapons[40].uid } });
        },
        open: () => QU("jeweler", () => {}),
        // The order the panel used before paging, comparator and all.
        order() {
          const hero = st("jeweler");
          const slot = item => ua.findIndex(entry => entry.gear === Ae[item.itemId].slot);
          return hero.inventory.filter(item => ub(item.tier, item.quality) > 0)
            .sort((a, b) => Number(Jn(hero, b.uid)) - Number(Jn(hero, a.uid)) || slot(a) - slot(b)
              || originalScore(b, hero.job, hero) - originalScore(a, hero.job, hero)).map(item => item.uid);
        },
        takeScored() { const total = scored; scored = 0; return total; },
        piece: uid => Pt().inventory.find(item => item.uid === uid),
        loose: () => Pt().jewels,
      };`
  }));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator("#sp-play:enabled").waitFor({ timeout: 90000 });

  const count = 300;
  const rows = () => page.locator("#jw-pieces .cand").evaluateAll(nodes => nodes.map(node => node.dataset.uid));
  const pages = page.locator("#jw-pieces-pages select");
  await page.evaluate(size => window.jewelTest.make(size), count);
  await page.locator("#sp-play").click();
  await page.locator("#charselect:not(.hidden)").waitFor();
  const order = await page.evaluate(() => window.jewelTest.order());
  assert.equal(order.length, count);
  await page.evaluate(() => { window.jewelTest.takeScored(); window.jewelTest.open(); });
  assert.equal(await page.evaluate(() => window.jewelTest.takeScored()), count, "opening scores each piece once");
  assert.equal(await page.locator("#jw-pieces .cand.sel").getAttribute("data-uid"), order[0], "the equipped piece starts selected");

  const seen = [];
  const total = await pages.locator("option").count();
  assert.equal(total, Math.ceil(count / 24));
  for (let index = 0; index < total; index++) {
    if (index) await page.locator("#jw-pieces-pages [data-next]").click();
    const uids = await rows();
    assert.ok(uids.length <= 24);
    seen.push(...uids);
  }
  assert.deepEqual(seen, order, "every piece appears once, in the original order");

  // Choosing a piece keeps the player's place in the list.
  await pages.selectOption({ index: 2 });
  const third = await rows();
  assert.deepEqual(third, order.slice(48, 72));
  const target = third[20];
  await page.locator(`#jw-pieces [data-uid="${target}"]`).scrollIntoViewIfNeeded();
  const scroll = () => page.locator("#jw-pieces").evaluate(node => node.scrollTop);
  const before = await scroll();
  assert.ok(before > 0);
  await page.evaluate(() => window.jewelTest.takeScored());
  await page.locator(`#jw-pieces [data-uid="${target}"]`).click();
  assert.equal(await page.evaluate(() => window.jewelTest.takeScored()), count, "a click scores each piece once");
  assert.deepEqual(await rows(), third);
  assert.equal(await scroll(), before);
  assert.equal(await page.locator("#jw-pieces .cand.sel").getAttribute("data-uid"), target);

  // Socket a jewel in a piece from a later page.
  const key = await page.locator("#jw-content .jw-row").first().getAttribute("data-key");
  await page.locator("#jw-content .jw-row").first().click();
  await page.locator("#npc-dialog:not(.hidden) button").last().click();
  await page.locator("#jw-content [data-unset]").waitFor();
  const fitted = await page.evaluate(uid => window.jewelTest.piece(uid).jewels, target);
  assert.equal(fitted[0], key);
  assert.equal(await page.evaluate(jewel => window.jewelTest.loose()[jewel], key), 1);

  // The list survives a visit to another tab, and its layout keeps two columns.
  await page.locator('#jw-tabs [data-tab="craft"]').click();
  assert.equal(await page.locator("#jw-pieces").count(), 0);
  await page.locator('#jw-tabs [data-tab="set"]').click();
  assert.equal((await rows()).length, 24);
  const [side, detail] = await page.evaluate(() => [".smith-side", ".smith-detail"].map(name => {
    const { left, right } = document.querySelector("#jw-content " + name).getBoundingClientRect();
    return { left, right };
  }));
  assert.ok(side.right <= detail.left, "the list stays beside the details");
  if (process.env.JEWELER_SHOT) await page.locator("#jeweler").screenshot({ path: process.env.JEWELER_SHOT });
  await page.setViewportSize({ width: 390, height: 844 });
  const bar = await page.locator("#jw-pieces-pages").boundingBox();
  assert.ok(bar.x >= 0 && bar.x + bar.width <= 390, "pages fit on a phone");
  if (process.env.JEWELER_SHOT) await page.screenshot({ path: process.env.JEWELER_SHOT.replace(".png", "-phone.png") });
  await page.setViewportSize({ width: 1200, height: 850 });

  // A short list needs no page bar.
  await page.locator("#jw-close").click();
  await page.evaluate(() => { window.jewelTest.make(20); window.jewelTest.open(); });
  assert.equal((await rows()).length, 20);
  assert.ok(await page.locator("#jw-pieces-pages").isHidden());
  assert.deepEqual(errors, []);
  console.log("Jeweler pages passed:", { pieces: count, pages: total });
} finally {
  await browser?.close();
  server.kill();
}
