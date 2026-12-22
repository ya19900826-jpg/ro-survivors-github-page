import {test} from "node:test";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {createGuildWar, newRound, standings} from "../server/guild-war.mjs";
import {createGuildWarHistory} from "../server/guild-war-history.mjs";
import {createPartyServer} from "../server/party-server.mjs";
import {warNoticeText} from "../ro-survivors-frontend-2026-12-02/standalone-town-war-news.js";
import {HOUR,METAL_HP} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";

const guild=(id,name=id,emblem=0)=>({id,name,emblem});
const home=guild("private-home","原城",1),first=guild("private-first","先鋒",5),last=guild("private-last","後衛",10);
const row=(g,captures,kills,reached)=>({...g,captures,kills,reached});
const tied=[row(home,1,0,0),row(first,1,0,1),row(last,1,0,2)];
function journal(t){
  const dir=mkdtempSync(join(tmpdir(),"war-history-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return join(dir,"guild-war.json");
}

test("only the last defender gets five points on settlement; never re-score archived decisions",t=>{
  const file=journal(t);
  const previous={start:0,end:HOUR,winner:home,rows:tied.map((r,i)=>({...r,openingOwner:i===0,score:1}))};
  const round={...newRound(HOUR,home,previous),rows:tied,sequence:2,holder:last.id};
  writeFileSync(file,JSON.stringify({v:3,maxMetal:METAL_HP,round,seats:[],serial:0}));
  let at=HOUR+10;
  let arena=createGuildWar({file,now:()=>at});
  const posted=[];
  arena.subscribe(value=>posted.push(value));
  assert.equal(arena.history.list().total,1);
  assert.equal(arena.history.detail(0).winner.name,home.name);
  assert.equal(arena.status().holdPoints,5);
  assert.ok(arena.rank().every(r=>r.score===1 && r.holdBonus===undefined));
  assert.equal(arena.history.detail(HOUR),null);
  at=HOUR*2;
  const result=arena.status().previous;
  assert.equal(result.winner.id,last.id);
  assert.equal(posted[0].guild,last.name);
  assert.equal(posted[0].score,6);
  assert.equal(posted[0].holdBonus,5);
  const detail=arena.history.detail(HOUR);
  assert.deepEqual(detail.rows.map(r=>[r.captures,r.holdBonus,r.score]),[[1,5,6],[1,0,1],[1,0,1]]);
  assert.deepEqual(detail.rows.map(r=>[r.name,r.captures,r.kills,r.winner,r.openingOwner]),[
    [last.name,1,0,true,false],[home.name,1,0,false,true],[first.name,1,0,false,false],
  ]);
  assert.equal(arena.status().owner.id,last.id);
  assert.equal(arena.status().rows[0].score,1);
  arena.close();
  arena=createGuildWar({file,now:()=>at});
  assert.deepEqual(arena.history.detail(HOUR),detail);
  assert.equal(arena.history.list().total,2);
  assert.equal(arena.history.detail(0).rows[0].winner,true);
  assert.equal(arena.history.detail(0).rows[0].holdBonus,undefined);
  at+=HOUR;
  assert.equal(arena.status().previous.winner.id,last.id);
  assert.equal(arena.status().previous.rows[0].score,6,"uncontested defense includes opening credit");
  assert.equal(arena.status().previous.rows[0].captures,1);
  assert.equal(arena.history.detail(2*HOUR).rows[0].holdBonus,5);
  assert.equal(arena.history.list().total,3);
  arena.close();
});

test("two captures plus five points, preserved tie order, and no automatic win for the last holder",()=>{
  const order=(rows,original,holder)=>standings(rows,original,holder)[0].id;
  const defenders=row(last,2,9,14);
  const ranked=standings([row(home,6,2,10),defenders],home.id,last.id);
  assert.deepEqual([ranked[0].id,ranked[0].captures,ranked[0].holdBonus,ranked[0].score],[last.id,2,5,7]);
  assert.equal(defenders.captures,2);
  assert.equal(order([row(home,7,0,12),defenders],home.id,last.id),home.id);
  assert.equal(order([row(first,8,0,13),defenders],null,last.id),first.id);
  assert.equal(order([row(first,7,8,13),defenders],null,last.id),last.id);
  assert.equal(order([row(first,7,9,13),defenders],null,last.id),first.id);
  assert.ok(standings(tied.slice(1),null,null).every(r=>r.holdBonus===0));
});

test("equal kills without a castle produce merit for both guilds and no winner award",async t=>{
  const file=journal(t);
  const round={...newRound(0),rows:[row(first,0,3,0),row(last,0,3,0)]};
  writeFileSync(file,JSON.stringify({v:3,maxMetal:METAL_HP,round,seats:[],serial:0}));
  const reports=[];
  const arena=createGuildWar({file,now:()=>HOUR,reportProgress:report=>reports.push(report)});
  try{
    const done=arena.status().previous;
    assert.equal(done.winner,null);
    assert.ok(done.rows.every(r=>r.score===0&&r.merit===3&&r.winnerMerit===undefined));
    await arena.flushProgress();
    assert.equal(reports.length,2);
    assert.ok(reports.every(r=>r.settled&&r.winner===false));
  }finally{arena.close();}
});

test("the final holder gets ranking points while the winning guild alone gets winner merit",async t=>{
  const file=journal(t);
  // Seven attacks on the castle held at the start, with a last-minute
  // counterattack by a third guild. The defending bonus cannot erase a six-point lead.
  const round={...newRound(0,home),holder:last.id,sequence:15,
    rows:[row(home,8,1,14),row(first,6,0,11),row(last,2,140,15)]};
  writeFileSync(file,JSON.stringify({v:3,maxMetal:METAL_HP,round,seats:[],serial:0}));
  const reports=[];
  const arena=createGuildWar({file,now:()=>HOUR,reportProgress:report=>reports.push(report)});
  const events=[];
  arena.subscribe(event=>events.push(event));
  const done=arena.status().previous;
  assert.equal(done.winner.id,home.id);
  assert.deepEqual(done.rows.map(r=>[r.captures,r.holdBonus,r.score]),[[8,0,8],[2,5,7],[6,0,6]]);
  assert.deepEqual(done.rows.map(r=>[r.id,r.merit,r.winnerMerit??0]),[
    [home.id,136,100],[last.id,150,0],[first.id,30,0],
  ]);
  await arena.flushProgress();
  assert.deepEqual(reports.map(r=>[r.guild,r.captures,r.kills,r.winner]),[
    [home.id,7,1,true],[last.id,2,140,false],[first.id,6,0,false],
  ]);
  assert.equal(events[0].winnerMerit,100);
  const {rows}=arena.history.detail(0);
  assert.deepEqual(rows.map(r=>[r.name,r.winner,r.holdBonus,r.score]),[
    [home.name,true,0,8],[last.name,false,5,7],[first.name,false,0,6],
  ]);
  assert.match(warNoticeText(events[0]).detail,/結算 8 分 · 後衛 守城 \+5/);
  assert.equal(arena.status().rows[0].score,1);
  assert.equal(events.length,1);
  arena.close();
});

test("the archive is immutable, atomic, paginated, and preserves empty rounds",()=>{
  const db=createGuildWarHistory();
  try{
    const match={start:HOUR,end:HOUR*2,rows:tied,winner:home};
    assert.throws(()=>db.archive({...match,rows:[tied[0],{...tied[1],kills:-1}]}));
    assert.equal(db.list().total,0);
    assert.ok(db.archive(match));
    assert.equal(db.archive({...match,winner:last}),false);
    assert.equal(db.detail(HOUR).winner.name,home.name);
    assert.equal(db.detail(HOUR,1,2).rows[0].place,3);
    assert.ok(db.archive({start:0,end:HOUR,rows:[],winner:null}));
    assert.deepEqual(db.list(1,1).rounds,[{start:0,end:HOUR,guilds:0,winner:null}]);
    assert.deepEqual(db.detail(0).rows,[]);
    assert.deepEqual(db.list(1,2).rounds,[]);
  }finally{db.close();}
});

test("backfill uses only previous, supports both old score and new capture counts, never imports seats",t=>{
  const file=journal(t),source=file+".before";
  const previous={start:0,end:HOUR,winner:home,rows:[
    {...row(home,5,7,10),bonus:1,score:6},{...row(first,6,2,11),bonus:0,score:6},
  ]};
  writeFileSync(source,JSON.stringify({previous,rows:[{name:"unsettled"}],seats:["private-seat"]}));
  execFileSync(process.execPath,["scripts/import-guild-war-history.mjs",file,source,source],{stdio:"pipe"});
  const db=createGuildWarHistory(file);
  assert.equal(db.list().total,1);
  assert.deepEqual(db.detail(0).rows.map(r=>[r.name,r.captures,r.kills]),[[home.name,6,7],[first.name,6,2]]);
  assert.doesNotMatch(JSON.stringify(db.detail(0)),/private-|unsettled/);
  db.close();
});

test("public history routes expose completed results only, including on a boundary read",async t=>{
  let at=0;
  const arena=createGuildWar({owner:home,now:()=>at});
  const app=createPartyServer({guildWar:{arena,redeem:()=>null},allowLocal:false,origins:["https://game.example"]});
  const url=await app.listen()+"/guild-war/";
  t.after(()=>app.close());
  const get=path=>fetch(url+path);
  assert.equal((await (await get("history")).json()).total,0);
  at=HOUR;
  const res=await get("history?limit=1&offset=0");
  assert.equal(res.status,200);
  assert.equal((await res.json()).rounds[0].winner.name,home.name);
  assert.equal((await (await get("history/0")).json()).rows[0].captures,1);
  for(const suffix of ["?limit=101","?limit=0","?offset=-1","?limit=1.2","?offset=notanumber"]){
    assert.equal((await get("history"+suffix)).status,400);
  }
  for(const path of ["history/"+HOUR,"history/not-an-id","history/0/extra","guild-war.json","history.sqlite"]){
    assert.equal((await get(path)).status,404);
  }
  assert.equal((await fetch(url+"history",{method:"POST"})).status,404);
  const page=await get("records");
  assert.match(page.headers.get("content-security-policy"),/img-src data:/);
  assert.match(page.headers.get("content-security-policy"),/frame-ancestors 'none'/);
  assert.match(await page.text(),/公會戰歷史戰績/);
  const origin="https://"+new URL(url).host;
  for(const path of ["history.js","history.css","emblem.js"]){
    const asset=url+"standalone-guild-war-"+path;
    assert.equal((await fetch(asset,{headers:{origin}})).status,200);
    assert.equal((await fetch(asset,{headers:{origin:origin+".other.example"}})).status,403);
  }
  assert.equal((await fetch(url+"history",{headers:{origin}})).status,200);
  assert.equal((await fetch(new URL("/health",url),{headers:{origin}})).status,403);
  assert.equal((await fetch(url+"history",{method:"POST",headers:{origin}})).status,403);
});

test("guild names and emblems follow the verified guild without changing archived winners",t=>{
  let at=0;
  const file=journal(t);
  const pixels="webp:UklGRiQAAABXRUJQVlA4TBcAAAAvP8APEAfQvW61roEBICH8f69F9D/1AwA=", events=[];
  const arena=createGuildWar({file,owner:home,now:()=>at});
  arena.subscribe(notice=>events.push(notice));
  arena.refreshEmblem({guild:home.id,emblem:1,pixels});
  assert.equal(arena.status().owner.pixels,pixels);
  at=HOUR;
  const previous=arena.status().previous;
  assert.equal(events[0].pixels,pixels);
  assert.equal(previous.winner.pixels,pixels);
  const before=arena.status().rows;
  arena.refreshEmblem({guild:home.id,name:"新城主",emblem:1,pixels});
  assert.equal(arena.status().owner.name,"新城主");
  assert.deepEqual(arena.status().rows,[{...before[0],name:"新城主"}]);
  assert.equal(previous.winner.name,home.name);
  arena.refreshEmblem({guild:home.id,emblem:1});
  assert.equal(arena.status().owner.pixels,undefined);
  assert.equal(arena.status().rows[0].pixels,undefined);
  assert.equal(previous.winner.pixels,pixels);
  at+=HOUR;
  arena.status();
  arena.close();
  const db=createGuildWarHistory(file);
  try {
    assert.deepEqual(db.list().rounds.map(r=>r.winner.pixels),[undefined,pixels]);
    assert.deepEqual(db.list().rounds.map(r=>r.winner.name),["新城主",home.name]);
    assert.equal(db.detail(0).rows[0].pixels,pixels);
    assert.equal(db.detail(0).winner.pixels,pixels);
    assert.equal(db.detail(HOUR).rows[0].pixels,undefined);
  } finally { db.close(); }
});

test("upgrading a pre-emblem database retains scores and allows custom artwork in later rounds",async t=>{
  const file=journal(t);
  const {DatabaseSync}=await import("node:sqlite");
  const legacy=new DatabaseSync(file+".history.sqlite");
  legacy.exec(`
    CREATE TABLE rounds (start INTEGER PRIMARY KEY, ends INTEGER, guilds INTEGER, winnerName TEXT, winnerEmblem INTEGER);
    CREATE TABLE standings (start INTEGER, place INTEGER, name TEXT, emblem INTEGER, captures INTEGER,
      kills INTEGER, openingOwner INTEGER, winner INTEGER, holdBonus INTEGER, PRIMARY KEY(start,place));
    INSERT INTO rounds VALUES(0,3600000,1,'先鋒',5);
    INSERT INTO standings VALUES(0,1,'先鋒',5,2,3,0,1,5);
  `);
  legacy.close();
  const db=createGuildWarHistory(file);
  try {
    assert.deepEqual(db.detail(0).winner,{name:"先鋒",emblem:5});
    assert.equal(db.detail(0).rows[0].score,7);
    const winner={...home,pixels:"/".repeat(444)};
    db.archive({start:HOUR,end:2*HOUR,rows:[row(winner,2,3,1)],winner});
    assert.equal(db.list().rounds[0].winner.pixels,winner.pixels);
  } finally { db.close(); }
});

test("a removal replaces only the live badge and never changes a settled image or score",t=>{
  const file=journal(t),pixels="webp:UklGRiQAAABXRUJQVlA4TBcAAAAvP8APEAfQvW61roEBICH8f69F9D/1AwA=";
  const owner={...home,pixels};
  let at=0;
  let arena=createGuildWar({file,now:()=>at,owner});
  at=HOUR;
  const previous=structuredClone(arena.status().previous);
  const saved=arena.history.detail(0);
  const removed=createHash("sha256").update(home.id+"\x1f"+pixels).digest("hex");
  const unrelated=createHash("sha256").update(first.id+"\x1f"+pixels).digest("hex");
  arena.setEmblemRemovals([unrelated]);
  assert.equal(arena.status().owner.pixels,pixels);
  arena.setEmblemRemovals([removed]);
  const verify=()=>{
    const s=arena.status();
    assert.equal(s.owner.pixels,undefined);
    assert.equal(s.owner.emblem,home.emblem);
    assert.equal(s.rows[0].pixels,undefined);
    assert.equal(s.rows[0].captures,1);
    assert.equal(s.previous.winner.pixels,pixels);
    assert.deepEqual(s.previous,previous);
    assert.deepEqual(arena.history.detail(0),saved);
    assert.equal(arena.history.list().rounds[0].winner.pixels,pixels);
  };
  verify();
  arena.close();
  arena=createGuildWar({file,now:()=>at});
  assert.throws(()=>arena.setEmblemRemovals(["invalid"]));
  verify();
  const notices=[];
  arena.subscribe(e=>notices.push(e));
  at=HOUR*2;
  assert.equal(arena.status().previous.winner.pixels,undefined);
  assert.equal(notices[0].pixels,undefined);
  assert.equal(notices[0].score,6);
  assert.deepEqual(arena.history.detail(0),saved);
  assert.equal(arena.history.detail(HOUR).winner.pixels,undefined);
  arena.close();
});
