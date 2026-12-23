import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// The end-of-run summary lets players open the details of each looted item or card.
const repo = fileURLToPath(new URL("../", import.meta.url));
const artifacts = new URL("../test-results/gameover-loot/", import.meta.url);
await mkdir(artifacts, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: repo });
const url = await new Promise((resolve, reject) => {
  let output = "";
  const timeout = setTimeout(() => reject(new Error("Local server did not start")), 10000);
  server.stdout.on("data", data => {
    output += data;
    const match = output.match(/http:\/\/127\.0\.0\.1:\d+\//);
    if (match) { clearTimeout(timeout); resolve(match[0]); }
  });
  server.once("error", reject);
});

const hook = `
window.__lootTest={
 async summary(){
  cl();Gt.hide();Es.ticker.stop();
  const job='swordsman';
  const c={...OI(job),id:'loot-test',name:'戰利品測試',slot:0,job,
   look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:60,jobLevel:50};
  io(c);await Zi(st(c.id),undefined,{...An,pace:1},'prontera');
  const gear=Object.keys(Ae).filter(id=>Ae[id].slot&&!Ae[id].starter).slice(0,2);
  W.runLoot=gear.map((id,i)=>({id,quality:i+1,affixes:[],ilvl:20,tier:1}));
  W.runCards=Object.keys(Zt).slice(0,1);
  DC(W,!1,null,st(c.id),()=>{});
  return {gear:gear.map(id=>to(id,'')),card:jt(W.runCards[0])};
 },
 settle(){ve('gameover');W.state='play';W.runLoot=[{id:1964,quality:4,affixes:[],ilvl:68,tier:4}];W.runCards=[];Pc(!0);},
 bag:()=>Pt().inventory.map(item=>item.itemId),
 town:()=>!!ce&&!W&&document.getElementById('loading').classList.contains('hidden'),
 update:()=>Bb()
};`;

let browser;
try {
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    headless: true, args: ["--enable-unsafe-swiftshader"] });
  const main = await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  const open = async (search, viewport) => {
    const context = await browser.newContext({ viewport, locale: "zh-TW", serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + hook }));
    await page.goto(url + search, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__lootTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
    const names = await page.evaluate(() => window.__lootTest.summary());
    await page.locator("#gameover").waitFor({ state: "visible" });
    return { page, errors, names };
  };
  const dialog = async (page, target, name, detail) => {
    await target.click();
    await page.locator("#npc-dialog").waitFor({ state: "visible" });
    assert.equal(await page.locator("#npc-name").textContent(), name);
    assert.equal(await page.locator(`#npc-text ${detail}`).count(), 1);
    await page.locator("#npc-options button.primary").click();
    await page.locator("#npc-dialog").waitFor({ state: "hidden" });
  };

  // Desktop: hovering shows the item tooltip, and clicking opens the details.
  {
    const { page, errors, names } = await open("", { width: 1280, height: 900 });
    const item = page.locator("#go-stats .go-items img[data-go-loot]").first();
    await item.hover();
    const tip = page.locator(".tooltip.item-tip");
    await tip.waitFor({ state: "visible" });
    assert.match(await tip.textContent(), new RegExp(names.gear[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    await dialog(page, item, names.gear[0], ".tip-icon");
    await dialog(page, page.locator("#go-stats .go-cards img[data-go-card]").first(), names.card, ".tip-card");
    await page.screenshot({ path: fileURLToPath(new URL("desktop.png", artifacts)) });
    assert.deepEqual(errors, []);
  }

  // Touch: there is no hover, so a tap opens the details.
  {
    const { page, errors, names } = await open("?touch", { width: 390, height: 844 });
    const item = page.locator("#go-stats .go-items img[data-go-loot]").nth(1);
    await item.click();
    await page.locator("#npc-dialog").waitFor({ state: "visible" });
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("#npc-dialog") != null), true);
    await page.screenshot({ path: fileURLToPath(new URL("touch.png", artifacts)) });
    assert.equal(await page.locator("#npc-name").textContent(), names.gear[1]);
    assert.equal(await page.locator("#npc-text .tip-icon").count(), 1);
    assert.equal(await page.locator(".tooltip.item-tip:not(.hidden)").count(), 0);
    assert.deepEqual(errors, []);
  }

  // A new version is offered in town right after a run. While the device cannot
  // store the loot, accepting the update must keep the page, not lose the item.
  {
    const { page, errors } = await open("", { width: 1280, height: 900 });
    await page.evaluate(() => {
      window.transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = () => { throw new DOMException("Connection lost", "UnknownError"); };
      window.__lootTest.settle();
    });
    await page.locator("#btn-restart").click();
    await page.waitForFunction(() => window.__lootTest.town(), undefined, { timeout: 60000 });
    await page.evaluate(() => { window.samePage = true; window.__lootTest.update(); });
    const update = page.locator("#npc-options button.primary");
    await update.click();
    await page.locator("#npc-name").getByText("進度尚未存好").waitFor();
    await page.screenshot({ path: fileURLToPath(new URL("unsaved.png", artifacts)) });
    assert.equal(await page.evaluate(() => window.samePage), true);
    await page.evaluate(() => { IDBDatabase.prototype.transaction = window.transaction; });
    await Promise.all([page.waitForEvent("load"), update.click()]);
    await page.waitForFunction(() => window.__lootTest && !document.querySelector("#sp-play").disabled, undefined, { timeout: 60000 });
    assert.ok((await page.evaluate(() => window.__lootTest.bag())).includes(1964), "the loot survives the update");
    assert.deepEqual(errors, []);
  }
  console.log("gameover loot details ok");
} finally {
  await browser?.close();
  server.kill();
}
