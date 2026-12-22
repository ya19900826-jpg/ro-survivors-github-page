// Client of the two boss events (BOSS_MODES in standalone-world-boss-protocol.js):
// the world boss on a shared map and the dungeon boss, each player's or party's
// own copy. The player's id, status requests, and a run that batches hunt points
// to the battle service. Without a mode everything here is the dungeon boss.
// The service is the party battle service (standalone-party-config.json).
import { BOSS_MODES, WORLD_BOSS_REPORT_SECS, WORLD_BOSS_MAX_BURROWS, WORLD_BOSS_NOTICE_MINUTES, WORLD_BOSS_RESULT_MINUTES, MAYA_CARD, MAYA_LAST_HIT_GEAR, worldBossShare, worldBossPhase, worldBossWholePoints } from "./standalone-world-boss-protocol.js";
import { MAYA_WORLD_LOOT, MAYA_WORLD_LOOT_TIER, MAYA_RELIC_QUALITY } from "./standalone-ant-hell.js";

const PLAYER_KEY = "ro-survivors.world-boss.v1";

const BOSS_NAMES = { maya: text => text("Maya", "Maya", "蟻后", "Maya", "マヤー") };
export function bossModeName(mode, text) {
  return mode === "world" ? text("Jefe mundial", "World boss", "世界王", "Chefe mundial", "ワールドボス")
    : text("Jefe de mazmorra", "Dungeon boss", "副本王", "Chefe de masmorra", "ダンジョンボス");
}
export function bossTitle(mode, text) {
  return bossModeName(mode, text) + text(": ", ": ", "：", ": ", "：") + BOSS_NAMES[BOSS_MODES[mode].boss](text);
}

// A random id per browser profile; it only ties reports to one ranking entry.
export function worldBossPlayerId(storage = globalThis.localStorage, random = globalThis.crypto) {
  try {
    const saved = JSON.parse(storage.getItem(PLAYER_KEY) ?? "null");
    if (typeof saved?.pid === "string" && /^[A-Za-z0-9_-]{16,40}$/.test(saved.pid)) return saved.pid;
  } catch {}
  const bytes = random.getRandomValues(new Uint8Array(18));
  const pid = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  try { storage.setItem(PLAYER_KEY, JSON.stringify({ pid })); } catch {}
  return pid;
}

export async function worldBossServer(configLoader = () => fetch(new URL("./standalone-party-config.json", import.meta.url)).then(r => r.json()), mode = "dungeon") {
  try {
    const config = await configLoader();
    if (config?.enabled !== true || typeof config.serverUrl !== "string") return null;
    const url = new URL(config.serverUrl);
    if (!(url.protocol === "https:" || url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))) return null;
    if (!url.pathname.endsWith("/")) url.pathname += "/";
    return new URL(BOSS_MODES[mode].path, url).href;
  } catch { return null; }
}

// One POST: status for this player, optionally with a report. HTTP throttling
// is separate from the points budget in a successful report.
export async function askWorldBoss(endpoint, body, fetchImpl = globalThis.fetch) {
  if (!endpoint) return { error: "server" };
  try {
    const response = await fetchImpl(endpoint, { method: "POST", signal: globalThis.AbortSignal?.timeout?.(4000), headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (response.status === 429) {
      const seconds = Number(response.headers?.get("Retry-After"));
      return { error: "rate", retryAfter: Number.isFinite(seconds) && seconds > 0 ? seconds : WORLD_BOSS_REPORT_SECS };
    }
    if (!response.ok) return { error: response.status === 400 ? "rejected" : "server" };
    const view = await response.json();
    if (typeof view?.active !== "boolean" || (view.active && !view.event)) return { error: "server" };
    if (body.run) {
      const report = view.report;
      const validPoints = n => Number.isFinite(n) && n >= 0 && n <= body.points;
      if (!report?.reason || !validPoints(report.accepted) ||
          (report.previousAccepted != null && !validPoints(report.previousAccepted))) return { error: "server" };
    }
    return view;
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") return { error: "timeout" };
    return { error: error?.name === "SyntaxError" ? "server" : "network" };
  }
}

function runId(random = globalThis.crypto) {
  return Array.from(random.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, "0")).join("");
}

// A hunt. add() collects points and burrow() counts the times the
// queen burrowed; flush() sends them as one numbered report. A report that got no
// answer is resent with the same number, so the service counts it once. settle()
// waits for a report in flight and sends what is left, for the end of a run.
// endpoint may be a promise (a party battle looks it up as it starts); a run
// made without a view belongs to the first event it hears about.
export function createWorldBossRun({ endpoint, pid, name, job, view = null, mode = "dungeon", fetchImpl = globalThis.fetch, random = globalThis.crypto }) {
  let pending = 0, pendingDamage = 0, burrows = 0, batch = null, seq = 0, busy = null;
  const listeners = new Set();
  const run = {
    id: runId(random), mode, pid, name, state: view, receivedAt: Date.now(), replaced: false, earned: 0, sent: 0, failures: 0, game: null, closed: false,
    // Set by the battle: seconds left in this run, and how it ended ("time",
    // "escaped", "defeated", "dead", or why the shared map let go), for the HUD and the result screen.
    left: null, ended: null, lastHitReward: null, participation: null, rankReward: null,
    error: null, retryAt: 0,
    // The shared map (standalone-world-boss-arena.js) and the seat to ask for.
    arena: null, arenaSeat: null,
    get outstanding() { return pending + (batch?.points ?? 0); },
    joined: !!view?.active && !!view.event && !view.event.result, finished: false,
    // The event this run belongs to; points never go to a later one.
    eventId: view?.event?.id ?? null,
    // Burrow bonuses grant points without removing HP. Keep the damage and
    // points together when a batch is retried while combat continues.
    add(points, damage = 0) {
      if (points > 0 && !run.closed && !run.finishing) {
        pending += points; pendingDamage += damage; run.earned += points;
      }
    },
    burrow() { if (!run.closed) burrows = Math.min(WORLD_BOSS_MAX_BURROWS, burrows + 1); },
    share() { const event = run.state?.event; return event ? event.share ?? worldBossShare(event.left, event.max) : 1; },
    phase() { return worldBossPhase(run.share()); },
    open() { const event = run.state?.event; return !!run.state?.active && !!event && !event.result && run.ours(); },
    ours() { const event = run.state?.event; return !run.eventId || !event || event.id === run.eventId; },
    // How this run's event ended, if it has: a newer event means its time ran out.
    over() { const event = run.state?.event; return !event ? null : !run.ours() ? "escaped" : event.result; },
    claimRankReward() { return claimMayaRankReward(run, endpoint, fetchImpl); },
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    flush() {
      if (run.finished || run.closed || Date.now() < run.retryAt) return Promise.resolve();
      busy ??= (async () => {
        // A returning contributor can be present at victory before landing
        // another hit. Bind this run once, without adding points or requests.
        const returning = seq === 0 && run.state?.me?.rank;
        if (!batch && (pending > 0 || returning) && run.open() && !run.replaced) {
          batch = { eventId: run.eventId, seq: ++seq, points: pending, rawDamage: pendingDamage, ...burrows ? { burrows } : {} };
          pending = 0; pendingDamage = 0; burrows = 0;
        }
        const who = { kind: "anon", id: pid, name, job };
        const body = batch ? { ...who, run: run.id, ...batch } : who;
        const answer = await askWorldBoss(await endpoint, body, fetchImpl);
        if (run.finished) return;
        run.error = answer.error ?? null;
        run.retryAt = answer.error === "rate" ? Date.now() + answer.retryAfter * 1000 : 0;
        if (run.error) {
          run.failures++;
          if (run.error === "rejected") batch = null;
          for (const listener of listeners) listener(run);
          return;
        }
        run.state = answer; run.failures = 0; run.receivedAt = Date.now();
        run.eventId ??= answer.event?.id ?? null;
        if (run.open()) run.joined = true;
        if (batch) {
          const { reason, accepted, previousAccepted } = answer.report;
          const credited = reason === "duplicate" ? previousAccepted : accepted;
          run.replaced ||= reason === "replaced";
          // A cap is a final receipt. Only unacknowledged batches can be
          // retried, with the original sequence number and original damage.
          if (credited != null) run.sent += credited;
          batch = null;
          // Only a winning report or its retry carries a private receipt.
          const reward = answer.report?.lastHitReward;
          if (!run.lastHitReward && run.over() === "defeated" && reward === answer.event.lastHit?.reward
              && (reward === MAYA_CARD || MAYA_LAST_HIT_GEAR.includes(reward))) {
            run.lastHitReward = reward;
          }
        }
        for (const listener of listeners) listener(run);
      })().finally(() => { busy = null; });
      return busy;
    },
    // Only one drain, even if the clock, player death and party shutdown
    // coincide. Retry a lost winning reply using the original batch number.
    settle({ partyDeadline = false } = {}) {
      return run.finishing ??= (async () => {
        const started = Date.now(), deadline = started + 6000, interval = WORLD_BOSS_REPORT_SECS * 1000;
        const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
        let timer;
        const drain = async () => {
          await busy;
          let retries = 0;
          while (!run.over() && !run.closed && !run.finished && !run.replaced) {
            // Respect HTTP Retry-After without waiting for future point credit.
            const wait = run.retryAt - Date.now();
            if (run.retryAt >= deadline) return;
            if (wait > 0) await sleep(wait);
            await run.flush();
            if (run.error === "rejected") return;
            if (run.error && run.error !== "rate" && ++retries > 1) return;
            if (!run.error && !(pending > 0 && run.open())) break;
          }
          // Combat has stopped. Allow one regular reporting interval for
          // the other members' final damage before deciding a retreat.
          if (partyDeadline && !run.over() && !run.finished && !run.closed && run.receivedAt < started + interval) {
            await sleep(Math.max(0, started + interval - Date.now()));
            await run.flush();
          }
        };
        try {
          if (!run.over()) await Promise.race([drain(), new Promise(resolve => {
            timer = setTimeout(() => { run.failures++; run.error ??= "timeout"; resolve(); }, 6000);
          })]);
          return run;
        } finally {
          clearTimeout(timer);
          run.finished = true;
        }
      })();
    },
    close() {
      if (run.closed) return;
      const flushed = run.flush();
      run.closed = true;
      listeners.clear();
      return flushed;
    },
  };
  return run;
}

// The next ant_nest battle runs as a world boss run when one is armed. Every
// new hunt is armed before loading. Resumed local saves must never report.
let armed = null, current = null;
export function armWorldBossRun(run) { armed = run; }
export function disarmWorldBossRun() { armed = null; }
// The next Ant Nest battle is a world run: it starts at the fixed standard
// difficulty, without the difficulty dialog, so every player's queen is the same.
export function worldBossRunArmed() { return armed !== null; }
export function claimWorldBossRun(game) {
  const run = armed;
  armed = null;
  if (run) { run.game = game; current = run; }
  return run;
}
export function currentWorldBossRun() { return current; }
export function closeWorldBossRun() {
  const run = current;
  current = null;
  run?.hud?.remove();
  run?.arena?.destroy();
  run?.partyChat?.destroy();
  return run?.close();
}

const format = n => worldBossWholePoints(n).toLocaleString("en-US");
const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

export function worldBossRewardName(id, text) {
  switch (id) {
    case 9149: return text("Huevo de Maya", "Maya Egg", "蟻后寵物蛋", "Ovo de Maya", "マヤーの卵");
    case MAYA_CARD: return text("Carta de Maya", "Maya Card", "蟻后卡片", "Carta Maya", "マヤーカード");
    case 2234: return text("Tiara", "Tiara", "后冠", "Diadema", "ティアラ");
    case 2235: return text("Corona", "Crown", "王冠", "Coroa", "王冠");
    case 2615: return text("Anillo de defensa", "Safety Ring", "防禦戒指", "Anel de Defesa", "セイフティリング");
    default: return "";
  }
}

function worldBossRewardIcon(id) {
  if (id === MAYA_CARD) return `assets/cards/${id}.png`;
  return `assets/items/${id === 9149 ? 9009 : id}.png`;
}

// The local check avoids a claim on death, retreat or stale party state.
// Only the service can grant an item, based on its own final standings.
function eligibleMayaRank(run) {
  const { event, me } = run.state ?? {};
  const rank = me?.rank;
  if (run.closed || run.ended !== "defeated" || !run.joined || run.replaced || !run.eventId ||
      event?.id !== run.eventId || event.result !== "defeated" ||
      !Number.isInteger(rank) || rank < 1 || rank > BOSS_MODES[run.mode].rewards.rankLimit) return null;
  return rank;
}

async function claimMayaRankReward(run, endpoint, fetchImpl) {
  const base = await endpoint;
  if (!base) return null;
  const claimId = runId();
  const body = JSON.stringify({ kind: "anon", id: run.pid, eventId: run.eventId, run: run.id, claimId });
  // Only this settlement knows the nonce. A second tab must start a new claim.
  for (let attempt = 0; attempt < 2 && !run.closed; attempt++) {
    try {
      const response = await fetchImpl(base + "/rank-reward", { method: "POST", body,
        headers: { "content-type": "application/json" }, signal: globalThis.AbortSignal?.timeout?.(2000) });
      if (response.status >= 500) continue;
      if (!response.ok) return null;
      const { status, receipt } = await response.json();
      if (status === "claimed") return { claimed: true };
      if (status !== "granted" && !(attempt && status === "replayed")) return null;
      if (receipt?.claimId !== claimId || receipt.run !== run.id || receipt.eventId !== run.eventId ||
          receipt.rank !== eligibleMayaRank(run) || !MAYA_WORLD_LOOT.some(item => item.id === receipt.id)) return null;
      return { rank: receipt.rank, id: receipt.id, quality: MAYA_RELIC_QUALITY };
    } catch { /* Retry a lost reply with the same claim ID. */ }
  }
  return null;
}

// The local marker and Web Lock still coordinate tabs. Missing storage must
// neither bypass the service nor block saving unrelated loot.
export async function saveMayaRewards(run, save) {
  if (!eligibleMayaRank(run)) return save(null);
  const key = `ro-survivors.${BOSS_MODES[run.mode].path}.rank.v1.${run.pid}`;
  const commit = async () => {
    let claimed = false;
    try { claimed = localStorage.getItem(key) === run.eventId; } catch {}
    if (claimed || !eligibleMayaRank(run)) return save(null);
    let prize;
    try { prize = await run.claimRankReward(); } catch { /* Still save normal loot. */ }
    if (!prize) run.rankClaimFailed = true;
    if (!prize || prize.claimed || !eligibleMayaRank(run)) return save(null);
    if (save(prize)) {
      try { localStorage.setItem(key, run.eventId); } catch {}
    }
  };
  let started = false;
  try {
    const locks = globalThis.navigator?.locks;
    if (locks) return await locks.request(key, () => { started = true; return commit(); });
  } catch (error) {
    if (started) throw error; // Never retry a save that already started.
  }
  return commit();
}

// The three gear options are shared by burrows, participation, rank and last hit.
// List each item once and distinguish ground pickups from settlement rewards.
export function mayaPrizesHtml(text, thumbnail = url => url, mode = "dungeon") {
  const { rankLimit, burrowLoot, lastHitCard } = BOSS_MODES[mode].rewards;
  const card = Math.round(lastHitCard * 100) + "%", relic = Math.round((1 - lastHitCard) / 3 * 100) + "%";
  const gear = 'T' + MAYA_WORLD_LOOT_TIER;
  const rate = Math.round(burrowLoot * 100) + '%';
  const items = [9149, ...MAYA_WORLD_LOOT.map(item => item.id), MAYA_CARD];
  const icons = items.map(id => {
    const card = id === MAYA_CARD;
    const name = worldBossRewardName(id, text);
    return `<li data-prize="${id}" tabindex="0"><span class="stg-loot${card ? " card" : ""}"><img src="${thumbnail(worldBossRewardIcon(id))}" alt=""></span>${name}</li>`;
  }).join("");
  const rows = [
    [text("Al esconderse", "Burrow", "鑽地掉落", "Ao se esconder", "潜伏時"),
      text(`Cada vez que Maya se esconde, hay un ${rate} de probabilidad de que suelte una pieza de equipo ${gear}.`,
        `Each time Maya burrows, she has a ${rate} chance to drop one ${gear} item.`,
        `每次鑽地有 ${rate} 機率掉落一件 ${gear} 裝備。`,
        `Cada vez que Maya se esconde, há ${rate} de chance de cair um equipamento ${gear}.`,
        `地中に潜るたびに${rate}の確率で${gear}装備が1個ドロップします。`)],
    [text("Participación", "Participation", "參與獎", "Participação", "参加報酬"),
      text(`Si sigues en combate al ganar, recibes el huevo de Maya o una pieza ${gear} si ya la tienes.`,
        `Stay in the hunt until the shared HP reaches zero to earn Maya’s egg, or one ${gear} item if you already own her.`,
        `全服擊敗蟻后時仍在場，結算可得蟻后寵物蛋。已持有蟻后者改得一件 ${gear} 裝備。`,
        `Se estiver na luta quando Maya cair, receba o ovo dela ou um equipamento ${gear} se já a tiver.`,
        `全体HPがゼロになった時に参戦中ならマヤーの卵を獲得。所持済みなら${gear}装備を1個獲得。`)],
    [text("Contribución", "Contribution", "貢獻獎", "Contribuição", "貢献報酬"),
      text(`Si estás entre los ${rankLimit} primeros por puntos y sigues en combate al ganar, recibes una pieza de equipo ${gear} de calidad Reliquia adicional.`,
        `Finish in the top ${rankLimit} by hunt points and stay until victory to earn one extra piece of ${gear} Relic gear.`,
        `全服擊敗蟻后時仍在場的累積討伐點前 ${rankLimit} 名，各加發一件 ${gear} 聖物裝備。可與參與獎、最後一擊獎勵疊加。`,
        `Se ficar entre os ${rankLimit} primeiros em pontos e lutar até a vitória, você ganha mais um equipamento ${gear} de qualidade Relíquia.`,
        `討伐時に参戦中で累積ポイント上位${rankLimit}位以内なら、${gear}のレリック装備を追加で1個獲得します。`)],
    [text("Último golpe", "Last hit", "最後一擊", "Último golpe", "とどめ"),
      text(`Un premio extra: carta de Maya (${card}) o una de las tres piezas ${gear} de calidad Reliquia (${relic} cada una).`,
        `One extra reward. Maya Card has a ${card} chance and each of the three ${gear} Relic items has a ${relic} chance.`,
        `額外抽一份獎品，蟻后卡片 ${card}，三種 ${gear} 聖物裝備各 ${relic}。`,
        `Um prêmio extra: Carta Maya (${card}) ou um dos três equipamentos ${gear} de qualidade Relíquia (${relic} cada).`,
        `追加報酬はマヤーカードが${card}、レリック品質の${gear}装備3種が各${relic}です。`)],
  ];
  return `<div class="wb-prizes"><ul>${icons}</ul><dl>${rows.map(([name, detail]) =>
    `<dt>${name}</dt><dd>${detail}</dd>`).join("")}</dl></div>`;
}

function victoryLine(hit, text) {
  const victory = text("¡Maya derrotada por todos!", "Maya defeated by everyone!", "全服已擊敗蟻后！", "Maya derrotada por todos!", "全員でマヤーを撃破！");
  if (!hit?.name) return victory;
  const last = text("Último golpe", "Last hit", "最後一擊", "Último golpe", "とどめ");
  const item = worldBossRewardName(hit.reward, text);
  const suffix = item ? text(" recibe ", " received ", "，獲得", " recebeu ", " が獲得 ") + "[" + item + "]" : "";
  return `${victory} ${last}: ${hit.name}${suffix}`;
}

// One line of the event feed, or null for kinds this client does not know.
// text(es, en, zh, pt, ja); the name stays as sent (show it with textContent).
export function worldBossFeedText(entry, text) {
  const name = entry.name || "?";
  switch (entry.type) {
    case "join": return text("{name} se une a la caza", "{name} joins the hunt", "{name} 加入討伐", "{name} entra na caçada", "{name} が討伐に参加").replace("{name}", name);
    case "burrow": return text("{name} hace que Maya se esconda en el nido", "{name} drives Maya back underground", "{name} 讓蟻后鑽回地底", "{name} faz Maya se esconder no ninho", "{name} がマヤーを地中に追い返した").replace("{name}", name)
      + (entry.count > 1 ? ` ×${entry.count}` : "");
    case "phase": return entry.phase >= 3
      ? text("¡La Maya de todos entra en furia!", "Everyone's Maya is enraged!", "全服蟻后進入狂怒！", "A Maya de todos entrou em fúria!", "全員のマヤーが怒り狂った！")
      : text("¡La Maya de todos empieza a poner huevos!", "Everyone's Maya starts laying eggs!", "全服蟻后進入產卵期！", "A Maya de todos começou a pôr ovos!", "全員のマヤーが産卵期に入った！");
    case "low": return text("¡A la Maya de todos le queda un 10 %!", "Everyone's Maya is down to 10%!", "全服蟻后只剩 10%！", "A Maya de todos está com 10%!", "全員のマヤー、残り 10%！");
    case "defeated": return victoryLine(entry, text);
    case "escaped": return text("Se acabó el tiempo: Maya vuelve al fondo del nido", "Time is up: Maya retreats into the nest", "時間到：蟻后退回巢穴深處", "Acabou o tempo: Maya volta ao fundo do ninho", "時間切れ：マヤーは巣の奥へ退いた");
    default: return null;
  }
}

// Skip personal actions except the last hit. The first read only marks existing entries as seen.
export function worldBossFeedReader() {
  let seen = null;
  return state => {
    const feed = state?.event?.feed ?? [];
    const last = feed.reduce((max, entry) => Math.max(max, entry.id), seen ?? 0);
    if (seen === null) { seen = last; return []; }
    const fresh = feed.filter(entry => entry.id > seen && (!entry.mine || entry.type === "defeated"));
    seen = last;
    return fresh;
  };
}

function reportProblem(error, text) {
  switch (error) {
    case "rate": return text("Límite de solicitudes", "Too many requests", "伺服器限流", "Limite de solicitações", "リクエスト制限中");
    case "timeout": return text("Tiempo de espera agotado", "Request timed out", "請求逾時", "Tempo esgotado", "タイムアウト");
    case "network": return text("Sin conexión", "Connection lost", "連線中斷", "Sem conexão", "接続が切れました");
    case "rejected": return text("Informe rechazado", "Report rejected", "伺服器拒絕回報", "Envio rejeitado", "報告が拒否されました");
    default: return text("Servicio no disponible", "Service unavailable", "討伐服務暫時無法使用", "Serviço indisponível", "サービスを利用できません");
  }
}

function reportStatus(run, text) {
  if (!run.error || run.replaced || run.finished || run.over()) return "";
  if (run.error === "rejected") return reportProblem(run.error, text);
  const wait = run.retryAt - Date.now();
  const retry = wait > 0
    ? text("Reintento en {t}", "Retry in {t}", "{t} 後重試", "Nova tentativa em {t}", "{t} 後に再試行").replace("{t}", clock(wait))
    : text("Reintentando", "Retrying", "正在重試", "Tentando novamente", "再試行中");
  return reportProblem(run.error, text) + " · " + retry;
}

// Battle HUD: the shared pool under the boss bar, this run's time and the event
// feed. text(es, en, zh, pt, ja).
function arenaText(arena, text) {
  const state = arena?.status();
  if (state === "live") return `<span class="wb-room">${text("{n} jugadores en este mapa", "{n} players on this map", "同場 {n} 人", "{n} jogadores neste mapa", "このマップに{n}人").replace("{n}", arena.count)}</span>`;
  return "";
}

export function mountWorldBossHud(run, text, doc = globalThis.document) {
  const hud = doc.createElement("div");
  hud.id = "wb-hud";
  hud.setAttribute("role", "status");
  const status = doc.createElement("div"), feed = doc.createElement("ul");
  feed.className = "wb-feed";
  feed.setAttribute("aria-live", "polite");
  hud.append(status, feed);
  const fresh = worldBossFeedReader();
  fresh(run.state);
  const show = () => {
    for (const entry of fresh(run.state).slice(-3)) {
      const line = worldBossFeedText(entry, text);
      if (!line) continue;
      const item = doc.createElement("li");
      item.textContent = line;
      if (["phase", "low", "defeated", "escaped"].includes(entry.type)) item.className = "wb-big";
      feed.append(item);
      while (feed.children.length > 3) feed.firstElementChild.remove();
      setTimeout(() => item.remove(), 7000);
    }
  };
  const render = () => {
    const event = run.state?.event, share = run.share(), over = run.over();
    const pool = event?.cancelled ? cancelText(text, run.mode) : over === "defeated" ? text("¡Maya derrotada por todos!", "Maya defeated by everyone!", "全服已擊敗蟻后！", "Maya derrotada por todos!", "全員でマヤーを撃破！")
      : over === "escaped" ? text("Maya volvió al fondo del nido", "Maya retreated into the nest", "蟻后退回巢穴深處", "Maya voltou ao fundo do ninho", "マヤーは巣の奥へ退いた")
      : `${text("Maya mundial", "World Maya", "全服蟻后", "Maya mundial", "ワールドマヤー")} ${Math.ceil(share * 100)}%`;
    const serverNow = (run.state?.now ?? Date.now()) + (Date.now() - run.receivedAt);
    const left = event && !over ? ` · ${clock(event.endsAt - serverNow)}` : "";
    const mine = run.left?.(), runLeft = mine != null && !run.ended ? `<span class="wb-run">${text("Esta partida termina en", "This run ends in", "本場剩餘", "Esta partida termina em", "今回の残り")} ${clock(mine * 1000)}</span>` : "";
    const issue = reportStatus(run, text);
    const room = over || run.ended ? "" : arenaText(run.arena, text);
    status.innerHTML = `<div class="wb-bar"><i style="width:${(share * 100).toFixed(1)}%"></i></div>`
      + `<span class="wb-pool">${pool}${left}</span>` + runLeft + room
      + `<span class="wb-me">${text("Esta partida", "This run", "本場", "Esta partida", "今回")} ${format(run.earned)}`
      + ` · ${text("Total", "Total", "累積", "Total", "累計")} ${format(run.state?.me?.points ?? 0)}${run.state?.me?.rank ? ` (#${run.state.me.rank})` : ""}</span>`
      + (run.replaced ? `<span class="wb-off">${text("Otra partida tuya cuenta ahora: esta ya no suma", "Another run of yours is counting now: this one no longer adds", "你在另一個分頁或另一場正在計點，這一場不再計入", "Outra partida sua está contando agora: esta não soma mais", "別のプレイが集計中：このプレイは加算されない")}</span>` : "")
      + (issue ? `<span class="wb-off">${issue}</span>` : "");
  };
  render();
  run.onChange(() => { render(); show(); });
  doc.body.appendChild(hud);
  const timer = setInterval(render, 1000);
  run.hud = { remove() { clearInterval(timer); hud.remove(); } };
  return run.hud;
}

const taipeiClock=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const taipeiDate=new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const hhmm=at=>taipeiClock.format(at);
const fill=(line,mode,text)=>line.replace("{boss}",bossTitle(mode,text));
const pad=n=>String(n).padStart(2,"0");

export function worldBossAvailability(view,text){
  if(!view || view.error)return {state:"offline",label:text("Sin conexión","Offline","無法連線","Sem conexão","接続不可")};
  if(view.disabled)return {state:"closed",label:text("Cerrado","Closed","已關閉","Fechado","開催停止")};
  if(view.active && view.event && !view.event.result && view.event.endsAt>view.now)
    return {state:"live",label:text("En combate","In battle","戰鬥中","Em combate","戦闘中")};
  return {state:"waiting",label:text("En espera","Waiting","等待開戰","Aguardando","開催待ち")};
}

function scheduleText(r,text,mode){
  if(!r.enabled)return text("Cierra: ","Closes: ","關閉","Fecha: ","開催停止：")+bossModeName(mode,text);
  const duration=text("{n} min","{n} min","每場 {n} 分鐘","{n} min","各回 {n} 分").replace("{n}",r.duration);
  let hours;
  if(r.schedule==="weekly"){
    const weekdays=text("do lu ma mi ju vi sá","Sun Mon Tue Wed Thu Fri Sat","日 一 二 三 四 五 六","dom seg ter qua qui sex sáb","日 月 火 水 木 金 土");
    const days=r.days===127?text("Cada día","Daily","每天","Todo dia","毎日"):
      text("","","每週","","毎週")+weekdays.split(" ").filter((_,day)=>r.days&(1<<day)).join("、");
    hours=days+" "+r.times.join("、");
  }else if(r.schedule==="repeat"){
    const anchor=pad(Math.floor(r.startMinute/60))+":"+pad(r.startMinute%60);
    hours=r.interval===1440?text("Cada día","Daily","每天","Todo dia","毎日")+" "+anchor:
      r.interval===60&&r.startMinute%60===0?text("Cada hora en punto","Every hour on the hour","每小時整點","A cada hora cheia","毎時00分"):
      r.interval===60?text("Cada hora, minuto {m}","Every hour at :{m}","每小時 {m} 分","A cada hora, minuto {m}","毎時{m}分").replace("{m}",pad(r.startMinute%60)):
      text("Cada {n} min desde {t}","Every {n} min from {t}","以 {t} 為基準，每 {n} 分鐘開戰","A cada {n} min desde {t}","{t} 基準で {n} 分ごと").replace("{t}",anchor).replace("{n}",r.interval);
  }else hours=text("Una cacería","Single hunt","手動一場","Uma caçada","単発開催");
  return hours+" · "+duration;
}

function scheduleHtml(view,text,escape,zone,mode){
  const changes=view.scheduleChanges??[];
  const current=!view.disabled && view.timetable?.enabled
    ? '<div class="wb-hours">'+text("Horario","Schedule","現行時段","Horário","現在の日程")+"　"+escape(scheduleText(view.timetable,text,mode))+"</div>":"";
  if(!changes.length)return current;
  const lines=changes.map(r=>{
    const title=r.reopens?text("Reabre","Reopens","恢復開放","Reabre","開催再開")+" · ":"";
    return '<div class="wb-change"><time>'+taipeiDate.format(r.effectiveAt)+'</time> <span>'+escape(title+scheduleText(r,text,mode))+'</span></div>';
  });
  const more=lines.length>1?'<details><summary>'+text("Otros cambios","More changes","其他變更","Outras alterações","その他の変更")+" ("+(lines.length-1)+")</summary>"+
    lines.slice(1).join("")+"</details>":"";
  return current+'<div class="wb-upcoming"><strong>'+text("Cambios programados","Upcoming changes","排程預告","Alterações programadas","変更予告")+
    (view.disabled?" · "+zone:"")+'</strong>'+lines[0]+more+'</div>';
}

// Special dungeon panel section for one of the two events. text(es, en, zh, pt, ja);
// escape for names; jobName for job ids.
export function worldBossPanelHtml(view, { text, escape, jobName = id => id, now = Date.now(), mode = "dungeon" }) {
  const {state,label}=worldBossAvailability(view,text);
  const panel=(message,body="")=>'<div class="wb-availability" data-state="'+state+'"><div class="wb-current"><strong>'+label+
    '</strong><p class="'+(state==="offline"?"wb-note":"wb-head")+'">'+message+'</p></div>'+body+'</div>';
  if (view?.error) return panel(reportProblem(view.error,text));
  if (!view) return panel(text("No se puede conectar al servicio de caza. Inténtalo más tarde.",
    "The hunt service is unavailable. Please try again later.", "討伐服務目前無法連線，請稍後再試。",
    "O serviço de caça está indisponível. Tente novamente mais tarde.", "討伐サービスに接続できません。しばらくしてからお試しください。"));
  const event=view.event;
  const zone=text("Hora de Taiwán","Taiwan time","台灣時間","Hora de Taiwan","台湾時間");
  const schedule=scheduleHtml(view,text,escape,zone,mode);
  if(view.disabled){
    const closed=event?.cancelled?cancelText(text,mode):text("Evento cerrado","Event closed","{boss}目前未開放","Evento fechado","現在開催されていません").replace("{boss}",bossModeName(mode,text));
    return panel(closed,schedule);
  }
  const next=view.next ? text("Próxima aparición","Next appearance","下次出現","Próxima aparição","次回出現")+" "+taipeiDate.format(view.next)
    :text("Sin horario","No schedule","尚未排定下一場","Sem horário","予定なし");
  const head=state==="live"?text("Hasta","Until","本場至","Até","終了")+" "+taipeiDate.format(event.endsAt):next;
  const status=panel(head+(view.next||schedule||state==="live"?" · "+zone:""),schedule);
  let result="";
  if(state==="live"){
    result='<b>'+text("¡Maya está aquí!", "Maya is here!", "蟻后出現中！", "Maya está aqui!", "マヤー出現中！")+'</b> '+
      text("Quedan","Left","剩餘","Restam","残り")+" "+clock(event.endsAt-(view.now??now));
  }else if(event?.cancelled)result=cancelText(text,mode);
  else if(event?.result==="defeated")result=escape(victoryLine(event.lastHit,text));
  else if(event?.result==="escaped")result=text("Escapó","Escaped","蟻后已退回巢穴","Escapou","逃走");
  const share = event ? event.share : 1;
  const bar = event && !event.cancelled ? `<div class="wb-bar"><i style="width:${(share * 100).toFixed(1)}%"></i></div><small>${format(event.left)} / ${format(event.max)} · ${text("Fase", "Phase", "階段", "Fase", "フェーズ")} ${event.phase} · ${text("{n} jugadores", "{n} players", "{n} 人參與", "{n} jogadores", "{n} 人参加").replace("{n}", event.players)}</small>` : "";
  const me = view.me ? `<p class="wb-me">${text("Tus puntos", "Your points", "你的討伐點", "Seus pontos", "あなたの討伐ポイント")}: <b>${format(view.me.points)}</b>${view.me.rank ? ` · #${view.me.rank}` : ""}</p>` : "";
  const top = event?.top?.length ? `<ol class="wb-top">${event.top.slice(0, 5).map(row => `<li><b>${escape(row.name)}</b> <small>${escape(jobName(row.job))}</small> <span>${format(row.points)}</span></li>`).join("")}</ol>` : "";
  const arena = state === "live" && view.arena ? `<p class="wb-arena">${text("Todos luchan contra la misma Maya. Hasta {n} jugadores por mapa.", "Everyone fights the same Maya. Up to {n} players per map.", "大家在同一張地圖迎戰同一隻蟻后，每張地圖最多 {n} 人。", "Todos enfrentam a mesma Maya. Até {n} jogadores por mapa.", "全員が同じマップで同じマヤーと戦います。1マップ最大{n}人。").replace("{n}", Number(view.arena.cap) || 0)}</p>` : "";
  return status+(result?"<p>"+result+"</p>":"")+bar+arena+me+top;
}

// The world boss part of the result screen: this run's points, the player's
// total and rank, and the prizes already included in the saved run.
export function worldBossResultHtml(run, text) {
  const reward = (key, id, label) => {
    const item = worldBossRewardName(id, text);
    if (!item) return "";
    const card = id === MAYA_CARD;
    if (key === "last-hit" && MAYA_LAST_HIT_GEAR.includes(id))
      label += " · " + text("Relic", "Relic", "聖物", "Relíquia", "レリック");
    return `<div class="wb-reward${card ? " wb-card-prize" : ""}" data-reward="${key}">`
      + `<img alt="" src="${worldBossRewardIcon(id)}"><div><small>${label}</small><strong>${item}</strong></div></div>`;
  };
  const rewards = reward("last-hit", run.lastHitReward, text("Último golpe", "Last hit reward", "最後一擊獎勵", "Prêmio do último golpe", "とどめ報酬"))
    + reward("participation", run.participation, text("Participación", "Participation reward", "參與獎", "Participação", "参加報酬"))
    + reward("rank", run.rankReward?.id, text("Contribución", "Contribution", "貢獻獎", "Contribuição", "貢献報酬"));
  const event = run.state?.event, me = run.state?.me;
  const why = event?.cancelled ? cancelText(text, run.mode) : {
    time: text("Se acabó el tiempo de esta partida: Maya se esconde en el nido.", "This run is over: Maya burrows back into the nest.", "本場時間到：蟻后鑽回地底。", "O tempo desta partida acabou: Maya se esconde no ninho.", "今回の時間切れ：マヤーは地中に潜った。"),
    escaped: text("Se acabó el tiempo del evento: Maya vuelve al fondo del nido.", "The event is over: Maya retreats into the nest.", "討伐時間結束：蟻后退回巢穴深處。", "O evento acabou: Maya volta ao fundo do ninho.", "討伐時間終了：マヤーは巣の奥へ退いた。"),
    defeated: text("¡Maya ha caído para todos!", "Maya has fallen for everyone!", "全服已擊敗蟻后！", "Maya caiu para todos!", "全員でマヤーを撃破！"),
    ...arenaEndings(text),
  }[run.ended] ?? "";
  const rank = me?.rank ? `#${me.rank}${event?.players ? ` / ${format(event.players)}` : ""}` : "—";
  const counted = run.failures ? text("Confirmados", "Confirmed", "已確認", "Confirmados", "確認済み")
    : text("Contados", "Counted", "實際計入", "Contados", "計上");
  const capped = worldBossWholePoints(run.sent) < worldBossWholePoints(run.earned) && !run.replaced
    ? `<small>${counted} ${format(run.sent)}</small>` : "";
  return `<h3>${bossTitle(run.mode, text)}</h3>`
    + (why ? `<p class="wb-why">${why}</p>` : "")
    + (rewards ? `<div class="wb-rewards">${rewards}</div>` : "")
    + `<div class="wb-result-grid">`
    + `<span>${text("Puntos de esta partida", "This run's points", "本場討伐點", "Pontos desta partida", "今回の討伐ポイント")}</span><b>${format(run.earned)}</b>${capped}`
    + `<span>${text("Tu total", "Your total", "累積討伐點", "Seu total", "累計")}</span><b>${format(me?.points ?? 0)}</b>`
    + `<span>${text("Clasificación", "Rank", "目前名次", "Classificação", "順位")}</span><b>${rank}</b>`
    + `</div>`
    + (run.replaced ? `<p class="wb-off">${text("Otra partida tuya contaba: esta no sumó", "Another run of yours was counting: this one did not add", "你在另一場計點，這一場沒有計入", "Outra partida sua estava contando: esta não somou", "別のプレイが集計中だったため、このプレイは加算されなかった")}</p>` : "")
    + (run.rankClaimFailed ? `<p class="wb-off">${text("No se pudo confirmar el premio de contribución.", "Could not confirm the contribution reward.", "貢獻獎未取得伺服器確認。", "Não foi possível confirmar o prêmio de contribuição.", "貢献報酬を確認できませんでした。")}</p>` : "")
    + (run.failures ? `<p class="wb-off">${reportProblem(run.error, text)} · ${text("No se pudo confirmar el último informe.", "Could not confirm the final report.", "最後一次討伐回報未能確認。", "Não foi possível confirmar o último envio.", "最終報告を確認できませんでした。")}</p>`
      : run.outstanding >= 1 && !run.replaced ? `<p class="wb-off">${text("Puntos sin enviar", "Unsent points", "未完成補送", "Pontos não enviados", "未送信ポイント")} ${format(run.outstanding)}</p>` : "");
}

export function mountWorldBossResult(run, container, text, doc = globalThis.document) {
  if (!container) return null;
  container.querySelector("#wb-result")?.remove();
  const box = doc.createElement("section");
  box.id = "wb-result";
  box.innerHTML = worldBossResultHtml(run, text);
  container.prepend(box);
  return box;
}

// ---- South gate announcements -------------------------------------------------
// The south gate subscribes to the battle service's streams of both events (server-sent
// events): the public state, and notices as they happen. The single-player fountain
// plaza never subscribes. EventSource reconnects by itself (the service spreads the
// retries) and the first message after a reconnect is the current state.
export function subscribeWorldBossNews({ onState, onNotice, mode = "dungeon", serverLoader = () => worldBossServer(undefined, mode), EventSourceImpl = globalThis.EventSource } = {}) {
  let source = null, closed = false;
  void (async () => {
    const endpoint = await serverLoader();
    if (closed || !endpoint || !EventSourceImpl) return;
    source = new EventSourceImpl(`${endpoint}/stream`);
    source.addEventListener("state", event => { try { onState?.(JSON.parse(event.data)); } catch {} });
    source.addEventListener("notice", event => { try { onNotice?.(JSON.parse(event.data)); } catch {} });
  })();
  return { close() { closed = true; source?.close(); } };
}



// One line for the south gate chat, or null. text(es, en, zh, pt, ja).
function cancelText(text, mode) {
  return fill(text("{boss} · Cacería cancelada", "{boss} · Hunt cancelled", "{boss}討伐已取消，本場不列入戰績", "{boss} · Caçada cancelada", "{boss} · 討伐は中止されました"), mode, text);
}
// Why a player had to leave the shared map (failed() in standalone-world-boss-arena.js).
export function arenaEndings(text) {
  return {
    lost: text("No se pudo recuperar la conexión con el mapa compartido.", "The connection to the shared map could not be restored.", "無法恢復多人戰場的連線，本場結束。", "Não foi possível restaurar a conexão com o mapa compartilhado.", "共有マップへの接続を回復できませんでした。"),
    replaced: text("Has entrado en el mapa desde otra ventana.", "You joined the shared map from another window.", "你已在另一個視窗進入多人戰場，本場結束。", "Você entrou no mapa por outra janela.", "別のウィンドウで共有マップに入場しました。"),
    full: text("Todos los mapas están llenos. Inténtalo más tarde.", "Every map is full. Please try again later.", "所有戰場都已滿員，請稍後再進場。", "Todos os mapas estão cheios. Tente mais tarde.", "すべてのマップが満員です。しばらくしてからお試しください。"),
    version: text("Hay una versión nueva del juego. Recarga la página.", "The game has been updated. Please reload the page.", "遊戲已更新，請重新整理頁面後再進場。", "Há uma nova versão do jogo. Recarregue a página.", "ゲームが更新されました。ページを再読み込みしてください。"),
  };
}
export function worldBossNoticeText(notice, text, mode = "dungeon") {
  if (notice?.type === "cancelled") return cancelText(text, mode);
  if (notice?.type === "soon") return fill(text("{boss} aparece a las {t}: entra desde el Calabozo especial.", "{boss} appears at {t}. Join from the Special Dungeon.", "{boss}將於 {t} 出現，到特殊副本參加討伐！", "{boss} aparece às {t}: entre pelo Calabouço especial.", "{boss} が {t} に出現。特殊ダンジョンから参加しよう！"), mode, text).replace("{t}", hhmm(notice.startsAt));
  if (notice?.type === "open") return fill(text("¡{boss} ha aparecido! Entra desde el Calabozo especial.", "{boss} is here! Join from the Special Dungeon.", "{boss}出現了！到特殊副本參加討伐！", "{boss} apareceu! Entre pelo Calabouço especial.", "{boss}出現！特殊ダンジョンから参加しよう！"), mode, text);
  const line = notice ? worldBossFeedText(notice, text) : null;
  return line && `${bossModeName(mode, text)} · ${line}`;
}

// The ticker line for a state at server time `at`, or null when there is nothing
// to say: the coming event in its last WORLD_BOSS_NOTICE_MINUTES, the open event,
// and for WORLD_BOSS_RESULT_MINUTES after, how it ended (followed by the coming
// event when both apply).
export function worldBossTickerText(state, at, text, mode = "dungeon") {
  const event = state?.event;
  const change=state?.change??state?.scheduleChanges?.[0];
  const imminent=change?.effectiveAt>at && change.effectiveAt-at<=WORLD_BOSS_NOTICE_MINUTES*60000;
  const alert=imminent?(
    fill(!change.enabled?text("{boss} cierra","{boss} closes","{boss}即將關閉","{boss} fecha","{boss}討伐停止"):
    change.reopens?text("{boss} reabre","{boss} reopens","{boss}恢復開放","{boss} reabre","{boss}討伐再開"):
    text("{boss}: cambio de horario","{boss} schedule change","{boss}時段調整","{boss}: mudança de horário","{boss}討伐日程変更"),mode,text)
  )+" · "+hhmm(change.effectiveAt)+" UTC+8":null;
  if(state?.disabled){
    if(event?.cancelled && at-event.endedAt<WORLD_BOSS_RESULT_MINUTES*60000)
      return [cancelText(text,mode),alert].filter(Boolean).join(" · ");
    return alert;
  }
  if (state?.active && event && !event.result)
    return `${fill(text("¡{boss}!", "{boss} is here!", "{boss}出現中！", "{boss}!", "{boss}出現中！"), mode, text)} ${Math.ceil(worldBossShare(event.left, event.max) * 100)}% · ${clock(event.endsAt - at)} · ${alert??text("Calabozo especial", "Special Dungeon", "到特殊副本參加", "Calabouço especial", "特殊ダンジョンへ")}`;
  const coming = state?.next && state.next > at && state.next - at <= WORLD_BOSS_NOTICE_MINUTES * 6e4
    ? fill(text("{boss} aparece a las {t} · {left}", "{boss} appears at {t} · {left}", "{boss}將於 {t} 出現 · 剩 {left}", "{boss} aparece às {t} · {left}", "{boss} は {t} に出現 · 残り {left}"), mode, text)
      .replace("{t}", hhmm(state.next)).replace("{left}", clock(state.next - at))
    : null;
  if (event?.result && at - (event.endedAt ?? 0) < WORLD_BOSS_RESULT_MINUTES * 6e4) {
    const ended = event.cancelled ? cancelText(text, mode) : bossModeName(mode, text) + " · " + (event.result === "defeated"
      ? victoryLine(event.lastHit, text)
      : text("Maya volvió al fondo del nido", "Maya retreated into the nest", "蟻后退回巢穴深處", "Maya voltou ao fundo do ninho", "マヤーは巣の奥へ退いた"));
    return alert || coming ? `${ended} · ${alert??coming}` : ended;
  }
  return alert??coming;
}

// The south gate ticker under the quick party button, one line for each event
// with something to say, plus a chat line for each notice. system(line) writes a local system line in the town chat (not posted).
export function mountWorldBossTicker({ root, system = () => {}, text = (es, en, zh) => zh, subscribe = subscribeWorldBossNews, doc = globalThis.document }) {
  const ticker = doc.createElement("div");
  ticker.className = "town-wb-ticker";
  ticker.id = "town-wb-ticker";
  ticker.setAttribute("role", "status");
  ticker.hidden = true;
  root.appendChild(ticker);
  const events = Object.keys(BOSS_MODES).map(mode => {
    const line = doc.createElement("div");
    line.dataset.mode = mode;
    ticker.append(line);
    return { mode, line, state: null, offset: 0 };
  });
  const render = () => {
    for (const { mode, line, state, offset } of events) {
      const words = worldBossTickerText(state, Date.now() + offset, text, mode);
      line.hidden = !words;
      if (words && line.textContent !== words) line.textContent = words;
    }
    ticker.hidden = events.every(event => event.line.hidden);
  };
  const feeds = events.map(event => subscribe({
    mode: event.mode,
    onState: value => { event.state = value; event.offset = (value?.now ?? Date.now()) - Date.now(); render(); },
    onNotice: notice => {
      const line = worldBossNoticeText(notice, text, event.mode), { state } = event;
      if (line) system(line);
      // Opening and ending change the ticker before the next state arrives.
      if (notice.type === "open" && state) event.state = { ...state, disabled: false, active: true, event: { ...state.event, id: notice.event, startsAt: notice.startsAt, endsAt: notice.endsAt, max: notice.max, left: notice.max, result: null, cancelled: false } };
      if (notice.type === "cancelled" && state?.event?.id === notice.event)
        event.state = { ...state, active: false, disabled: true, next: null, event: { ...state.event, cancelled: true, result: "escaped", endedAt: notice.at } };
      if ((notice.type === "defeated" || notice.type === "escaped") && state?.event)
        event.state = { ...state, active: false, event: { ...state.event, result: notice.type, endedAt: notice.at, ...notice.type === "defeated" ? { left: 0, lastHit: { name: notice.name, job: notice.job, reward: notice.reward } } : {} } };
      render();
    },
  }));
  const timer = setInterval(render, 1000);
  return { destroy() { clearInterval(timer); for (const feed of feeds) feed?.close(); ticker.remove(); } };
}
