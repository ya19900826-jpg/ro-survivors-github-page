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

// 廣場既有 NPC 的世界座標（相對噴泉中心，取自主程式 addNpc 佈局）。
// MOD 的 town hook 拿不到 lobby/鏡頭物件，改用這些 NPC 標籤的螢幕位置
// 反推世界→螢幕仿射變換，把交易所 NPC 錨定在廣場中央空地，鏡頭移動時跟著走。
const PLAZA_NPCS = [
  { names: ["寵物管理員", "Cuidadora de pets"], x: -250, y: 352 },
  { names: ["事蹟記錄者", "Cronista de hazañas"], x: -153, y: 384 },
  { names: ["遠征隊長", "Capitán de expediciones"], x: 141, y: 378 },
  { names: ["圖書館員", "Bibliotecario"], x: -211, y: 910 },
  { names: ["郵差", "Cartero"], x: 211, y: 910 },
  { names: ["Vendedor de minerales"], x: 475, y: 584 },
  { names: ["Herrero Hollgrehenn"], x: 652, y: 408 },
  { names: ["Anfitriona del Festival"], x: 377, y: 135 },
];
const NPC_TARGET = { x: 0, y: 560 };
// npc_kafra 精靈圖 idle 第 0 方向影格（assets/sprites/npc_kafra.json）
const NPC_FRAMES = [
  [0, 0, 35, 93], [36, 0, 38, 91], [288, 0, 42, 83],
  [377, 0, 42, 78], [420, 0, 42, 76], [463, 0, 42, 74],
];
const NPC_SHEET = { w: 506, h: 93 };

// 最小二乘仿射擬合：screen = [a b; c d] * world + [e, f]。點不足或退化回 null。
function fitAffine(points) {
  if (points.length < 3) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  let su = 0, sv = 0, sxu = 0, syu = 0, sxv = 0, syv = 0;
  for (const p of points) {
    sx += p.x; sy += p.y; sxx += p.x * p.x; sxy += p.x * p.y; syy += p.y * p.y;
    su += p.u; sv += p.v; sxu += p.x * p.u; syu += p.y * p.u;
    sxv += p.x * p.v; syv += p.y * p.v;
  }
  const n = points.length;
  // 解 3x3 正規方程（兩組右側共用同一矩陣）
  const m = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const det =
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-6) return null;
  const solve = rhs => {
    const inv = [
      [(m[1][1] * m[2][2] - m[1][2] * m[2][1]) / det,
       (m[0][2] * m[2][1] - m[0][1] * m[2][2]) / det,
       (m[0][1] * m[1][2] - m[0][2] * m[1][1]) / det],
      [(m[1][2] * m[2][0] - m[1][0] * m[2][2]) / det,
       (m[0][0] * m[2][2] - m[0][2] * m[2][0]) / det,
       (m[0][2] * m[1][0] - m[0][0] * m[1][2]) / det],
      [(m[1][0] * m[2][1] - m[1][1] * m[2][0]) / det,
       (m[0][1] * m[2][0] - m[0][0] * m[2][1]) / det,
       (m[0][0] * m[1][1] - m[0][1] * m[1][0]) / det],
    ];
    return inv.map(row => row[0] * rhs[0] + row[1] * rhs[1] + row[2] * rhs[2]);
  };
  const [a, b, e] = solve([sxu, syu, su]);
  const [c, d, f] = solve([sxv, syv, sv]);
  if (![a, b, c, d, e, f].every(Number.isFinite)) return null;
  return { a, b, c, d, e, f };
}

const applyAffine = (t, x, y) => ({
  u: t.a * x + t.b * y + t.e,
  v: t.c * x + t.d * y + t.f,
});

// 讀既有 NPC 標籤的螢幕位置（transform translate），配上已知世界座標。
function collectLabelPoints(root) {
  const labels = root.querySelectorAll(".lobby-name.npc");
  const points = [];
  for (const npc of PLAZA_NPCS) {
    for (const label of labels) {
      const text = label.textContent.trim();
      if (!npc.names.some(name => text.startsWith(name))) continue;
      const match = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(label.style.transform || "");
      if (match) points.push({ x: npc.x, y: npc.y, u: Number(match[1]), v: Number(match[2]) });
      break;
    }
  }
  return points;
}

// 擬合並剔除被標籤防重疊推開的離群點（殘差 > 28px 且剔除後仍有 4 點）。
function plazaTransform(root) {
  let points = collectLabelPoints(root);
  let transform = fitAffine(points);
  for (let round = 0; round < 3 && transform && points.length > 4; round++) {
    const worst = points
      .map(p => ({ p, err: Math.hypot(applyAffine(transform, p.x, p.y).u - p.u, applyAffine(transform, p.x, p.y).v - p.v) }))
      .sort((m, n) => n.err - m.err)[0];
    if (!worst || worst.err <= 28) break;
    points = points.filter(p => p !== worst.p);
    transform = fitAffine(points);
  }
  return transform;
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

function plazaNpc() {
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
    const transform = plazaTransform(labelsRoot);
    if (transform) {
      const head = applyAffine(transform, NPC_TARGET.x, NPC_TARGET.y);
      const scale = Math.min(1.7, Math.max(0.45, Math.hypot(transform.a, transform.c)));
      const [fx, fy, fw, fh] = NPC_FRAMES[frame % NPC_FRAMES.length];
      const spriteH = fh * scale;
      sprite.style.width = `${fw * scale}px`;
      sprite.style.height = `${spriteH}px`;
      sprite.style.backgroundSize = `${NPC_SHEET.w * scale}px ${NPC_SHEET.h * scale}px`;
      sprite.style.backgroundPosition = `${-fx * scale}px ${-fy * scale}px`;
      const feetY = head.v + spriteH;
      const onScreen = head.u > -90 && head.u < innerWidth + 90 && feetY > -40 && head.v < innerHeight + 40;
      npc.style.display = onScreen ? "flex" : "none";
      npc.style.transform =
        `translate(${Math.round(head.u)}px, ${Math.round(feetY)}px) translate(-50%, -100%)`;
      npc.style.zIndex = String(Math.max(0, Math.round(feetY)));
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
      if (map === "prontera_plaza") {
        const cleanup = plazaNpc();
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
export const __npcTest = { fitAffine, applyAffine, plazaTransform, PLAZA_NPCS, NPC_TARGET };
