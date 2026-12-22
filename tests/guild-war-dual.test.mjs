import {createLedger} from "./fixtures/guild-war-ledger.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createHash} from "node:crypto";
import {defaults,validRules,currentSlot,nextSlot,castleAt} from "../server/guild-war-settings.mjs";
import {freshBuild,HOUR} from "../ro-survivors-frontend-2026-12-02/standalone-guild-war-rules.js";
import {castleBanners} from "../ro-survivors-frontend-2026-12-02/standalone-town-banners.js";
import {warNoticeText} from "../ro-survivors-frontend-2026-12-02/standalone-town-war-news.js";

const dual={...defaults,schedule:"dual",startMinute:1260,duration:30,rightMinute:1380,rightDuration:30,hp:100};
const date=Date.parse("2026-12-18T00:00:00+08:00");
const at=(h,m=0)=>date+h*HOUR+m*60000;
const owner={id:"prior",name:"原城主",emblem:2};
const read=arena=>arena.manage("operator",{mode:"read"});
function change(arena,rules,mode="now",due){
  const state=read(arena);
  const result=arena.manage("operator",{mode,due,rules,version:state.version,confirmCancel:state.start});
  assert.ok(!result.error,result.error);
  return result;
}
function battle(t,initial=dual,home=owner){
  const folder=mkdtempSync(join(tmpdir(),"dual-war-"));
  let time=at(20,10);
  const launch=()=>createLedger({file:join(folder,"war.json"),owner:home,initial,now:()=>time});
  let arena=launch();
  t.after(()=>{arena.close();rmSync(folder,{recursive:true,force:true});});
  return {
    get arena(){return arena;},
    go(h,m=0){time=at(h,m);return arena.status();},
    restart(){arena.close();arena=launch();return arena.status();},
    capture(name,emblem){
      time=Math.max(time,arena.status().attackersEnterAt);
      const seat=arena.join({guild:name,seat:name,name,emblem},{name:"Player",look:{job:"swordsman",gender:"m"}},
        {...freshBuild("swordsman"),skills:["bash","magnum","sword_dance","shield_bash"]},arena.start);
      assert.ok(seat.id,seat.error);
      arena.resolve(seat.id,{t:"native",seq:1,life:1,hits:[[0,100,0]]});
      assert.equal(arena.status().holder,name);
    },
  };
}
test("both flags start at the default Emperium HP",t=>{
  const game=battle(t,{...dual,hp:defaults.hp});
  for(const [hour,flag] of [[21,"left"],[23,"right"]]){
    const state=game.go(hour);
    assert.equal(state.castle,flag);
    assert.equal(state.maxMetal,182000);
    assert.equal(state.metal,state.maxMetal);
  }
});
test("two Taipei slots, including midnight rollover, reject overlaps and reversed flags",()=>{
  assert.ok(validRules(dual));
  assert.equal(nextSlot(dual,at(12)),at(21));
  assert.equal(currentSlot(dual,at(21,29)),at(21));
  assert.equal(currentSlot(dual,at(21,30)),null);
  assert.equal(nextSlot(dual,at(21,30)),at(23));
  assert.equal(nextSlot(dual,at(23,30)),at(45));
  const friday={...dual,days:32,rightDuration:90};
  assert.equal(castleAt(friday,currentSlot(friday,at(24,29))),"right");
  assert.equal(currentSlot(friday,at(24,30)),null);
  assert.equal(nextSlot(friday,at(24)),at(21+7*24));
  for(const patch of [{rightMinute:1270},{rightMinute:1230},{rightMinute:1440},{rightDuration:1321},
    {rightDuration:0},{rightDuration:30.5},{rightMinute:"1380"},{extra:"field"}]){
    assert.equal(validRules({...dual,...patch}),false);
  }
});
test("single incumbent seeds both flags once, settlements, scoring and replay stay independent",t=>{
  const game=battle(t,defaults);
  change(game.arena,dual,"next");
  const idle=game.go(21);
  assert.equal(idle.castle,"left");
  assert.equal(idle.attackersEnterAt,at(21)+5000);
  assert.deepEqual(idle.castles,{left:owner,right:owner});
  const notices=[];
  game.arena.subscribe(n=>notices.push(n));
  game.capture("Rabbit",4);
  assert.equal(castleBanners(game.arena.status()).left.name,owner.name);
  const gap=game.go(21,30);
  assert.equal(gap.open,false);
  assert.equal(gap.nextCastle,"right");
  assert.equal(gap.previous.winner.name,"Rabbit");
  assert.equal(gap.previous.rows[0].score,6);
  assert.match(warNoticeText(notices.at(-1)).detail,/左旗/);
  assert.equal(game.restart().castles.left.name,"Rabbit");
  assert.equal(game.arena.history.detail(at(21)).castle,"left");
  const right=game.go(23);
  assert.equal(right.attackersEnterAt,at(23)+5000);
  assert.equal(right.owner.id,owner.id);
  assert.equal(right.rows[0].captures,1);
  game.capture("騎行",7);
  assert.equal(game.restart().holder,"騎行");
  const settled=game.go(23,30);
  assert.equal(settled.nextCastle,"left");
  assert.deepEqual(castleBanners(settled),{left:{name:"Rabbit",emblem:4},right:{name:"騎行",emblem:7}});
  assert.deepEqual(game.arena.history.list().rounds.slice(0,2).map(r=>r.castle),["right","left"]);
  assert.deepEqual(read(game.arena).castles,{left:"Rabbit",right:"騎行"});
  game.restart();
  for(const [hour,name] of [[45,"Rabbit"],[47,"騎行"]]){
    const state=game.go(hour);
    assert.equal(state.owner.name,name);
    assert.equal(state.holder,name);
    assert.deepEqual(state.rows.map(r=>[r.name,r.captures,r.kills]),[[name,1,0]]);
    assert.equal(game.go(hour,30).previous.rows[0].score,6);
  }
});
test("time changes, scheduled changes and cancellation never transfer castle credits",t=>{
  const game=battle(t);
  assert.equal(game.arena.status().open,false);
  assert.equal(game.go(21).castle,"left");
  game.capture("Rabbit",4);
  game.go(21,30);
  const later={...dual,startMinute:1320,rightMinute:1390,rightDuration:25};
  assert.equal(change(game.arena,later).nextStart,at(23,10));
  assert.equal(game.go(22).open,false);
  change(game.arena,{...later,rightDuration:20},"at",at(23,12));
  assert.equal(game.go(23,10).end,at(23,35));
  assert.equal(game.go(23,12).end,at(23,30));
  game.capture("Visitor",8);
  change(game.arena,{...later,enabled:false});
  assert.equal(game.restart().castles.right.name,owner.name);
  assert.equal(game.arena.history.list().total,1);
  game.go(23,50);
  change(game.arena,later);
  assert.equal(game.go(46).owner.name,"Rabbit");
  assert.equal(game.go(47,10).owner.name,owner.name);
});
test("takedown updates both flags between battles, keeps the archived emblem",t=>{
  const pixels="/".repeat(444);
  const game=battle(t,dual,{...owner,pixels});
  game.go(21);
  game.go(21,30);
  game.arena.setEmblemRemovals([createHash("sha256").update(owner.id+"\x1f"+pixels).digest("hex")]);
  const state=game.restart();
  assert.deepEqual(state.castles,{left:owner,right:owner});
  assert.equal(game.arena.history.detail(at(21)).winner.pixels,pixels);
  assert.equal(game.go(23).owner.pixels,undefined);
});

test("castle flags follow the owners' new crests and never undo a capture made meanwhile",t=>{
  const first="/".repeat(444),second="+".repeat(444),game=battle(t,dual,{...owner,pixels:first});
  game.go(21);
  game.go(21,30);
  const asked=game.arena.castleOwners();
  assert.deepEqual([...asked.keys()],[owner.id]);
  game.arena.setEmblems({removals:[],emblems:{[owner.id]:{emblem:7,pixels:second}}},asked);
  const flag=game.arena.status().castles.left;
  assert.deepEqual([flag.emblem,flag.pixels],[7,second]);
  assert.equal(game.arena.history.detail(at(21)).winner.pixels,first,"finished rounds keep their crest");
  // The reply to an older question arrives after the owner's record changed.
  game.arena.setEmblems({removals:[],emblems:{[owner.id]:{emblem:3,pixels:null}}},asked);
  assert.equal(game.arena.status().castles.left.emblem,7);
  game.arena.setEmblems({removals:[],emblems:{[owner.id]:null}},game.arena.castleOwners());
  assert.equal(game.arena.status().castles.left.pixels,undefined);
  assert.throws(()=>game.arena.setEmblems({removals:[],emblems:{[owner.id]:{emblem:99,pixels:null}}},game.arena.castleOwners()));
  assert.throws(()=>game.arena.setEmblems({removals:["bad"],emblems:{}},game.arena.castleOwners()));
});

test("public timetable follows queued changes without leaking staff, IDs, combat rules or stale openings",t=>{
  const game=battle(t);
  const war=game.arena;
  const hidden={...dual,hp:866000,opening:4};
  change(war,hidden,"at",at(20,15));
  assert.deepEqual(war.status().scheduleChanges,[]);
  const move={...hidden,startMinute:1290,rightMinute:1395};
  change(war,move,"at",at(20,30));
  const stop=change(war,{...move,enabled:false},"at",at(21));
  const before=war.status();
  assert.equal(before.nextStart,null);
  assert.equal(before.nextCastle,null);
  assert.deepEqual(before.scheduleChanges,[
    {mode:"at",effectiveAt:at(20,30),enabled:true,schedule:"dual",days:127,startMinute:1290,duration:30,rightMinute:1395,rightDuration:30},
    {mode:"at",effectiveAt:at(21),enabled:false},
  ]);
  assert.ok(!/operator|866000|queue|cursor|activeId|effectiveRules/.test(JSON.stringify(before)));
  const removed=war.manage("operator",{mode:"cancel",version:stop.version,target:stop.queue.at(-1).id});
  assert.equal(removed.queue.length,2);
  assert.equal(war.status().nextStart,at(21,30));
  assert.equal(war.status().nextCastle,"left");
  assert.equal(game.restart().scheduleChanges.length,1);
  assert.equal(game.go(20,30).scheduleChanges.length,0);
  assert.equal(game.go(21,30).open,true);
});

test("a shutdown can be announced while playing and re-opening is visible while closed",t=>{
  const game=battle(t);
  game.go(21);
  change(game.arena,{...dual,enabled:false},"next");
  assert.deepEqual(game.arena.status().scheduleChanges,[{enabled:false,mode:"next",effectiveAt:at(21,30)}]);
  assert.equal(game.arena.status().nextStart,null);
  const stopped=game.go(21,30);
  assert.equal(stopped.rules.enabled,false);
  assert.deepEqual(stopped.scheduleChanges,[]);
  change(game.arena,dual,"at",at(22,15));
  const pending=game.arena.status();
  assert.equal(pending.scheduleChanges[0].reopens,true);
  assert.equal(pending.nextStart,at(23));
  assert.equal(pending.nextCastle,"right");
  assert.equal(game.go(22,15).rules.enabled,true);
  assert.equal(game.go(23).castle,"right");
});

test("next-opening preview follows earlier timed changes and retains completed flag ownership",t=>{
  const game=battle(t);
  const moved={...dual,startMinute:1305};
  change(game.arena,{...moved,rightMinute:1400},"next");
  change(game.arena,moved,"at",at(20,40));
  const status=game.arena.status();
  assert.deepEqual(status.scheduleChanges.map(q=>q.effectiveAt),[at(20,40),at(21,45)]);
  assert.equal(status.nextStart,at(21,45));
  assert.equal(game.go(21,45).castle,"left");
  change(game.arena,{...moved,startMinute:1350},"next");
  assert.equal(game.arena.status().nextStart,at(23));
  assert.equal(game.go(22,15).nextStart,at(23));
});

test("manual, repeat and weekly schedules only publish the applicable fields",t=>{
  const game=battle(t);
  const manual={...defaults,schedule:"manual",duration:15};
  change(game.arena,manual,"at",at(20,20));
  change(game.arena,defaults,"at",at(22));
  change(game.arena,{...defaults,schedule:"weekly",days:1},"at",at(23));
  assert.deepEqual(game.arena.status().scheduleChanges,[
    {mode:"at",effectiveAt:at(20,20),enabled:true,schedule:"manual",duration:15},
    {mode:"at",effectiveAt:at(22),enabled:true,schedule:"repeat",duration:60,startMinute:0,interval:60},
    {mode:"at",effectiveAt:at(23),enabled:true,schedule:"weekly",duration:60,days:1,startMinute:0},
  ]);
  assert.equal(game.arena.status().nextStart,at(20,20));
  assert.equal(game.go(20,20).open,true);
});
