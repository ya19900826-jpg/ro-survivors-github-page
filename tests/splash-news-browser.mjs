import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = fileURLToPath(new URL("../", import.meta.url));
const gameRoot = path.join(repo, "ro-survivors-frontend-2026-12-02");
const output = path.join(repo, "test-results/splash");
await mkdir(output, { recursive: true });
const release = JSON.parse(await readFile(path.join(gameRoot, "release.json"), "utf8"));
// 今日更新 lists the current release plus the archived ones from the same day.
const today = [release];
for (const entry of release.history ?? []) {
  if (!release.date || entry.date !== release.date) break;
  today.push(entry);
}
const prefix = "/ro-survivors-github-page/";
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff": "font/woff", ".woff2": "font/woff2", ".ogg": "audio/ogg", ".mp3": "audio/mpeg" };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://local").pathname);
    if (!pathname.startsWith(prefix)) throw new Error("outside fixture");
    let file = path.resolve(gameRoot, pathname.slice(prefix.length) || "index.html");
    if (!file.startsWith(gameRoot + path.sep)) throw new Error("outside fixture");
    if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
    const info = await stat(file);
    response.writeHead(200, {
      "Content-Type": mime[path.extname(file)] ?? "application/octet-stream",
      "Content-Length": info.size,
      "Cache-Control": pathname.startsWith(prefix + "assets/") ? "public,max-age=3600" : "no-store",
    });
    createReadStream(file).pipe(response);
  } catch { response.writeHead(404).end(); }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}${prefix}`;
const report = { errors: [], viewports: [] };
let browser;

async function ready(page) {
  await page.waitForFunction(() => document.querySelector("#news-btn")?.onclick
    && !document.querySelector("#sp-play").disabled
    && document.querySelector("#sp-today").getAttribute("aria-busy") === "false", undefined, { timeout: 120000 });
}

async function bounds(page) {
  return page.evaluate(() => {
    const rect = selector => {
      const box = document.querySelector(selector).getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom, right: box.right };
    };
    const body = document.querySelector(".sp-today-body");
    return {
      logo: rect(".sp-logo"), card: rect(".sp-card"), news: rect("#sp-today"), footer: rect(".sp-foot"),
      scroll: getComputedStyle(document.querySelector("#splash")).overflowY,
      bodyWidth: body.clientWidth, bodyScrollWidth: body.scrollWidth,
    };
  });
}

async function checkViewport(page, name, width, height) {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => document.querySelector("#splash").scrollTo(0, 0));
  await page.waitForTimeout(180);
  const box = await bounds(page);
  for (const item of [box.logo, box.card, box.news]) {
    assert.ok(item.x >= -1 && item.right <= width + 1, `${name}: content overflows horizontally ${JSON.stringify(item)}`);
  }
  assert.ok(box.bodyScrollWidth <= box.bodyWidth + 1, `${name}: news text overflows`);
  if (width > 1000) {
    assert.ok(box.logo.bottom <= box.news.y, `${name}: updates belong below the logo`);
    assert.ok(box.news.right < box.card.x, `${name}: updates cover the play window`);
    assert.ok(box.news.bottom < box.footer.y, `${name}: the copyright footer covers updates`);
    if (height > 800) {
      assert.ok(box.logo.y < height * .3, `${name}: the logo has not moved up`);
    }
  } else if (height > 560) {
    assert.ok(box.logo.bottom < box.card.y && box.card.bottom < box.news.y, `${name}: mobile task order changed`);
    assert.equal(box.scroll, "auto");
  } else {
    assert.ok(box.logo.right < box.card.x && box.card.bottom <= box.news.y && box.card.bottom <= height + 1,
      `${name}: landscape actions must clear the artwork and sit above the updates`);
    assert.equal(box.scroll, "auto");
  }
  assert.ok(box.footer.y >= Math.max(box.news.bottom, box.card.bottom), `${name}: the footer overlaps content`);
  if (box.scroll === "auto") {
    assert.equal(await page.locator(".sp-bg").evaluate(node => getComputedStyle(node).position), "fixed", `${name}: background scrolls away from the viewport`);
  }
  await page.locator("#sp-play").scrollIntoViewIfNeeded();
  assert.ok(await page.locator("#sp-play").evaluate(button => {
    const box = button.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest("#sp-play") === button;
  }), `${name}: the play button is covered`);
  await page.evaluate(() => document.querySelector("#splash").scrollTo(0, 0));
  await page.screenshot({ path: path.join(output, `after-${name}.png`) });
  report.viewports.push({ name, width, height, ...box });
}

try {
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true, args: ["--enable-unsafe-swiftshader"] });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block", locale: "zh-TW" });
  const page = await desktop.newPage();
  page.on("pageerror", error => report.errors.push(error.message));
  let mode = "delayed", requests = 0, resume;
  const gate = new Promise(resolve => { resume = resolve; });
  await page.route("**/release.json", async route => {
    requests++;
    assert.ok(new URL(route.request().url()).pathname === prefix + "release.json");
    if (mode === "delayed") await gate;
    if (mode === "missing") return route.fulfill({ status: 404, body: "" });
    const metadata = mode === "long" ? { ...release, version: "1.2.0-" + "long".repeat(15), changes: Array.from({ length: 12 }, (_, index) => `[新增] 長篇更新 ${index + 1}：` + "這段更新內容需要換行並能用鍵盤捲動閱讀。".repeat(5)) }
      : mode === "empty" ? { ...release, changes: [] } : release;
    return route.fulfill({ contentType: "application/json", headers: { "Cache-Control": "no-store" }, body: JSON.stringify(metadata) });
  });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#sp-today-more")?.onclick && !document.querySelector("#sp-play").disabled, undefined, { timeout: 120000 });
  assert.equal(await page.locator("#sp-today").getAttribute("aria-busy"), "true");
  assert.match(await page.locator("[data-sp-today-status]").innerText(), /正在讀取/);
  mode = "normal"; resume();
  await ready(page);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  assert.equal(await page.locator("[data-sp-today-meta]").innerText(), `${today.map(entry => entry.version).join("、")} — ${release.date}`);
  assert.equal(await page.locator(".sp-today-list li").count(), today.reduce((count, entry) => count + entry.changes.length, 0));
  assert.equal(requests, 1, "the preview and full history share one release request");
  const contrast = await page.evaluate(() => {
    const rgb = value => [...value.matchAll(/rgba?\(([^)]+)\)/g)].map(match => match[1].split(/[,/\s]+/).filter(Boolean).map(Number)).filter(color => color[3] === undefined || color[3] === 1);
    const light = color => color.slice(0, 3).map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    return ["#sp-today-title", "[data-sp-today-meta]", ".sp-today-body", ".sp-today-list strong", "#sp-today-more"].map(selector => {
      const node = document.querySelector(selector), foreground = rgb(getComputedStyle(node).color)[0];
      let colors = [];
      for (let parent = node; parent && !colors.length; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        colors = rgb(style.backgroundImage);
        if (!colors.length) colors = rgb(style.backgroundColor);
      }
      return { selector, minimum: Math.min(...colors.map(background => {
        const a = light(foreground), b = light(background);
        return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      })) };
    });
  });
  for (const result of contrast) assert.ok(result.minimum >= 4.5, `${result.selector}: contrast is ${result.minimum}`);
  report.contrast = contrast;
  report.loadingDoesNotBlockPlay = true;
  for (const [name, width, height] of [["desktop", 1440, 1000], ["wide", 1920, 1080], ["laptop", 1280, 720], ["tablet", 1024, 768]]) {
    await checkViewport(page, name, width, height);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator("#sp-today-more").focus();
  await page.keyboard.press("Enter");
  await page.locator("#news-popup:not(.hidden)").waitFor();
  assert.equal(await page.locator("#news-body h2").innerText(), `${release.version} — ${release.date}`);
  assert.equal(requests, 1);
  await page.keyboard.press("Escape");
  assert.ok(await page.locator("#news-popup").evaluate(node => node.classList.contains("hidden")));
  await page.locator(".sp-today-list li").first().click();
  assert.ok(await page.locator("#charselect").evaluate(node => node.classList.contains("hidden")));
  report.completeHistoryOpensByKeyboard = true;
  // Switch in game without reloading, with a non-Portuguese browser locale.
  const chooseLanguage = async name => {
    await page.locator(".sp-lang-btn").click();
    await page.locator(".sp-lang-list").getByText(name).click();
  };
  await chooseLanguage("Português (BR)");
  assert.equal(await page.locator("#sp-today").getAttribute("lang"), "pt-BR");
  assert.equal(await page.locator("#sp-today-title").innerText(), "Novidades de hoje");
  assert.equal(await page.locator("#sp-town").textContent(), "Portão Sul");
  if (release.translations?.["pt-BR"]) {
    assert.doesNotMatch(await page.locator("#sp-today").innerText(), /\p{Script=Han}/u);
    await page.locator("#sp-today-more").click();
    assert.equal(await page.locator("#news-body h3").innerText(), "Novidades");
    assert.doesNotMatch(await page.locator("#news-body").innerText(), /\p{Script=Han}/u);
    assert.equal(await page.locator("#news-body li").count(), release.changes.length);
    await page.keyboard.press("Escape");
  }
  await chooseLanguage("繁體中文");
  assert.equal(await page.locator("#sp-today-title").innerText(), "今日更新");
  assert.equal(requests, 1, "changing language reuses cached release data");
  for (const state of ["menu", "sp-updating", "sp-checking"]) {
    await page.evaluate(value => document.querySelector("#splash").classList.add(value), state);
    assert.equal(await page.locator("#sp-today").isVisible(), false, `preview leaks into ${state}`);
    await page.evaluate(value => document.querySelector("#splash").classList.remove(value), state);
  }
  await page.locator("#sp-play").click();
  await page.locator("#charselect").waitFor({ state: "visible" });
  assert.equal(await page.locator("#sp-today").isVisible(), false);
  report.characterSelectionHidesPreview = true;
  mode = "long";
  await page.reload({ waitUntil: "domcontentloaded" }); await ready(page);
  assert.ok(await page.locator(".sp-today-body").evaluate(node => node.scrollHeight > node.clientHeight));
  await page.locator(".sp-today-body").focus(); await page.keyboard.press("End");
  await page.waitForTimeout(100);
  assert.ok(await page.locator(".sp-today-body").evaluate(node => node.scrollTop > 0));
  report.longContentScrollsByKeyboard = true;
  for (const failure of ["missing", "empty"]) {
    mode = failure; await page.reload({ waitUntil: "domcontentloaded" }); await ready(page);
    assert.match(await page.locator("[data-sp-today-status]").innerText(), /重新整理/);
    assert.equal(await page.locator(".sp-today-list").isVisible(), false);
    await page.locator("#sp-today-more").click();
    await page.locator("#news-popup:not(.hidden)").waitFor();
    assert.match(await page.locator("#news-body h2").innerText(), /The Last Ride/);
  }
  report.unavailableNotesPreservePlayAndOriginalHistory = true;
  await desktop.close();
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", locale: "zh-TW", isMobile: true, hasTouch: true });
  const phone = await mobile.newPage();
  phone.on("pageerror", error => report.errors.push(error.message));
  await phone.goto(url, { waitUntil: "domcontentloaded" }); await ready(phone);
  await phone.evaluate(() => document.fonts.ready); await phone.waitForTimeout(800);
  for (const [name, width, height] of [["mobile", 390, 844], ["small-mobile", 360, 740], ["narrow-mobile", 320, 640], ["landscape", 844, 390], ["small-landscape", 640, 360]]) {
    await checkViewport(phone, name, width, height);
  }
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.locator("#sp-today").scrollIntoViewIfNeeded();
  await phone.screenshot({ path: path.join(output, "after-mobile-updates.png") });
  await phone.locator("#sp-today-more").tap();
  await phone.locator("#news-popup:not(.hidden)").waitFor();
  assert.equal(await phone.locator("#news-body h2").innerText(), `${release.version} — ${release.date}`);
  report.completeHistoryOpensByTouch = true;
  await phone.keyboard.press("Escape");
  await phone.locator("#sp-play").scrollIntoViewIfNeeded();
  await phone.locator("#sp-play").tap();
  await phone.locator("#charselect").waitFor({ state: "visible" });
  await phone.waitForFunction(() => document.querySelector("#splash").scrollTop === 0);
  assert.equal(await phone.locator("#sp-today").isVisible(), false);
  report.mobileStartResetsTitleScroll = true;
  await mobile.close();
  assert.deepEqual(report.errors, []);
  await writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(`Splash news passed: ${report.viewports.length} viewports, shared release data, loading/failure, keyboard/touch and title-screen lifecycle.`);
} finally {
  await browser?.close(); server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
