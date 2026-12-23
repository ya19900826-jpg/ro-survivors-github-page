import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], {
  cwd: fileURLToPath(new URL("../", import.meta.url)),
});
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Local server did not start")), 10000);
    server.stdout.on("data", chunk => {
      const url = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
      if (url) { clearTimeout(timer); resolve(url); }
    });
    server.once("error", error => { clearTimeout(timer); reject(error); });
  });
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({
    ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 }, locale: "zh-TW", serviceWorkers: "block",
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    const path = new URL(response.url()).pathname;
    if (response.status() >= 400 && path.includes("/assets/")) errors.push(path);
  });
  await page.route("https://**", route => route.abort());
  await page.goto(url, { waitUntil:"domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#sp-play")?.disabled === false, null, { timeout:120000 });
  assert.deepEqual(await page.evaluate(()=>performance.getEntriesByType("resource")
    .filter(entry=>entry.name.includes("/standalone-wiki")).map(entry=>entry.name)),[]);
  const open = async () => {
    await page.click("#wiki-btn");
    await page.waitForSelector("#wiki:not(.hidden)");
    await page.waitForSelector("#wk-search:enabled");
  };
  // A slow first download must not reopen the guide after the reader left.
  const {promise:request,resolve:intercept} = Promise.withResolvers();
  await page.route("**/standalone-wiki-library.js",intercept,{times:1});
  await page.click("#wiki-btn");
  const pending = await request;
  assert.ok(await page.locator("#wk-search").isDisabled());
  await page.click("#wk-close");
  await pending.continue();
  await page.waitForFunction(()=>performance.getEntriesByType("resource")
    .some(entry=>entry.name.endsWith("/standalone-wiki-library.js")));
  assert.ok(await page.locator("#wiki").isHidden());
  await open();
  page.setDefaultTimeout(8000);
  const detail = page.locator("#wk-detail");
  const search = page.locator("#wk-search");
  const back = () => page.click("#wk-back");
  const chapter = id => page.click(`#wk-nav [data-sec="${id}"]`);
  const ids = await page.locator("#wk-nav [data-sec]").evaluateAll(nodes=>nodes.map(el=>el.dataset.sec));
  assert.equal(new Set(ids).size,33);
  assert.ok(!ids.includes("knights"));
  assert.equal(await page.locator('#wk-select option[value="knights"]').count(),0);
  assert.equal(await detail.locator(".wk-featured button").count(),3);
  assert.equal(await detail.locator(".wk-directory button").count(),ids.length-1);
  const contents = new Map(), links = [];
  for (const id of ids) {
    await chapter(id);
    if (id==="talents") {
      await detail.locator("[data-pane-tab]").evaluateAll(buttons=>buttons.forEach(button=>button.click()));
      const talentIds = await detail.locator(".wk-talent").evaluateAll(nodes=>nodes.map(el=>el.dataset.wkKey.split(":")[1]));
      assert.equal(new Set(talentIds).size,1569);
    }
    const result = await detail.evaluate(el=>({
      text:el.textContent,
      overflow:el.scrollWidth-el.clientWidth,
      targets:[...el.querySelectorAll("[data-wk-key]")].flatMap(node=>node.dataset.wkKey.split(" ")),
      links:[...el.querySelectorAll("[data-wk-go]")].map(node=>[node.dataset.wkGo,node.dataset.target]),
    }));
    assert.ok(result.text.length > 60, id);
    assert.doesNotMatch(result.text,/undefined|NaN|\[object Object\]|Need\/Greed|開發中/,id);
    assert.ok(result.overflow <= 1,id);
    contents.set(id,new Set(result.targets));
    for (const [to,key] of result.links) links.push({id,to,key});
    if (id==="skills") {
      assert.equal(await detail.locator("[data-pane-tab]").count(),24);
      assert.equal(await detail.locator(".wk-advanced").count(),78);
      for (const skill of ["storm_gust","lord_of_vermilion","meteor_storm"]) {
        const desc = await detail.locator(`[data-wk-key="wizard-${skill}"] .wk-skill-desc`).textContent();
        assert.match(desc,/每一擊.*所有敵人/);
        assert.doesNotMatch(desc,/隨機落在/);
      }
    }
    if (id==="news") {
      const tables = detail.locator(".wk-table");
      assert.equal(await tables.nth(0).locator("tbody tr").count(),31);
      assert.match(await tables.nth(0).innerText(),/螺旋擊刺\s+18\s+45\.9\s+×2\.55/);
      assert.equal(await tables.nth(1).locator("tbody tr").count(),12);
    }
    if (id==="more") assert.ok(await detail.locator(".wk-ach").count() >= 158);
    if (id==="stages") {
      assert.equal(await detail.locator(".wk-map").count(),22);
      const hall = detail.locator('[data-wk-key="gl_knt01"]');
      assert.equal(await hall.count(),1);
      assert.match(await hall.innerText(),/闇●獵人.*GS 580/);
      assert.deepEqual(await hall.locator(".wk-spawn time").allTextContents(),["3:00","6:00","9:00"]);
      assert.match(await hall.innerText(),/4:30.*20%.*愛麗絲女僕.*1%/);
      assert.equal(await hall.getAttribute("data-party"),"true");
      assert.equal(await hall.getAttribute("data-quick"),"true");
      const lake = await detail.locator('[data-wk-key="abyss_03"]').innerText();
      for (const text of ["大型遠征 1～5 人","簡單／標準／困難 · 1～3 倍速","1 樓","3 樓","會掉寶"]) assert.ok(lake.includes(text),text);
      const prison = detail.locator('[data-wk-key="gl_prison1"]');
      assert.match(await prison.innerText(),/迷幻之王.*GS 610/);
      assert.deepEqual(await prison.locator(".wk-spawn time").allTextContents(),["3:00","6:00","9:00"]);
      assert.equal(await prison.getAttribute("data-party"),"true");
      assert.equal(await prison.getAttribute("data-quick"),"true");
      assert.match(await detail.locator('[data-wk-key="clock_tower"]').innerText(),/GS 520/);
      assert.equal(await detail.locator('[data-wk-key="sewer"]').getAttribute("data-party"),"true");
      assert.equal(await detail.locator('[data-wk-key="sewer"]').getAttribute("data-quick"),"false");
    }
    if (id==="monsters") {
      assert.ok(result.targets.includes("maya") && result.targets.length>=200);
      assert.match(result.text,/單人預設 HP/);
    }
    if (id==="cards") assert.ok(result.targets.length>=158);
    if (id==="stats") {
      const output = detail.locator("#wk-calc-out");
      const before = await output.innerText();
      await detail.locator('input[id^="wk-s-"]').first().press("ArrowRight");
      assert.notEqual(await output.innerText(),before);
    }
  }
  const broken = links.filter(({to,key}) => !contents.has(to) || (key && !contents.get(to).has(key)));
  assert.deepEqual(broken,[]);
  console.log(`Wiki links verified: ${ids.length} chapters, ${links.length} links, ${contents.get("monsters").size} monsters`);

  // The hall uses the same atlas card and bestiary links as the other expeditions.
  await search.fill("古城騎士團 1 樓");
  await search.press("Enter");
  const hallCard = detail.locator('.wk-map[data-wk-key="gl_knt01"]');
  assert.ok(await detail.locator('.wk-atlas .wk-map.wk-found[data-wk-key="gl_knt01"]').isVisible());
  await hallCard.locator('[data-target="dark_illusion"]').click();
  const boss = detail.locator('.wk-creature.wk-found');
  assert.match(await boss.innerText(),/十字槍陣/);
  await boss.locator('[data-target="4169"]').click();
  assert.match(await detail.locator(".wk-card.wk-found").innerText(),/迷幻之王/);
  await back();
  await back();
  await hallCard.locator('[data-target="alice-guide"]').click();
  assert.match(await detail.locator(".wk-found").innerText(),/親密度達 910.*愛麗莎.*250/);
  await detail.locator('[data-target="aliza"]').click();
  assert.match(await detail.locator(".wk-found").innerText(),/愛麗莎/);
  await back();
  await detail.locator('.wk-found [data-target="gl_knt01"]').click();
  assert.ok(await detail.locator(".wk-map.wk-found").isVisible());
  await chapter("skills");
  await detail.locator('[data-target="skill-upgrades"]').click();
  assert.deepEqual(await detail.locator(".wk-found tbody tr:last-child td").allTextContents(),["10","+25%","+50%"]);
  await detail.locator('[data-target="wizard-storm_gust"]').click();
  assert.ok(await detail.locator('[data-pane="wizard"].on .wk-found').isVisible());

  // Search must reveal the row on its own hidden tab, then restore the query.
  for (const [query,tab] of [["螺旋擊刺","knight"],["卡崙卡片","accessory"],["分身術","ninja"]]) {
    await search.fill(query);
    await search.press("Enter");
    const hit = detail.locator(`[data-pane="${tab}"].on .wk-found`);
    assert.equal(await hit.locator("mark").first().innerText(),query);
    if (tab==="knight") {
      await hit.locator('[data-wk-go="talents"]').click();
      assert.match(await detail.locator(".wk-talent.wk-found").innerText(),/螺旋擊刺/);
      await back();
      assert.ok(await hit.isVisible());
    }
    await back();
    assert.equal(await search.inputValue(),query);
    await back();
  }
  await search.fill("十字槍陣");
  await search.press("Enter");
  assert.match(await detail.locator(".wk-found").innerText(),/迷幻之王/);
  await back();
  await back();
  await search.fill("單手劍使用熟練度");
  await search.press("Enter");
  assert.match(await detail.locator(".wk-talent.wk-found").innerText(),/Lv 5/);
  await back();
  await back();
  await search.fill("闇●騎士 ×10");
  await search.press("Enter");
  assert.ok(await detail.locator("details[open] .wk-found").isVisible());
  await back();
  await back();

  await chapter("monsters");
  await detail.locator('[data-wk-key="poring"] [data-wk-go="cards"]').click();
  const found = detail.locator(".wk-card.wk-found");
  assert.match(await found.innerText(),/波利卡片/);
  await found.locator('[data-wk-go="stages"]').first().click();
  assert.match(await detail.locator(".wk-found").innerText(),/普隆德拉原野/);
  await back();
  assert.ok(await found.isVisible());

  await search.fill("卡");
  await page.click("#wk-next");
  const count = await detail.locator(".wk-result").count();
  await detail.locator(".wk-result").last().click();
  await back();
  assert.equal(await detail.locator(".wk-result").count(),count);
  assert.ok(await detail.evaluate(el=>el.scrollTop>0));
  await search.fill("<img src=x onerror=alert(1)>");
  await page.waitForFunction(()=>document.querySelector("#wk-status").textContent.endsWith("· 0"));
  assert.equal(await detail.locator('img[src=x]').count(),0);
  await back();

  await page.setViewportSize({width:375,height:812});
  for (const id of ids) {
    await page.selectOption("#wk-select",id);
    assert.ok(await detail.evaluate(el=>el.scrollWidth<=el.clientWidth+1),id);
  }
  await page.selectOption("#wk-select","stages");
  await detail.getByRole("button",{name:"快速組隊",exact:true}).click();
  assert.equal(await detail.locator('.wk-map[data-quick="false"]:visible').count(),0);
  await hallCard.locator('[data-target="dark_illusion"]').click();
  assert.match(await boss.innerText(),/迷幻之王/);
  await back();
  assert.equal(await detail.locator('[data-filter][aria-pressed=true]').innerText(),"快速組隊");
  await page.click("#wk-close");
  await page.waitForSelector("#wiki.hidden",{state:"attached"});
  await open();
  await page.keyboard.press("Escape");
  await page.waitForSelector("#wiki.hidden",{state:"attached"});
  await page.setViewportSize({width:1280,height:900});
  await page.click(".sp-lang-btn");
  await page.click('#sp-lang [data-lang="en"]');
  await open();
  await chapter("stages");
  assert.match(await hallCard.innerText(),/Dark Hunter/);
  await hallCard.locator('[data-target="alice-guide"]').click();
  assert.match(await detail.locator(".wk-found").innerText(),/Alice and Aliza/i);
  await chapter("run");
  assert.equal(await detail.getByText("Difficulty settings",{exact:true}).count(),1);
  await search.fill("timeholder");
  await search.press("Enter");
  assert.match(await detail.locator(".wk-found").innerText(),/Timeholder/i);
  await page.click("#wk-close");
  await page.waitForSelector("#wiki.hidden",{state:"attached"});
  assert.deepEqual(errors,[]);
  console.log("Wiki navigation, search, filters, calculator, mobile layout and language changes passed");
} finally {
  await browser?.close();
  server.kill();
}
