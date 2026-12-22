import assert from "node:assert/strict";
import {once} from "node:events";
import {test} from "node:test";
import {accountMode, officialAPI, officialSite} from "../ro-survivors-frontend-2026-12-02/official-account.js";
import {gameRequest, serveGame} from "../ro-survivors-frontend-2026-12-02/official-game-access.js";

test("hosted forks always use the official login even with an edited local allowlist", () => {
  const official = new URL(officialAPI);
  for (const site of ["https://as0907476437.github.io","https://game.example","https://ro.philforge.com.example:9443"]) {
    for (const origins of [undefined, [site], [officialSite]]) assert.equal(accountMode(official,site,origins,false),"delegated");
  }
  for (const site of ["null","http://test.example"]) assert.equal(accountMode(official,site,[site],false),null);
  assert.equal(accountMode(official,officialSite,[officialSite],false),"direct");
  assert.equal(accountMode(official,"http://localhost",[],true),"direct");
  const own = new URL("https://self.example");
  assert.equal(accountMode(own,"https://game.example",["https://game.example"],false),"direct");
  assert.equal(accountMode(own,"https://other.example",["https://game.example"],false),null);
});

test("only named game operations are allowed, including guild management", async () => {
  const calls = [];
  const client = {rpc(name, args) { calls.push(name); return {data:args, headers:{Authorization:"private"}}; }};
  const rpc = (name,args) => gameRequest(client,"owner","rpc",{name,args});
  for (const name of ["ro_war_admin_pass","ro_emblem_admin_action","ro_redeem_guild_war_pass","ro_cloud_actor",
    "ro_friend_presence","ro_town_contact","ro_friend_packet","ro_whisper_history","ro_whisper_send","ro_guild_whisper","ro_guild_application_packet",
    "ro_guild_action/../other", "ro_guild_snapshot?select=*", "constructor", null]) {
    await assert.rejects(rpc(name,{}));
  }
  for (const op of ["from","auth","signOut","getSession","constructor","other"]) {
    await assert.rejects(gameRequest(client,"owner",op,{}));
  }
  await assert.rejects(rpc("ro_guild_action",{p_action:"future_action"}));
  await assert.rejects(rpc("ro_guild_action",Object.assign([{p_action:"transfer"}],{p_action:"chat"})));
  assert.deepEqual(calls,[]);
  const actions = ["chat","kick","transfer","role","emblem","rename","assign","notice","research","dissolve"];
  for (const p_action of actions) {
    assert.deepEqual(await rpc("ro_guild_action",{p_action}),{data:{p_action}});
  }
  assert.deepEqual(await rpc("ro_friend_snapshot",{}),{data:{}});
  assert.deepEqual(calls,[...actions.map(() => "ro_guild_action"),"ro_friend_snapshot"]);
});

test("profile lookup pins the session owner and excludes private account fields and raw errors", async () => {
  const client = {
    from(name) { assert.equal(name,"ro_player_profiles"); return this; },
    select() { return this; },
    eq(field,value) { assert.equal(field,"owner_id"); assert.equal(value,"owner"); return this; },
    maybeSingle() { return {data:{owner_id:"owner",email:"private",handle:"hero",display_name:"Hero"}}; },
    rpc() { return {status:403,error:{code:"42501",message:"private",details:"private"}}; },
  };
  assert.deepEqual(await gameRequest(client,"owner","profile",{owner_id:"other"}),{data:{handle:"hero",display_name:"Hero"}});
  assert.deepEqual(await gameRequest(client,"owner","rpc",{name:"ro_friend_snapshot"}),{error:{code:"42501",status:403}});
});

test("the game port only receives the public fields of friend notifications", async () => {
  const {port1,port2} = new MessageChannel();
  const events = new Map(), privatePackets = [];
  const client = {
    channel() { return {on(_,filter,callback) { events.set(filter.event,callback); return this; },subscribe(){}}; },
    removeChannel() {}, auth:{stopAutoRefresh() {},async signOut() {}},
  };
  const stop = serveGame(port1,client,"owner",{
    createInbox:()=>({receive:packet=>privatePackets.push(packet),close(){}}),
  });
  try {
    const ready = once(port2,"message");
    port2.postMessage({id:1,operation:"listen"});
    await ready;
    const next = once(port2,"message");
    const notify = payload => events.get("friend")({payload});
    const packet = {kind:"guild_application",packet:{kind:"message",body:"private"}};
    notify(packet);
    notify({kind:"unknown",body:"private"});
    const notice = {kind:"incoming",handle:"player",request:"invite",peer:"from",to:"self"};
    notify({...notice,body:"private"});
    assert.deepEqual((await next)[0],{type:"broadcast",event:"friend",payload:notice});
    assert.deepEqual(privatePackets,[packet]);
  } finally {
    stop();
    port2.close();
  }
});

test("expiration closes the private subscription and invalidates the game port", async t => {
  let time = Date.now();
  t.mock.method(Date, "now", () => time);
  const {port1,port2} = new MessageChannel();
  const calls = [];
  const client = {
    channel(topic,options) {
      assert.equal(topic,"ro-play:owner");
      assert.deepEqual(options,{config:{private:true}});
      return {on() { return this; }, subscribe() { calls.push("subscribe"); }};
    },
    removeChannel() { calls.push("remove"); },
    auth:{stopAutoRefresh() {},async signOut({scope}) { calls.push(scope); }},
    rpc() { calls.push("unexpected request"); },
  };
  const revoke = serveGame(port1,client,"owner");
  try {
    const response = once(port2,"message");
    port2.postMessage({id:1,operation:"listen",value:{topic:"other"}});
    assert.deepEqual((await response)[0],{id:1,result:{data:true}});
    time += 8 * 60 * 60 * 1000;
    const expired = once(port2,"message");
    port2.postMessage({id:2,operation:"rpc",value:{name:"ro_friend_snapshot"}});
    assert.deepEqual((await expired)[0],{type:"expired"});
    port2.postMessage({id:3,operation:"rpc",value:{name:"ro_friend_snapshot"}});
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls,["subscribe","remove","local"]);
  } finally {
    revoke();
    port2.close();
  }
});

test("remembered login keeps guild management after eight hours and pagehide is silent", async t => {
  let time = Date.now();
  t.mock.method(Date, "now", () => time);
  const {port1,port2} = new MessageChannel();
  const calls = [];
  const client = {
    rpc(name) { calls.push(name); return {data:"ok"}; },
    auth:{stopAutoRefresh() {}, async signOut() { calls.push("logout"); }},
  };
  const remembered = {
    active:() => true, forget:() => calls.push("forget"), clearSession:() => calls.push("clear"),
  };
  const detach = serveGame(port1,client,"owner",{remembered});
  async function rpc(id,name,args) {
    const reply = once(port2,"message");
    port2.postMessage({id,operation:"rpc",value:{name,args}});
    return (await reply)[0].result;
  }
  try {
    assert.equal((await rpc(1,"ro_guild_action",{p_action:"notice"})).data,"ok");
    time += 8 * 60 * 60 * 1000;
    assert.equal((await rpc(2,"ro_guild_action",{p_action:"notice"})).data,"ok");
    assert.equal((await rpc(3,"ro_friend_snapshot")).data,"ok");
    const closed = once(port2,"close");
    port2.onmessage = () => calls.push("unexpected expiry");
    detach("pagehide");
    await closed;
    assert.deepEqual(calls,["ro_guild_action","ro_guild_action","ro_friend_snapshot"]);
  } finally {
    detach();
    port2.close();
  }
});
