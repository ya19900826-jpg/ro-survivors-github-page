// All HTTP traffic, authentication and game RPCs are isolated to this fixture.
// Use the real Supabase browser SDK, migrations and permission checks.
import {strict as assert} from "node:assert";
import {randomUUID} from "node:crypto";
import {mkdtemp,readFile,rm,mkdir} from "node:fs/promises";
import {createServer} from "node:http";
import {once} from "node:events";
import {join,extname} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";
import {createWorldBoss} from "../server/world-boss.mjs";
import {createGuildWar} from "../server/guild-war.mjs";
import {guildDatabase} from "./fixtures/guild-db.mjs";
import {buildEmblemAdmin} from "../scripts/build-emblem-admin.mjs";
import {loadGuildEncoder,encodeGuildPixels} from "../ro-survivors-frontend-2026-12-02/standalone-guild-emblem-editor.js";

const out=await mkdtemp(join(tmpdir(),"emblem-admin-browser-"));
const shots=join(process.cwd(),"test-results","emblem-admin");
const accounts=["reviewer","lyra","sol","maple","sora","taro"].map(handle=>({
  id:randomUUID(),handle,email:handle+"@example.test",token:randomUUID(),
}));
const [admin,leader]=accounts;
const names=["星霜騎士團","晨曦旅團","翡翠之森","月影工坊","風之旅人"];
let db,browser,server;
const war=createGuildWar({owner:{id:'initial',name:'原城主',emblem:1}});
const boss=createWorldBoss({now:()=>Date.parse("2026-12-18T12:05:00+08:00"),firstPool:360000});
const sharedBoss=createWorldBoss({mode:"world",now:()=>Date.parse("2026-12-18T12:35:00+08:00"),firstPool:360000});
const errors=[],calls=[];
const list=(view="pending")=>db.rpc("ro_emblem_admin_list",admin,{p_view:view,p_search:"",p_page:1});
const act=(actor,action,data)=>assert.equal(db.rpc("ro_guild_action",actor,{p_action:action,p_data:data}),"ok");
const decide=(action,id,reason="")=>db.rpc("ro_emblem_admin_action",admin,{p_action:action,p_id:id,p_reason:reason});

try {
  await mkdir(shots,{recursive:true});
  await buildEmblemAdmin(out);
  const encoder=await loadGuildEncoder(await readFile(new URL("../ro-survivors-frontend-2026-12-02/vendor/webp/webp_enc.wasm",import.meta.url)));
  const sample=(i)=>{
    const data=new Uint8ClampedArray(64*64*4);
    const hue=[[27,78,144],[187,70,39],[11,119,101],[102,52,147],[52,120,174]][i];
    for(let y=0;y<64;y++)for(let x=0;x<64;x++) {
      const dx=x-31.5,dy=y-31.5;
      const r=Math.hypot(dx,dy),phi=Math.atan2(dy,dx)+Math.PI/2;
      const star=Math.cos(phi*(4+i));
      const radius=i%2===0?29+1.6*Math.cos(phi*8):Math.max(0,30-3*(1-star));
      if(r>radius)continue;
      let color=hue.map(n=>n+20-y*.6);
      if(r>radius-2)color=[29,47,70];
      else if(r>radius-4 || Math.abs(r-21)<.9)color=[255,212,120];
      else if(r<7+11*Math.pow((star+1)/2,2))color=[255,232-y*.5,149-y];
      if(r<3.7)color=[255,255,248];
      data.set([...color,255],(y*64+x)*4);
    }
    return encodeGuildPixels(data,encoder);
  };
  db=guildDatabase(accounts,new Map(),admin,admin);
  for (const [i,who] of accounts.slice(1).entries()){
    db.rpc("ro_cloud_claim",who,{p_device:randomUUID()});
    const contact=db.rpc("ro_town_contact",who,{p_peer:randomUUID()});
    act(who,"claim",{contact});
    act(who,"create",{value:names[i],emblem:4+i});
    db.warProgress(who,5,0);
    const {member_id,level}=db.rpc("ro_guild_snapshot",who).guild;
    assert.equal(level,2);
    act(who,"emblem",{member_id,emblem:4+i,pixels:sample(i)});
  }
  assert.equal(decide("approve",list().items.at(-1).id),"ok");
  const snapshot=()=>db.rpc("ro_guild_snapshot",leader).guild;
  const media={".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".jpg":"image/jpeg",".png":"image/png"};
  server=createServer(async(req,res)=>{
    const url=new URL(req.url,"http://127.0.0.1");
    const send=(data,status=200)=>res.writeHead(status,{"Content-Type":"application/json"}).end(JSON.stringify(data));
    try {
      if(url.pathname==="/config.json")return send({supabaseUrl:"http://"+req.headers.host,publishableKey:"sb_publishable_fixture",warUrl:"http://"+req.headers.host+"/guild-war/control",sharedBossUrl:"http://"+req.headers.host+"/shared-boss/control",bossUrl:"http://"+req.headers.host+"/world-boss/control"});
      if(url.pathname==="/auth/v1/token"){
        let raw="";for await(const part of req)raw+=part;
        const body=JSON.parse(raw);
        const who=accounts.find(a=>a.email===body.email);
        if(!who || body.password!=="fixture-password")return send({message:"invalid"},400);
        return send({access_token:who.token,refresh_token:"fixture",expires_in:3600,user:{id:who.id,email:who.email,app_metadata:{},user_metadata:{}}});
      }
      if(url.pathname==="/auth/v1/logout"){
        assert.equal(url.searchParams.get("scope"),"local");
        return res.writeHead(204).end();
      }
      if(["/guild-war/control","/world-boss/control","/shared-boss/control"].includes(url.pathname)){
        let raw="";for await(const part of req)raw+=part;
        const dto=JSON.parse(raw);
        assert.ok(!req.headers.authorization);
        const result=(url.pathname==="/world-boss/control"?boss:url.pathname==="/shared-boss/control"?sharedBoss:war).manage(db.redeemAdmin(dto.pass),dto);
        return send(result,result.error?422:200);
      }
      if(url.pathname.startsWith("/rest/v1/rpc/")){
        const method=url.pathname.split("/").at(-1);
        calls.push(method);
        assert.ok(["ro_emblem_admin_list","ro_emblem_admin_action","ro_war_admin_identity","ro_war_admin_pass",
          "ro_guild_admin_list","ro_guild_admin_detail"].includes(method));
        const actor=accounts.find(a=>"Bearer "+a.token===req.headers.authorization);
        assert.ok(actor);
        let raw="";for await(const part of req)raw+=part;
        try {return send(db.rpc(method,actor,JSON.parse(raw)));}
        catch(e){if(String(e.stderr).includes("reviewer_required"))return send({code:"42501",message:"denied"},403);throw e;}
      }
      const name=url.pathname==="/"?"index.html":url.pathname.slice(1);
      if(!/^[a-z0-9_.-]+$/.test(name) || !media[extname(name)])return res.writeHead(404).end();
      const data=await readFile(join(out,name));
      res.writeHead(200,{"Content-Type":media[extname(name)]}).end(data);
    }catch(e){errors.push(String(e));send({message:"fixture failure"},500);}
  }).listen(0,"127.0.0.1");
  await once(server,"listening");
  const url="http://127.0.0.1:"+server.address().port;
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1366,height:870},locale:"zh-TW"});
  page.setDefaultTimeout(9000);
  page.on("pageerror",error=>errors.push(String(error)));
  page.on("request",r=>{if(r.url().startsWith("http") && !r.url().startsWith(url+"/"))errors.push("unexpected external request");});
  const loc=id=>page.locator("#"+id);
  const click=id=>loc(id).click();
  const shot=async name=>{
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,"no overflow at "+name);
    await page.screenshot({path:join(shots,name+".png"),animations:"disabled"});
  };
  async function login(who) {
    await loc("email").fill(who.email);
    await loc("password").fill("fixture-password");
    await click("signin");
  }
  await page.goto(url);
  await loc("signin").getByText("登入後台").waitFor();
  await shot("login");
  await login(leader);
  await page.getByText(/沒有會徽審核權限/).waitFor();
  assert.equal(await page.locator(".choice").count(),0);
  await login(admin);
  await loc("approve").waitFor();
  assert.equal(await page.locator(".choice").count(),4);
  assert.equal(await loc("guild").innerText(),names[0]);
  await shot("review");
  await page.getByRole("button",{name:"深色背景"}).click();
  assert.equal(await loc("large").getAttribute("data-bg"),"dark");
  assert.equal(await loc("nameplate").locator("img").evaluate(e=>e.width),20);
  await click("reject");
  await loc("reason").fill("請調整圖案邊緣");
  await click("submit");
  await page.getByText(/已退回「星霜騎士團」/).waitFor();
  assert.equal(snapshot().submission.rejection,"請調整圖案邊緣");
  act(leader,"emblem",{member_id:snapshot().member_id,emblem:4,pixels:sample(0)});
  await loc("query").fill("星霜");
  await loc("guild").getByText(names[0]).waitFor();
  await click("approve");
  await click("submit");
  await page.getByText(/已公開「星霜騎士團」/).waitFor();
  assert.equal(snapshot().pixels,sample(0));
  await page.reload();
  await loc("approve").waitFor();
  await page.setViewportSize({width:390,height:844});
  await shot("mobile-list");
  await page.locator(".choice").first().click();
  await shot("mobile-review");
  assert.ok(await loc("nameplate").evaluate(n=>n.getBoundingClientRect().right <= document.documentElement.clientWidth));
  assert.ok(await loc("approve").evaluate(n=>n.getBoundingClientRect().bottom <= window.innerHeight));
  await click("back");
  await page.locator('[data-view="published"]').click();
  await page.getByRole("button",{name:/星霜騎士團/}).click();
  await click("remove");
  await shot("mobile-confirm");
  await loc("reason").fill("    ");
  await click("submit");
  assert.ok(await loc("confirm").isVisible());
  await click("cancel");
  assert.ok(snapshot().pixels);
  await page.setViewportSize({width:1366,height:870});
  await shot("published");
  await click("remove");
  await loc("reason").fill("違反公會會徽規範");
  await click("submit");
  await page.getByText(/已下架「星霜騎士團」/).waitFor();
  assert.equal(snapshot().pixels,undefined);
  assert.equal(snapshot().removal_reason,"違反公會會徽規範");
  // A reviewer can have an obsolete decision dialog open during a resubmission.
  await page.locator('[data-view="pending"]').click();
  await click("approve");
  const {id,leader:handle}=list().items[0];
  const author=accounts.find(a=>a.handle===handle);
  const {member_id}=db.rpc("ro_guild_snapshot",author).guild;
  act(author,"emblem",{member_id,emblem:4,pixels:sample(4)});
  await click("submit");
  await page.getByText(/已由其他人處理或更換/).waitFor();
  assert.ok(!list().items.some(row=>row.id===id));
  assert.ok(list().items.some(row=>row.leader===handle));
  await click("guilds-page");
  await loc("g-detail").waitFor();
  assert.ok(await loc("desk").isHidden());
  await page.locator("#g-query").fill("星霜");
  await loc("g-name").getByText(names[0]).waitFor();
  assert.equal(await page.locator(".g-choice").count(),1);
  assert.equal(await loc("g-members").locator("tr").count(),1);
  assert.ok((await loc("g-stats").innerText()).includes("Lv.2"));
  await loc("g-sort").selectOption("merit");
  await loc("g-name").getByText(names[0]).waitFor();
  await shot("guilds");
  await page.setViewportSize({width:390,height:844});
  await shot("guilds-mobile-list");
  await page.locator(".g-choice").first().click();
  await loc("g-detail").waitFor();
  await shot("guilds-mobile-detail");
  await click("g-back");
  assert.ok(await loc("g-items").isVisible());
  await page.locator("#g-query").fill("沒有這個公會");
  await page.getByText("沒有符合的公會").waitFor();
  await page.setViewportSize({width:1366,height:870});
  await click("war-page");
  assert.ok(await loc("guilds").isHidden());
  await loc("war-form").waitFor();
  await shot("war-settings");
  await page.locator('[name="hp"]').fill("212000");
  await click("war-save");await click("war-commit");
  await page.getByText("已排入待生效清單。").waitFor();
  assert.equal(war.status().maxMetal,182000);
  await loc("war-queue").getByText("取消排程").click();
  await click("war-commit");await page.getByText("排程已取消。").waitFor();
  await page.locator('[name="hp"]').fill("212000");
  await page.locator('[value="now"]').check();
  await click("war-save");await click("war-commit");
  await page.getByText("設定已生效。").waitFor();
  assert.equal(war.status().maxMetal,212000);
  await loc("war-history").getByText("還原變更前設定").first().click();
  assert.equal(await page.locator('[name="hp"]').inputValue(),"182000");
  await page.locator('[name="schedule"]').selectOption("weekly");
  await page.locator('[value="at"]').check();
  await click("war-save");await click("war-commit");
  await page.getByText("已排入待生效清單。").waitFor();
  assert.equal(war.manage("reviewer",{mode:"read"}).queue.length,1);
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>scrollTo(0,0));
  await shot("war-mobile");
  await page.locator('[name="enabled"]').uncheck();
  await page.locator('[value="now"]').check();
  await click("war-save");await shot("war-cancel");await click("war-back");
  assert.equal(war.status().open,true);
  await click("war-save");await click("war-commit");
  await page.getByText("已關閉",{exact:true}).waitFor();
  assert.equal(war.status().open,false);
  assert.equal(war.status().owner.id,"initial");
  assert.equal(war.history.list().total,0);
  await page.locator('[name="schedule"]').selectOption("dual");
  await page.locator('[name="enabled"]').check();
  assert.equal(await page.locator('[name="leftTime"]').inputValue(),"21:00");
  assert.equal(await page.locator('[name="rightTime"]').inputValue(),"23:00");
  await page.locator('[name="rightTime"]').fill("21:15");
  await click("war-save");
  assert.ok(!await loc("war-confirm").isVisible());
  await page.locator('[name="rightTime"]').fill("23:00");
  await page.locator('[value="now"]').check();
  await click("war-save");
  await loc("war-changes").getByText(/左旗 21:00–21:30.*右旗 23:00–23:30/).waitFor();
  await click("war-commit");
  await loc("war-owner").getByText(/左旗.*原城主.*右旗.*原城主/).waitFor();
  assert.equal(war.status().rules.rightMinute,1380);
  await page.evaluate(()=>scrollTo(0,0));
  await shot("dual-mobile");
  await page.setViewportSize({width:1366,height:940});
  await shot("dual-desktop");
  await page.setViewportSize({width:390,height:844});
  await click("shared-boss-page");
  await page.getByRole("heading",{name:"世界王管理"}).waitFor();
  await loc("war-form").waitFor();
  assert.equal(await page.locator('[name="startTime"]').inputValue(),"00:30");
  await shot("shared-boss-mobile");
  await click("boss-page");
  await page.getByRole("heading",{name:"副本王管理"}).waitFor();
  await loc("war-form").waitFor();
  await page.evaluate(()=>scrollTo(0,0));
  await shot("boss-mobile");
  await page.setViewportSize({width:1366,height:900});
  assert.ok(await page.locator('[name="fixedHp"]').isDisabled());
  await page.locator('[name="hpMode"]').selectOption("fixed");
  await page.locator('[name="fixedHp"]').fill("500000");
  await page.locator('[value="now"]').check();
  await shot("boss-settings");
  await click("war-save");await click("war-commit");
  await page.getByText("設定已生效。").waitFor();
  assert.equal(boss.view().event.max,500000);
  await page.locator('[name="schedule"]').selectOption("weekly");
  await click("boss-add");
  await page.locator("#boss-slots input").last().fill("17:00");
  await page.locator('[value="at"]').check();
  await shot("boss-weekly");
  await click("war-save");await click("war-commit");
  await page.getByText("已排入待生效清單。").waitFor();
  assert.deepEqual(boss.manage("test",{mode:"read"}).queue[0].rules.times,["12:00","17:00","20:00"]);
  await page.locator('[name="enabled"]').uncheck();
  await page.locator('[value="now"]').check();
  await click("war-save");
  await loc("war-impact").getByText(/不發擊殺獎勵/).waitFor();
  await shot("boss-cancel");
  await click("war-commit");
  await page.getByText("已關閉",{exact:true}).waitFor();
  assert.equal(boss.view().event.cancelled,true);
  assert.equal(war.status().maxMetal,212000);
  await click("war-page");
  await loc("war-form").waitFor();
  assert.equal(await page.locator('[name="hp"]').inputValue(),"212000");
  assert.equal(await page.locator('[name="schedule"]').inputValue(),"dual");
  await page.locator('[name="leftTime"]').fill("20:30");
  await page.locator('[name="rightDuration"]').fill("35");
  await page.locator('[value="now"]').check();
  await click("war-save");await click("war-commit");
  await page.getByText("設定已生效。").waitFor();
  assert.equal(war.status().rules.startMinute,1230);
  assert.equal(war.status().rules.rightDuration,35);
  await click("logout");
  await loc("signin").waitFor();
  assert.equal(await loc("items").innerHTML(),"");
  assert.equal(await loc("g-items").innerHTML(),"");
  assert.equal(await loc("g-members").innerHTML(),"");
  assert.deepEqual(errors,[]);
  assert.ok(calls.includes("ro_emblem_admin_action"));
  console.log("Dashboard login, denial, review, resubmission, publication, search, mobile and takedown passed. No gameplay lease claimed.");
} catch(e) {
  console.error(errors);
  if(browser)await browser.contexts()[0]?.pages()[0]?.screenshot({path:join(shots,"failure.png")});
  throw e;
} finally {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  db?.close();
  war.close();
  await rm(out,{force:true,recursive:true});
}
