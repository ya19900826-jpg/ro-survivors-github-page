import {test} from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {readFile} from "node:fs/promises";
import {createGuard, domainCheck, limiter, mailBlockStats, mailLimits, resolveMailDomain} from "../server/game-guard/guard.mjs";

const origin = "https://irons163.github.io";
const dest = "https://xaidating.com/auth/callback?client=ro-survivors";
const user = {email:"demo@example.test", password:"12345678"};
const url = action => action + "?redirect_to=" + encodeURIComponent(dest);
const proof = {gotrue_meta_security:{captcha_token:"proof"}};

async function fixture(t, separateMail = false, options = {}) {
  const calls = [];
  let time = 0;
  const lines = [];
  const stats = mailBlockStats({now:()=>time, write:line=>lines.push(line)});
  let outcome = {success:true, hostname:"irons163.github.io", action:"signup"};
  const server = createGuard({secret:"test-only", key:"sb_publishable_fixture", separateMail,
    checkDomain:async () => {}, limit:limiter(()=>time), quotas:mailLimits(()=>time), stats, ...options,
    request: async (target, init) => {
    if (target.startsWith("https://challenges.cloudflare.com/")) {
      assert.equal(init.body.get("secret"), "test-only");
      if (init.body.get("response")==="second") return Response.json({...outcome,action:"confirm_"+outcome.action});
      if (init.body.get("response")==="wrong") return Response.json(outcome);
      assert.equal(init.body.get("response"), "proof");
      if (outcome === null) throw Error("timeout");
      return Response.json(outcome);
    }
    calls.push({target, headers:init.headers, body:JSON.parse(init.body)});
    if (outcome?.mailDown) throw new Error("Mail instance unavailable");
    if (outcome?.response) return Response.json(outcome.response, {status:outcome.status ?? 200});
    return Response.json({ok:true});
  }}).listen(0, "127.0.0.1");
  t.after(() => {server.closeAllConnections(); server.close();});
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const send = (path, body, headers={}) => fetch(base + (body ? "/auth/v1/" : "/") + path, {
    method: !body ? "GET" : path==="user" ? "PUT" : "POST", body:JSON.stringify(body),
    headers: {origin, "x-ro-client-ip":"127.0.0.1", authorization:"Bearer fixture", ...headers},
  });
  return {send, calls, stats, lines, result:value=>{outcome=value;}, advance:seconds=>{time += seconds*1000;}};
}

test("mail statistics emit one anonymous summary per active minute, including on shutdown",()=>{
  let time=1000;
  const lines=[];
  const stats=mailBlockStats({now:()=>time,write:line=>lines.push(line)});
  stats.record(200,"ok");
  stats.record(429,"mail_challenge_required");
  stats.record(422,"weak_password");
  stats.record(503,"guard_unavailable");
  stats.flush();
  assert.deepEqual(lines,[]);
  for(let i=0;i<10000;i++)stats.record(429,"upstream-input@example.test");
  stats.record(503,"mail_dns_busy");
  assert.equal(lines.length,0);
  time=60000;
  stats.record(422,"mail_domain_invalid");
  assert.equal(lines.length,1);
  stats.record(403,"captcha_failed");
  stats.flush();
  stats.flush();
  assert.deepEqual(lines.map(line=>JSON.parse(line)),[
    {event:"ro_mail_blocks",minute:"1970-01-01T00:00:00.000Z",invalid_domain:0,rate_limited:10000,turnstile_failed:0,dns_error:1},
    {event:"ro_mail_blocks",minute:"1970-01-01T00:01:00.000Z",invalid_domain:1,rate_limited:0,turnstile_failed:1,dns_error:0},
  ]);
});

test("only blocked game mail is counted, without identifiers, request fields, DNS or upstream error details",async t=>{
  const {send,result,calls,stats,lines}=await fixture(t,true,{
    checkDomain:domainCheck(async domain=>{
      if(domain==="busy.test")throw Error("DNS timeout for private@busy.test");
      return domain!=="typo.test";
    }),
  });
  const base={success:true,hostname:"irons163.github.io",action:"signup"};
  const post=email=>send(url("signup"),{...user,...proof,email});
  assert.equal((await post("private@typo.test")).status,422);
  assert.equal((await post("private@busy.test")).status,503);
  assert.equal((await send(url("otp"),user)).status,403);
  result(null);
  assert.equal((await post(user.email)).status,503);
  assert.equal(calls.length,0);
  result(base);
  assert.equal((await post(user.email)).status,200);
  result({...base,action:"resend"});
  assert.equal((await send(url("resend"),{...user,...proof})).status,429);
  result({...base,action:"otp",status:429,response:{message:"hidden@example.test"}});
  assert.equal((await send(url("otp"),{...user,...proof,email:"other@example.test"})).status,429);
  assert.equal((await send("token?grant_type=password",user)).status,429);
  assert.equal((await send("verify",{email:user.email,type:"signup",token:"123456"})).status,429);
  stats.flush();
  assert.deepEqual(lines.map(line=>JSON.parse(line)),[
    {event:"ro_mail_blocks",minute:"1970-01-01T00:00:00.000Z",invalid_domain:1,rate_limited:2,turnstile_failed:2,dns_error:1},
  ]);
});

test("early network limits count for email only, excluding game data and non-mail auth",async t=>{
  const {send,stats,lines}=await fixture(t,true,{limit:()=>30});
  for(const action of ["signup","resend","otp"])assert.equal((await send(url(action),user)).status,429);
  assert.equal((await send("limit",undefined,{"x-ro-path":"/rest/v1/ro_cloud_saves"})).status,429);
  assert.equal((await send("token?grant_type=password",user)).status,429);
  stats.flush();
  assert.equal(lines.length,1);
  assert.equal(JSON.parse(lines[0]).rate_limited,3);
});

test("mail requires a fresh proof bound to the allowed host and action, fails closed", async t => {
  const {send, calls, result, advance} = await fixture(t);
  assert.equal((await send(url("signup"), user)).status, 403);
  for (const extra of [{success:false},{hostname:"unknown-ai-game.github.io"},{hostname:"example.test"},{action:"otp"}]) {
    result({success:true,hostname:"irons163.github.io",action:"signup",...extra});
    assert.equal((await send(url("signup"), {...user,...proof})).status, 403);
  }
  result(null);
  assert.equal((await send(url("signup"), {...user,...proof})).status, 503);
  assert.equal(calls.length,0);
  for (const action of ["signup","otp","resend"]) {
    advance(60);
    result({success:true,hostname:"irons163.github.io",action});
    const path = url(action)+(action==="otp"?"-reset-password":"");
    assert.equal((await send(path,{...user,...proof,create_user:true})).status,200);
    const {target,body,headers}=calls.at(-1);
    assert.ok(target.endsWith("/auth/v1/"+path));
    assert.equal(body.gotrue_meta_security,undefined);
    assert.equal(headers.authorization,undefined);
    if(action==="otp") assert.equal(body.create_user,false);
    if(action!=="signup") assert.equal(body.password,undefined);
  }
});

test("only verified game mail uses the isolated quota, with no shared fallback", async t => {
  const {send, calls, result, advance} = await fixture(t, true);
  assert.equal((await send(url("signup"), user)).status, 403);
  assert.equal(calls.length, 0);
  for (const action of ["signup", "otp", "resend"]) {
    advance(60);
    result({success:true, hostname:"irons163.github.io", action});
    const path = url(action) + (action === "otp" ? "-reset-password" : "");
    assert.equal((await send(path, {...user, ...proof})).status, 200);
    assert.equal(calls.at(-1).target, "http://ro-mail-auth:9999/" + path);
    assert.equal(calls.at(-1).headers.authorization, undefined);
    assert.equal(calls.at(-1).body.gotrue_meta_security, undefined);
  }
  for (const [path, body] of [
    ["token?grant_type=password", user], ["token?grant_type=refresh_token", {refresh_token:"fixture"}],
    ["verify", {email:user.email, type:"signup", token:"123456"}], ["user", {password:user.password}],
  ]) {
    assert.equal((await send(path, body)).status, 200);
    assert.equal(calls.at(-1).target, "http://supabase-kong:8000/auth/v1/" + path);
  }
  result({success:true, hostname:"irons163.github.io", action:"signup", mailDown:true});
  advance(3600);
  const before = calls.length;
  assert.equal((await send(url("signup"), {...user, ...proof})).status, 503);
  assert.equal(calls.length, before+1);
  assert.equal(new URL(calls.at(-1).target).hostname, "ro-mail-auth");
});

test("server enforces Unicode length and byte limit on signup, password login and password changes",async t=>{
  const {send,calls}=await fixture(t);
  for (const path of [url("signup"),"user","token?grant_type=password"]) {
    for(const password of ["1234567","😀".repeat(7),"界".repeat(25),null]) {
      assert.equal((await send(path,{...user,password,...proof})).status,422);
    }
    assert.equal((await send(path,{...user,password:"😀".repeat(8),...proof})).status,200);
  }
  assert.equal(calls.length,3);
  assert.deepEqual(calls[1].body,{password:"😀".repeat(8)});
  assert.equal(calls[1].headers.authorization,"Bearer fixture");
  assert.equal((await send("token?grant_type=refresh_token",{refresh_token:"test"})).status,200);
  assert.deepEqual(calls.at(-1).body,{refresh_token:"test"});
});

test("mail quotas follow a normalized address across IPs, REST buckets are independent", async t=>{
  const {send,calls,advance}=await fixture(t, true);
  for(let i=0;i<4;i++){
    const res=await send(url("signup"),{...user,...proof,email:i%2?user.email.toUpperCase():user.email},{"x-ro-client-ip":"192.0.2."+i});
    assert.equal(res.status,i<3?200:429);
    if(i===3) {
      assert.equal(res.headers.get("retry-after"),"3420");
      assert.equal((await res.json()).error_code,"mail_hourly");
    }
    advance(60);
  }
  for(const [name,max] of [["ro_request_friend",10],["ro_find_friend",24],["ro_cloud_commit",48],["ro_guild_directory",60],["ro_guild_whisper",100],["ro_whisper_history",60],["ro_whisper_send",100],["ro_guild_application_packet",100]]){
    if (name==="ro_guild_application_packet") advance(60); // Stay below the shared REST quota.
    for(let i=0;i<=max;i++) {
      const res=await send("limit",undefined,{"x-ro-path":"/rest/v1/rpc/"+name});
      assert.equal(res.status,i<max?204:429);
      if (i===max) assert.equal((await res.json()).code,"PT429");
    }
  }
  assert.equal(calls.length,3);
});

const dnsError = code => async () => { throw Object.assign(new Error(code), {code}); };
test("MX, null MX, implicit IPv4/6, nonexistent domains and transient failures are distinct",async()=>{
  const resolve = records => resolveMailDomain("example.test", records);
  assert.equal(await resolve({resolveMx:async name=>{
    assert.equal(name,"example.test."); return [{exchange:"mx.example.test"}];
  }}),true);
  for(const exchange of ["","."]) assert.equal(await resolve({resolveMx:async()=>[{exchange,priority:0}]}),false);
  assert.equal(await resolve({resolveMx:dnsError("ENOTFOUND")}),false);
  const noMail={resolveMx:dnsError("ENODATA"),resolve4:dnsError("ENODATA"),resolve6:dnsError("ENODATA")};
  assert.equal(await resolve(noMail),false);
  assert.equal(await resolve({...noMail,resolve4:async()=>["192.0.2.1"]}),true);
  assert.equal(await resolve({...noMail,resolve6:async()=>["2001:db8::1"]}),true);
  await assert.rejects(resolve({...noMail,resolve6:dnsError("ETIMEOUT")}),/ETIMEOUT/);
  await assert.rejects(resolve({...noMail,resolveMx:dnsError("ESERVFAIL")}),/ESERVFAIL/);
});

test("domain cache shares concurrent lookups, bounds memory and expires positive, negative and transient answers",async()=>{
  let time=0, calls=0;
  const check=domainCheck(async name=>{
    calls++;
    if (name==="busy") throw Error("timeout");
    return name!=="missing";
  },()=>time,2);
  await Promise.all(Array.from({length:10},()=>check("good")));
  await check("good");
  assert.equal(calls,1);
  time=3600000;
  await check("good");
  for(let i=0;i<2;i++)await assert.rejects(check("missing"),{status:422});
  assert.equal(calls,3);
  time+=300000;
  await assert.rejects(check("missing"),{status:422});
  for(let i=0;i<2;i++)await assert.rejects(check("busy"),{status:503});
  assert.equal(calls,5);
  time+=5000;
  await assert.rejects(check("busy"),{status:503});
  await check("good");
  assert.equal(calls,7);
});

test("only verified mail looks up a domain, invalid or uncertain DNS never reaches any Auth service",async t=>{
  const domains=[];
  const {send,calls,result}=await fixture(t,true,{checkDomain:domainCheck(async domain=>{
    domains.push(domain);
    if(domain==="busy.test") throw Error("DNS timeout");
    return domain==="example.test";
  })});
  const post=email=>send(url("signup"),{...user,...proof,email});
  for(const domain of ["localhost","bad..test","127.0.0.1","example.test/path","example.test:123","-a.test","foo%2etest"]){
    assert.equal((await post("a@"+domain)).status,422);
  }
  assert.equal((await send(url("signup"),user)).status,403);
  assert.deepEqual(domains,[]);
  for(const action of ["signup","resend","otp"]){
    result({success:true,hostname:"irons163.github.io",action});
    const r=await send(url(action),{...user,...proof,email:"user@Gmail.CCOM"});
    assert.equal(r.status,422);
    assert.equal((await r.json()).code,"mail_domain_invalid");
  }
  result({success:true,hostname:"irons163.github.io",action:"signup"});
  assert.equal((await post("demo@busy.test")).status,503);
  assert.equal(calls.length,0);
  assert.equal((await post("demo@EXAMPLE.TEST")).status,200);
  assert.equal((await send("token?grant_type=password",{...user,email:"demo@other.test"})).status,200);
  assert.deepEqual(domains,["gmail.ccom","busy.test","example.test"]);
});

test("cooldown covers signup, resend, recovery and Gmail aliases, delivery keeps the supplied address",async t=>{
  const {send,result,calls,advance}=await fixture(t,true);
  const post=(action,email)=>{
    result({success:true,hostname:"irons163.github.io",action});
    return send(url(action),{...user,...proof,email});
  };
  assert.equal((await post("signup","de.mo+one@gmail.com")).status,200);
  assert.equal(calls[0].body.email,"de.mo+one@gmail.com");
  for(const action of ["resend","otp"]){
    const res=await post(action,"Demo@googlemail.com");
    assert.equal(res.status,429);
    assert.equal(res.headers.get("retry-after"),"60");
    assert.equal((await res.json()).code,"mail_cooldown");
  }
  advance(60);
  assert.equal((await post("otp","demo@gmail.com")).status,200);
  assert.equal((await post("signup","de.mo@example.test")).status,200);
  assert.equal((await post("signup","demo@example.test")).status,200);
});

test("daily window is rolling and failed and concurrent sends never take another slot",()=>{
  let time=0;
  const limits=mailLimits(()=>time);
  const finish=limits.address("a");
  assert.throws(()=>limits.address("a"),{status:429});
  finish(false);
  for(let i=0;i<10;i++){
    limits.address("a")(true);
    time+=3600000;
  }
  assert.throws(()=>limits.address("a"),{message:"mail_daily",wait:14*3600});
  time=86400000;
  limits.address("a")(true);
  assert.throws(()=>limits.address("a"),{message:"mail_daily",wait:3600});
});

test("duplicate signups and rejected upstream requests leave room for recovery",async t=>{
  const {send,result}=await fixture(t,true);
  const base={success:true,hostname:"irons163.github.io",action:"signup"};
  for(const [status,response] of [[200,{identities:[]}],[422,{}],[500,{}]]){
    result({...base,response,status});
    assert.equal((await send(url("signup"),{...user,...proof})).status,status);
  }
  result({...base,action:"otp"});
  assert.equal((await send(url("otp"),{...user,...proof})).status,200);
});

test("after 20 messages on one network a separate host/action-bound proof is required for any mail",async t=>{
  const {send,calls,advance,result,stats,lines}=await fixture(t,true);
  const post=(i,extra)=>send(url("signup"),{...user,email:"p"+i+"@example.test",
    gotrue_meta_security:{captcha_token:"proof",extra_captcha_token:extra}},
    {"x-ro-client-ip":"2001:db8::"+(i+1)});
  for(let i=0;i<20;i++){
    assert.equal((await post(i)).status,200);
    advance(10);
  }
  const challenge=await post(20);
  assert.equal(challenge.headers.get("x-sb-error-code"),"mail_challenge_required");
  assert.equal(challenge.status,429);
  assert.equal((await post(20,"proof")).status,403);
  assert.equal((await post(20,"wrong")).status,403);
  assert.equal(calls.length,20);
  assert.equal((await post(20,"second")).status,200);
  assert.equal(calls.at(-1).body.gotrue_meta_security,undefined);
  advance(601);
  result({success:true,hostname:"irons163.github.io",action:"otp"});
  assert.equal((await send(url("otp"),{...user,...proof},{"x-ro-client-ip":"2001:db8::cafe"})).status,429);
  assert.equal((await send(url("otp"),{...user,...proof},{"x-ro-client-ip":"2001:db8:1::a"})).status,200);
  advance(3600);
  result({success:true,hostname:"irons163.github.io",action:"signup"});
  assert.equal((await post(21)).status,200);
  stats.flush();
  assert.equal(lines.length,1);
  assert.equal(JSON.parse(lines[0]).turnstile_failed,2);
  assert.equal(JSON.parse(lines[0]).rate_limited,0);
});

test("limiter has a hard memory bound and reclaims expired entries",()=>{
  let time=0;
  const limit=limiter(()=>time,1);
  assert.equal(limit("first",1),0);
  assert.equal(limit("first",1),60);
  assert.ok(limit("second",1)>0);
  time=60001;
  assert.equal(limit("second",1),0);
});

test("the SQL catalog matches the released game",async()=>{
  // Supply the minimum browser globals needed for the bundled registry.
  const originals=new Map();
  const set=(key,value)=>{
    originals.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    Object.defineProperty(globalThis,key,{configurable:true,value});
  };
  try {
    set("document",{createElement:()=>({relList:{supports:()=>true},getContext:()=>({})}),addEventListener(){},querySelectorAll:()=>[]});
    set("window",{addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})});
    set("localStorage",{getItem(){},setItem(){}});
    set("location",new URL("http://localhost/"));
    const {bg:items,bG:cards}=await import("../ro-survivors-frontend-2026-12-02/build/soul_linker-JI7_ZzFw.js");
    const sql=await readFile(new URL("../server/game-security.sql",import.meta.url),"utf8");
    for(const [label,ids] of Object.entries({
      items:Object.keys(items),cards:Object.keys(cards),
      rare_items:Object.keys(items).filter(id=>items[id].rare),
      rare_cards:Object.keys(cards).filter(id=>cards[id].tier>=4),
    })) assert.ok(sql.includes(label+" constant integer[] := '{"+ids.join(",")+"}';"),label);
  } finally {
    for (const [key,descriptor] of originals) {
      if(descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  }
});

test("the configured dashboard can sign in and refresh without enabling registration or account changes",async t=>{
  const adminOrigin="https://admin.example.test";
  const {send,calls,stats,lines}=await fixture(t,true,{adminOrigin});
  const headers={origin:adminOrigin};
  const login=await send("token?grant_type=password",user,headers);
  assert.equal(login.status,200);
  assert.equal(login.headers.get("access-control-allow-origin"),adminOrigin);
  assert.equal((await send("token?grant_type=refresh_token",{refresh_token:"test"},headers)).status,200);
  for (const action of ["signup","resend","otp"]) {
    const denied=await send(url(action),{...user,...proof},headers);
    assert.equal(denied.status,403);
    assert.equal(denied.headers.get("x-sb-error-code"),"invalid_origin");
  }
  assert.equal((await send("user",user,headers)).status,403);
  assert.equal((await send("token?grant_type=password",user,{origin:adminOrigin+".invalid"})).status,403);
  assert.equal(calls.length,2);
  assert.ok(calls.every(call=>call.target.startsWith("http://supabase-kong:8000/auth/v1/token?")));
  stats.flush();
  assert.deepEqual(lines,[]);
});
