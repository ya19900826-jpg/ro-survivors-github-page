import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { arch, cpus, platform } from "node:os";
import { chromium } from "playwright";

const root = new URL("../", import.meta.url);
const mainPath = "ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js";
const enginePath = "ro-survivors-frontend-2026-12-02/build/soul_linker-JI7_ZzFw.js";
const main = await readFile(new URL(mainPath, root), "utf8");
const benchmark = process.argv.includes("--bench");
const baseline = process.env.RO_COLLISION_BASELINE;
if (baseline) assert.match(baseline, /^[a-f0-9]{7,40}$/);
const previous = path => execFileSync("git", ["show", baseline + ":" + path],
  { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
const oldMain = baseline ? previous(mainPath) : main;
const oldEngine = baseline ? previous(enginePath) : null;
const rounds = benchmark ? Number(process.env.RO_COLLISION_ROUNDS ?? 5) : 1;
assert.ok(Number.isSafeInteger(rounds) && rounds > 0);
const counts = benchmark ? [1, 10, 30, 59, 60, 100, 300, 500, 1000] : [1, 10, 59, 60, 300];
const frames = benchmark ? 600 : 240;
const server = spawn("python3", ["serve_local.py", "--port", "0", "--no-browser"],
  { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
let browser;
try {
  const [line] = await once(server.stdout, "data", { signal: AbortSignal.timeout(10000) });
  const url = line.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--enable-unsafe-swiftshader"] });

  async function createPage(mode) {
    const page = await browser.newPage({ serviceWorkers: "block", locale: "zh-TW" });
    const errors = [], requests = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (request.url().endsWith("/collision.wasm")) requests.push(request.url()); });
    await page.route("https://**", route => route.abort());
    if (mode === "unsupported") await page.addInitScript(() => { globalThis.WebAssembly = undefined; });
    if (mode === "fallback") await page.route("**/collision.wasm", route => route.fulfill({ status: 503 }));
    if (mode === "before") await page.route("**/build/soul_linker-JI7_ZzFw.js", route =>
      route.fulfill({ contentType: "text/javascript", body: oldEngine }));
    const source = mode === "before" ? oldMain : main;
    // Use the exact game entry point. Only the seed and observation code
    // are injected in the temporary browser context, never in shipped files.
    // Seed the battle entry without replacing the constructor chosen for this stage.
    const anchor = "sw(Gk()),W=new ";
    assert.equal(source.split(anchor).length, 2);
    const body = source.replace(anchor, "sw(1234567),W=new ") + `
    window.collisionTest = {
      ready() {
        Es.ticker.stop();
        Gt.hide();
        const job = "knight";
        io({ ...OI(job), id:"bench", name:"Bench", slot:0, job, promotion:job,
          look:{gender:"m",hair:1,hairColor:0,cloth:0}, record:II(), createdAt:1, level:60, jobLevel:50 });
      },
      async start() {
        cl();
        await Zi(st("bench"), undefined, { ...An, bank:1 }, "prontera");
        await W.world3d.whenReady();
      },
      compiled() { return !!collisionLoader.module; },
      setup(count) {
        W.god = true;
        W.spawn = () => {}; // Keep even a single-enemy battle at its requested size.
        const side = Math.ceil(Math.sqrt(count));
        for (let i=0; i<count; i++) {
          const x = W.player.x + ((i % side) - side / 2) * 38;
          const y = W.player.y + (Math.floor(i / side) - side / 2) * 38;
          const enemy = W.spawnEnemy("poring", 1, false, {x,y});
          enemy.hp = enemy.maxHp = 1e9;
        }
      },
      run(frames) {
        const game = W, hashes = [], timing = {};
        const tick = () => { game.state = "playing"; game.tick(1/60); };
        for (let i=0;i<119;i++) tick();
        // Probe one real combat tick, before any timings or isolated grid calls.
        const kernel = game.enemyCollisions, grid = kernel?.grid, api = grid?.api;
        let rustCalls = 0;
        if (api) grid.api = { ...api, separate(slot) {
          const ok = api.separate(slot);
          if (ok) rustCalls++;
          return ok;
        }};
        try { tick(); } finally { if (api) grid.api = api; }
        const startCount = game.enemies.length;
        const plainPositions = game.enemies.every(enemy => ["x","y"].every(key =>
          Object.getOwnPropertyDescriptor(enemy, key)?.writable === true));
        for (const speed of [1, 3, 5]) {
          let elapsed = 0;
          for (let n=0; n<frames; n+=60) {
            const start = performance.now();
            for (let i=0; i<60; i+=speed) {
              game.state = "playing";
              game.advance(speed/60);
            }
            elapsed += performance.now()-start;
            hashes.push(game.stateHash());
          }
          timing[speed === 1 ? "tickMs" : "advance" + speed + "Ms"] = elapsed * speed / frames;
        }
        const active = !!game.enemyCollisions?.active;
        // Same live body layout, but just grid + separation (including copies).
        const list = game.enemies;
        const simulate = () => {
          if (kernel) kernel.build(game); else game.buildSeparation();
          for (let i=0; i<list.length; i++) {
            const enemy = list[i];
            if (enemy.dead) continue;
            if (kernel) kernel.separate(game,i,enemy); else game.separate(enemy);
          }
        };
        if (!list.length) throw Error("Collision test unexpectedly lost all enemies");
        const steps = Math.max(200, Math.ceil(20000 / list.length));
        for(let i=0; i<30; i++) simulate();
        const start = performance.now();
        for(let i=0; i<steps; i++) simulate();
        const collisionMs = (performance.now()-start)/steps;
        hashes.push(game.stateHash());
        return { startCount, endCount:list.length, ticks:game.ticks, active, failed:!!kernel?.failed,
          rustCalls, plainPositions, hashes, collisionMs, ...timing };
      }
    };`;
    await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({contentType:"text/javascript",body}));
    await page.goto(mode === "disabled" ? url + "?collision=js" : url);
    await page.waitForFunction(() => window.collisionTest && !document.getElementById("sp-town").disabled);
    assert.equal(requests.length, 0, "WASM must not delay the splash screen");
    await page.evaluate(() => collisionTest.ready());
    return {
      async sample(count) {
        // Let the shipped battle entry trigger the request. Calling preload
        // from the test would hide a missing production load.
        await page.evaluate(() => collisionTest.start());
        if (mode === "wasm") await page.waitForFunction(() => collisionTest.compiled());
        await page.evaluate(n => collisionTest.setup(n), count);
        const result = await page.evaluate(n => collisionTest.run(n), frames);
        assert.equal(result.startCount, count);
        assert.equal(result.endCount, count);
        assert.equal(result.ticks, frames * 3 + 120);
        assert.ok(!result.failed);
        const label = mode + " at " + count;
        assert.equal(result.rustCalls > 0, mode === "wasm", label + " Rust separation during combat");
        assert.equal(result.active, mode === "wasm", label + " backend");
        if (mode !== "wasm") assert.ok(result.plainPositions, label + " plain JS coordinates");
        assert.deepEqual(errors, []);
        assert.equal(requests.length, mode === "wasm" || mode === "fallback" ? 1 : 0);
        return result;
      },
    };
  }

  const control = baseline ? "before" : "fallback";
  const pages = { [control]: await createPage(control), wasm: await createPage("wasm") };
  const samples = [];
  const median = list => {
    list.sort((a,b) => a-b);
    const mid = Math.floor(list.length / 2);
    return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
  };
  const report = { baseline: baseline ?? "bundled JS fallback", chromium: browser.version(), platform: platform(),
    cpu: cpus()[0].model, arch: arch(), rounds, frames, samples, summary: [] };
  for (const count of counts) {
    const values = [];
    for (let i = 0; i < rounds; i++) {
      const row = { count, round: i + 1 };
      for (const key of i % 2 ? ["wasm", control] : [control, "wasm"]) row[key] = await pages[key].sample(count);
      assert.deepEqual(row.wasm.hashes, row[control].hashes, "combat diverged at " + count);
      values.push(row);
      samples.push(row);
    }
    const summary = { count };
    for (const metric of ["collisionMs", "tickMs", "advance3Ms", "advance5Ms"]) {
      const js = median(values.map(row => row[control][metric]));
      const wasm = median(values.map(row => row.wasm[metric]));
      summary[metric] = { js, wasm, savingPct: (1 - wasm/js) * 100 };
    }
    console.log(JSON.stringify(summary));
    report.summary.push(summary);
  }
  if (!benchmark) {
    for (const [mode, count] of [["disabled", 300], ["unsupported", 1]]) {
      const page = await createPage(mode);
      const js = await page.sample(count);
      assert.deepEqual(js.hashes, samples.find(row => row.count === count).wasm.hashes);
      console.log(mode + " mode skipped the WASM fetch and matched the Rust battle (" + count + ")");
    }

    // Verify first-install and offline behavior with the unmodified production
    // entry. Unlike the instrumented pages above, let the real worker control it.
    const pwa = await browser.newPage({serviceWorkers:"allow"});
    await pwa.goto(url);
    await pwa.waitForFunction(() => navigator.serviceWorker.controller && !document.querySelector("#sp-town").disabled);
    const cached = () => caches.match("build/collision.wasm", {ignoreVary:true}).then(Boolean);
    const compile = async () => {
      const { collisionLoader, WasmGrid } = await import("./standalone-collision.js");
      const grid = new WasmGrid(await collisionLoader.preload());
      return grid.build([]);
    };
    assert.equal(await pwa.evaluate(cached), false);
    // Simulate a previous version caching a truncated HTTP 200. The first
    // request must evict it, recover online, then support an offline reload.
    await pwa.evaluate(async () => {
      const name = (await caches.keys()).find(key => key.startsWith("ro-shell-"));
      await (await caches.open(name)).put("build/collision.wasm", new Response("truncated"));
    });
    assert.equal(await pwa.evaluate(compile), true);
    const expectedSize = (await readFile(new URL("../ro-survivors-frontend-2026-12-02/build/collision.wasm", import.meta.url))).byteLength;
    assert.equal(await pwa.evaluate(async () =>
      (await (await caches.match("build/collision.wasm", {ignoreVary:true})).arrayBuffer()).byteLength), expectedSize);
    await pwa.context().setOffline(true);
    await pwa.reload();
    await pwa.waitForFunction(() => !document.querySelector("#sp-town").disabled);
    assert.equal(await pwa.evaluate(compile), true);
    console.log("PWA: damaged module repaired online and reused on offline reload");
  }
  if (benchmark) {
    await mkdir(new URL("test-results/",root),{recursive:true});
    await writeFile(new URL("test-results/collision-bench.json",root), JSON.stringify(report,null,2)+"\n");
  }
} finally {
  await browser?.close();
  server.kill();
}
