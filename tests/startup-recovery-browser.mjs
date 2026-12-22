import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

const game = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);

async function verifyModFailure(browser, url) {
  const context = await browser.newContext({ serviceWorkers: "allow", locale: "zh-TW" });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForFunction(() => navigator.serviceWorker.controller && !document.querySelector("#sp-town").disabled);
    // Only alter the temporary profile's shell. A real active controller is
    // needed to distinguish a normal retry from a destructive cache repair.
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const shell = await page.evaluate(async () => {
      const name = (await caches.keys()).find(key => key.startsWith("ro-shell-"));
      const cache = await caches.open(name);
      await cache.put("original-local.js", await cache.match("extensions/local.js"));
      return name;
    });
    const sample = 'import { fieldStudy } from "./examples/field-study.js";';
    for (const [source, message] of [
      [sample + 'export const localExtensions = [{...fieldStudy, soloWaves:[{stage:"prontera", wave:999, monster:"study_blob"}]}]', "Unknown solo wave"],
      ['export const localExtensions = [{id:"bad",apiVersion:1,requires:["missing"]}]', "Missing extension"],
      [sample + 'export const localExtensions = [{...fieldStudy, gearSources:{},gearDrops:{study_blob:[{id:9999999,rate:5}]}}]', "Unknown gear ID 9999999"],
      ['throw Error("broken extension import")', "broken extension import"],
    ]) {
      await page.evaluate(async ({name, source}) => {
        const cache = await caches.open(name);
        await cache.put("extensions/local.js", new Response(source, { headers: { "Content-Type": "text/javascript" } }));
      }, {name: shell, source});
      await page.reload();
      await page.waitForFunction(() => !document.getElementById("sp-town").disabled);
      const warning = page.locator("#extension-error");
      assert.equal(await warning.isVisible(), true);
      assert.ok((await warning.textContent()).includes(message));
      assert.equal(await page.locator("#sp-play").isEnabled(), true);
      assert.equal(await page.evaluate(async () => {
        const { extensions } = await import("./extensions/index.js");
        return extensions.ids.includes("pyramid") && !extensions.ids.includes("field-study")
          && extensions.translate("zh-TW", "Study Blob") === undefined;
      }), true);
    }
    assert.equal(await page.evaluate(async name => {
      const cache = await caches.open(name);
      const original = await cache.match("original-local.js");
      if (!original || !navigator.serviceWorker.controller) return false;
      await cache.put("extensions/local.js", original);
      return true;
    }, shell), true);
    await Promise.all([page.waitForEvent("domcontentloaded"), page.locator("#extension-error button").click()]);
    await page.waitForFunction(() => !document.getElementById("sp-town").disabled);
    assert.equal(await page.locator("#extension-error").count(), 0);
    assert.equal(await page.evaluate(async name => !!await caches.match("original-local.js", {cacheName: name}), shell), true);
    // Use the normal renderer with a real service worker. An otherwise valid
    // HTTP response can be corrupt, which is only visible at image decode.
    const repair = await page.evaluate(async () => {
      const { cL: scene } = await import("./build/soul_linker-JI7_ZzFw.js");
      const { requireSheets } = await import("./standalone-map-assets.js");
      const id = ["lunatic", "orc_hero", "osiris"].find(name => scene.sheetInfo(name)?.loaded === false);
      const sheet = scene.sheetInfo(id);
      const store = await caches.open((await caches.keys()).find(k => k.startsWith("ro-assets-")));
      const broken = new Response("invalid png", { headers: { "Content-Type": "image/png" } });
      await store.put(sheet.url, broken);
      let rejected = false;
      try { await requireSheets(scene, [id]); }
      catch (error) { rejected = error.message.includes("Missing battle sheets"); }
      await requireSheets(scene, [id]);
      const data = await (await store.match(sheet.url, { ignoreVary: true })).arrayBuffer();
      return { rejected, loaded: sheet.loaded, signature: [...new Uint8Array(data, 0, 4)] };
    });
    assert.deepEqual(repair, { rejected: true, loaded: true, signature: [137, 80, 78, 71] });
    // Damaged character files must not lock the player out of the plaza.
    const character = await page.evaluate(async () => {
      const { cL: scene, d4: compose } = await import("./build/soul_linker-JI7_ZzFw.js");
      const part = "assets/" + scene.manifest.characters.bodies.knight.f.json;
      const image = part.slice(0, part.lastIndexOf("/") + 1) + (await (await fetch(part)).json()).image;
      const store = await caches.open((await caches.keys()).find(k => k.startsWith("ro-assets-")));
      for (const url of [part, image]) await store.put(url, new Response("damaged"));
      const { body } = await compose("knight", { gender: "f", hair: 1, hairColor: 0, cloth: 0 });
      const repaired = await (await store.match(image, { ignoreVary: true })).arrayBuffer();
      return { frames: body.frames.length > 0, signature: [...new Uint8Array(repaired, 0, 4)] };
    });
    assert.deepEqual(character, { frames: true, signature: [137, 80, 78, 71] });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

async function verifyBattleRecovery(browser, url, index) {
  const context = await browser.newContext({ serviceWorkers: "block", locale: "zh-TW" });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("https://**", route => route.abort());
    const main = await readFile(new URL("build/main-B5fPZH1M.js", game), "utf8");
    await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({ contentType: "text/javascript", body: main + `
      window.launchTest = {
        async create() {
          Es.ticker.stop();
          Gt.hide();
          const hero = { ...OI("swordsman"), name: "Retry", id: "retry", slot: 0, job: "swordsman",
            look: {gender:"m", hair:1, hairColor:0, cloth:0}, record:II(), createdAt:Date.now(), level:1, jobLevel:1 };
          io(hero);
          await os(hero.id);
        },
        start() { Ws(); void Zi(st("retry"), undefined, An, "prontera"); },
        gate() { return enterStandaloneSouthGate("retry", () => {}); },
        returned: () => !!ce && !W && !X0,
        playing: () => W?.stageId === "prontera" && !X0,
      };` }));
    const manifest = JSON.parse(await readFile(new URL("assets/manifest.json", game)));
    const original = Object.values(manifest.str)[0];
    let pack;
    for (const {file} of index.battle.packs) {
      const data = JSON.parse(gunzipSync(await readFile(new URL("assets/" + file, game))));
      if (Object.hasOwn(data, original)) pack = file;
    }
    assert.ok(pack);
    for (const file of [pack, original]) {
      await page.route("**/assets/" + file, route => route.fulfill({ status: 503, body: "offline" }), { times: 2 });
    }
    await page.goto(url);
    await page.waitForFunction(() => window.launchTest && !document.querySelector("#sp-town").disabled);
    const samples = await page.evaluate(async () => {
      const { SoundBank } = await import("./standalone-audio.js");
      const audio = new AudioContext();
      try {
        const buffer = await new SoundBank().load("assets/sounds/poring_move.wav", audio);
        return buffer?.length ?? 0;
      } finally { await audio.close(); }
    });
    assert.ok(samples > 0, "real native fetch and AudioContext must decode the file");
    const dialog = page.locator("#npc-dialog:not(.hidden)");
    // Two entries, each with one request and two automatic retries.
    await page.route("**/assets/maps/prontera_plaza/map.json", route => route.abort("timedout"), {times:6});
    await page.evaluate(() => { void launchTest.create(); });
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /廣場素材/);
    await dialog.getByRole("button", {name:"返回選角"}).click();
    await page.locator("#charselect:not(.hidden)").waitFor();
    await page.locator("#btn-play").click();
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /廣場素材/);
    await dialog.locator("button.primary").click();
    await page.waitForFunction(() => launchTest.returned());
    await page.locator("#loading").waitFor({state:"hidden"});
    for (const retry of [false, true]) {
      await page.evaluate(() => launchTest.start());
      await dialog.waitFor();
      assert.equal(await page.locator("#loading").isVisible(), false);
      assert.match(await dialog.innerText(), /戰鬥素材/);
      if (retry) {
        await dialog.locator("button.primary").click();
        await page.waitForFunction(() => launchTest.playing());
      } else {
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => launchTest.returned());
      }
      await page.locator("#loading").waitFor({state: "hidden"});
    }
    // A failed import() is cached by URL. The second attempt must make a real
    // request on the same page, without opening live multiplayer connections.
    await page.route("**/standalone-*-config.json", route => route.fulfill({json: {enabled: false}}));
    const imports = [];
    await page.route(/\/standalone-town\.js(?:\?.*)?$/, route => {
      imports.push(route.request().url());
      if (imports.length === 1) return route.fulfill({status:503, body:"offline"});
      return route.continue();
    });
    await page.evaluate(() => launchTest.gate());
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /無法開啟南門廣場/);
    await dialog.locator("button.primary").click();
    await page.evaluate(() => launchTest.gate());
    await page.locator("#south-gate-town").waitFor();
    assert.equal(imports.length, 2);
    assert.notEqual(imports[0], imports[1]);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

export async function verifyStartupRecovery(browser, url, index) {
  await verifyBattleRecovery(browser, url, index);
  await verifyModFailure(browser, url);
  console.log("Native audio, battle retry/return, town import retry and isolated MOD errors with an active offline cache passed");
}
