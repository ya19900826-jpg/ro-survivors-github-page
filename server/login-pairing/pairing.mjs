import {createServer} from "node:http";
import {createHash, randomBytes, randomInt, randomUUID, ECDH} from "node:crypto";
import {isIP} from "node:net";

const official = "https://ro.philforge.com";
const prefix = "/ro-login/v1/";
const digest = value => createHash("sha256").update(value).digest("base64url");
const secret = () => randomBytes(32).toString("base64url");
const encoded = (value, length) => typeof value === "string" && value.length === length && /^[\w-]+$/.test(value);
const fields = (value, names) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value,k));

function validKey(key) {
  if (!encoded(key,87)) return false;
  try {
    return ECDH.convertKey(key,"prime256v1","base64url","base64url","uncompressed") === key;
  } catch { return false; }
}

function validGrant(value) {
  return fields(value,["publicKey","iv","ciphertext"]) && validKey(value.publicKey) && encoded(value.iv,16) &&
    typeof value.ciphertext === "string" && /^[\w-]{24,12288}$/.test(value.ciphertext);
}

// Apply a common quota to IPv6 privacy addresses in the same /64.
function network(ip) {
  if (isIP(ip) !== 6) return ip;
  const addr = new URL("http://[" + ip + "]").hostname.slice(1,-1);
  const [left,right] = addr.split("::");
  const a = left ? left.split(":") : [];
  const b = right ? right.split(":") : [];
  return [...a,...Array(8-a.length-b.length).fill("0"),...b].slice(0,4).join(":");
}

async function turnstile(response, ip, binding) {
  const check = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method:"POST", redirect:"error", signal:AbortSignal.timeout(6000),
    body:new URLSearchParams({secret:process.env.TURNSTILE_SECRET, response, remoteip:ip}),
  });
  if (!check.ok) return false;
  const result = await check.json();
  return result.success === true && result.hostname === "ro.philforge.com" &&
    result.action === "pair_login" && result.cdata === binding;
}

// Single instance. Only opaque ciphertext, public parameters and hashed
// one-use capabilities live here. A restart expires pending requests.
export function createPairingServer({verify = turnstile, now = Date.now} = {}) {
  const pairs = new Map(), limits = new Map();
  let verifying = 0;
  function sweep() {
    for (const [id, entry] of pairs) if (entry.until <= now()) pairs.delete(id);
    for (const [ip, limit] of limits) if (limit.until <= now()) limits.delete(ip);
  }
  function limited(net, start) {
    let limit = limits.get(net);
    if (!limit || limit.until <= now()) {
      if (!limit && limits.size >= 8192) return true;
      limits.set(net, limit = {until:now()+60000, starts:0, requests:0});
    }
    return ++limit.requests > 600 || (start && ++limit.starts > 20);
  }
  async function start(body, ip, reply) {
    if (!fields(body,["site","canRemember","publicKey","challenge","proof"])) return reply(400);
    const {site,canRemember,publicKey,challenge,proof} = body;
    if (typeof site !== "string" || site.length > 320 || !site.startsWith("https://") ||
        site === official || URL.parse(site)?.origin !== site || typeof canRemember !== "boolean" ||
        !validKey(publicKey) || !encoded(challenge,43) ||
        typeof proof !== "string" || !proof || proof.length > 2048) return reply(400);
    if (pairs.size + verifying >= 2048 || verifying >= 32) return reply(429);
    const binding = digest(JSON.stringify([site,canRemember,publicKey,challenge]));
    verifying++;
    try {
      if (!await verify(proof,ip,binding)) return reply(403);
    } finally { verifying--; }
    const ticket = secret(), code = String(randomInt(100000,1000000)), id = randomUUID();
    pairs.set(id, {site,canRemember,publicKey,challenge,code,ticket:digest(ticket),until:now()+300000});
    reply(200,{id,ticket,code});
  }
  // Each transition, including destructive pickup, is synchronous.
  function exchange(action, body, reply) {
    const entry = pairs.get(body?.id);
    if (!entry || entry.until <= now()) return reply(410);
    if (action === "review") {
      if (!fields(body,["id","ticket"]) || !encoded(body.ticket,43) || digest(body.ticket) !== entry.ticket) return reply(403);
      delete entry.ticket;
      const decision = secret();
      entry.decision = digest(decision);
      const {site,canRemember,publicKey,code} = entry;
      return reply(200,{site,canRemember,publicKey,code,decision});
    }
    if (action === "decide") {
      if (!fields(body,["id","decision","grant"]) || !encoded(body.decision,43) ||
          digest(body.decision) !== entry.decision) return reply(403);
      if (body.grant !== null && !validGrant(body.grant)) return reply(400);
      delete entry.decision;
      entry.grant = body.grant;
      entry.until = Math.min(entry.until,now()+90000);
      return reply(200,{});
    }
    if (!fields(body,["id","site","verifier"]) || entry.site !== body.site ||
        !encoded(body.verifier,43) || digest(body.verifier) !== entry.challenge) return reply(403);
    if (action === "poll" && entry.grant === undefined) return reply(200,{status:"pending"});
    pairs.delete(body.id);
    if (action === "cancel" || entry.grant === null) return reply(200,{status:"cancelled"});
    reply(200,{status:"approved",grant:entry.grant});
  }
  const server = createServer({requestTimeout:10000,headersTimeout:8000}, async (req,res) => {
    const reply = (code, data = {}) => {
      res.writeHead(code,{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"});
      res.end(JSON.stringify(data));
    };
    try {
      if (req.method === "GET" && req.url === "/health") return reply(200,{ok:true});
      const action = req.url.slice(prefix.length);
      if (!req.url.startsWith(prefix) || !["start","review","decide","poll","cancel"].includes(action)) return reply(404);
      if (req.headers.origin !== official) return reply(403);
      res.setHeader("access-control-allow-origin",official);
      res.setHeader("access-control-allow-methods","POST");
      res.setHeader("access-control-allow-headers","content-type");
      res.setHeader("access-control-max-age","600");
      if (req.method === "OPTIONS") return reply(200);
      if (req.method !== "POST" || req.headers["content-type"] !== "application/json") return reply(400);
      const ip = req.headers["x-ro-client-ip"];
      if (!isIP(ip)) return reply(400);
      if (limited(network(ip),action === "start")) return reply(429);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > 16384) return reply(413);
        chunks.push(chunk);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks)); } catch { return reply(400); }
      if (action === "start") await start(body,ip,reply);
      else exchange(action,body,reply);
    } catch { reply(503); }
  });
  const interval = setInterval(sweep,10000).unref();
  server.once("close",() => clearInterval(interval));
  return server;
}

if (import.meta.main) {
  if (!process.env.TURNSTILE_SECRET) throw new Error("Missing TURNSTILE_SECRET");
  createPairingServer().listen(8792,"0.0.0.0");
}
