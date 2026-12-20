// Exercise the real game with isolated browser profiles and local test characters.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

const root = new URL("../", import.meta.url);
const useWebkit = process.argv.includes("--webkit");
const results = new URL(useWebkit ? "test-results/phone-webkit/" : "test-results/phone-ui/", root);
await mkdir(results, { recursive:true });
const entry = "ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js";
const main = await readFile(new URL(entry, root), "utf8");
const hook = `
window.phoneFixture = {
  mapZoom() { return yt.minimap.zoomIndex; },
  watchFirstTap() {
    this.audioOnTouch = [];
    for (const type of ["touchstart", "touchend"]) {
      window.addEventListener(type, () => this.audioOnTouch.push([type, !!H.ctx]), { capture:true, once:true });
    }
  },
  track() { return H.bgmEl?.dataset.id ?? H.pendingTrack; },
  playing() { return !!H.bgmEl && !H.bgmEl.paused && H.bgmEl.currentTime > 0; },
  rememberTitle() { this.title = H.bgmEl; },
  sameTitle() { return this.title === H.bgmEl; },
  motion() { return { ...W.touchMove, playerY: W.player.y, walking: !!W.movePath }; },
  step() { Es.ticker.update(Es.ticker.lastTime+40); },
  addDetails() {
    W.runItems.slots.set("potion",{item:"p_hp",quality:1,vals:[.15]});
    W.addBuff("slow",.1,20,"bash");
    yt.update();
  },
  populate() {
    for (const [slot, job, name] of [[0,"swordsman","小麥"], [1,"mage","琉璃"], [2,"archer","青葉"], [9,"mage","蘋果"]]) {
      const hero = {...OI(job), id:"demo-"+slot, slot, job, name, createdAt:Date.now(), record:II(),
        level:60, jobLevel:50, look:{gender:slot===1?"f":"m", hair:1, hairColor:slot, cloth:0}};
      io(hero);
    }
    rC(st("demo-0"));
    window.dispatchEvent(new Event("ro-local-save-imported"));
  },
  async battle(){
    cl(); Gt.hide(); Es.ticker.stop();
    await Zi(st("demo-0"),undefined,{...An,pace:1},"prontera");
    await W.world3d.whenReady();
    Es.ticker.maxFPS=0;
    for (let i=0; i<12; i++) this.step();
    yt.update(); W.renderWorld(); Es.render();
  },
  resize() { Es.resize(); yt.update(); W.renderWorld(); Es.render(); }
};`;

// Real touch sequences exercise browser hit testing, native clicks and the game's joystick.
async function checkBattleDrags(page) {
  const client = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => client.send("Input.dispatchTouchEvent", {type, touchPoints});
  const center = async selector => {
    const {x,y,width,height} = await page.locator(selector).boundingBox();
    return {x:Math.round(x+width/2), y:Math.round(y+height/2), id:1};
  };
  const item = await center("#runitems .run-slot:first-child");
  const skill = await center("#skillbar [data-skill]:first-child");
  const speed = await center('[data-battle-control="speed"]');
  const auto = await center("#battle-auto-title");
  const stats = await center("#run-stats-btn");
  const stick = page.locator("#touch-ui .joy-base");
  const motion = () => page.evaluate(() => window.phoneFixture.motion());

  async function drag(start, y, end = "touchEnd") {
    await send("touchStart", start);
    await send("touchMove", {...start, y:start.y + Math.sign(y-start.y)*4});
    assert.equal((await motion()).y, 0, "Finger jitter should not steer");
    await send("touchMove", {...start, y});
    await stick.waitFor({state:"visible", timeout:2000});
    const held = await motion();
    assert.equal(Math.sign(held.y), Math.sign(y-start.y));
    await page.evaluate(() => window.phoneFixture.step());
    assert.equal(Math.sign((await motion()).playerY - held.playerY), Math.sign(y-start.y), "Player moves while held");
    await send(end);
    await stick.waitFor({state:"hidden", timeout:2000});
    const released = await motion();
    assert.equal(released.y, 0);
    assert.equal(released.walking, false, "Releasing a drag must not issue a tap-to-walk command");
  }

  await page.locator("#skillbar [data-skill]:first-child").tap();
  assert.equal(await page.locator("#skill-tip").isVisible(), true);
  await drag({...item, y:item.y-80}, skill.y);
  assert.equal(await page.locator("#skill-tip").isVisible(), false, "Steering dismisses the open details");
  await drag(item, skill.y);
  await drag(skill, item.y-50, "touchCancel");
  await drag(stats, skill.y);
  await drag(speed, item.y);
  await drag(auto, speed.y);
  assert.equal(await page.locator("#run-stats").isVisible(), false);
  assert.equal(await page.locator("#skill-tip").isVisible(), false);
  assert.equal(await page.locator(".phone-hint").isVisible(), false);
  assert.equal(await page.locator("#battle-auto-title").getAttribute("aria-expanded"), "false");
  assert.equal(await page.locator('[data-battle-control="speed"]').textContent(), "1×");
  await client.detach();
}

const server = spawn("python3", ["serve_local.py","--no-browser","--port","0"], {cwd:fileURLToPath(root)});
let browser;
try {
  const url = await new Promise((resolve,reject) => {
    const timeout = setTimeout(() => reject(Error("Local game startup timeout")), 15000);
    server.stdout.on("data", bytes => {
      const match = String(bytes).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
    server.once("error",reject);
  });
  const errors = [];
  const engine = useWebkit ? webkit : chromium;
  browser = await engine.launch({headless:true, ...(engine===chromium ? {args:["--enable-unsafe-swiftshader","--mute-audio"]} : {})});
  async function open(screen, touch, viewport=screen, full=false, muted=true) {
    const page = await browser.newPage({viewport,screen,locale:"zh-TW",hasTouch:touch,isMobile:touch,serviceWorkers:"block"});
    page.on("pageerror",error=>errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.addInitScript(muted => localStorage.setItem("ro-survivors:settings",JSON.stringify({lang:"zh-TW",muted})),muted);
    // Only intercept network URLs. WebKit also requests local blob: resources.
    await page.route(/^https?:/, route => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.route("**/build/main-B5fPZH1M.js", route=>route.fulfill({contentType:"text/javascript",body:full ? main+hook : ""}));
    await page.goto(url,{waitUntil:"domcontentloaded",timeout:45000});
    return page;
  }
  const dims=(width,height)=>({width,height});
  for (const [label,screen,touch,viewport,expected] of [
    ["desktop narrow window",dims(1440,900),false,dims(390,844),false],
    ["mouse on small screen",dims(440,956),false,undefined,false],
    ["touch laptop",dims(1366,768),true,dims(500,660),false],
    ["tablet split view",dims(820,1180),true,dims(390,844),false],
    ["600 boundary",dims(600,1024),true,undefined,false],
    ["599 boundary",dims(1024,599),true,undefined,true],
    ["Pro Max",dims(440,956),true,undefined,true],
    ["Pro Max landscape",dims(956,440),true,undefined,true],
  ]) {
    const page = await open(screen,touch,viewport);
    const result = await page.evaluate(()=>[screen.width,screen.height,matchMedia("(pointer: coarse)").matches,
      document.documentElement.classList.contains("phone-ui"),!!document.querySelector(".phone-toolbar")]);
    assert.deepEqual(result,[screen.width,screen.height,touch,expected,expected],label);
    if (!expected) {
      assert.equal(await page.locator("#sp-top #news-btn").count(),1);
      assert.equal(await page.locator(".phone-icon").count(),0);
    }
    await page.close();
  }
  console.log("Device gate passed, including 599/600 and partial tablet viewport");
  // Desktop and tablet share the entry scene, but keep the classic controls.
  for(const [kind,size,touch] of [["desktop",dims(1280,900),false],["tablet",dims(768,1024),true]]) {
    const classic = await open(size,touch,undefined,true,useWebkit);
    const press = selector => touch ? classic.locator(selector).tap() : classic.locator(selector).click();
    await classic.locator("#sp-play:enabled").waitFor({timeout:90000});
    const background = classic.locator("#splash .sp-bg");
    const artwork = await background.evaluate(el=>getComputedStyle(el).backgroundImage);
    assert.match(artwork, /stages\/prontera\.jpg/);
    assert.equal(await classic.locator(".sp-swirl").count(),0);
    assert.equal(await classic.evaluate(()=>window.phoneFixture.track()),"title");
    assert.equal(await classic.evaluate(()=>window.phoneFixture.playing()),false);
    await classic.screenshot({path:fileURLToPath(new URL(kind+"-home.png",results)),animations:"disabled"});
    await press("#sp-lang .sp-lang-btn");
    await press("#sp-lang .sp-lang-btn");
    if (!useWebkit) {
      await classic.waitForFunction(()=>window.phoneFixture.playing());
      await classic.evaluate(()=>window.phoneFixture.rememberTitle());
    }
    await press("#sp-play");
    await classic.locator("#charselect:not(.hidden)").waitFor();
    assert.equal(await classic.locator("body.sp-backdrop #splash.menu .sp-bg").isVisible(),true);
    assert.equal(await background.evaluate(el=>getComputedStyle(el).backgroundImage),artwork);
    assert.equal(await classic.evaluate(()=>window.phoneFixture.track()),"title");
    if (useWebkit) assert.equal(await classic.evaluate(()=>window.phoneFixture.playing()),false);
    else assert.equal(await classic.evaluate(()=>window.phoneFixture.sameTitle()),true);
    await classic.evaluate(()=>window.phoneFixture.populate());
    await classic.locator("#slots .selected canvas[data-pose]").waitFor();
    assert.equal(await classic.locator("#slots .slot:visible").count(),15);
    assert.equal(await classic.locator("#save-export").isVisible(),true);
    assert.equal(await classic.locator("#sp-top #news-btn").isVisible(),true);
    assert.equal(await classic.locator(".phone-toolbar").count(),0);
    assert.equal(await classic.locator("#profile-bar #pb-exit").isVisible(),true);
    await classic.screenshot({path:fileURLToPath(new URL(kind+".png",results)),animations:"disabled"});
    await press("#btn-play");
    await classic.locator("#lobby-ui:not(.hidden)").waitFor({timeout:60000});
    await classic.locator("#loading").waitFor({state:"hidden",timeout:60000});
    assert.equal(await classic.evaluate(()=>window.phoneFixture.track()),"prontera");
    await press("#lobby-switch");
    await classic.locator("#charselect:not(.hidden)").waitFor();
    assert.equal(await classic.evaluate(()=>window.phoneFixture.track()),"title");
    await classic.close();
  }
  // Chromium mutes the output device at launch, so we can check real playback.
  // WebKit exercises the user's in-game mute setting instead.
  const page = await open(dims(390,844),true,undefined,true,useWebkit);
  const tap = selector => page.locator(selector).tap();
  const shot = name => page.screenshot({path:fileURLToPath(new URL(name+".png",results)), animations:"disabled"});
  const bounds = selector => page.locator(selector).boundingBox();
  const fit = async (...selectors) => {
    const {width,height} = page.viewportSize();
    for(const selector of selectors) {
      const box=await bounds(selector);
      assert.ok(box && box.x>=-1 && box.y>=-1 && box.x+box.width<=width+1 && box.y+box.height<=height+1,
        JSON.stringify({selector,width,height,box}));
    }
  };
  await page.locator("#sp-play:enabled").waitFor({timeout:90000});
  const field=await page.locator(".sp-bg").evaluate(el=>getComputedStyle(el).backgroundImage);
  assert.match(field,/stages\/prontera\.jpg/);
  assert.equal(await page.evaluate(()=>window.phoneFixture.track()),"title");
  assert.equal(await page.evaluate(()=>window.phoneFixture.playing()),false);
  const links=["#sp-lang","#wiki-btn","#talents-btn","#news-btn","#sp-top .discord"];
  for (const size of [dims(320,568),dims(568,320),dims(844,390),dims(440,956),dims(390,844)]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(120);
    await fit(...links);
    const boxes=await Promise.all(links.map(bounds));
    for(const [index,b] of boxes.entries()) {
      assert.ok(b.height>=44 && b.y===boxes[0].y, "top row retains full touch height");
      if(index) assert.ok(boxes[index-1].x+boxes[index-1].width<=b.x,"header controls must not overlap");
    }
    const last=boxes.at(-1);
    assert.ok(size.width-last.x-last.width<=12,"Discord is at the right edge");
    assert.equal(await page.locator(".sp-foot .discord").isVisible(),false);
    const background=await bounds(".sp-bg");
    assert.ok(background.width>=size.width && background.height>=size.height,"field fills the whole phone");
    assert.equal(await page.locator(".sp-bg").evaluate(el=>getComputedStyle(el).maskImage),"none");
    assert.ok(await page.locator(".sp-today-body").evaluate(el=>el.clientHeight>=2*parseFloat(getComputedStyle(el).lineHeight)),
      "phone news displays multiple lines");
    await shot("home-"+size.width);
  }
  await shot("home");
  await page.evaluate(()=>window.phoneFixture.watchFirstTap());
  await page.touchscreen.tap(192,148);
  assert.deepEqual(await page.evaluate(()=>window.phoneFixture.audioOnTouch),
    [["touchstart", false], ["touchend", true]], "initialize audio on touch release");
  if (!useWebkit) {
    await page.waitForFunction(()=>window.phoneFixture.playing());
    await page.evaluate(()=>window.phoneFixture.rememberTitle());
  }
  await tap("#sp-play");
  await page.locator("#charselect:not(.hidden)").waitFor();
  assert.equal(await page.locator("#charselect").evaluate(el=>getComputedStyle(el,"::before").backgroundImage),field);
  assert.equal(await page.evaluate(()=>window.phoneFixture.track()),"title");
  if (useWebkit) assert.equal(await page.evaluate(()=>window.phoneFixture.playing()),false);
  else assert.equal(await page.evaluate(()=>window.phoneFixture.sameTitle()),true);
  await fit("#btn-create",".phone-account",".phone-toolbar > #pb-exit");
  assert.equal(await page.locator("#pb-exit .phone-icon").count(),1);
  await shot("empty");
  await tap("#btn-create");
  await page.locator("#charcreate:not(.hidden)").waitFor();
  await tap("#cc-cancel");
  await page.locator("#charselect:not(.hidden)").waitFor();
  await page.evaluate(()=>window.phoneFixture.populate());
  await page.locator("#slots .selected canvas[data-pose]").waitFor();
  await tap(".phone-next");
  assert.equal(await page.locator(".phone-identity strong").textContent(),"琉璃");
  await tap(".phone-prev");
  await tap(".phone-prev");
  assert.equal(await page.locator(".phone-identity strong").textContent(),"蘋果");
  await tap(".phone-next");
  await page.locator("#slots .selected canvas[data-pose=ready]").waitFor();
  // Changing screen classes with an open sheet restores the original controls.
  await tap(".phone-save");
  await page.setViewportSize(dims(768,1024));
  await page.locator(".select-window > #save-transfer-actions #save-history").waitFor();
  assert.equal(await page.locator(".phone-sheet").count(),0);
  assert.equal(await page.locator("#profile-bar #pb-exit").isVisible(),true);
  assert.equal(await page.locator("#pb-exit .phone-icon").count(),0);
  assert.equal(await page.locator("#sp-top #news-btn").count(),1);
  await page.setViewportSize(dims(390,844));
  await page.locator(".phone-account").waitFor();
  for(const [opener,control,name] of [[".phone-account","#pb-portrait","profile"],[".phone-save","#save-history","save"],[".phone-more","#btn-options","more"],[".phone-manage","#btn-move","manage"]]){
    await tap(opener);
    await fit(control,".phone-dismiss");
    assert.equal(await page.locator(".phone-sheet #pb-exit").count(),0);
    await shot(name);
    if (name==="manage") {
      await tap(control);
      assert.equal(await page.locator("#slots .slot:visible").count(),15);
      await tap("#btn-move");
    } else if (name==="save") {
      await tap(control);
      await page.locator("#save-history-backup:enabled").waitFor();
      await tap("#npc-options button:first-of-type");
      await page.locator("#npc-dialog.hidden").waitFor({state:"attached"});
    } else await tap(".phone-dismiss");
  }
  for (const size of [dims(320,568),dims(568,320),dims(844,390),dims(440,956),dims(390,844)]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(150);
    await fit("#btn-play","#btn-vendor","#btn-town",".phone-next","#pb-exit",".phone-account",".phone-save",".phone-more",".phone-manage",".phone-hero");
    const back=await bounds("#pb-exit"), account=await bounds(".phone-account");
    assert.ok(back.width>=44 && back.height>=44 && back.x+back.width<=account.x && back.y===account.y);
    await shot("characters-"+size.width);
  }
  await tap("#btn-play");
  await page.locator("#lobby-ui:not(.hidden)").waitFor({timeout:60000});
  await page.locator("#loading").waitFor({state:"hidden",timeout:60000});
  assert.equal(await page.evaluate(()=>window.phoneFixture.track()),"prontera");
  await fit("#chat-toggle","#lobby-town","#lobby-switch","#lobby-options","#lobby-quick");
  await shot("plaza");
  await tap("#chat-toggle");
  await page.locator("#lobby-chat:not(.collapsed)").waitFor();
  await tap("#chat-toggle");
  await tap("#lobby-switch");
  await page.locator("#charselect:not(.hidden)").waitFor();
  await tap("#pb-exit");
  await page.locator("#sp-play:enabled").waitFor();
  assert.equal(await page.evaluate(()=>window.phoneFixture.track()),"title");
  await page.evaluate(()=>window.phoneFixture.battle());
  if (!useWebkit) await checkBattleDrags(page);
  assert.equal(await page.evaluate(()=>window.phoneFixture.track()),"field");
  if (!useWebkit) {
    assert.equal(await page.evaluate(()=>window.phoneFixture.sameTitle()),true,"reuse the unlocked player for the field");
    await page.waitForFunction(()=>window.phoneFixture.playing());
  }
  const rate='[data-battle-control="speed"]';
  const minimapToggle = "#minimap-toggle";
  async function closeMap() {
    const map = await bounds("#minimap"), close = await bounds(minimapToggle);
    assert.ok(close.width >= 40 && close.height >= 40);
    assert.ok(Math.abs(close.x + close.width - map.x - map.width) <= 2 && Math.abs(close.y - map.y) <= 2);
    assert.equal(await page.locator("#minimap .mm-close").isVisible(),true);
    await tap(minimapToggle);
    assert.equal(await page.locator("#minimap-body").isVisible(),false);
    assert.equal(await page.locator("#minimap .mm-map").isVisible(),true);
    assert.equal(await page.locator("#minimap .mm-close").isVisible(),false);
    assert.equal(await page.locator(minimapToggle).getAttribute("aria-label"),"開啟小地圖");
    const folded = await bounds("#minimap"), pause = await bounds(".tc-pause");
    assert.equal(folded.width,44);
    assert.equal(folded.height,44);
    assert.ok(pause.x+pause.width<=folded.x);
    assert.equal(await page.locator("#minimap").innerText(),"");
  }
  for (const size of [dims(390,844),dims(844,390),dims(320,480),dims(568,320),dims(440,956),dims(956,440)]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(120);
    await page.evaluate(()=>window.phoneFixture.resize());
    const speed=await bounds(rate), auto=await bounds("#battle-auto-title"), items=await bounds("#runitems");
    assert.equal(speed.height,46);
    assert.equal(auto.height,speed.height);
    assert.equal(auto.y+auto.height,speed.y);
    assert.ok(speed.y+speed.height<=items.y || speed.x>=items.x+items.width);
    await tap("#battle-auto-title");
    assert.deepEqual(await bounds(rate),speed);
    assert.deepEqual(await bounds("#battle-auto-title"),auto);
    await fit("#battle-controls","#basic-info","#timer-box","#minimap","#skillbar","#runitems","#run-stats-btn");
    const map=await bounds("#minimap"), controls=await bounds("#battle-controls");
    assert.ok(controls.y>=map.y+map.height, JSON.stringify({size,map,controls}));
    const zoomIn='#minimap [data-zoom="in"]', zoomOut='#minimap [data-zoom="out"]';
    await fit(zoomIn, zoomOut);
    assert.ok(map.width>=92 && (await bounds(".tc-pause")).x+44<=map.x);
    assert.ok((await bounds(".phone-map-toggle")).width>=84);
    for(const [button,index] of [[zoomIn,1],[zoomIn,2],[zoomOut,1],[zoomOut,0]]) {
      await tap(button);
      assert.equal(await page.evaluate(()=>window.phoneFixture.mapZoom()),index);
      assert.equal(await page.locator(".phone-map-toggle").getAttribute("aria-expanded"),"false");
    }
    await shot("battle-"+size.width);
    await closeMap();
    await shot("map-closed-"+size.width);
    await tap(minimapToggle);
    assert.equal(await page.locator("#minimap canvas").isVisible(),true);
    assert.equal(await page.locator(".phone-map-toggle").getAttribute("aria-expanded"),"false");
    await tap("#battle-auto-title");
  }
  await tap(rate);
  assert.equal(await page.locator(rate).textContent(),"2×");
  await tap(".phone-map-toggle");
  await fit("#minimap .mm-zoom");
  const large=await bounds("#minimap"), pause=await bounds(".tc-pause");
  assert.ok(pause.x+pause.width<=large.x || pause.y+pause.height<=large.y);
  await page.evaluate(()=>window.phoneFixture.resize());
  await shot("map");
  await tap(".phone-map-toggle");
  assert.equal(await page.locator(".phone-map-toggle").getAttribute("aria-expanded"),"false");
  await tap(".phone-map-toggle");
  await closeMap();
  await tap(minimapToggle);
  assert.equal(await page.locator(".phone-map-toggle").getAttribute("aria-expanded"),"false");
  const skill="#skillbar [data-skill]:first-child", empty="#runitems .run-slot:first-child";
  const potion='#runitems [data-item="potion"]', buff="#buffs [data-buff]";
  const tip=page.locator("#skill-tip");
  async function checkToggle(slot, details=tip) {
    await tap(slot);
    await details.waitFor({state:"visible",timeout:1000});
    await tap(slot);
    assert.equal(await details.isVisible(),false,slot+" closes on the second tap");
    await tap(slot);
    await details.waitFor({state:"visible",timeout:1000});
    const {width,height} = page.viewportSize();
    await page.touchscreen.tap(width/2,height/2);
    assert.equal(await details.isVisible(),false,slot+" closes immediately on a battlefield tap");
  }
  await checkToggle(empty,page.locator(".phone-hint"));
  await page.evaluate(()=>window.phoneFixture.addDetails());
  for (const slot of [skill,potion,buff]) await checkToggle(slot);
  await tap(skill);
  const skillText=await tip.innerText();
  await page.waitForTimeout(1100);
  await tap(potion);
  assert.notEqual(await tip.innerText(),skillText);
  await page.waitForTimeout(2100);
  assert.ok(await tip.isVisible(),"switching slots cancels the previous timer");
  await tip.waitFor({state:"hidden",timeout:2000});
  await checkToggle(potion);
  await tap("#run-stats-btn");
  await fit("#run-stats");
  assert.deepEqual(errors,[]);
  console.log("Phone roster, plaza, chat, auto controls, map, items and stats passed");
} finally {
  await browser?.close();
  server.kill();
}
