// Load check for the shared world boss map: the battle service in its own
// process, with simulated players on real WebSocket connections.
// node tests/world-boss-arena-load.mjs [players...]   (default: 100 200)
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createPartyServer } from "../server/party-server.mjs";
import { createWorldBoss } from "../server/world-boss.mjs";
import { createWorldBossArena } from "../server/world-boss-arena.mjs";
import { joinBots } from "./fixtures/world-boss-bots.mjs";

if (process.send) {
  const sharedBoss = createWorldBoss({ mode: "world", times: "always", minutes: 60, firstPool: 1e9 });
  const app = createPartyServer({ sharedBoss, sharedBossArena: createWorldBossArena({ worldBoss: sharedBoss }), trustedProxies: ["127.0.0.1", "::ffff:127.0.0.1"] });
  process.send({ url: await app.listen() });
  let late = 0, last = performance.now();
  setInterval(() => { const at = performance.now(); late = Math.max(late, at - last - 20); last = at; }, 20);
  process.on("message", () => { process.send({ cpu: process.cpuUsage(), at: performance.now(), rss: process.memoryUsage().rss, late }); late = 0; });
} else {
  const SECONDS = 12;
  for (const players of process.argv.length > 2 ? process.argv.slice(2).map(Number) : [100, 200]) {
    const child = fork(fileURLToPath(import.meta.url));
    const reply = () => new Promise(resolve => child.once("message", resolve));
    const { url } = await reply();
    const ask = () => { const answer = reply(); child.send("stats"); return answer; };
    // Fifty players behind each address, so the join limit is not what we measure.
    const crowd = await joinBots(url, players, { address: i => `10.0.0.${1 + Math.floor(i / 50)}` });
    await new Promise(resolve => setTimeout(resolve, 3000));
    const before = await ask(), bytes = crowd.bots.reduce((n, b) => n + b.bytes, 0), frames = crowd.bots.reduce((n, b) => n + b.frames, 0), messages = crowd.bots.reduce((n, b) => n + b.messages, 0);
    await new Promise(resolve => setTimeout(resolve, SECONDS * 1000));
    const after = await ask(), secs = (after.at - before.at) / 1000;
    const sent = crowd.bots.reduce((n, b) => n + b.bytes, 0) - bytes, n = crowd.bots.length;
    const cpu = (after.cpu.user + after.cpu.system - before.cpu.user - before.cpu.system) / 1e6 / secs * 100;
    const status = (await fetch(url + "/health").then(r => r.json())).sharedBossArena;
    console.log(JSON.stringify({ players: n, maps: status.maps, cpuPercentOfOneCore: +cpu.toFixed(1), KBperPlayerPerSecond: +(sent / n / secs / 1024).toFixed(1),
      totalMbps: +(sent * 8 / secs / 1e6).toFixed(1), framesPerSecond: +((crowd.bots.reduce((s, b) => s + b.frames, 0) - frames) / n / secs).toFixed(1),
      messagesPerSecond: +((crowd.bots.reduce((s, b) => s + b.messages, 0) - messages) / n / secs).toFixed(1),
      rssMB: Math.round(after.rss / 1048576), worstStallMs: Math.round(after.late), dropped: crowd.bots.filter(b => b.closed).length }));
    crowd.close();
    child.kill();
  }
}
