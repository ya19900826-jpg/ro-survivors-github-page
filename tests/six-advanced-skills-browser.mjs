import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const repo = new URL("../", import.meta.url);
const server = spawn("python3", ["serve_local.py", "--no-browser", "--port", "0"], { cwd: fileURLToPath(repo) });
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Game server did not start")), 10000);
    server.stdout.on("data", bytes => {
      const match = String(bytes).match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once("error", reject);
  });
  browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ locale: "zh-TW", serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://**", route => route.abort());
  const main = await readFile(new URL("ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", repo), "utf8");
  await page.route("**/build/main-B5fPZH1M.js", route => route.fulfill({
    contentType: "text/javascript", body: main + `
      window.openSixAdvancedTalents = (job="bard") => {
        cl();
        const hero={
          ...OI(job,true),job,id:"six-ui",name:"六招天賦",slot:1,level:99,jobLevel:100,
          advancedJob:glastAdvancement({job,look:{gender:"m"}}).id,
          look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),spec:0,secondarySpec:1,
        };
        io(hero);
        LG(hero.id,{onBack(){}});
        return advancedSkillsFor(hero).map(skill=>skill.name[1]);
      };
      window.verifySixAdvancedSkills = async () => {
        const routes = ["knight","crusader","wizard","sage","hunter","bard","priest","monk",
          "assassin","rogue","blacksmith","alchemist"].flatMap(job=>
          (job==="bard"?["m","f"]:["m"]).map(gender=>({job,gender})));
        const report = [];
        Gt.hide();
        document.getElementById("splash").classList.add("hidden");
        const first = {
          ...OI("knight",true),job:"knight",id:"six-skills",name:"六招測試",slot:0,
          level:99,jobLevel:70,look:{gender:"m",hair:1,hairColor:0,cloth:0},record:II(),
          advancedJob:"lord_knight",glastRescued:true,
        };
        await Zi(first,undefined,An,"prontera");
        await W.world3d.whenReady();
        Es.ticker.stop();
        const game=W,target=game.spawnEnemy("poring",1,false,{x:game.player.x+90,y:game.player.y});
        target.hp=target.maxHp=1e8;
        game.rebuildGrid();
        for (const {job,gender} of routes) {
          const hero = {
            ...first,job,look:{...first.look,gender},advancedJob:glastAdvancement({job,look:{gender}}).id,
            spec:0,secondarySpec:1,stats:{str:20,agi:20,vit:20,int:20,dex:20,luk:10},
          };
          const skills=advancedSkillsFor(hero);
          // A specialization permits spending points, but only invested skills enter the card pool.
          for (const chosen of [[0],[0,1],[0,2],[1,2]]) {
            const freshHero={...hero,spec:chosen[0],secondarySpec:chosen[1],talents:{}};
            const expected=skills.filter(skill=>chosen.includes(skill.branch)).map(skill=>skill.id);
            if(yg(freshHero).advancedSkills.length)throw Error("Uninvested advanced skills entered the card pool");
            freshHero.talents=Object.fromEntries(expected.map(id=>[id+".mastery",1]));
            if(JSON.stringify(yg(freshHero).advancedSkills)!==JSON.stringify(expected))
              throw Error("Wrong branch cards "+job+JSON.stringify(chosen));
            const selection=Mv(freshHero);
            for(const skill of skills) {
              const node=It[skill.id+".mastery"];
              if(ob(node,job,70,{},selection)!==chosen.includes(skill.branch))
                throw Error("Wrong early node eligibility "+skill.id);
            }
          }
          if(yg({...hero,spec:undefined,secondarySpec:undefined,talents:{}}).advancedSkills.length)
            throw Error("Unchosen specialization has advanced cards");
          hero.talents=Object.fromEntries(advancedTalentIdsFor(hero).map(id=>[id,2]));
          io(hero);
          const saved=st(hero.id);
          if(Object.keys(saved.talents).length!==6)throw Error("Legacy mastery nodes were pruned "+job);
          if(UP(job,70,saved.talents)!==58)throw Error("Masteries do not share the job budget");
          const layout=document.createElement("div");
          layout.innerHTML=FA(saved,0);
          if(layout.querySelectorAll(".talent.advanced").length!==6)throw Error("Six integrated nodes missing "+job);
          for(const branch of [0,1,2]) {
            const nodes=[...layout.querySelectorAll(".t"+branch+" .talent.advanced")].map(el=>It[el.dataset.t]);
            if(nodes.length!==2||nodes[0].row!==0||nodes[1].row!==1)throw Error("Wrong early rows "+job);
            const ordinary=e5(job).filter(t=>!t.advanced&&t.branch===branch);
            if(nodes.some(node=>ordinary.some(t=>t.row===node.row&&t.col===node.col)))throw Error("Overlapping nodes");
          }
          layout.innerHTML=FA({...saved,advancedJob:undefined,talents:{},pvpWeapon:{id:0}},0);
          if(layout.querySelectorAll(".talent.advanced").length)throw Error("Advanced nodes leaked into PVP builds");
          const preset=v9(saved),copy={...saved,talents:{}};
          w9(copy,preset);
          if(Object.keys(copy.talents).length!==6||Object.entries(saved.talents).some(([id,rank])=>copy.talents[id]!==rank))throw Error("Preset lost mastery nodes "+JSON.stringify({job,saved:saved.talents,copy:copy.talents}));
          game.classDef=Oc(saved);
          game.loadout=yg(saved);
          game.look={look:characterSpriteLook(saved),promotion:job};
          for(const weapon of game.weapons)if(weapon.id!==game.basicAttack)weapon.destroy(game);
          game.weapons=game.weapons.filter(weapon=>weapon.id===game.basicAttack);
          game.slots=[];
          game.recomputeStats();
          const fresh=game.freshChoices().map(pick=>pick.id);
          if(skills.length!==6||skills.some(skill=>!fresh.includes(skill.id)))throw Error("Six skills absent from cards "+job);
          const ordinary=yg({...saved,advancedJob:undefined});
          if(ordinary.advancedSkills.length)throw Error("Unpromoted job gained advanced cards");
          for(const skill of skills) {
            game.buffs.clear();
            game.hp=game.stats.maxHp*0.5;
            game.god=false;
            game.addWeapon(skill.id);
            const weapon=game.weapons.at(-1),health=target.hp,healing=game.hp;
            if(!weapon.fire(game))throw Error("Could not cast "+skill.id);
            for(const {fn} of game.scheduled.splice(0))fn();
            const effect=target.hp<health||game.buffs.size||game.hp>healing||game.hiddenUntil>game.time;
            if(!effect)throw Error("No native gameplay effect for "+skill.id);
            const upgrade=weapon.rollUpgrade(game);
            if(!upgrade)throw Error("No normal upgrade card for "+skill.id);
            weapon.applyUpgrade(upgrade);
          }
          const snapshot=game.snapshot();
          game.loadout=yg({...saved,talents:{}});
          game.restore(snapshot);
          if(skills.some(skill=>game.skillLevel(skill.id)!==2)||game.slots.length!==6)throw Error("Six-skill resume failed "+job);
          if(job==="crusader") {
            const martyr=game.weapons.find(weapon=>weapon.id==="advanced_martyr");
            const previousMaxHp=game.stats.maxHp,damageEnemy=game.damageEnemy,hits=[];
            game.buffs.clear();
            game.stats.maxHp=10000;
            game.hp=5000;
            game.damageEnemy=function(enemy,damage,status) {
              hits.push({enemy,damage});
              return damageEnemy.call(this,enemy,damage,status);
            };
            try {
              const base=martyr.cfg.dmg(martyr.level)*(1+martyr.mod(game).dmg);
              if(!martyr.fire(game)||game.hp!==4500)throw Error("Martyr did not spend 500 HP");
              if(Math.abs(hits.find(hit=>hit.enemy===target).damage-base/78*1078)>1e-7)
                throw Error("Martyr did not convert 500 HP into 1000 additional base damage");
              hits.length=0;
              game.god=true;
              if(!martyr.fire(game)||game.hp!==4500)throw Error("Free Martyr cast spent HP");
              if(Math.abs(hits.find(hit=>hit.enemy===target).damage-base)>1e-7)
                throw Error("Free Martyr cast gained damage without spending HP");
            } finally {
              game.damageEnemy=damageEnemy;
              game.stats.maxHp=previousMaxHp;
              game.hp=Math.min(game.hp,previousMaxHp);
              game.god=false;
            }
          }
          if(job==="monk") {
            game.buffs.clear();
            const nearby=game.spawnEnemy("poring",1,false,{x:game.player.x+115,y:game.player.y+15});
            nearby.hp=nearby.maxHp=1e8;
            game.rebuildGrid();
            const zen=game.weapons.find(weapon=>weapon.id==="advanced_zen");
            const combo=game.weapons.find(weapon=>weapon.id==="advanced_chain_crush");
            const hp=[target.hp,nearby.hp];
            if(!zen.fire(game)||!combo.release(game))throw Error("Could not use Zen with a combo");
            combo.startCooldown(game);
            for(const {fn} of game.scheduled.splice(0))fn();
            if(target.hp>=hp[0]||nearby.hp>=hp[1]||game.buffValue("targets")!==2)throw Error("Zen did not add an actual target");
          }
          report.push({job:hero.advancedJob,skills:skills.map(skill=>we[skill.id].name),max:Wi(saved)});
        }
        return report;
      };
    `,
  }));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.verifySixAdvancedSkills && !document.querySelector("#sp-play").disabled,
    null, { timeout: 90000 });
  const report = await page.evaluate(() => window.verifySixAdvancedSkills());
  assert.equal(report.length, 13);
  assert.ok(report.every(row => row.skills.length === 6 && row.max === 100));
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => window.openSixAdvancedTalents("assassin"));
  await page.locator('#charpanel [data-tab="talents"]').click();
  assert.equal(await page.locator("#cp-trees .talent.advanced").count(),6);
  assert.equal(await page.locator(".advanced-talent-section").count(),0);
  assert.equal(await page.locator(".advanced-talent-legend").count(),0);
  for(const branch of [0,1]) {
    for(const id of await page.locator(`.tree-col.t${branch} .talent.advanced`).evaluateAll(nodes=>nodes.map(node=>node.dataset.t))) {
      await page.locator(`[data-t="${id}"]`).click();
      assert.equal(await page.locator(`[data-t="${id}"] .rank`).textContent(),"1/5");
    }
  }
  const colors=await page.locator(".tree-col.t0 .talent").evaluateAll(nodes=>nodes.map(node=>({
    advanced:node.classList.contains("advanced"),color:getComputedStyle(node).borderColor
  })));
  assert.ok(colors.filter(node=>node.advanced).every(node=>node.color==="rgb(147, 100, 189)"));
  assert.ok(colors.some(node=>!node.advanced&&node.color!=="rgb(147, 100, 189)"));
  const output=new URL("test-results/six-advanced-skills/",repo);
  await mkdir(output,{recursive:true});
  await page.mouse.move(0,0);
  const trees=await page.locator("#cp-trees").boundingBox();
  await page.screenshot({path:fileURLToPath(new URL("desktop-talents.png",output)),
    clip:{x:trees.x,y:trees.y,width:trees.width,height:Math.min(400,1000-trees.y)}});
  await page.locator('[data-t="advanced_soul_rend.mastery"]').hover();
  assert.match(await page.locator(".tooltip:visible .advanced-skill-info").textContent(), /物理與魔法混合威力/);
  assert.equal(await page.locator(".tooltip:visible .advanced-skill-stats").count(),0);
  assert.match(await page.locator(".tooltip:visible .advanced-talent-current").textContent(), /傷害 \+8%/);
  assert.match(await page.locator(".tooltip:visible .advanced-talent-next").textContent(), /傷害 \+16%/);
  await page.mouse.move(0,0);
  await page.setViewportSize({width:390,height:844});
  const rects=await page.locator(".tree-col.t0 .talent").evaluateAll(nodes=>nodes.map(node=>{
    const r=node.getBoundingClientRect();return {id:node.dataset.t,advanced:node.classList.contains("advanced"),
      x:r.x,y:r.y,w:r.width,h:r.height};
  }));
  for(const a of rects.filter(node=>node.advanced))for(const b of rects.filter(node=>!node.advanced))
    assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y,"Mobile nodes overlap "+a.id);
  await page.locator('[data-t="advanced_soul_rend.mastery"]').click();
  assert.equal(await page.locator('[data-t="advanced_soul_rend.mastery"] .rank').textContent(),"2/5");
  await page.mouse.move(0,0);
  const mobile=await page.locator("#cp-trees").boundingBox();
  await page.screenshot({path:fileURLToPath(new URL("mobile-talents.png",output)),
    clip:{x:mobile.x,y:mobile.y,width:mobile.width,height:Math.min(400,844-mobile.y)}});
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(()=>window.openSixAdvancedTalents("crusader"));
  await page.locator('#charpanel [data-tab="talents"]').click();
  const martyr=page.locator('[data-t="advanced_martyr.mastery"]');
  for(let rank=0;rank<5;rank++)await martyr.click();
  await martyr.hover();
  const tooltip=page.locator(".tooltip:visible");
  assert.match(await tooltip.locator(".advanced-skill-description").textContent(),/每消耗 1 HP，追加 2 點基礎傷害，無上限/);
  assert.doesNotMatch(await tooltip.textContent(),/單次基礎傷害|基礎冷卻|基礎詠唱/);
  assert.match(await tooltip.locator(".advanced-talent-current").textContent(),/傷害 \+40%/);
  await tooltip.screenshot({path:fileURLToPath(new URL("martyr-hp-cost.png",output))});
  assert.deepEqual(errors, []);
  console.log("All 13 routes have six skills, two early purple nodes per branch, branch-gated cards, preserved legacy talents and run restoration.");
} finally {
  await browser?.close();
  server.kill();
}
