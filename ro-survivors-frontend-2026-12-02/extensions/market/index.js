// NPC 交易所 MOD 入口：首頁按鈕 + 廣場交易所 NPC + 南門浮動按鈕，面板按下才載入。
let panel;
let opening = false;

async function openPanel(button) {
  if (opening) return;
  opening = true;
  if (button) button.disabled = true;
  try {
    const { createPanel } = await import("./panel.js");
    if (button && !button.isConnected) return;
    panel ??= createPanel();
    panel.open();
  } catch (error) {
    console.warn("[market]", error.name);
    if (button && button.id === "market-town-button") {
      button.textContent = "交易所載入失敗，點此重試";
    }
  } finally {
    opening = false;
    if (button) button.disabled = false;
  }
}

// 廣場既有 NPC 的世界座標（相對噴泉中心，取自主程式 addNpc 佈局）與
// 精靈高度 top（assets/sprites/npc_*.json idle 錨點中位數）。
// MOD 的 town hook 拿不到 lobby/鏡頭物件，改用這些 NPC 標籤的螢幕位置
// 反推相機投影。標籤位置 = project(x, y, spriteLift(top+6))，是真透視
// 投影（bundle world3d.project）且每隻 NPC 高度不同；舊版用仿射擬合
// 把標籤當地面點，滾輪 zoom 時 pitch/fov/距離全變，誤差放大到 NPC 飄走。
// 改法：把標籤當已知 3D 點 (x, y, top+6)，最小二乘擬合 3x4 投影矩陣
// （高度共同比例因子被矩陣吸收），再投影目標地面點，zoom 全程精確。
const PLAZA_NPCS = [
  { names: ["寵物管理員", "Pet Keeper", "Cuidadora de pets"], x: -250, y: 352, top: 88 },
  { names: ["事蹟記錄者", "Chronicler of Deeds", "Cronista de hazañas"], x: -153, y: 384, top: 79 },
  { names: ["遠征隊長", "Expedition Captain", "Capitán de expediciones"], x: 141, y: 378, top: 87 },
  { names: ["圖書館員", "Librarian", "Bibliotecario"], x: -211, y: 910, top: 80 },
  { names: ["郵差", "Mail Carrier", "Cartero"], x: 211, y: 910, top: 86 },
  { names: ["礦石商人", "Ore Merchant", "Vendedor de minerales"], x: 475, y: 584, top: 72 },
  { names: ["鐵匠忽克連", "Hollgrehenn", "Herrero Hollgrehenn"], x: 652, y: 408, top: 98 },
  { names: ["節慶主持人", "Festival Host", "Anfitriona del Festival"], x: 377, y: 135, top: 83 },
  { names: ["武器商人", "Weaponsmith", "Armero"], x: 362, y: 720, top: 95 },
  { names: ["珠寶商", "Jeweler", "Joyero"], x: 560, y: 496, top: 86 },
  { names: ["預設組合卡普拉", "Preset Kafra", "Kafra de presets"], x: -362, y: 720, top: 82 },
  { names: ["造型師", "Stylist", "Estilista"], x: -475, y: 584, top: 102 },
  { names: ["塔之守護者", "Tower Guardian", "Guardián de la Torre"], x: -652, y: 408, top: 92 },
];
const NPC_TARGET = { x: 0, y: 560, top: 88 };
// 南門廣場（prt_fild08）NPC 站位是 standalone-town-services 的格座標佈局
// （x = 距城門中心線格數、y = 距出生列格數）。世界座標 = 出生點 +
// 格大小*(格座標+常數)，是仿射變換，平移/縮放會被投影矩陣吸收，
// 所以直接用格座標擬合即可。2.5.0 起郵差遷到南門、服務 NPC 都在南門，
// 舊版南門只有浮動按鈕，現在也在南門錨定交易所 NPC（城門通道中央）。
const SOUTH_GATE_NPCS = [
  { names: ["節慶主持人", "Festival Host", "Anfitriona del Festival"], x: 7, y: -18, top: 83 },
  { names: ["事蹟記錄者", "Chronicler of Deeds", "Cronista de hazañas"], x: -4, y: -15, top: 79 },
  { names: ["遠征隊長", "Expedition Captain", "Capitán de expediciones"], x: 4, y: -15, top: 87 },
  { names: ["寵物管理員", "Pet Keeper", "Cuidadora de pets"], x: -9, y: -14, top: 88 },
  { names: ["鐵匠忽克連", "Hollgrehenn", "Herrero Hollgrehenn"], x: 9, y: -14, top: 98 },
  { names: ["造型師", "Stylist", "Estilista"], x: -11, y: -9, top: 102 },
  { names: ["珠寶商", "Jeweler", "Joyero"], x: 11, y: -9, top: 86 },
  { names: ["預設組合卡普拉", "Preset Kafra", "Kafra de presets"], x: -9, y: -4, top: 82 },
  { names: ["礦石商人", "Ore Merchant", "Vendedor de minerales"], x: 9, y: -4, top: 72 },
  { names: ["圖書館員", "Librarian", "Bibliotecario"], x: -4, y: -1, top: 80 },
  { names: ["武器商人", "Weaponsmith", "Armero"], x: 4, y: -1, top: 95 },
  { names: ["郵差", "Mail Carrier", "Cartero"], x: 10, y: 1.5, top: 86 },
];
const SOUTH_TARGET = { x: 0, y: -4.5, top: 88 };
// npc_kafra 精靈圖 idle 第 0 方向影格（assets/sprites/npc_kafra.json）
const NPC_FRAMES = [
  [0, 0, 35, 93], [36, 0, 38, 91], [288, 0, 42, 83],
  [377, 0, 42, 78], [420, 0, 42, 76], [463, 0, 42, 74],
];
const NPC_SHEET = { w: 506, h: 93 };

// 解線性方程組（高斯消去 + 部分主元），奇異回 null。
function solveLinear(matrix, rhs) {
  const n = rhs.length;
  const m = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    const div = m[col][col];
    for (let j = col; j <= n; j++) m[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col || !m[r][col]) continue;
      const factor = m[r][col];
      for (let j = col; j <= n; j++) m[r][j] -= factor * m[col][j];
    }
  }
  return m.map(row => row[n]);
}

// 擬合 3x4 投影矩陣：points = [{x, y, h, u, v}]（h = top+6）。
// 座標正規化保數值穩定。模型精確，不加距離權重（加權反而放大標籤取整誤差）。
// 回傳 project(x, y, h) -> {u, v}，點不足/退化回 null。
function fitCamera(points, target = NPC_TARGET, scale = 500) {
  if (points.length < 7) return null;
  const W = innerWidth || 1024, H = innerHeight || 768;
  const norm = p => ({
    x: p.x / scale, y: (p.y - target.y) / scale, h: p.h / 100,
    u: (p.u - W / 2) / W, v: (p.v - H / 2) / H, w: 1,
  });
  const pts = points.map(norm);
  const size = 11;
  const ata = Array.from({ length: size }, () => new Array(size).fill(0));
  const atb = new Array(size).fill(0);
  for (const p of pts) {
    const rows = [
      [[p.x, p.y, p.h, 1, 0, 0, 0, 0, -p.u * p.x, -p.u * p.y, -p.u * p.h], p.u],
      [[0, 0, 0, 0, p.x, p.y, p.h, 1, -p.v * p.x, -p.v * p.y, -p.v * p.h], p.v],
    ];
    for (const [row, rhs] of rows) {
      for (let i = 0; i < size; i++) {
        for (let j = 0; j < size; j++) ata[i][j] += p.w * row[i] * row[j];
        atb[i] += p.w * row[i] * rhs;
      }
    }
  }
  const q = solveLinear(ata, atb);
  if (!q || !q.every(Number.isFinite)) return null;
  return (x, y, h = 0) => {
    const nx = x / scale, ny = (y - target.y) / scale, nh = h / 100;
    const den = q[8] * nx + q[9] * ny + q[10] * nh + 1;
    if (!Number.isFinite(den) || Math.abs(den) < 1e-9) return null;
    return {
      u: ((q[0] * nx + q[1] * ny + q[2] * nh + q[3]) / den) * W + W / 2,
      v: ((q[4] * nx + q[5] * ny + q[6] * nh + q[7]) / den) * H + H / 2,
    };
  };
}

// 讀既有 NPC 標籤的螢幕位置（transform translate），配上世界座標與高度。
// project() 對鏡頭後方/超出遠平面的點回 (-100000, -100000)，必須剔除，
// 否則 zoom in 時這類點會把擬合整個拉走（舊版飄走的主因之一）。
function collectLabelPoints(root, npcs = PLAZA_NPCS) {
  const labels = root.querySelectorAll(".lobby-name.npc");
  const points = [];
  for (const npc of npcs) {
    for (const label of labels) {
      const text = label.textContent.trim();
      if (!npc.names.some(name => text.startsWith(name))) continue;
      const match = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(label.style.transform || "");
      if (match) {
        const u = Number(match[1]), v = Number(match[2]);
        if (Math.abs(u) < 20000 && Math.abs(v) < 20000) {
          points.push({ x: npc.x, y: npc.y, h: npc.top + 6, u, v });
        }
      }
      break;
    }
  }
  return points;
}

// 擬合並剔除離群標籤（防重疊被上推、nearestWalkable 微調位置）：
// 殘差明顯大於其他點者逐一剔除，保留至少 8 點。
function plazaTransform(root, npcs = PLAZA_NPCS, target = NPC_TARGET, scale = 500) {
  let points = collectLabelPoints(root, npcs);
  let project = fitCamera(points, target, scale);
  for (let round = 0; round < 4 && project && points.length > 8; round++) {
    const errors = points.map(p => {
      const got = project(p.x, p.y, p.h);
      return got ? Math.hypot(got.u - p.u, got.v - p.v) : Infinity;
    });
    const sorted = [...errors].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    const worst = Math.max(...errors);
    if (!(worst > Math.max(10, median * 4))) break;
    points = points.filter((_, i) => errors[i] !== worst);
    project = fitCamera(points, target, scale);
  }
  if (!project) return null;
  // 品質門檻：極端視角下可用標籤太少/太擠，擬合病態時寧可不錨定
  // （退回浮動按鈕或保持上一幀位置），不要把 NPC 甩到錯誤位置。
  const errors = points.map(p => {
    const got = project(p.x, p.y, p.h);
    return got ? Math.hypot(got.u - p.u, got.v - p.v) : Infinity;
  }).sort((a, b) => a - b);
  const median = errors[errors.length >> 1];
  if (!(median <= 4)) return null;
  return project;
}

function floatingButton() {
  const button = document.createElement("button");
  button.type = "button";
  button.id = "market-town-button";
  button.lang = "zh-Hant";
  button.textContent = "交易所";
  button.style.cssText = [
    "position:fixed", "right:16px", "bottom:96px", "z-index:60",
    "padding:10px 18px", "border-radius:999px", "border:2px solid #8a6d3b",
    "background:#fff8e6", "color:#5a4517", "font-weight:700", "cursor:pointer",
    "box-shadow:0 2px 10px rgba(0,0,0,.35)",
  ].join(";");
  button.onclick = () => openPanel(button);
  return button;
}

function plazaNpc(npcs = PLAZA_NPCS, target = NPC_TARGET, scale = 500) {
  const labelsRoot = document.getElementById("lobby-labels");
  if (!labelsRoot) return null;
  document.getElementById("market-npc")?.remove();

  const npc = document.createElement("button");
  npc.type = "button";
  npc.id = "market-npc";
  npc.lang = "zh-Hant";
  npc.title = "交易所";
  npc.setAttribute("aria-label", "與交易所管理員交談");
  npc.style.cssText = [
    "position:absolute", "left:0", "top:0", "display:none",
    "flex-direction:column", "align-items:center", "gap:2px",
    "background:none", "border:none", "padding:0", "margin:0",
    "cursor:pointer", "pointer-events:auto", "-webkit-tap-highlight-color:transparent",
  ].join(";");

  const label = document.createElement("span");
  label.className = "lobby-name npc";
  label.textContent = "交易所管理員";
  label.style.cssText = "position:static;pointer-events:none";

  const sprite = document.createElement("span");
  sprite.setAttribute("aria-hidden", "true");
  sprite.style.cssText = [
    "display:block", "pointer-events:none", "image-rendering:pixelated",
    `background-image:url("${new URL("../../assets/sprites/npc_kafra.png", import.meta.url).href}")`,
    "background-repeat:no-repeat",
    "filter:drop-shadow(0 6px 3px rgba(0,0,0,.35))",
  ].join(";");

  npc.append(label, sprite);
  npc.onclick = event => { event.stopPropagation(); openPanel(npc); };
  labelsRoot.append(npc);

  // 錨定失敗時退回浮動按鈕，確保交易所永遠打得開。
  const fallback = floatingButton();
  fallback.style.display = "none";
  document.body.append(fallback);

  let frame = 0;
  let raf = 0;
  let destroyed = false;
  let anchored = false;

  const place = () => {
    if (destroyed) return;
    const project = plazaTransform(labelsRoot, npcs, target, scale);
    const feet = project?.(target.x, target.y, 0);
    const head = project?.(target.x, target.y, target.top + 6);
    if (feet && head && Number.isFinite(feet.u) && Number.isFinite(feet.v)) {
      // 精靈縮放 = 目標處每單位高度的螢幕像素（跟其他 NPC 同步 zoom）
      const scale = Math.min(4.5, Math.max(0.35, (feet.v - head.v) / (target.top + 6)));
      const [fx, fy, fw, fh] = NPC_FRAMES[frame % NPC_FRAMES.length];
      sprite.style.width = `${fw * scale}px`;
      sprite.style.height = `${fh * scale}px`;
      sprite.style.backgroundSize = `${NPC_SHEET.w * scale}px ${NPC_SHEET.h * scale}px`;
      sprite.style.backgroundPosition = `${-fx * scale}px ${-fy * scale}px`;
      const onScreen = feet.u > -120 && feet.u < innerWidth + 120
        && feet.v > -40 && head.v < innerHeight + 40;
      npc.style.display = onScreen ? "flex" : "none";
      npc.style.transform =
        `translate(${Math.round(feet.u)}px, ${Math.round(feet.v)}px) translate(-50%, -100%)`;
      npc.style.zIndex = String(Math.max(0, Math.round(feet.v)));
      anchored = true;
      fallback.style.display = "none";
    } else if (!anchored) {
      npc.style.display = "none";
      fallback.style.display = "";
    }
    raf = requestAnimationFrame(place);
  };
  raf = requestAnimationFrame(place);
  const anim = setInterval(() => { frame++; }, 420);

  return () => {
    destroyed = true;
    cancelAnimationFrame(raf);
    clearInterval(anim);
    npc.remove();
    fallback.remove();
  };
}

export const market = {
  id: "market", apiVersion: 1,
  hooks: {
    ready() {
      const entry = document.createElement("button");
      entry.type = "button";
      entry.id = "sp-market";
      entry.lang = "zh-Hant";
      entry.className = "ro-btn sp-submit";
      entry.style.gridColumn = "1 / -1";
      entry.textContent = "交易所";
      document.querySelector(".sp-start-actions")?.append(entry);
      entry.onclick = () => openPanel(entry);
      return () => { panel?.destroy(); panel = null; entry.remove(); };
    },
    town({ map }) {
      if (map === "prontera_plaza" || map === "prt_fild08") {
        const cleanup = map === "prt_fild08"
          ? plazaNpc(SOUTH_GATE_NPCS, SOUTH_TARGET, 10)
          : plazaNpc();
        if (cleanup) return cleanup;
      }
      if (map !== "prt_fild08" && map !== "prontera_plaza") return;
      const button = floatingButton();
      document.body.append(button);
      return () => button.remove();
    },
  },
};

// 測試用（不影響遊戲）
export const __npcTest = { fitCamera, plazaTransform, collectLabelPoints, PLAZA_NPCS, NPC_TARGET, SOUTH_GATE_NPCS, SOUTH_TARGET };
