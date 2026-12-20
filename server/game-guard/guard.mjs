// This listener is private to the reverse proxy. It has no database or admin key.
import {createHash} from "node:crypto";
import {Resolver} from "node:dns/promises";
import {createServer} from "node:http";
import {isIPv6} from "node:net";
import {domainToASCII} from "node:url";

const hosts = ["ro.philforge.com", "irons163.github.io", "unknown-ai-game.github.io"];
const redirect = "https://xaidating.com/auth/callback?client=ro-survivors";
const siteverify = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const upstream = "http://supabase-kong:8000/auth/v1/";
const mailAuth = "http://ro-mail-auth:9999/";
const minute = 60000;
const hour = 60 * minute;
const day = 24 * hour;
const hash = text => createHash("sha256").update(text).digest("base64url");

// Group temporary IPv6 addresses from one network. Caddy replaces the header.
function network(ip) {
  if (!isIPv6(ip)) return ip;
  const addr = new URL("http://[" + ip + "]").hostname.slice(1, -1);
  const [left, right] = addr.split("::");
  const a = left ? left.split(":") : [];
  const b = right ? right.split(":") : [];
  return [...a, ...Array(8 - a.length - b.length).fill("0"), ...b].slice(0, 4).join(":");
}

export function limiter(now = Date.now, capacity = 20000) {
  const buckets = new Map();
  let sweep = 0;
  return (key, max, span = minute) => {
    const time = now();
    if (time >= sweep) {
      for (const [name, bucket] of buckets) if (time >= bucket.end) buckets.delete(name);
      sweep = time + 30000;
    }
    let bucket = buckets.get(key);
    if (!bucket || time >= bucket.end) {
      if (!bucket && buckets.size >= capacity) return 30;
      bucket = {end: time + span, used: 0};
      buckets.set(key, bucket);
    }
    if (++bucket.used > max) return Math.ceil((bucket.end - time) / 1000);
    return 0;
  };
}

const routes = {
  ro_cloud_commit: ["save", 48], ro_cloud_claim: ["lease", 36],
  ro_cloud_release: ["lease", 36], ro_cloud_handoff: ["handoff", 48],
  ro_find_friend: ["lookup", 24], ro_request_friend: ["invite", 10],
  ro_change_friend: ["change", 24], ro_friend_snapshot: ["list", 36],
  ro_friend_presence: ["presence", 48], ro_friend_packet: ["friend-packet", 100],
  ro_cloud_history: ["history", 30], ro_cloud_saves: ["read", 60],
  ro_player_profiles: ["profile", 36],
  ro_war_admin_identity: ["war-admin-id", 40], ro_war_admin_pass: ["war-admin-pass", 60],
  ro_redeem_war_admin_pass: ["war-admin-check", 180],
  ro_guild_war_pass: ["war-pass", 12], ro_redeem_guild_war_pass: ["war-check", 360],
  ro_emblem_admin_list: ["emblem-admin-read", 60], ro_emblem_admin_action: ["emblem-admin-write", 40],
  ro_guild_snapshot: ["guild-read", 120], ro_guild_directory: ["guild-directory", 60],
  ro_guild_action: ["guild-write", 60],
  ro_whisper_history: ["whisper-read", 60], ro_whisper_send: ["whisper-send", 100],
  ro_guild_whisper: ["guild-whisper", 100], ro_guild_application_packet: ["guild-application", 100],
};

function reject(status, code, wait = 0) {
  throw Object.assign(new Error(code), {status, wait});
}

// One fixed-size aggregate per active minute. Never serialize request or error
// objects, even for upstream failures. Docker rotates this service's stdout.
export function mailBlockStats({now = Date.now, write = line => console.log(line)} = {}) {
  let start, counts, timer;
  function flush() {
    if (!counts) return;
    clearTimeout(timer);
    const line = JSON.stringify({event: "ro_mail_blocks", minute: new Date(start).toISOString(), ...counts});
    counts = undefined;
    write(line);
  }
  function record(status, code) {
    let reason;
    if (status === 422 && code === "mail_domain_invalid") reason = "invalid_domain";
    // The extra Turnstile round trip is a challenge, not a blocked send.
    else if (status === 429 && code !== "mail_challenge_required") reason = "rate_limited";
    else if ((status === 403 && code === "captcha_failed") ||
             (status === 503 && code === "captcha_unavailable")) reason = "turnstile_failed";
    else if (status === 503 && code === "mail_dns_busy") reason = "dns_error";
    else return;
    const time = now();
    const bucket = Math.floor(time / minute) * minute;
    if (counts && start !== bucket) flush();
    if (!counts) {
      start = bucket;
      counts = {invalid_domain: 0, rate_limited: 0, turnstile_failed: 0, dns_error: 0};
      timer = setTimeout(flush, start + minute - time);
      timer.unref();
    }
    counts[reason]++;
  }
  return {record, flush};
}

function mailAddress(address) {
  const [local, name, extra] = address.split("@");
  if (!local || !name || extra !== undefined || /[\s\x00-\x1f\x7f]/u.test(address)) reject(400, "invalid_email");
  // Reject URL delimiters before IDNA conversion. Never query a local search suffix.
  if (/[^\p{L}\p{M}\p{N}.-]/u.test(name)) reject(422, "mail_domain_invalid");
  const domain = domainToASCII(name);
  if (domain.length > 253 || !domain.includes(".") || /^\d+$/.test(domain.split(".").at(-1)) ||
      !domain.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    reject(422, "mail_domain_invalid");
  // Only fold Gmail aliases for the abuse counter, never rewrite the address sent to Auth.
  const mailbox = domain === "gmail.com" || domain === "googlemail.com"
    ? local.split("+")[0].replaceAll(".", "") + "@gmail.com" : local + "@" + domain;
  return {domain, id: hash(mailbox.toLowerCase())};
}

// Only a definitive negative can reject a domain. An absent MX permits implicit
// delivery to an A/AAAA record, while an explicit null MX opts out of delivery.
export async function resolveMailDomain(domain, dns = new Resolver({tries: 1, timeout: 900})) {
  const timer = setTimeout(() => dns.cancel(), 1600);
  const name = domain + ".";
  try {
    let mx;
    try { mx = await dns.resolveMx(name); }
    catch (error) {
      if (error.code === "ENOTFOUND") return false;
      if (error.code !== "ENODATA") throw error;
    }
    if (mx?.length) return mx.some(record => record.exchange && record.exchange !== ".");
    const addresses = await Promise.allSettled([dns.resolve4(name), dns.resolve6(name)]);
    if (addresses.some(r => r.value?.length)) return true;
    const unknown = addresses.find(r => r.status === "rejected" &&
      !["ENODATA", "ENOTFOUND"].includes(r.reason.code));
    if (unknown) throw unknown.reason;
    return false;
  } finally { clearTimeout(timer); }
}

export function domainCheck(resolve = resolveMailDomain, now = Date.now, capacity = 1024) {
  const cache = new Map(), pending = new Map();
  return async domain => {
    let entry = cache.get(domain);
    if (!entry || entry.until <= now()) {
      if (!pending.has(domain)) {
        if (pending.size >= 8) reject(503, "mail_dns_busy");
        const task = Promise.resolve().then(() => resolve(domain)).catch(() => null).then(valid => {
          const ttl = valid === null ? 5000 : valid ? hour : 5 * minute;
          const result = {valid, until: now() + ttl};
          cache.delete(domain);
          if (cache.size >= capacity) cache.delete(cache.keys().next().value);
          cache.set(domain, result);
          return result;
        }).finally(() => pending.delete(domain));
        pending.set(domain, task);
      }
      entry = await pending.get(domain);
    }
    if (entry.valid === null) reject(503, "mail_dns_busy");
    if (!entry.valid) reject(422, "mail_domain_invalid");
  };
}

// One rolling history across signup, resend and both password email flows.
// Reserve synchronously so concurrent requests cannot race the last slot.
export function mailLimits(now = Date.now, capacity = 4096) {
  const addresses = new Map(), networks = new Map();
  const sending = new Set(), checking = new Map();
  function recent(map, key, span) {
    const since = now() - span;
    // On commit we move each entry to the end in order of last use.
    for (const [id, times] of map) {
      if (times.at(-1) > since) break;
      map.delete(id);
    }
    if (!map.has(key) && map.size >= capacity) reject(503, "busy");
    return (map.get(key) ?? []).filter(time => time > since);
  }
  function record(map, key, max) {
    const times = map.get(key) ?? [];
    map.delete(key);
    if (map.size >= capacity) map.delete(map.keys().next().value);
    map.set(key, [...times.slice(1 - max), now()]);
  }
  return {
    network(net, hasExtra) {
      const times = recent(networks, net, hour);
      const count = checking.get(net) ?? 0;
      const extra = times.length + count >= 20;
      if (extra && !hasExtra) reject(429, "mail_challenge_required");
      checking.set(net, count + 1);
      return {extra, finish(sent) {
        const left = checking.get(net) - 1;
        if (left) checking.set(net, left);
        else checking.delete(net);
        if (sent) record(networks, net, 20);
      }};
    },
    address(id) {
      const times = recent(addresses, id, day);
      if (sending.has(id)) reject(429, "mail_cooldown", 2);
      const time = now();
      const windows = [[10, day, "mail_daily"], [3, hour, "mail_hourly"], [1, minute, "mail_cooldown"]];
      let wait = 0, reason;
      for (const [max, span, name] of windows) {
        if (times.length < max) continue;
        const remaining = times.at(-max) + span - time;
        if (remaining > wait) { wait = remaining; reason = name; }
      }
      if (wait) reject(429, reason, Math.ceil(wait / 1000));
      sending.add(id);
      return sent => {
        sending.delete(id);
        if (sent) record(addresses, id, 10);
      };
    },
  };
}

async function jsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const part of req) {
    if ((size += part.length) > 16384) reject(413, "body_too_large");
    chunks.push(part);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString()); }
  catch { reject(400, "invalid_json"); }
  if (!data || typeof data !== "object" || Array.isArray(data)) reject(400, "invalid_json");
  return data;
}

export function createGuard({key, secret, adminOrigin = "", separateMail = false, request = fetch, limit = limiter(),
  checkDomain = domainCheck(), quotas = mailLimits(), stats = mailBlockStats()}) {
  if (adminOrigin && (!adminOrigin.startsWith("https://") || new URL(adminOrigin).origin!==adminOrigin))
    throw Error("RO_ADMIN_ORIGIN must be one HTTPS origin");
  if (!key?.startsWith("sb_publishable_") || !secret) throw new Error("Missing game configuration");
  let pending = 0;
  function charge(...args) {
    const wait = limit(...args);
    if (wait) reject(429, "PT429", wait);
  }

  async function verifyCaptcha(response, action, ip, origin) {
    if (typeof response !== "string" || !response || response.length > 2048) reject(403, "captcha_failed");
    let proof;
    try {
      const result = await request(siteverify, {
        method: "POST", body: new URLSearchParams({secret, response, remoteip: ip}),
        signal: AbortSignal.timeout(4000), redirect: "error",
      });
      if (result.ok) proof = await result.json();
    } catch {
      // Timeouts and malformed responses belong to Turnstile, not mail DNS.
    }
    if (!proof) reject(503, "captcha_unavailable");
    if (proof.success !== true || !hosts.includes(proof.hostname) || proof.action !== action ||
        (origin && origin !== "https://" + proof.hostname)) reject(403, "captcha_failed");
    return proof.hostname;
  }

  async function handle(req, res) {
    const ip = req.headers["x-ro-client-ip"];
    if (!ip) reject(403, "missing_proxy");
    const net = network(ip);
    const url = new URL(req.url, "http://guard");
    const origin = req.headers.origin;
    // The optional dashboard origin only needs password login and refresh.
    const allowedOrigin = hosts.some(host => origin === "https://" + host) ||
      (adminOrigin && origin === adminOrigin && /^\/auth\/v1\/token\/?$/.test(url.pathname));
    if (allowedOrigin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Expose-Headers", "Retry-After, X-SB-Error-Code");
      res.setHeader("Vary", "Origin");
    }
    // Caddy forward_auth sends headers only. Saves and responses stream straight
    // between Caddy and Kong, including the existing JWT and RLS checks.
    if (req.method === "GET" && url.pathname === "/limit") {
      const name = req.headers["x-ro-path"]?.split("/").filter(Boolean).at(-1);
      const [group, max] = Object.hasOwn(routes, name) ? routes[name] : ["other", 36];
      charge("rest:" + net, 480);
      const token = req.headers.authorization;
      charge(group + ":" + (token ? hash(token) : net), max);
      res.writeHead(204).end();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    if (origin && !allowedOrigin) reject(403, "invalid_origin");
    const path = url.pathname.match(/^\/auth\/v1\/(signup|resend|otp|token|verify|user)\/?$/)?.[1];
    if (!path || req.method !== (path === "user" ? "PUT" : "POST")) reject(400, "unsupported_request");
    const query = new URLSearchParams();
    const mail = ["signup", "resend", "otp"].includes(path);
    if (mail) {
      // Include early IP throttling and upstream 429s, once per completed response.
      res.once("finish", () => stats.record(res.statusCode, res.getHeader("x-sb-error-code")));
    }
    const grant = url.searchParams.get("grant_type");
    const refresh = path === "token" && grant === "refresh_token";
    const group = mail ? "mail" : refresh ? "refresh" : path;
    charge(group + ":" + net, mail ? 24 : refresh ? 120 : 30, mail ? 10 * minute : minute);
    if (pending >= 32) reject(503, "busy");
    pending++;
    let networkSlot, finishMail, sent = false;
    try {
      const body = await jsonBody(req);
      const headers = {"content-type": "application/json", apikey: key, "x-forwarded-for": ip};
      const payload = {};
      if (req.headers["x-supabase-api-version"]) headers["x-supabase-api-version"] = req.headers["x-supabase-api-version"];
      if (path === "token") {
        if (!refresh && grant !== "password") reject(400, "unsupported_grant");
        query.set("grant_type", grant);
        if (refresh) payload.refresh_token = body.refresh_token;
      }
      if (path === "user") {
        if (!req.headers.authorization) reject(401, "missing_session");
        headers.authorization = req.headers.authorization;
      }
      if (path === "user" || path === "signup" || (path === "token" && !refresh)) {
        const pass = body.password;
        if (typeof pass !== "string" || [...pass].length < 8 || Buffer.byteLength(pass) > 72)
          reject(422, "weak_password");
        payload.password = pass;
      }
      if (path === "verify") {
        if (!["signup", "email"].includes(body.type) || typeof body.token !== "string" ||
            !/^[0-9]{6,10}$/.test(body.token)) reject(400, "invalid_verification");
        payload.token = body.token;
        payload.type = body.type;
      }
      if (!refresh && path !== "user") {
        if (typeof body.email !== "string" || body.email.length > 320 || !body.email.includes("@"))
          reject(400, "invalid_email");
        payload.email = body.email.trim();
      }
      if (mail) {
        const dest = url.searchParams.get("redirect_to");
        if (dest !== redirect && !(path === "otp" && dest === redirect + "-reset-password"))
          reject(400, "invalid_redirect");
        query.set("redirect_to", dest);
        if (path === "otp") payload.create_user = false;
        if (path === "resend") payload.type = "signup";
        if (body.code_challenge) {
          payload.code_challenge = body.code_challenge;
          payload.code_challenge_method = body.code_challenge_method;
        }
        const {domain, id} = mailAddress(payload.email);
        const {captcha_token: token, extra_captcha_token: extra} = body.gotrue_meta_security ?? {};
        // Ask for a second challenge before redeeming either single-use token.
        networkSlot = quotas.network(net, Boolean(extra));
        const host = await verifyCaptcha(token, path, ip, origin);
        if (networkSlot.extra) {
          if (extra === token) reject(403, "captcha_failed");
          await verifyCaptcha(extra, "confirm_" + path, ip, "https://" + host);
        }
        finishMail = quotas.address(id);
        charge("mail:email:" + id, 5, 15 * minute);
        await checkDomain(domain);
      } else if (payload.email) {
        const id = hash(payload.email.toLowerCase());
        charge(group + ":email:" + id, path === "verify" ? 8 : 12);
      }
      // Only challenge-verified email requests consume the game's mail quota.
      // Never retry against shared Auth, even if the mail service is unavailable.
      const base = mail && separateMail ? mailAuth : upstream;
      const result = await request(base + path + (query.size ? "?" + query : ""), {
        method: req.method, headers, body: JSON.stringify(payload), redirect: "error",
        signal: AbortSignal.timeout(9500),
      });
      for (const field of ["content-type", "x-sb-error-code", "retry-after", "x-supabase-api-version"]) {
        const value = result.headers.get(field);
        if (value) res.setHeader(field, value);
      }
      const bytes = Buffer.from(await result.arrayBuffer());
      if (mail && result.ok) {
        sent = true;
        // GoTrue returns a synthetic user with no identities on duplicate signup.
        if (path === "signup" && bytes.length) {
          const data = JSON.parse(bytes.toString());
          const identities = (data?.user ?? data)?.identities;
          if (Array.isArray(identities) && !identities.length) sent = false;
        }
      }
      res.writeHead(result.status).end(bytes);
    } finally {
      finishMail?.(sent);
      networkSlot?.finish(sent);
      pending--;
    }
  }
  return createServer({requestTimeout: 15000, headersTimeout: 10000}, (req, res) => {
    handle(req, res).catch(error => {
      const code = error.status ? error.message : "guard_unavailable";
      if (error.wait) res.setHeader("Retry-After", error.wait);
      res.writeHead(error.status || 503, {"Content-Type": "application/json", "X-SB-Error-Code": code});
      res.end(JSON.stringify({code, error_code: code, message: code, msg: code}));
    });
  }).once("close", stats.flush);
}

if (import.meta.main) {
  const stats = mailBlockStats();
  const server = createGuard({
    key: process.env.GAME_KEY, secret: process.env.TURNSTILE_SECRET,
    adminOrigin: process.env.RO_ADMIN_ORIGIN,
    separateMail: process.env.RO_SEPARATE_MAIL_AUTH === "true", stats,
  }).listen(8791);
  function shutdown() {
    stats.flush();
    server.close();
  }
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
