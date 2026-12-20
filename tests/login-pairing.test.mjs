import assert from "node:assert/strict";
import {createECDH, createHash, randomBytes} from "node:crypto";
import {test} from "node:test";
import {createPairingServer} from "../server/login-pairing/pairing.mjs";
import {officialSite} from "../ro-survivors-frontend-2026-12-02/official-account.js";
import {startPairing,reviewPairing} from "../ro-survivors-frontend-2026-12-02/official-pairing.js";

const fork = "https://fork.example.test:8443";
const random = () => randomBytes(32).toString("base64url");
const hash = data => createHash("sha256").update(data).digest("base64url");
const key = () => createECDH("prime256v1").generateKeys("base64url");
const grant = {publicKey:key(),iv:randomBytes(12).toString("base64url"),ciphertext:random()};

async function fixture(t,productionVerifier=false) {
  let clock = 1;
  const server = createPairingServer({now:()=>clock,verify:productionVerifier ? undefined :
    (proof,ip,binding) => ip === "192.0.2.1" && proof === "proof-"+binding});
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  const send = globalThis.fetch;
  const url = "http://127.0.0.1:"+server.address().port+"/ro-login/v1/";
  const post = (path,body,origin=officialSite,method="POST") => send(url+path,{
    method,headers:{origin,"Content-Type":"application/json","X-Ro-Client-IP":"192.0.2.1"},
    body:method === "OPTIONS" ? undefined : JSON.stringify(body),
  });
  async function call(path,body,status=200,origin) {
    const result = await post(path,body,origin);
    assert.equal(result.status,status,path);
    assert.equal(result.headers.get("cache-control"),"no-store");
    return result.json();
  }
  const verifier = random(), publicKey = key(), challenge = hash(verifier);
  const proof = "proof-"+hash(JSON.stringify([fork,true,publicKey,challenge]));
  const start = {site:fork,canRemember:true,publicKey,challenge,proof};
  async function begin() {
    const {id,ticket,code} = await call("start",start);
    const review = {id,ticket};
    const info = await call("review",review);
    assert.deepEqual(info,{site:fork,canRemember:true,publicKey,code,decision:info.decision});
    assert.match(info.decision,/^[\w-]{43}$/);
    return {pickup:{id,site:fork,verifier},review,decision:{id,decision:info.decision,grant}};
  }
  return {post,call,begin,start,advance:ms=>{ clock+=ms; }};
}

test("only Turnstile responses for this official hostname, action and pairing are accepted", async t => {
  const {call,start} = await fixture(t,true);
  const valid = {success:true,hostname:"ro.philforge.com",action:"pair_login",cdata:start.proof.slice(6)};
  let result;
  t.mock.method(globalThis,"fetch",async (url,init) => {
    assert.equal(url,"https://challenges.cloudflare.com/turnstile/v0/siteverify");
    assert.equal(init.body.get("response"), start.proof);
    assert.equal(init.body.get("remoteip"), "192.0.2.1");
    return Response.json(result);
  });
  for (const override of [{success:false},{hostname:"example.test"},{action:"otp"},{cdata:random()}]) {
    result = {...valid,...override};
    await call("start",start,403);
  }
  result = valid;
  await call("start",start);
});

test("pairing enforces the official origin, exact proof binding, schema, request size and rate limits", async t => {
  const {post,call,start} = await fixture(t);
  const preflight = await post("start",null,officialSite,"OPTIONS");
  assert.equal(preflight.headers.get("access-control-allow-origin"),officialSite);
  assert.equal(preflight.headers.get("access-control-allow-credentials"),null);
  const foreign = await post("start",start,fork);
  assert.equal(foreign.status,403);
  assert.equal(foreign.headers.get("access-control-allow-origin"),null);
  await call("start?secret=x",start,404);
  await call("start",{...start,proof:"x".repeat(17000)},413);
  await call("start",{...start,site:"https://other.example.test"},403);
  await call("start",{...start,publicKey:key()},403);
  await call("start",{...start,challenge:random()},403);
  await call("start",{...start,canRemember:false},403);
  await call("start",{...start,publicKey:"x".repeat(87)},400);
  await call("start",{...start,password:"no"},400);
  for (const site of [officialSite,"http://fork.test",fork+"/path",fork+"@other.test","null"])
    await call("start",{...start,site},400);
  for (let i=0;i<8;i++) await call("start",start);
  await call("start",start,429);
});

test("review, decision and pickup are separate, single-use operations bound to the requesting origin",async t => {
  const {begin,call,post} = await fixture(t);
  const {pickup,review,decision} = await begin();
  await call("review",review,403);
  await call("poll",{...pickup,verifier:review.ticket},403);
  await call("cancel",{...pickup,site:"https://another.example.test"},403);
  await call("decide",{...decision,decision:pickup.verifier},403);
  await call("decide",{...decision,grant:{access_token:random()}},400);
  assert.deepEqual(await call("poll",pickup),{status:"pending"});
  await call("decide",decision);
  await call("decide",{...decision,grant:null},403);
  await call("poll",{...pickup,site:"https://other.example.test"},403);
  await call("poll",{...pickup,verifier:random()},403);
  const race = await Promise.all([post("poll",pickup),post("poll",pickup)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,410]);
  assert.deepEqual(await race.find(r=>r.ok).json(),{status:"approved",grant});
  await call("poll",pickup,410);
});

test("either side can cancel, pending requests expire and an unclaimed approval lasts at most 90 seconds",async t=>{
  const {begin,call,advance} = await fixture(t);
  const first = await begin();
  await call("cancel",first.pickup);
  await call("decide",first.decision,410);
  const second = await begin();
  await call("decide",{...second.decision,grant:null});
  assert.deepEqual(await call("poll",second.pickup),{status:"cancelled"});
  const third = await begin();
  advance(300000);
  await call("decide",third.decision,410);
  const last = await begin();
  await call("decide",last.decision);
  advance(90000);
  await call("poll",last.pickup,410);
});

test("the relay never receives plaintext tokens, and a modified approval cannot be used",async t=>{
  const {post} = await fixture(t);
  const session = {tokens:{access_token:random(),refresh_token:random()},remember:true};
  let change = false;
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    assert.equal(init.credentials,"omit");
    assert.equal(init.redirect,"error");
    const path = new URL(url).pathname.split("/").pop();
    const body = JSON.parse(init.body);
    for (const token of Object.values(session.tokens)) assert.ok(!init.body.includes(token));
    if (change && path === "decide") body.grant.iv = randomBytes(12).toString("base64url");
    return post(path,body);
  });
  for (const tamper of [false,true]) {
    change = tamper;
    const pair = await startPairing(fork,true,binding=>"proof-"+binding);
    const {hash,origin,search} = new URL(pair.url);
    assert.equal(origin,officialSite);
    assert.equal(search,"");
    const [,id,ticket] = hash.split("/");
    const official = await reviewPairing(id,ticket);
    assert.equal(official.code,pair.code);
    assert.equal(official.site,fork);
    await official.finish(session);
    if (change) await assert.rejects(pair.poll(),{name:"OperationError"});
    else assert.deepEqual(await pair.poll(),{status:"approved",session});
  }
});
