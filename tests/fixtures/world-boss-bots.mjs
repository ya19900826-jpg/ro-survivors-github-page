// Simulated players for the shared world boss map: real WebSocket connections
// that walk around Maya, use skills and report damage like a browser does.
import { WebSocket } from "ws";
import { ARENA_PROTOCOL, ARENA_HOME, ARENA_CELL, ARENA_INPUT_MS, decodeArenaFrame, encodeArenaInput }
  from "../../ro-survivors-frontend-2026-12-02/standalone-world-boss-arena-protocol.js";

const JOBS = [["knight", "bash"], ["wizard", "fire_ball"], ["hunter", "double_strafe"], ["priest", "holy_light"], ["assassin", "sonic_blow"]];

export async function joinBots(serviceUrl, count, { prefix = "Bot", pointsPerSecond = 20, actsPerSecond = 2, address } = {}) {
  const url = serviceUrl.replace(/^http/, "ws").replace(/\/$/, "") + "/shared-boss/socket", bots = [];
  await Promise.all(Array.from({ length: count }, (_, i) => new Promise((resolve, reject) => {
    const [job, skill] = JOBS[i % JOBS.length], ws = new WebSocket(url, { origin: "http://localhost:1", headers: address ? { "x-forwarded-for": address(i) } : {} });
    const bot = { ws, me: null, bytes: 0, messages: 0, frames: 0, casts: [], frame: null, points: 0, closed: null };
    const angle = i * 2.399963, radius = 130 + 28 * Math.sqrt(i) * 1.6;
    ws.binaryType = "nodebuffer";
    ws.on("open", () => ws.send(JSON.stringify({ t: "hello", v: ARENA_PROTOCOL, kind: "anon", id: `${prefix}-${String(i).padStart(4, "0")}-000000000000`,
      profile: { name: `${prefix}${i + 1}`, look: { job, gender: i % 2 ? "f" : "m", hair: 1 + i % 20, hairColor: i % 8, cloth: 0, equip: {} } } })));
    ws.on("message", (raw, binary) => {
      bot.bytes += raw.length; bot.messages++;
      if (binary) { bot.frames++; bot.frame = decodeArenaFrame(raw); return; }
      const message = JSON.parse(raw);
      if (message.t === "welcome") { bot.me = message.me; resolve(); }
      else if (message.t === "cast") bot.casts.push(message);
      else if (message.t === "error") reject(Error(message.error));
    });
    ws.on("close", (code, reason) => { bot.closed = String(reason) || String(code); });
    ws.on("error", reject);
    const started = Date.now();
    let acted = started + Math.random() * 1000;
    bot.timer = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN || bot.me === null) return;
      const t = (Date.now() - started) / 1000, turn = angle + Math.sin(t * .5 + i) * .8;
      bot.points += pointsPerSecond * ARENA_INPUT_MS / 1000;
      ws.send(encodeArenaInput({ x: ARENA_HOME[0] * ARENA_CELL + Math.cos(turn) * radius, y: ARENA_HOME[1] * ARENA_CELL + Math.sin(turn) * radius * .75,
        face: Math.floor(t + i) % 8, state: 0, hp: .5 + .5 * Math.abs(Math.sin(t + i)), points: bot.points }));
      if (actsPerSecond && Date.now() >= acted) { acted = Date.now() + 1000 / actsPerSecond; ws.send(JSON.stringify({ t: "acts", a: [[skill, 5, "m"]] })); }
    }, ARENA_INPUT_MS);
    bots.push(bot);
  })));
  return { bots, close() { for (const bot of bots) { clearInterval(bot.timer); bot.ws.terminate(); } } };
}
