import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { decodeSaveCode } from "../ro-survivors-frontend-2026-12-02/save-code.js";

const root = new URL("../", import.meta.url);
const results = fileURLToPath(new URL("test-results/save-transfer/", root));
await mkdir(results, { recursive: true });
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: fileURLToPath(root) });
const chars = "ro-survivors.characters.v1";
const account = "ro-survivors.account.v1";
const mail = "ro-survivors.mail.v1";
let browser, page;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Server startup timeout")), 15000);
    server.stdout.on("data", chunk => {
      const match = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once("error", reject);
  });
  browser = await chromium.launch({headless: true, args: ["--enable-unsafe-swiftshader"]});
  const context = await browser.newContext({locale: "zh-TW", viewport: {width: 1200, height: 850}, serviceWorkers: "block", reducedMotion: "reduce"});
  await context.addInitScript(() => {
    localStorage.setItem("ro-survivors:settings", JSON.stringify({lang:"zh-TW", muted:true}));
    // Keep all clipboard writes inside this isolated page.
    Object.defineProperty(navigator, "clipboard", {value: {writeText: async text => { window.written = text; }}});
  });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  // The normal title only loads startup assets. Keep its real asset loader
  // so save verification exercises the same paths as a new player.
  const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", root), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({contentType: "text/javascript", body: main + `
    import {progressStorage as fixtureStorage} from "../save-storage.js";
    window.testProgress = fixtureStorage;
    window.makeSaveFixture = () => {
      io({...OI('swordsman'),id:'history-1',name:'劍士菲爾',job:'swordsman',slot:0,
        look:{gender:'m',hair:1,hairColor:0,cloth:0},record:II(),createdAt:Date.now(),level:12,jobLevel:8});
      window.dispatchEvent(new Event('ro-local-save-imported'));
    };`}));
  const click = selector => page.locator(selector).click();
  const confirm = () => click("#npc-options .primary");
  const close = () => click("#npc-options button:first-of-type");
  const enter = async () => {
    await page.goto(url, {waitUntil:"domcontentloaded"});
    await page.waitForFunction(() => window.makeSaveFixture && !document.querySelector("#sp-play").disabled, null, {timeout:60000});
    await click("#sp-play");
    await page.locator("#charselect:not(.hidden)").waitFor();
  };
  const current = () => page.evaluate(key => JSON.parse(window.testProgress.getItem(key))[0].level, chars);
  const setLevel = level => page.evaluate(([key, level]) => {
    const list = JSON.parse(window.testProgress.getItem(key));
    list[0].level = level;
    window.testProgress.setItem(key, JSON.stringify(list));
  }, [chars,level]);
  const history = async () => {
    await click("#save-history");
    await page.locator("#save-history-backup:enabled").waitFor();
    return page.locator(".save-history-row").allTextContents();
  };
  const manual = async () => {
    await click("#save-history-backup");
    await page.locator(".save-status").filter({hasText:"已備份"}).waitFor();
    await page.locator("#save-history-backup:enabled").waitFor();
  };
  const preview = index => page.locator(".save-history-row").nth(index).getByRole("button", {name:"預覽", exact:true}).click();
  const restored = async () => {
    await page.locator("#npc-options").getByRole("button", {name:"讀取存檔", exact:true}).click();
    await page.locator("#npc-text").filter({hasText:"已還原存檔"}).waitFor();
    await close();
  };
  const checkTitleButtons = async () => {
    const visible = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const title = rect(".select-window > .ro-title");
      const label = rect(".select-window > .ro-title span");
      const copy = rect("#save-copy-code"), paste = rect("#save-paste-code");
      const files = rect("#save-transfer-actions");
      return label.right <= copy.left && copy.right < paste.left && paste.right <= title.right
        && copy.top >= title.top && paste.bottom <= title.bottom && paste.bottom <= files.top
        && [...document.querySelectorAll("#save-transfer-actions button")].every(button => {
          const box = button.getBoundingClientRect();
          return !box.width || (box.top === rect("#save-export").top && box.right <= files.right);
        });
    });
    assert.ok(visible, "code buttons must fit beside the title above a single row of file actions");
  };
  await enter();
  await page.evaluate(() => window.makeSaveFixture());
  await page.evaluate(key => window.testProgress.setItem(key, JSON.stringify({welcome:"read",festival:"deleted"})), mail);
  await checkTitleButtons();
  await page.screenshot({path:results+"/select.png"});
  assert.deepEqual(await history(), []);
  await manual();
  await manual();
  assert.equal(await page.locator(".save-history-row").count(), 1);
  await close();
  await click("#save-export");
  const file = page.waitForEvent("download");
  await confirm();
  const original = JSON.parse(await readFile(await (await file).path(), "utf8"));
  assert.equal(original.data[chars][0].level, 12);
  assert.deepEqual(original.data[mail], {welcome:"read",festival:"deleted"});
  const downloads = [];
  page.on("download", item => downloads.push(item.suggestedFilename()));
  const confirmImport = async previousLevel => {
    const before = downloads.length;
    await confirm();
    await page.locator("#npc-text").filter({hasText:"存檔已匯入"}).waitFor();
    const link = page.getByRole("link", {name:"下載原有存檔備份", exact:true});
    await link.waitFor();
    assert.equal(downloads.length, before, "import must not automatically download a backup");
    const [backup] = await Promise.all([page.waitForEvent("download"), link.click()]);
    assert.match(backup.suggestedFilename(), /^ro-survivors-backup-.*\.json$/);
    assert.equal(JSON.parse(await readFile(await backup.path(), "utf8")).data[chars][0].level, previousLevel);
    await close();
    assert.equal(downloads.length, before + 1, "only the manual download should occur");
  };
  await page.locator("#save-copy-code").press("Enter");
  assert.ok(await page.locator("#charselect").isVisible());
  const area = page.locator(".save-code-text");
  await area.waitFor();
  assert.match(await area.inputValue(), /^ROS1-/);
  assert.deepEqual(JSON.parse(await decodeSaveCode(await area.inputValue())).data, original.data);
  await page.locator(".save-code-option select").nth(0).selectOption("dense");
  await click(".save-copy-actions .primary");
  const code = await page.evaluate(() => window.written);
  assert.match(code, /^ROS1Z-/);
  assert.deepEqual(JSON.parse(await decodeSaveCode(code)).data, original.data);
  await page.screenshot({path:results+"/copy.png"});
  await close();

  await setLevel(15);
  await page.evaluate(key => window.testProgress.removeItem(key), mail);
  await click("#save-paste-code");
  await area.fill("not a code");
  await click(".save-panel button.primary");
  await page.locator(".save-warning").filter({hasText:"無效"}).waitFor();
  assert.equal(await current(), 15);
  await area.fill(code);
  await click(".save-panel button.primary");
  await page.locator("#npc-options .primary").waitFor();
  assert.equal(await current(), 15);
  assert.equal(await page.locator("#npc-options .primary").evaluate(el => el === document.activeElement), false);
  await close();
  assert.equal((await history()).length, 1, "opening, exporting and cancelling do not rotate backups");
  await close();
  await click("#save-paste-code");
  await area.fill(code);
  await click(".save-panel button.primary");
  await page.locator("#npc-options .primary").waitFor();
  await confirmImport(15);
  assert.equal(await current(), 12);
  assert.deepEqual(await page.evaluate(key => JSON.parse(window.testProgress.getItem(key)), mail), original.data[mail]);
  assert.match((await history())[0], /匯入前.*Lv.15/);
  await close();

  await setLevel(18);
  const loadFile = async save => {
    await page.locator("#save-import-file").setInputFiles({
      name: "test.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(save))
    });
  };
  await loadFile({...original, data:{...original.data, invalid:1}});
  await page.locator("#npc-text").filter({hasText:"相容"}).waitFor();
  await close();
  await loadFile({...original, data:{...original.data, [mail]:{notice:"invalid"}}});
  await page.locator("#npc-text").filter({hasText:"相容"}).waitFor();
  await close();
  const otherJob = structuredClone(original);
  otherJob.data[chars][0].job = "fork-only-job";
  await loadFile(otherJob);
  await page.locator("#npc-text").filter({hasText:"相容"}).waitFor();
  assert.equal(await page.locator("#npc-text a").count(), 0, "unsupported jobs fail before backup");
  await close();
  assert.equal((await history()).length, 2);
  await close();
  await loadFile(original);
  await confirmImport(18);
  assert.equal(await current(), 12);
  assert.match((await history())[0], /匯入前.*Lv.18/);
  await close();
  await setLevel(23);
  await history();
  await manual();
  await close();
  await enter();
  const rows = await history();
  assert.deepEqual(rows.map(text => Number(text.match(/Lv\.(\d+)/)[1])), [23,18,15]);
  await page.screenshot({path:results+"/history.png", animations:"disabled"});
  await page.setViewportSize({width:390,height:770});
  await page.screenshot({path:results+"/history-mobile.png", animations:"disabled"});
  await preview(2);
  assert.match(await page.locator("#npc-text").innerText(), /Lv 15/);
  assert.match(await page.locator("#npc-text .save-warning").innerText(), /先將目前進度存入「存檔紀錄」/);
  assert.equal(await current(), 23, "preview must not load the selected save");
  await close();
  assert.equal(await current(), 23, "returning from the preview keeps the current save");
  await preview(2);
  await restored();
  assert.equal(await current(), 15);
  assert.match((await history())[0], /還原前.*Lv.23/);
  await preview(0);
  await restored();
  assert.equal(await current(), 23);
  await checkTitleButtons();
  await page.screenshot({path:results+"/select-mobile.png"});
  await page.setViewportSize({width:320,height:640});
  await checkTitleButtons();
  await page.screenshot({path:results+"/select-small.png"});
  await page.setViewportSize({width:390,height:770});

  // A failed database transaction must leave active progress and history alone.
  const before = await history();
  await preview(0);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function() {
      IDBObjectStore.prototype.put = put;
      this.transaction.abort();
    };
  });
  await confirm();
  await page.locator("#npc-text").filter({hasText:"未變更"}).waitFor();
  await close();
  assert.equal(await current(), 23);
  assert.deepEqual(await history(), before);
  await close();
  // A corrupt active save should still allow recovery.
  await page.evaluate(key => window.testProgress.setItem(key, "{"), account);
  await history();
  await preview(0);
  await restored();
  assert.equal(await current(), 15);
  assert.match((await history())[0], /資料損毀/);
  await close();
  await page.setViewportSize({width:740,height:360});
  await click("#save-copy-code");
  await area.waitFor();
  await page.screenshot({path:results+"/copy-wide.png"});
  await close();
  // Exercise the live split controls, including a denied clipboard write.
  await page.evaluate(key => {
    const stash = JSON.parse(window.testProgress.getItem(key));
    stash.unlocks = Array.from({length:250}, () => crypto.randomUUID());
    window.testProgress.setItem(key, JSON.stringify(stash));
    navigator.clipboard.writeText = async () => { throw Error("denied"); };
  }, account);
  await click("#save-copy-code");
  await page.locator(".save-code-option select").nth(1).selectOption("2000");
  await click(".save-copy-actions button:not(.primary)");
  await page.locator(".save-warning").filter({hasText:"手動複製"}).waitFor();
  const parts = (await area.inputValue()).split("\n");
  assert.ok(parts.length > 1 && parts.every(part => part.length <= 2000));
  await page.locator(".save-code-option select").nth(2).selectOption("1");
  assert.equal(await area.inputValue(), parts[1]);
  await close();
  await click("#save-paste-code");
  await area.fill(parts.slice(1).join("\n"));
  await click(".save-panel button.primary");
  await page.locator(".save-warning").filter({hasText:"缺少段落 1"}).waitFor();
  await area.fill(parts.reverse().join("\n"));
  await click(".save-panel button.primary");
  await page.locator("#npc-options .primary").waitFor();
  await page.evaluate(async key => {
    // Change the active save after the preview so the import must write it.
    const storage = window.testProgress;
    storage.setItem(key, JSON.stringify({...JSON.parse(storage.getItem(key)), kafra: 12345}));
    await storage.flush();
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, name) {
      if (this.name === "progress" && name === key) {
        IDBObjectStore.prototype.put = original;
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      return original.call(this, value, name);
    };
  }, account);
  await confirm();
  await page.locator("#npc-text").filter({hasText:/儲存空間不足.*未能取代存檔.*原進度已保留/}).waitFor();
  await page.getByRole("link", {name:"下載原有存檔備份"}).waitFor();
  await close();
  assert.equal(await page.evaluate(key => JSON.parse(window.testProgress.getItem(key)).kafra, account), 12345);

  // A fork may add metadata inside a supported entry. A persistent denial
  // must leave the blocked key, earlier writes and suspended progress intact.
  const custom = structuredClone(original);
  custom.data[account].extra = {label:"測試🌙", data:"x".repeat(32000), literal:"\\u4e2d"};
  const seen = "ro-survivors.stages-seen.v1.history-1";
  const readEntries = () => page.evaluate(keys => keys.map(key => window.testProgress.getItem(key)), [chars, account, seen]);
  await page.evaluate(key => {
    window.testProgress.setItem(key, '["prontera"]');
    window.replacements = 0;
    window.addEventListener("ro-local-save-replaced", () => window.replacements++);
  }, seen);
  const beforeFailure = await readEntries();
  await loadFile(custom);
  await page.evaluate(key => {
    const put = IDBObjectStore.prototype.put;
    window.resetWrites = () => { IDBObjectStore.prototype.put = put; };
    IDBObjectStore.prototype.put = function(value, name) {
      if (name === key) throw new DOMException("Blocked", "SecurityError");
      return put.call(this, value, name);
    };
  }, account);
  await confirm();
  await page.locator("#npc-text").filter({hasText:/原進度已保留.*儲存權限/}).waitFor();
  await page.getByRole("link", {name:"下載原有存檔備份"}).waitFor();
  await page.evaluate(() => window.resetWrites());
  assert.deepEqual(await readEntries(), beforeFailure);
  assert.equal(await page.evaluate(() => window.replacements), 0);
  await close();

  // Model WebKit's two-byte storage for a JSON value with wide characters.
  await loadFile(custom);
  await page.evaluate(key => {
    const set = Storage.prototype.setItem;
    window.resetWrites = () => { Storage.prototype.setItem = set; };
    Storage.prototype.setItem = function(name, value) {
      if (name === key && /[\u0100-\uffff]/.test(value)) throw new DOMException("Full", "QuotaExceededError");
      return set.call(this, name, value);
    };
  }, account);
  await confirm();
  await page.locator("#npc-text").filter({hasText:"存檔已匯入"}).waitFor();
  await page.evaluate(() => window.resetWrites());
  const [roster, stash, oldSeen] = await readEntries();
  assert.equal(JSON.parse(roster)[0].level, 12);
  assert.deepEqual(JSON.parse(stash), custom.data[account]);
  assert.equal(oldSeen, null);
  assert.equal(await page.evaluate(() => window.replacements), 1);
  await close();

  // Exercise the actual JSON import UI beyond the old per-origin quota.
  const large = structuredClone(original);
  large.data[account].unlocks = ["x".repeat(6 * 1024 * 1024)];
  await loadFile(large);
  await confirm();
  await page.locator("#npc-text").filter({hasText:"存檔已匯入"}).waitFor();
  await close();
  await enter();
  assert.equal(await page.evaluate(key => JSON.parse(window.testProgress.getItem(key)).unlocks[0].length, account),
    6 * 1024 * 1024);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), account), null);

  // Show the full roster only in the preview, even with all 15 slots occupied.
  const names = await page.evaluate(async ([key, data]) => {
    const {saveHistory} = await import("./save-history.js");
    const roster = [
      ["菲爾", "swordsman", 82], ["月光", "mage", 73], ["小羽", "archer", 67],
      ["薄荷", "acolyte", 54], ["黑貓", "thief", 61], ["卡普拉商會", "merchant", 48],
      ["夏日微風", "taekwon", 39], ["影丸", "ninja", 58], ["凜冬", "swordsman", 72],
      ["晨星", "mage", 88], ["米雅", "archer", 36], ["晚安波利", "acolyte", 41],
      ["海風", "merchant", 29], ["銀月", "thief", 94], ["南門見", "ninja", 12],
    ].map(([name, job, level], slot) => ({
      ...data[key][0], slot, id: "roster-" + slot, name, job, level, equipped: {},
    }));
    for (const [reason, count, minutes] of [["restore", 12, 1450], ["import", 14, 42], ["manual", 15, 0]]) {
      await saveHistory({reason, savedAt:new Date(Date.now() - minutes * 60000).toISOString(),
        content:JSON.stringify({...data, [key]: roster.slice(0, count)})});
    }
    return roster.map(c => c.name);
  }, [chars, original.data]);
  await page.setViewportSize({width:390,height:770});
  const full = await history();
  assert.match(full[0], /角色 15 · 銀月 Lv\.94/);
  assert.ok(!full[0].includes(names[0]), "history stays compact");
  for (const [width, height] of [[390,770], [320,640]]) {
    await page.setViewportSize({width,height});
    assert.ok(await page.locator(".save-history-row").evaluateAll(rows => rows.every(row => {
      const title = row.querySelector("strong").getBoundingClientRect();
      const time = row.querySelector("time").getBoundingClientRect();
      const preview = row.querySelector("button").getBoundingClientRect();
      return time.left > title.right && time.top < title.bottom && time.right < preview.left;
    })), "timestamps sit next to the title and clear the preview button");
    await page.screenshot({path:results+"/history-full-"+width+".png", animations:"disabled"});
    await preview(0);
    const lines = await page.locator("#npc-text li").allTextContents();
    assert.deepEqual(lines.map(line => line.split(" · ")[0]), names);
    await page.screenshot({path:results+"/history-preview-"+width+".png", animations:"disabled"});
    await page.locator("#npc-text li").last().scrollIntoViewIfNeeded();
    assert.ok(await page.locator("#npc-text li").last().evaluate(el =>
      el.getBoundingClientRect().bottom <= document.getElementById("npc-options").getBoundingClientRect().top + 1));
    await close();
    await page.locator("#save-history-backup:enabled").waitFor();
  }
  assert.equal(downloads.length, 2, "restores and failed imports must not start downloads");
  assert.deepEqual(errors, []);
  console.log("Save transfer passed: native JSON and codes, backups, retention, reload, rollback, corruption, mobile.");
} catch (error) {
  if (page) {
    console.log(await page.locator("#npc-dialog").innerText({timeout:2000}).catch(() => "no dialog"));
    await page.screenshot({path:results+"/error.png"}).catch(() => {});
  }
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
