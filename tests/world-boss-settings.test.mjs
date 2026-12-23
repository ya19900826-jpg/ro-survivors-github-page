import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {createWorldBoss} from "../server/world-boss.mjs";
import {createPartyServer} from "../server/party-server.mjs";
import {bossWindow,initialBossRules,validBossRules} from "../server/world-boss-settings.mjs";
import {worldBossTickerText,worldBossNoticeText,worldBossPanelHtml} from "../ro-survivors-frontend-2026-12-02/standalone-world-boss.js";

const noon=Date.parse("2026-12-18T12:00:00+08:00"), minute=60000;
const user={key:"anon:player-1234567890123456",name:"夏月",job:"knight",run:"test-hero-100"};
const read=boss=>boss.manage("operator",{mode:"read"});
function set(boss,patch,mode="now",due=null){
  const s=read(boss);
  const answer=boss.manage("operator",{mode,due,rules:{...s.rules,...patch},version:s.version,confirmCancel:s.event?.id});
  assert.equal(answer.error,undefined);
  return answer;
}
function fileFor(t){
  const folder=mkdtempSync(join(tmpdir(),"boss-live-"));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  return join(folder,"world-boss.json");
}
test("fixed HP scales the live pool but preserves identity, contribution, report timing and receipts",()=>{
  let now=noon+302000;
  const boss=createWorldBoss({now:()=>now,firstPool:100000});
  const eventId=boss.view().event.id;
  const hit={...user,seq:1,eventId,points:1000};
  assert.equal(boss.report(hit).accepted,600);
  set(boss,{auto:false,hp:200000});
  const current=boss.view(user.key);
  assert.equal(current.event.id,eventId);
  assert.deepEqual([current.event.left,current.event.max,current.me.points,current.me.pooled],[198800,200000,600,600]);
  assert.equal(boss.report(hit).reason,"duplicate");
  assert.equal(boss.report({...hit,seq:2}).accepted,0);
  assert.ok(!("history" in current||"rules" in current||"queue" in current));
  now+=60*minute;
  assert.equal(boss.view().event.max,200000);
  set(boss,{auto:true});
  assert.equal(boss.view().event.max,200000);
  boss.report({...user,seq:1,points:1000});
  now+=60*minute;
  assert.ok(boss.view().event.max<200000);
});

test("cancel ends a hunt without a ranking, victory, escape settlement or reward even after restart",t=>{
  let now=noon+minute;
  const file=fileFor(t);
  let boss=createWorldBoss({file,now:()=>now,firstPool:90000});
  const notices=[];
  boss.subscribe((type,data)=>notices.push({type,...data}));
  boss.report({...user,seq:1,points:500});
  const s=read(boss);
  const close={mode:"now",rules:{...s.rules,enabled:false},version:s.version};
  assert.equal(boss.manage("operator",close).error,"confirm_cancel");
  assert.equal(boss.view().active,true);
  set(boss,{enabled:false});
  assert.equal(read(boss).event.result,"cancelled");
  assert.equal(boss.pool,90000);
  assert.equal(boss.report({...user,seq:1,points:500,eventId:s.event.id}).reason,"closed");
  assert.equal(boss.claimRankReward({...user,eventId:s.event.id,claimId:randomUUID()}).status,"ineligible");
  assert.deepEqual(notices.map(n=>n.type),["open","cancelled"]);
  const text=(es,en,zh)=>zh;
  assert.match(worldBossNoticeText(notices.at(-1),text),/不列入戰績/);
  assert.match(worldBossTickerText(boss.view(),now,text),/已取消/);
  assert.match(worldBossPanelHtml(boss.view(),{text,escape:x=>x,now}),/已取消/);
  assert.deepEqual(boss.view().event.top,[]);
  assert.equal(boss.view().event.lastHit,null);
  assert.equal(JSON.parse(readFileSync(file)).event.players.length,0);
  boss.history?.close();
  now+=24*60*minute;
  boss=createWorldBoss({now:()=>now,file});
  assert.equal(boss.view().active,false);
  assert.equal(boss.view().next,null);
  assert.equal(boss.view().event.cancelled,true);
  if(boss.history)assert.equal(boss.history.list(20,0).total,0);
  set(boss,{enabled:true,schedule:"manual",duration:20});
  assert.equal(boss.view().active,true);
  const fresh=boss.view().event.id;
  assert.notEqual(fresh,s.event.id);
  assert.equal(boss.report({...user,seq:2,eventId:s.event.id,points:200}).reason,"closed");
  now+=20*minute;
  assert.equal(boss.view().active,false);
  assert.equal(boss.view().event.result,"escaped");
  assert.equal(boss.view().next,null);
  if(boss.history)assert.equal(boss.history.list(20,0).total,1);
  boss.history?.close();
});

test("a completed hunt and previously earned rewards survive disabling",()=>{
  const boss=createWorldBoss({now:()=>noon+2000,firstPool:400,random:()=>.25});
  const hit={...user,seq:1,points:500,eventId:boss.view().event.id};
  const won=boss.report(hit);
  assert.ok(won.lastHitReward);
  set(boss,{enabled:false});
  assert.equal(boss.view().event.result,"defeated");
  assert.equal(boss.report(hit).lastHitReward,won.lastHitReward);
  assert.equal(boss.claimRankReward({...hit,claimId:randomUUID()}).status,"granted");
});

test("next and timed changes persist, reject stale controls and respect the old result at cutoff",t=>{
  const file=fileFor(t);
  let now=noon+200;
  let boss=createWorldBoss({file,now:()=>now});
  const original=read(boss);
  const queued=set(boss,{auto:false,hp:500000},"next");
  assert.equal(queued.queue[0].effectiveAt,noon+30*minute);
  assert.equal(boss.view().event.max,90000);
  assert.equal(boss.manage("operator",{mode:"cancel",target:queued.queue[0].id,version:original.version}).error,"changed");
  set(boss,{enabled:false},"at",noon+65*minute);
  boss.history?.close();
  boss=createWorldBoss({file,now:()=>now});
  assert.equal(read(boss).queue.length,2);
  now=noon+30*minute;
  assert.equal(boss.view().event.result,"escaped");
  assert.equal(boss.view().event.max,90000);
  now=noon+60*minute;
  assert.equal(boss.view().event.max,500000);
  now+=5*minute;
  assert.equal(boss.view().event.cancelled,true);
  assert.equal(read(boss).queue.length,0);
  assert.equal(read(boss).history.length,2);
  assert.equal(boss.view().next,null);
  const next=set(boss,{enabled:true},"at",now+30*minute);
  assert.equal(boss.manage("operator",{mode:"cancel",target:next.queue[0].id,version:next.version}).queue.length,0);
  now+=60*minute;
  assert.equal(boss.view().active,false);
  boss.history?.close();
});

test("Taiwan multi-slot schedules validate weekends, midnight and overlapping windows",()=>{
  const r={...initialBossRules(["12:00","23:30"],60,200000),days:65};
  assert.ok(validBossRules(r));
  for(const invalid of [{days:0},{duration:0},{times:["24:10"]},{times:[]},{times:["12:00","12:01"]},
    {times:["23:30","00:15"]},{hp:0},{hp:1.5},{auto:1},{schedule:"repeat",interval:15},{other:1}]){
    assert.ok(!validBossRules({...r,...invalid}));
  }
  assert.equal(bossWindow(noon,r).next.startsAt,noon+24*60*minute);
  assert.equal(bossWindow(noon+36*60*minute,r).current.startsAt,noon+(36*60-30)*minute);
  assert.equal(bossWindow(noon+36*60*minute,r).next.startsAt,noon+48*60*minute);
});

test("admin HTTP endpoint consumes one-use passes without restarting or changing guild wars",async t=>{
  const boss=createWorldBoss({now:()=>noon});
  const keys=new Set(),origin="https://admin.example.test";
  const ticket=()=>{const id=randomUUID();keys.add(id);return id;};
  const {createGuildWar}=await import("../server/guild-war.mjs");
  const arena=createGuildWar({now:()=>noon});
  const app=createPartyServer({worldBoss:boss,guildWar:{arena,adminOrigin:origin,redeemAdmin:id=>keys.delete(id)?"operator":null}});
  t.after(()=>app.close());
  const url=await app.listen();
  const post=(data,source=origin)=>fetch(url+"/world-boss/control",{method:"POST",headers:{origin:source,"content-type":"application/json"},body:JSON.stringify(data)});
  const pass=ticket();
  assert.equal((await post({pass,mode:"read"},"https://elsewhere.invalid")).status,403);
  const state=await (await post({mode:"read",pass})).json();
  assert.equal((await post({mode:"read",pass})).status,403);
  const changed=await post({mode:"now",version:state.version,rules:{...state.rules,hp:750000,auto:false},pass:ticket()});
  assert.equal(changed.status,200);
  const current=await (await fetch(url+"/world-boss")).json();
  assert.equal(current.event.max,750000);
  assert.equal(current.active,true);
  assert.equal(arena.manage("operator",{mode:"read"}).history.length,0);
  assert.ok(!JSON.stringify(current).includes("operator"));
  assert.equal((await post({mode:"now",version:state.version,rules:state.rules,pass:ticket()})).status,409);
});

test("scheduled reopening waits for a whole slot and never backdates a fight",()=>{
  let now=noon+35*minute;
  const boss=createWorldBoss({now:()=>now});
  set(boss,{enabled:false});
  const opening=set(boss,{enabled:true},"at",noon+65*minute);
  assert.equal(opening.nextStart,noon+120*minute);
  now=noon+65*minute;
  assert.equal(boss.view().active,false);
  assert.equal(boss.view().next,noon+120*minute);
  now=noon+120*minute;
  assert.equal(boss.view().active,true);
  const oldId=boss.view().event.id;
  set(boss,{enabled:false});
  assert.equal(set(boss,{enabled:true}).open,false);
  assert.equal(boss.view().event.id,oldId);
  assert.equal(boss.view().event.cancelled,true);
});

test("a failed settings write keeps the live hunt and its contributions intact",t=>{
  const file=join(fileFor(t),"missing","world-boss.json");
  const boss=createWorldBoss({now:()=>noon+2*minute,file});
  boss.report({...user,seq:1,points:500});
  const before=read(boss);
  const close={mode:"now",version:before.version,rules:{...before.rules,enabled:false},confirmCancel:before.event.id};
  assert.equal(boss.manage("operator",close).error,"unavailable");
  assert.deepEqual(read(boss),before);
  assert.equal(boss.view(user.key).me.points,500);
  boss.history?.close();
});

const zh=(es,en,tw)=>tw;
const panel=state=>worldBossPanelHtml(state,{text:zh,escape:value=>String(value).replaceAll("<","&lt;")});

test("players see the effective weekly schedule, never pending HP, staff or cancelled commands",t=>{
  let now=noon+40*minute;
  const file=fileFor(t);
  const launch=()=>createWorldBoss({now:()=>now,file});
  let boss=launch();
  const hpOnly=set(boss,{auto:false,hp:987654},"at",now+minute);
  assert.deepEqual(boss.view().scheduleChanges,[]);
  const late=set(boss,{schedule:"weekly",days:127,times:["23:00","19:30"],duration:40},"next");
  const change={mode:"next",effectiveAt:noon+60*minute,enabled:true,schedule:"weekly",days:127,times:["19:30","23:00"],duration:40};
  const state=boss.view();
  assert.deepEqual(state.scheduleChanges,[change]);
  assert.equal(state.next,noon+450*minute);
  assert.doesNotMatch(JSON.stringify(state),/987654|operator|prior|queue|adaptive|cursor|history/);
  assert.match(panel(state),/等待開戰.*下次出現.*19:30.*排程預告.*13:00.*19:30、23:00/);
  boss.history?.close();
  boss=launch();
  assert.deepEqual(boss.view().scheduleChanges,[change]);
  boss.manage("operator",{mode:"cancel",version:read(boss).version,target:late.queue.at(-1).id});
  assert.equal(read(boss).queue.length,hpOnly.queue.length);
  assert.equal(boss.view().next,noon+60*minute);
  assert.doesNotMatch(panel(boss.view()),/排程預告|19:30|23:00/);
  boss.history?.close();
});

test("closed views suppress old times and HP, a timed manual reopening replaces the cancelled window",()=>{
  let now=noon+minute;
  const boss=createWorldBoss({now:()=>now});
  assert.match(panel(boss.view()),/戰鬥中.*本場至.*12:30.*每小時整點/);
  set(boss,{enabled:false},"at",noon+5*minute);
  set(boss,{enabled:true,schedule:"manual",duration:20},"at",noon+10*minute);
  assert.equal(boss.view().next,noon+10*minute);
  assert.match(worldBossTickerText(boss.view(),now,zh),/副本王：蟻后出現中.*即將關閉.*12:05/);
  now=noon+5*minute;
  const closed=boss.view();
  assert.equal(closed.disabled,true);
  assert.ok(!closed.timetable);
  assert.deepEqual(closed.scheduleChanges,[{mode:"at",effectiveAt:noon+10*minute,reopens:true,enabled:true,schedule:"manual",duration:20}]);
  assert.match(panel(closed),/已關閉.*討伐已取消.*排程預告.*12:10.*恢復開放.*手動一場/);
  assert.doesNotMatch(panel(closed),/wb-bar|每小時整點|12:30|現行時段|下次出現/);
  assert.match(worldBossTickerText(closed,now,zh),/已取消.*恢復開放.*12:10/);
  assert.equal(worldBossTickerText({disabled:true,next:now+minute},now,zh),null);
  now=noon+10*minute;
  assert.equal(boss.view().active,true);
  assert.deepEqual(boss.view().scheduleChanges,[]);
  assert.doesNotMatch(panel(boss.view()),/排程預告|已取消/);
});

test("a live duration edit shifts the preview of a next-round closure without changing the hunt",()=>{
  let now=noon+minute;
  const boss=createWorldBoss({now:()=>now});
  set(boss,{enabled:false},"next");
  set(boss,{duration:45},"at",noon+10*minute);
  const plan=boss.view();
  assert.deepEqual(plan.scheduleChanges.map(c=>c.effectiveAt),[noon+10*minute,noon+45*minute]);
  assert.deepEqual(plan.scheduleChanges[0],{mode:"at",effectiveAt:noon+10*minute,enabled:true,schedule:"repeat",startMinute:0,interval:60,duration:45});
  assert.deepEqual(plan.scheduleChanges[1],{mode:"next",effectiveAt:noon+45*minute,enabled:false});
  assert.equal(plan.next,null);
  assert.equal(plan.event.endsAt,noon+30*minute);
  now=noon+10*minute;
  assert.equal(boss.view().event.endsAt,noon+45*minute);
  now=noon+45*minute;
  assert.equal(boss.view().disabled,true);
  assert.equal(boss.view().event.result,"escaped");
  assert.doesNotMatch(panel(boss.view()),/排程預告|現行時段|wb-bar/);
});

test("public list, player status and south gate stream agree on a pending reopening",async t=>{
  const now=noon+40*minute;
  const boss=createWorldBoss({now:()=>now});
  set(boss,{enabled:false});
  set(boss,{enabled:true,schedule:"manual",auto:false,hp:888777},"at",now+10*minute);
  const app=createPartyServer({worldBoss:boss});
  t.after(()=>app.close());
  const url=(await app.listen())+"/world-boss";
  const publicView=await (await fetch(url)).json();
  const personal=await (await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({kind:"anon",id:"player-1234567890123456"})})).json();
  assert.deepEqual(personal.scheduleChanges,publicView.scheduleChanges);
  const stream=await fetch(url+"/stream",{signal:AbortSignal.timeout(5000)});
  const reader=stream.body.getReader(),decoder=new TextDecoder();
  let body="";
  try{
    while(!body.includes("event: state\ndata: "))body+=decoder.decode((await reader.read()).value);
    const state=JSON.parse(body.split("event: state\ndata: ")[1].split("\n")[0]);
    assert.equal(state.disabled,true);
    assert.deepEqual(state.change,publicView.scheduleChanges[0]);
    assert.doesNotMatch(body,/operator|queue|prior|888777|history|cursor/);
    assert.match(worldBossTickerText(state,now,zh),/恢復開放.*12:50/);
  }finally{await reader.cancel();}
});

test("strength starts at each event's own values and only valid changes are taken",()=>{
  const now=()=>noon+31*minute;
  const world=createWorldBoss({mode:"world",now}),dungeon=createWorldBoss({now});
  assert.deepEqual(world.strength,{attack:3,size:1.5,casting:1,spread:15,spreadMax:6,bar:1,rate:300});
  assert.deepEqual(dungeon.strength,{attack:1,size:1,casting:1,spread:15,spreadMax:6,bar:1,rate:300});
  assert.deepEqual(world.view().event.strength,{attack:3,size:1.5});
  set(world,{attack:650,size:200,casting:150,spread:5,spreadMax:10,bar:400});
  assert.deepEqual(world.strength,{attack:6.5,size:2,casting:1.5,spread:5,spreadMax:10,bar:4,rate:300});
  assert.deepEqual(world.view().event.strength,{attack:6.5,size:2});
  for(const bad of [{attack:9},{attack:5001},{attack:100.5},{size:251},{casting:0},{spread:0},{spreadMax:21},{bar:"400"},{crowd:1},{goal:0},{goal:121},{goal:4.5},{grow:301},{grow:-1},{shrink:91},{rateFirst:9},{rateMax:5001},{rateRamp:0},{rateFirst:301},{extra:1}]){
    const s=read(world);
    assert.equal(world.manage("operator",{mode:"now",rules:{...s.rules,...bad},version:s.version}).error,"invalid",JSON.stringify(bad));
  }
});

test("each boss follows its own target time and HP steps",()=>{
  let now=noon+minute;
  const make=options=>{const boss=createWorldBoss({now:()=>now,firstPool:50000,...options});return boss;};
  const dungeon=make({}),plain=make({});
  assert.deepEqual([read(plain).rules.goal,read(plain).rules.grow,read(plain).rules.shrink],[5,25,20]);
  set(dungeon,{goal:20,grow:60,shrink:10});
  const hunter=n=>({key:"anon:player-000000000000"+n,name:"獵人"+n,job:"knight",run:"test-hero-"+n});
  let seq=0;
  while([dungeon,plain].some(boss=>boss.view().event.result===null)){
    now+=3000;seq++;
    for(const boss of [dungeon,plain])if(boss.view().event.result===null)for(let n=1;n<=3;n++)boss.report({...hunter(n),seq,points:600});
  }
  const minutes=(dungeon.view().event.endedAt-dungeon.view().event.startsAt)/minute;
  assert.ok(minutes<4.5,"both fell early: "+minutes);
  assert.deepEqual([read(dungeon).adaptive,read(plain).adaptive],[80000,62500]);
});

test("each boss limits a hunter's damage by its own rate, from the next report on",()=>{
  let now=noon,seq=0;
  const boss=createWorldBoss({now:()=>now,firstPool:900000});
  const hit=()=>{now+=2000;const before=boss.view().event.left;
    boss.report({key:"anon:player-0000000000001",name:"獵人",job:"knight",run:"test-hero-1",seq:++seq,points:90000});
    return before-boss.view().event.left;};
  hit();
  assert.ok(Math.abs(hit()-441.6)<1.1,"220 a second at first");
  set(boss,{rateFirst:1000,rateMax:1000});
  assert.equal(boss.strength.rate,1000);
  assert.ok(Math.abs(hit()-2000)<1.1);
  set(boss,{rateFirst:50,rateMax:50});
  assert.ok(Math.abs(hit()-100)<1.1);
});

// The live service before the HP rules knew the strength but not these three.
test("rules without the HP steps keep the ones in force",()=>{
  const boss=createWorldBoss({mode:"world",now:()=>noon+31*minute});
  set(boss,{goal:8,grow:40,shrink:5});
  const s=read(boss),{goal,grow,shrink,...rules}=s.rules;
  const next=boss.manage("operator",{mode:"now",rules:{...rules,attack:450},version:s.version}).rules;
  assert.deepEqual([next.goal,next.grow,next.shrink,next.attack],[8,40,5,450]);
});

test("rules from an older dashboard or snapshot keep the strength in force",t=>{
  let now=noon+minute;
  const file=fileFor(t),strong=["attack","size","casting","spread","spreadMax","bar","crowd","goal","grow","shrink","rateFirst","rateMax","rateRamp"];
  const old=rules=>Object.fromEntries(Object.entries(rules).filter(([k])=>!strong.includes(k)));
  let boss=createWorldBoss({file,now:()=>now});
  set(boss,{attack:200});
  let s=read(boss);
  assert.equal(boss.manage("operator",{mode:"now",rules:{...old(s.rules),duration:20},version:s.version}).rules.attack,200);
  set(boss,{duration:25},"next");
  const saved=JSON.parse(readFileSync(file,"utf8")),c=saved.bossControl;
  delete c.adaptivePart;
  c.rules=old(c.rules);
  for(const job of [...c.queue,...c.history])for(const k of ["rules","prior"])if(job[k])job[k]=old(job[k]);
  writeFileSync(file,JSON.stringify(saved));
  boss=createWorldBoss({file,now:()=>now});
  s=read(boss);
  assert.deepEqual([s.rules.attack,s.rules.duration,s.adaptivePart],[100,20,50000]);
  now+=30*minute;
  assert.deepEqual([read(boss).rules.duration,boss.strength.attack],[25,1]);
});

test("a pool that grows with the hunters keeps its share, and calibrates one hunter's part",()=>{
  let now=noon+minute;
  const boss=createWorldBoss({now:()=>now,firstPool:90000});
  set(boss,{crowd:true});
  assert.equal(boss.view().event.max,90000,"the open hunt keeps its own pool");
  now=noon+60*minute;
  assert.equal(boss.view().event.max,50000);
  const run=i=>({key:"anon:player-000000000000"+i,name:"獵人"+i,job:"knight",run:"test-hero-"+i});
  let seq=0;
  const hit=(i,times=1)=>{for(let n=0;n<times;n++){now+=3000;boss.report({...run(i),seq:++seq,points:600});}};
  hit(1,3);
  assert.equal(boss.view().event.max,50000,"the first hunter is already in it");
  hit(2,2);
  assert.equal(boss.view().event.max,50000,"not yet a hunter");
  const before=boss.view().event;
  hit(2);
  const after=boss.view().event;
  assert.equal(after.max,100000);
  assert.ok(Math.abs(after.share-before.share)<.007&&after.share<before.share);
  hit(2,3);
  assert.equal(boss.view().event.max,100000,"counted once");
  // A new fixed part applies to everyone who is in.
  set(boss,{auto:false,hp:20000});
  const fixed=boss.view().event;
  assert.equal(fixed.max,40000);
  assert.ok(Math.abs(fixed.share-after.share)<.02);
  set(boss,{auto:true});
  while(boss.view().event.result===null)hit(1);
  assert.equal(boss.view().event.result,"defeated");
  const s=read(boss);
  assert.deepEqual([s.adaptivePart,s.pool,s.adaptive],[25000,25000,90000]);
  now=noon+120*minute;
  assert.equal(boss.view().event.max,25000);
});
