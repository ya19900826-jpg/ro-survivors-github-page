import test from "node:test";
import assert from "node:assert/strict";
import {createQuickParty, markQuickPartyClient, isQuickPartyClient, quickPartyKey, quickPartyTrip, validQuickSeek, quickLeader, QUICK_PARTY_WAIT, QUICK_PARTY_STAGES} from "../ro-survivors-frontend-2026-12-02/standalone-town-quick-party.js";
import {validTownPartyMessage} from "../ro-survivors-frontend-2026-12-02/standalone-town-party-protocol.js";
import {PARTY_DEFAULT_TRIP, PARTY_LIMIT, PARTY_STAGES} from "../ro-survivors-frontend-2026-12-02/standalone-party-protocol.js";

const tripA = {stage:"prontera",diff:{count:1,damage:1,hp:1,speed:1,events:1,pace:3}};
const tripB = {...tripA,stage:"payon"};

// A small in-memory South Gate: Presence is each player's live quick.presence(),
// rooms follow the room service rules (lobby, three seats, leader starts).
function town() {
  let clock = 1000, nextCode = 0;
  const rooms = new Map(), players = new Map();
  const view = room => ({...room, members: room.members.map(member => ({...member}))});
  function party(player) {
    let code = null, mid = 0;
    const current = () => code ? rooms.get(code) : null;
    return {
      get room() { const room = current(); return room ? view(room) : null; },
      get me() { return mid; },
      working: false,
      get canReady() { return current()?.phase === "lobby"; },
      async ensureRoom(trip) {
        if (!code) {
          code = `R${++nextCode}`; mid = 1;
          rooms.set(code, {code, phase:"lobby", trip:JSON.parse(quickPartyKey(trip)), leader:1, nextMid:2, members:[{mid:1,name:player.name,online:true,ready:false}]});
        }
        return this.room;
      },
      async joinInvitation(value, options) {
        assert.deepEqual(options, {quiet:true});
        const room = rooms.get(value);
        if (code || !room || room.phase !== "lobby" || room.members.length >= PARTY_LIMIT) return false;
        code = value; mid = room.nextMid++;
        room.members.push({mid, name:player.name, online:true, ready:false});
        return true;
      },
      leave() {
        const room = current(); if (!room) return true;
        room.members = room.members.filter(member => member.mid !== mid);
        if (room.leader === mid && room.members.length) room.leader = room.members[0].mid;
        if (!room.members.length) rooms.delete(code);
        code = null; mid = 0; return true;
      },
      setReady(value) { const member = current()?.members.find(entry => entry.mid === mid); if (member) member.ready = !!value; return true; },
      start() {
        const room = current();
        if (!room || room.leader !== mid || room.members.length < 2 || !room.members.every(member => member.ready)) return false;
        room.phase = "running"; return true;
      },
    };
  }
  function add(id, name, at = clock) {
    const player = {id, name, messages:[]};
    player.party = party(player);
    player.network = {
      online: true,
      peers: () => [...players.values()].filter(other => other !== player).map(other => {
        const seek = validQuickSeek(other.quick.presence());
        return {id:other.id, name:other.name, partyInvites:true, ...(seek ? {quick:seek} : {})};
      }),
      peer: peerId => player.network.peers().find(peer => peer.id === peerId),
    };
    player.quick = createQuickParty({
      myId:id, getNetwork:()=>player.network, getParty:()=>player.party, system:text=>player.messages.push(text),
      now:()=>clock, every:()=>0, stopEvery:()=>{},
      invite:async (peerId, key) => {
        const target = players.get(peerId), room = player.party.room;
        const invitation = {id, name};
        if (!target.quick.wants(key, invitation)) return false;
        return target.quick.accept(room.code, invitation);
      },
    });
    players.set(id, player);
    return player;
  }
  const settle = async (rounds = 6) => {
    for (let round = 0; round < rounds; round++) {
      for (const player of players.values()) player.quick.tick();
      await new Promise(resolve => setImmediate(resolve));
    }
  };
  return {add, settle, rooms, advance: ms => { clock += ms; }, get clock() { return clock; }};
}

test("three seekers with the same map and difficulty form one party and leave at once", async () => {
  const world = town();
  const players = ["a","b","c"].map((id, index) => world.add(id, `玩家${id}`));
  for (const [index, player] of players.entries()) { world.advance(10 * index); assert.equal(player.quick.start(tripA), null); }
  await world.settle();
  assert.equal(world.rooms.size, 1);
  const [room] = world.rooms.values();
  assert.equal(room.members.length, 3);
  assert.equal(room.phase, "running", "a full party starts without waiting");
  assert.equal(room.members[0].name, "玩家a", "the earliest seeker leads");
  for (const player of players) assert.equal(player.quick.presence(), undefined);
});

test("two seekers wait thirty seconds for a third before leaving", async () => {
  const world = town();
  const [a, b] = [world.add("a","甲"), world.add("b","乙")];
  a.quick.start(tripA); world.advance(5); b.quick.start(tripA);
  await world.settle();
  const [room] = world.rooms.values();
  assert.equal(room.members.length, 2);
  assert.equal(room.phase, "lobby");
  assert.ok(a.quick.presence(), "the leader keeps advertising the free seat");
  assert.equal(b.quick.presence(), undefined);
  assert.equal(a.quick.status, "已有 2 人（2/3），30 秒內沒有人加入就出發。");
  assert.equal(b.quick.status, "已加入隊伍（2/3），30 秒內沒有人加入就出發。", "members see the countdown too");
  world.advance(12000); await world.settle(1);
  assert.equal(b.quick.status, "已加入隊伍（2/3），18 秒內沒有人加入就出發。");
  world.advance(QUICK_PARTY_WAIT - 13000); await world.settle(2);
  assert.equal(room.phase, "lobby");
  assert.equal(b.quick.status, "已加入隊伍（2/3），1 秒內沒有人加入就出發。");
  world.advance(1000); await world.settle(2);
  assert.equal(room.phase, "running");
});

test("a seeker waiting for the leader's room is told matching is automatic", async () => {
  const world = town();
  const [a, b] = [world.add("a","甲"), world.add("b","乙")];
  a.quick.start(tripA); world.advance(5); b.quick.start(tripA);
  assert.equal(b.quick.status, "找到 1 位也在找隊伍的玩家，正在自動組隊…");
  assert.doesNotMatch(b.quick.status, /邀請/);
});

test("a member whose clock runs out first waits to leave without a countdown", async () => {
  const world = town();
  const [a, b] = [world.add("a","甲"), world.add("b","乙")];
  a.quick.start(tripA); b.quick.start(tripA);
  await world.settle();
  world.advance(QUICK_PARTY_WAIT); b.quick.tick();
  assert.equal(b.quick.status, "已加入隊伍（2/3），等待出發…");
});

test("a third seeker arriving during the wait fills the party", async () => {
  const world = town();
  const [a, b] = [world.add("a","甲"), world.add("b","乙")];
  a.quick.start(tripA); b.quick.start(tripA);
  await world.settle();
  world.advance(10000);
  const c = world.add("c","丙"); c.quick.start(tripA);
  await world.settle();
  const [room] = world.rooms.values();
  assert.equal(room.members.length, 3);
  assert.equal(room.phase, "running");
});

test("different trips never share a party", async () => {
  const world = town();
  const a = world.add("a","甲"), b = world.add("b","乙");
  a.quick.start(tripA); b.quick.start(tripB);
  await world.settle();
  assert.equal(world.rooms.size, 0, "nobody opens a party while searching alone");
  assert.ok(a.quick.presence() && b.quick.presence());
});

test("quick party matches Glast Heim and Geffen Dungeon in separate rooms", async () => {
  const world = town();
  const stages = ["glast_heim","geffen_dungeon"];
  for (const suffix of ["a","b","c"]) for (const stage of stages) {
    const player = world.add(stage+suffix, stage+suffix);
    assert.equal(player.quick.start(quickPartyTrip(stage)), null);
    world.advance(5);
  }
  await world.settle();
  assert.equal(world.rooms.size, 2);
  for (const room of world.rooms.values()) {
    assert.equal(room.phase, "running");
    assert.deepEqual(room.members.map(m=>m.name), ["a","b","c"].map(id=>room.trip.stage+id));
  }
});

test("a lone seeker holds no party until someone else looks for the same trip", async () => {
  const world = town();
  const a = world.add("a","甲");
  a.quick.start(tripA); await world.settle();
  assert.equal(world.rooms.size, 0);
  assert.equal(a.party.room, null);
  assert.equal(a.quick.status, "正在南門尋找選了相同地圖的隊友…");
  world.advance(60000); await world.settle();
  assert.equal(world.rooms.size, 0, "still no party after a long wait");
  const b = world.add("b","乙"); b.quick.start(tripA);
  await world.settle();
  const [room] = world.rooms.values();
  assert.deepEqual(room.members.map(member => member.name), ["甲","乙"]);
});

test("switching a matched party into PvP search stops expedition quick party without leaving the team", async () => {
  const world=town(),a=world.add("a","甲"),b=world.add("b","乙");
  a.quick.start(tripA);world.advance(5);b.quick.start(tripA);await world.settle();
  const room=[...world.rooms.values()][0];room.quickQueue={id:"pvp-queue",teamSize:2};
  await world.settle();assert.equal(a.quick.seeking,false);assert.equal(b.quick.seeking,false);assert.equal(room.members.length,2);assert.equal(world.rooms.size,1);assert.equal(a.quick.owns(room),false);
});

test("a leader left alone gives the party back and keeps searching", async () => {
  const world = town();
  const a = world.add("a","甲"), b = world.add("b","乙");
  a.quick.start(tripA); world.advance(5); b.quick.start(tripA);
  await world.settle();
  assert.equal(b.quick.cancel(true), true);
  await world.settle(2);
  assert.equal(world.rooms.size, 1, "a short grace period covers invitations in flight");
  world.advance(12000); await world.settle(2);
  assert.equal(world.rooms.size, 0);
  assert.equal(a.party.room, null);
  assert.equal(a.quick.seeking, true);
  assert.equal(a.quick.status, "正在南門尋找選了相同地圖的隊友…");
  assert.ok(!a.messages.some(text => /結束/.test(text)), "the search goes on quietly");
});

test("two seekers who both opened a room converge on the earlier one", async () => {
  const world = town();
  const a = world.add("a","甲"), b = world.add("b","乙");
  a.quick.start(tripA); world.advance(5); b.quick.start(tripA);
  // Stale views: both already hold a room of their own.
  await a.party.ensureRoom(tripA); await b.party.ensureRoom(tripA);
  await world.settle();
  assert.equal(world.rooms.size, 1);
  const [room] = world.rooms.values();
  assert.deepEqual(room.members.map(member => member.name), ["甲","乙"]);
});

test("cancelling leaves the quick room and stops advertising", async () => {
  const world = town();
  const a = world.add("a","甲"), b = world.add("b","乙");
  a.quick.start(tripA); b.quick.start(tripA); await world.settle();
  assert.equal(world.rooms.size, 1);
  assert.ok(a.quick.presence());
  assert.equal(b.quick.cancel(true), true);
  assert.equal(a.quick.cancel(true), true);
  assert.equal(world.rooms.size, 0);
  assert.equal(a.quick.presence(), undefined);
  assert.equal(a.quick.seeking, false);
});

test("start refuses an existing party, a blocked character and invalid trips", () => {
  const world = town();
  const a = world.add("a","甲");
  assert.match(a.quick.start({stage:"sunken_story",diff:{}}), /不開放快速組隊/);
  const blocked = createQuickParty({myId:"x",getNetwork:()=>null,getParty:()=>({room:null}),canStart:()=>"請先完成單人戰鬥。",every:()=>0,stopEvery:()=>{}});
  assert.equal(blocked.start(tripA), "請先完成單人戰鬥。");
  const busy = createQuickParty({myId:"y",getNetwork:()=>null,getParty:()=>({room:{phase:"lobby"}}),every:()=>0,stopEvery:()=>{}});
  assert.match(busy.start(tripA), /已有隊伍/);
});

test("quick party always uses Normal mode, default details and 3x speed", async () => {
  const fixed = tripA;
  for (const stage of QUICK_PARTY_STAGES) {
    assert.deepEqual(quickPartyTrip(stage), {stage,diff:fixed.diff}, stage);
  }
  assert.equal(quickPartyKey(fixed), JSON.stringify(fixed));
  assert.equal(PARTY_DEFAULT_TRIP.diff.pace, 1, "ordinary parties still default to 1x");
  // Legacy seekers with omitted or 1x pace and other settings cannot match.
  const {pace,...noPace} = fixed.diff;
  for (const diff of [noPace,PARTY_DEFAULT_TRIP.diff,{...fixed.diff,pace:2},{...fixed.diff,easy:1},{...fixed.diff,count:2},{...fixed.diff,bank:1}]) {
    assert.equal(quickPartyKey({stage:"prontera",diff}), null, JSON.stringify(diff));
    assert.equal(validQuickSeek({trip:{stage:"prontera",diff},at:5}), null);
  }
  // Quick party leaves the tier 3+ challenge checks off.
  for (const stage of ["geffen","glast_heim","geffen_dungeon","gl_knt01","gl_prison1"]) {
    assert.ok(QUICK_PARTY_STAGES.includes(stage));
    assert.ok(quickPartyKey({stage,diff:fixed.diff}));
    for (const key of ["bossUp","revenge","totem","caster"])
      assert.equal(quickPartyKey({stage,diff:{...fixed.diff,[key]:1}}), null, key);
  }
  assert.equal(QUICK_PARTY_STAGES.includes("abyss_03"), false, "large expeditions never match strangers");
  // Whatever settings a caller passes, only the map is kept: both players match.
  const world = town();
  const a = world.add("a","甲"), b = world.add("b","乙");
  assert.equal(a.quick.start({stage:"prontera",diff:{...fixed.diff,easy:1,count:3,pace:2}}), null);
  assert.match(a.messages[0], /一般難度・3x/);
  assert.equal(b.quick.start(PARTY_DEFAULT_TRIP), null);
  assert.deepEqual(a.quick.presence().trip, fixed);
  await world.settle();
  assert.equal(world.rooms.size, 1);
  assert.deepEqual([...world.rooms.values()][0].trip, fixed);
});

test("quick party does not offer the sewer, Byalan or Prontera Castle", () => {
  for (const stage of ["sewer","byalan","prt_castle"]) {
    assert.equal(QUICK_PARTY_STAGES.includes(stage), false, stage);
    assert.equal(quickPartyTrip(stage), null, stage);
    const trip = {...tripA,stage};
    assert.equal(quickPartyKey(trip), null, stage);
    assert.equal(validQuickSeek({trip, at:5}), null, stage);
    const world = town(), a = world.add("a","甲");
    assert.match(a.quick.start(trip), /不開放快速組隊/, stage);
    assert.equal(a.quick.seeking, false);
  }
  assert.deepEqual(QUICK_PARTY_STAGES, PARTY_STAGES.filter(stage => !["sewer","byalan","prt_castle"].includes(stage)));
});

test("Presence and invitations carry only a validated trip", () => {
  assert.equal(validQuickSeek({trip:tripA,at:-1}), null);
  assert.equal(validQuickSeek({trip:{stage:"nowhere",diff:{}},at:5}), null);
  const seek = validQuickSeek({trip:tripA,at:5});
  assert.equal(seek.key, quickPartyKey(tripA));
  assert.equal(quickPartyKey(tripA), quickPartyKey({...tripA}));
  assert.equal(quickLeader([{id:"b",at:5},{id:"a",at:5},{id:"c",at:1}]).id, "c");
  assert.equal(quickLeader([{id:"b",at:5},{id:"a",at:5}]).id, "a");
  const base = {type:"invite",inviteId:crypto.randomUUID(),code:"ABCDEF",expiresAt:Date.now()+1000};
  assert.equal(validTownPartyMessage({...base,quick:quickPartyKey(tripA)}).quick, quickPartyKey(tripA));
  assert.equal("quick" in validTownPartyMessage({...base,quick:JSON.stringify(PARTY_DEFAULT_TRIP)}), false, "1x invites cannot auto-match");
  assert.equal("quick" in validTownPartyMessage({...base,quick:'{"stage":"nowhere"}'}), false);
  assert.equal("quick" in validTownPartyMessage({...base,quick:"not json"}), false);
});

test("leaving the matched party through the party window ends quick party", async () => {
  const world = town();
  const a = world.add("a","甲"), b = world.add("b","乙");
  a.quick.start(tripA); b.quick.start(tripA);
  await world.settle();
  b.party.leave();
  await world.settle();
  assert.equal(b.quick.seeking, false);
  assert.equal(b.quick.presence(), undefined);
  assert.ok(b.messages.includes("已離開隊伍，快速組隊結束。"));
  const [room] = world.rooms.values();
  assert.equal(room.members.length, 1, "no new room is opened behind the player's back");
  assert.equal(a.quick.seeking, true, "the leader keeps looking");
  world.advance(12000); await world.settle(2);
  assert.equal(world.rooms.size, 0, "and gives back the party it no longer needs");
});

test("quick party reports when it starts and stops searching", async () => {
  const world = town();
  const a = world.add("a","甲"), seen = [];
  const quick = createQuickParty({myId:"z",getNetwork:()=>a.network,getParty:()=>a.party,onSeeking:value=>seen.push(value),now:()=>world.clock,every:()=>0,stopEvery:()=>{}});
  quick.start(tripA); quick.cancel(true); quick.cancel(true);
  assert.deepEqual(seen, [true, false]);
});

test("only the room this search matched marks its battle as a quick party", async () => {
  const world = town();
  const a = world.add("a","甲"), b = world.add("b","乙");
  a.quick.start(tripA); b.quick.start(tripA);
  await world.settle();
  const room = a.party.room;
  assert.equal(a.quick.owns(room), true);
  assert.equal(a.quick.owns({...room, trip:tripB}), false, "another trip is an ordinary party");
  assert.equal(a.quick.owns(null), false);
  const quickClient = {}, ordinaryClient = {};
  markQuickPartyClient(quickClient);
  assert.equal(isQuickPartyClient(quickClient), true, "the battle connection is remembered for the next south gate");
  assert.equal(isQuickPartyClient(ordinaryClient), false);
  assert.equal(isQuickPartyClient(null), false);
  a.quick.cancel(true);
  assert.equal(a.quick.owns(room), false, "a cancelled search owns nothing");
});
