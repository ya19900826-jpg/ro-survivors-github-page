// NPC 交易所 MOD 入口：首頁按鈕 + 廣場/南門浮動按鈕，面板按下才載入。
let panel;

async function openPanel(button) {
  button.disabled = true;
  try {
    const { createPanel } = await import("./panel.js");
    if (!button.isConnected) return;
    panel ??= createPanel();
    panel.open();
  } catch (error) {
    console.warn("[market]", error.name);
    button.textContent = "交易所載入失敗，點此重試";
  } finally {
    button.disabled = false;
  }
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
      if (map !== "prt_fild08" && map !== "prontera_plaza") return;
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
      document.body.append(button);
      button.onclick = () => openPanel(button);
      return () => button.remove();
    },
  },
};
