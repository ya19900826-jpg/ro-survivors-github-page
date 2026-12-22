import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const game = new URL("../ro-survivors-frontend-2026-12-02/",import.meta.url);

// Use the original character compositor as a reference. Exercise indexed
// sprites, different palette rows, mounts, optional gear and a cart.
export async function verifyCharacterPreviews(browser,url) {
  const context=await browser.newContext({serviceWorkers:"block",locale:"zh-TW"});
  let releaseMotion;
  const held = new Promise(resolve => { releaseMotion = resolve; });
  try {
    const page=await context.newPage();
    const errors=[], requests=[];
    page.on("request",r=>requests.push(new URL(r.url()).pathname));
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("https://**",route=>route.abort());
    const main=await readFile(new URL("build/main-B5fPZH1M.js",game),"utf8");
    await page.route("**/build/main-B5fPZH1M.js",route=>route.fulfill({contentType:"text/javascript",body:main+`
      window.makeRoster=()=>{
        ["ninja","crusader","gunslinger","ninja","priest","knight","assassin","wizard"].forEach((job,slot)=>{
          const look={gender:slot%2?"f":"m",hair:slot+1,hairColor:slot%3,cloth:0};
          io({...OI(job),id:"slot-"+slot,name:"Slot "+slot,slot,job,look,record:II(),createdAt:Date.now(),level:30,jobLevel:20});
        });
      };
      window.appearances=()=>Tn().map(({id,job,look,level,slot})=>({id,job,look,level,slot}));
      window.compareCharacterFrames=async()=>{
        const {idle,motion}=re.entryMedia.selection;
        const canvas=document.createElement("canvas");
        canvas.width=canvas.height=256;
        const ctx=canvas.getContext("2d");
        function draw(parts,action,frame){
          ctx.clearRect(0,0,256,256);
          Ui(ctx,parts,action,0,frame,128,180);
          return canvas.toDataURL();
        }
        let checked=0;
        for (const [job,gender,cloth,gear,advancedOutfit=false] of [
          ["ninja","m",2,{weapon:1202,headTop:2220}],
          ["gunslinger","f",0,{}],
          ["knight_peco","f",1,{weapon:1101,shield:2101}],
          ["assassin","m",3,{weapon:1202,offhand:1202}],
          ["merchant","m",22,{cart:2}],
          ["wizard","m",2,{weapon:1601,headTop:2220},true],
          ["swordsman","m",0,{weapon:1207,shield:2114}],
          ["swordsman","f",0,{weapon:1219,shield:2115}],
          ["thief","f",0,{weapon:1710}],
          ["knight_peco","m",1,{weapon:1530,shield:2124},true],
          ["monk","f",1,{weapon:1530,shield:2114},true],
          ["alchemist","f",0,{weapon:1216,shield:2124},true],
          ["assassin","f",0,{weapon:1202,offhand:1101},true],
          ["bard","f",0,{weapon:1958,shield:2114},true],
        ]) {
          const look={gender,hair:4,hairColor:3,cloth,advancedOutfit};
          const still=await Ta(job,look,{cart:gear.cart,headTop:gear.headTop},idle);
          const moving=await Ta(job,look,gear,motion);
          const full=await Ta(job,look,gear);
          const action=full.weapon||full.shield?"ready":"walk";
          for(const name of ["idle",action]){
            const count=name==="idle"?1:full.body.action(name).dirs[0].length;
            for(let i=0;i<count;i++){
              if(draw(full,name,i)!==draw(name==="idle"?still:moving,name,i)){
                throw Error("Character preview mismatch: "+job+" "+name+" "+i);
              }
              checked++;
            }
          }
        }
        return checked;
      };`}));
    await page.route("**/assets/packs/entry-pose-*.bin", async route => {
      await held;
      await route.continue();
    });
    const ready=()=>page.waitForFunction(()=>window.compareCharacterFrames&&!document.querySelector("#sp-play").disabled);
    await page.goto(url);
    await ready();
    assert.ok(!requests.some(path=>path.includes("/entry-roster-")));
    assert.ok(!requests.includes("/assets/parade/poring.json"),"wait for character selection to load the profile portrait");
    const saved=await page.evaluate(async ()=>{
      window.makeRoster();
      // Wait for the eight fixture writes to reach IndexedDB before reloading.
      const {progressStorage} = await import("./save-storage.js");
      await progressStorage.flush();
      return window.appearances();
    });
    assert.equal(saved.length,8);
    await page.reload();
    await ready();
    await page.locator("#sp-play").click();
    await page.waitForFunction(()=>{
      const slots=[...document.querySelectorAll("#slots canvas")];
      return slots.length===8 && slots.every(c=>c.dataset.pose==="idle" &&
        c.getContext("2d").getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3 && v>0));
    });
    await page.waitForFunction(()=>{
      const portrait=document.querySelector("#pb-portrait canvas");
      return portrait.getContext("2d").getImageData(0,0,portrait.width,portrait.height).data.some((v,i)=>i%4===3 && v>0);
    });
    assert.equal(requests.filter(path=>path.includes("/entry-roster-")).length,1);
    await page.locator("#slots .slot").nth(1).click();
    releaseMotion();
    await page.waitForFunction(()=>["ready","walk"].includes(document.querySelector('#slots [data-i="1"] canvas')?.dataset.pose));
    assert.equal(await page.locator('#slots canvas[data-pose="idle"]').count(),7);
    assert.deepEqual(await page.evaluate(()=>window.appearances()),saved);
    assert.ok(!requests.some(path=>path.includes("/assets/parts/")),"slots must not fetch combat parts");
    console.log("Eight standing characters visible before motion arrived. Selection and saved appearances preserved.");
    const frames=await page.evaluate(()=>window.compareCharacterFrames());
    assert.ok(frames>30);
    assert.deepEqual(errors,[]);
    console.log("Character selection:",frames,"frames match the original compositor pixel for pixel.");
  } finally { releaseMotion(); await context.close(); }
}
