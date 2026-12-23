// The boss strength fields of the dashboard against a real battle service's
// settings, without the account service (tests/emblem-admin-browser.mjs has it).
// node tests/boss-strength-admin-browser.mjs
import assert from "node:assert/strict";
import http from "node:http";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createWorldBoss } from "../server/world-boss.mjs";

const admin = new URL("../admin/", import.meta.url), results = new URL("../test-results/", import.meta.url);
await mkdir(results, { recursive: true });
const now = () => Date.parse("2026-12-22T12:35:00+08:00");
const events = { world: createWorldBoss({ mode: "world", now, firstPool: 300000 }), dungeon: createWorldBoss({ now, minutes: 60, firstPool: 360000 }) };
// A battle service from before these settings.
const strong = ["attack", "size", "casting", "spread", "spreadMax", "bar", "crowd"], tuning = ["goal", "grow", "shrink"], rate = ["rateFirst", "rateMax", "rateRamp"];
const sent = [];
events.old = { manage(actor, request) {
  sent.push(request);
  const state = structuredClone(events.dungeon.manage(actor, { mode: "read" }));
  for (const key of [...strong, ...tuning, ...rate]) delete state.rules[key];
  delete state.adaptivePart;
  return state;
} };
// One that knows her strength but not how automatic HP is adjusted.
events.strong = { manage(actor, request) {
  sent.push(request);
  const state = structuredClone(events.dungeon.manage(actor, { mode: "read" }));
  for (const key of [...tuning, ...rate]) delete state.rules[key];
  return state;
} };
const stub = `import {warDashboard} from "./war.js";
document.querySelectorAll("main,nav").forEach(node=>{node.hidden=node.id!=="war"});
const desk=warDashboard({rpc:async()=>"pass",denied(){document.title="denied"}});
window.openBoss=(name,mode=name)=>desk.open("/control/"+name,mode);`;
const server = http.createServer(async (request, response) => {
  const path = new URL(request.url, "http://x").pathname;
  if (path.startsWith("/control/")) {
    let body = "";
    for await (const chunk of request) body += chunk;
    const result = events[path.slice(9)].manage("tester", JSON.parse(body));
    response.writeHead(result.error ? 422 : 200, { "content-type": "application/json" });
    return response.end(JSON.stringify(result));
  }
  const file = path === "/" ? "index.html" : path.slice(1);
  try {
    const body = file === "admin.js" ? stub : await readFile(new URL(file, admin));
    response.writeHead(200, { "content-type": { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css" }[file.split(".").pop()] ?? "application/octet-stream" });
    response.end(body);
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 1000 } }), errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.openBoss);
  const field = name => page.locator(`#war-form [name="${name}"]`), value = name => field(name).inputValue();
  const open = async (...args) => { await page.evaluate(args => window.openBoss(...args), args); await page.locator("#war-form").waitFor(); };
  const shot = name => page.screenshot({ path: fileURLToPath(new URL(name + ".png", results)), fullPage: true });

  await open("world");
  assert.deepEqual(await Promise.all(strong.slice(0, 6).map(value)), ["300", "150", "100", "15", "6", "100"]);
  assert.equal(await field("crowd").isChecked(), false);
  assert.equal(await value("fixedHp"), "300000");
  for (const [name, text] of [["attack", "600"], ["spread", "5"], ["bar", "400"]]) await field(name).fill(text);
  await field("crowd").check();
  assert.equal(await value("fixedHp"), "50000");
  assert.match(await page.locator("#boss-map-hint").innerText(), /1 人時 1 個、20 人時 5 個、50 人時 6 個/);
  assert.match(await page.locator("#boss-health-hint").innerText(), /從下一場開始/);
  await page.locator('#war-form [value="now"]').check();
  await shot("boss-strength-admin");
  await page.locator("#war-save").click();
  const changes = await page.locator("#war-changes").innerText();
  for (const line of ["攻擊力（%）　300 → 600", "每幾人多震一個目標　15 → 5", "鑽地血條厚度（%）　100 → 400", "總血量　不隨人數變動 → 隨人數增加"]) assert.ok(changes.includes(line), changes);
  assert.ok(!changes.includes("體型"));
  await page.locator("#war-commit").click();
  await page.getByText("設定已生效。").waitFor();
  assert.deepEqual(events.world.strength, { attack: 6, size: 1.5, casting: 1, spread: 5, spreadMax: 6, bar: 4, rate: 300 });
  assert.equal(events.world.pool, 50000);
  assert.equal(events.world.view().event.max, 300000);
  // How automatic HP follows from a hunt.
  assert.deepEqual(await Promise.all(tuning.map(value)), ["5", "25", "20"]);
  assert.match(await page.locator("#boss-tuning-hint").innerText(), /^不到 4 分 30 秒打完，下一場 \+25%。4 分 30 秒到 5 分鐘之間打完不變。超過才打完 −20%/);
  for (const [name, text] of [["goal", "10"], ["grow", "50"], ["shrink", "10"]]) await field(name).fill(text);
  assert.match(await page.locator("#boss-tuning-hint").innerText(), /^不到 9 分鐘打完，下一場 \+50%。9 分鐘到 10 分鐘之間打完不變。超過才打完 −10%/);
  // What one hunter can deal in a second.
  assert.deepEqual(await Promise.all(rate.map(value)), ["220", "300", "5"]);
  await field("rateFirst").fill("400");
  await page.locator("#war-save").click();
  assert.ok(!await page.locator("#war-confirm").isVisible(), "the first limit is above the highest");
  for (const [name, text] of [["rateFirst", "150"], ["rateMax", "250"], ["rateRamp", "8"]]) await field(name).fill(text);
  assert.match(await page.locator("#boss-rate-hint").innerText(), /^開場每人每秒最多 150 點，平均升到 8 分鐘後的 250 點。/);
  await page.locator('#war-form [value="now"]').check();
  await shot("boss-tuning-admin");
  await page.locator("#war-save").click();
  assert.match(await page.locator("#war-changes").innerText(), /目標時間（分）　5 → 10/);
  await page.locator("#war-commit").click();
  await page.waitForFunction(() => document.querySelector('#war-form [name="goal"]').value === "10" && !document.querySelector("#war-form").inert);
  const tuned = events.world.manage("tester", { mode: "read" }).rules;
  assert.deepEqual([...tuning, ...rate].map(key => tuned[key]), [10, 50, 10, 150, 250, 8]);
  // A fixed HP does not use them, and a half-typed value does not block it.
  await field("goal").fill("");
  await field("hpMode").selectOption("fixed");
  assert.ok(!await page.locator("#boss-tuning").isVisible());
  await page.locator("#war-save").click();
  assert.ok(await page.locator("#war-confirm").isVisible());
  assert.ok(!(await page.locator("#war-changes").innerText()).includes("目標時間"));
  await page.locator("#war-back").click();
  await page.locator("#war-reset").click();
  // Out of range values never leave the page.
  await field("attack").fill("5001");
  await page.locator("#war-save").click();
  assert.ok(!await page.locator("#war-confirm").isVisible());
  await page.locator("#war-reset").click();
  // An earlier setting comes back from the history.
  await page.getByRole("button", { name: "還原變更前設定" }).nth(1).click();
  assert.deepEqual([await value("attack"), await field("crowd").isChecked()], ["300", false]);
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("boss-strength-admin-phone");
  await page.setViewportSize({ width: 1366, height: 1000 });

  await open("dungeon");
  assert.deepEqual([await value("attack"), await value("size")], ["100", "100"]);
  assert.ok(await page.locator("#boss-strength").isVisible());
  assert.ok(!await page.locator("#boss-map").isVisible());
  await field("attack").fill("150");
  await page.locator("#war-save").click(); await page.locator("#war-commit").click();
  await page.getByText("已排入待生效清單。").waitFor();
  assert.equal(events.dungeon.manage("tester", { mode: "read" }).queue[0].rules.attack, 150);
  assert.equal(events.dungeon.strength.attack, 1);

  // An older service neither shows nor receives the fields.
  await open("strong", "world");
  assert.ok(await page.locator("#boss-strength").isVisible());
  for (const id of ["boss-tuning", "boss-rate"]) assert.ok(!await page.locator("#" + id).isVisible());
  await field("duration").fill("45");
  await page.locator("#war-save").click(); await page.locator("#war-commit").click();
  await page.waitForFunction(() => /生效|排入/.test(document.querySelector("#war-status").textContent));
  const partial = sent.find(request => request.mode !== "read");
  assert.ok([...tuning, ...rate].every(key => !(key in partial.rules)) && partial.rules.attack === 100);
  sent.length = 0;
  await open("old", "world");
  for (const id of ["boss-strength", "boss-map", "boss-crowd", "boss-tuning", "boss-rate"]) assert.ok(!await page.locator("#" + id).isVisible(), id);
  await field("duration").fill("45");
  await page.locator("#war-save").click(); await page.locator("#war-commit").click();
  await page.waitForFunction(() => /生效|排入/.test(document.querySelector("#war-status").textContent));
  const write = sent.find(request => request.mode !== "read");
  assert.equal(write.rules.duration, 45);
  assert.ok([...strong, ...tuning, ...rate].every(key => !(key in write.rules)));
  assert.deepEqual(errors, []);
  console.log("Boss strength dashboard: OK");
} finally {
  await browser.close();
  server.close();
}
