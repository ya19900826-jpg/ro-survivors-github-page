import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

// One missing module stops the whole game before any of its own code can run.
const engine = process.argv.includes("--webkit") ? webkit : chromium;
const root = fileURLToPath(new URL("../", import.meta.url));
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
let browser;

async function open(url, respond, locale = "zh-TW") {
  const context = await browser.newContext({ serviceWorkers: "block", locale });
  const page = await context.newPage();
  await page.clock.install();
  await page.route("https://**", route => route.abort());
  let loads = 0;
  page.on("request", request => { if (request.isNavigationRequest()) loads++; });
  await page.route("**/standalone-friends.js", route => respond(route, loads));
  await page.goto(url, { waitUntil: "commit" });
  await page.locator("#sp-play").waitFor();
  return { page, context, notice: page.locator("#boot-notice"), loads: () => loads };
}
// The simulated clock also drives animation frames, so keep it moving.
const started = page => until(page, () => page.locator("#sp-play").isEnabled(), 200);
// Real requests need real time between the simulated seconds.
async function until(page, check, seconds) {
  for (let i = 0; i < seconds; i++) {
    if (await check()) return;
    await page.clock.runFor(1000).catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(await check(), "condition not reached after " + seconds + " simulated seconds");
}

// The network is back by the time the page downloads the file again.
const broken = (route, load) => load === 1 && route.request().resourceType() !== "fetch";

const scenarios = {
  async "a failed module reloads the page once and starts"(url) {
    const { page, context, notice, loads } = await open(url, (route, load) => broken(route, load) ? route.fulfill({ status: 503, body: "offline" }) : route.continue());
    await until(page, () => loads() === 2, 15);
    await started(page);
    assert.equal(await notice.count(), 0);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("ro-survivors.boot-retry")), null);
    await context.close();
  },
  async "a module that never arrives is explained, then retried"(url) {
    const { page, context, notice, loads } = await open(url, (route, load) => broken(route, load) ? undefined : route.continue());
    await until(page, () => notice.isVisible(), 25);
    assert.equal(loads(), 1);
    assert.match(await notice.innerText(), /網路連線緩慢/);
    await until(page, () => loads() === 2, 40);
    await started(page);
    assert.equal(await notice.count(), 0);
    await context.close();
  },
  async "a persistent failure is explained and the button recovers without a new tab"(url) {
    let online = false;
    const { page, context, notice, loads } = await open(url, route => online ? route.continue() : route.fulfill({ status: 503, body: "offline" }), "en-US");
    await until(page, async () => /could not load/.test(await notice.textContent({ timeout: 100 }).catch(() => "")), 60);
    assert.equal(loads(), 1, "reloading is pointless until the file can be downloaded");
    online = true;
    await notice.getByRole("button", { name: "Reload" }).click();
    await until(page, () => loads() === 2, 30);
    await started(page);
    assert.equal(await notice.count(), 0);
    await context.close();
  },
  async "a download that works only outside the module loader cannot cause a reload loop"(url) {
    const { page, context, notice, loads } = await open(url, route => route.request().resourceType() === "fetch"
      ? route.fulfill({ contentType: "text/javascript", body: "throw Error('broken deployment')" })
      : route.fulfill({ status: 503, body: "offline" }));
    await until(page, async () => loads() === 2 && /載入失敗/.test(await notice.textContent({ timeout: 100 }).catch(() => "")), 60);
    await page.clock.runFor(60000);
    assert.equal(loads(), 2);
    await context.close();
  },
};

try {
  const [line] = await once(server.stdout, "data", { signal: AbortSignal.timeout(10000) });
  const url = line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser = await engine.launch(engine === chromium ? { executablePath: process.env.CHROME_PATH, args: ["--enable-unsafe-swiftshader"] } : {});
  await Promise.all(Object.entries(scenarios).map(async ([name, run]) => {
    try { await run(url); } catch (error) { error.message = name + ": " + error.message; throw error; }
    console.log("✔ " + name);
  }));
} finally {
  await browser?.close();
  server.kill();
}
