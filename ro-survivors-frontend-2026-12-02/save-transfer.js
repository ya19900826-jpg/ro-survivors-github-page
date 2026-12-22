import {isProgressKey, mailKey, validMailState, progressStorage} from "./save-storage.js";
import {maxFileBytes} from "./save-code.js";
import {saveHistory} from "./save-history.js";
import {guestPrefix, savePrefix, writeSaveJSON} from "./save-slots.js";

import {installCloudSave} from "./cloud-save.js";
import {sameProgress} from "./cloud-save-sync.js";

const format = "ro-survivors-save";
const version = 1;
const charactersKey = "ro-survivors.characters.v1";
const accountKey = "ro-survivors.account.v1";
const petsKey = "ro-survivors.pets.v1";
const achievementsKey = "ro-survivors.achievements.v1";
const cosmeticsKey = "ro-survivors.cosmetics.v1";
const runPrefix = "ro-survivors.run.v1.";
const seenPrefix = "ro-survivors.stages-seen.v1.";
const unsafeKeys = new Set(["__proto__", "constructor", "prototype"]);
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const isCount = value => Number.isSafeInteger(value) && value >= 0;
// Cloud and portable backups preserve game values verbatim. Slot and sprite
// indices still have to be usable as indices when restoring a character.
const isNumberMap = value => isRecord(value) && Object.values(value).every(Number.isFinite);

function readProgress(storage, prefix = savePrefix()) {
  const entries = new Map();
  for (const key of typeof storage.keys === "function" ? storage.keys() : Object.keys(storage)) {
    if (!key.startsWith(prefix)) continue;
    const plain = key.slice(prefix.length);
    if (isProgressKey(plain)) entries.set(plain, storage.getItem(key));
  }
  return entries;
}

// A fresh character selector can write empty account containers before sign-in.
function hasProgress(value) {
  if (value && typeof value === "object") return Object.values(value).some(hasProgress);
  return Boolean(value);
}

function makeSave(entries, exportedAt = new Date().toISOString()) {
  const data = Object.fromEntries([...entries].map(([key, value]) => [key, JSON.parse(value)]));
  data[charactersKey] ??= [];
  return {format, version, exportedAt, data};
}

function validGear(item) {
  return isRecord(item) && typeof item.uid === "string" && item.uid.length > 0 && item.uid.length <= 96
    && Number.isFinite(item.itemId)
    && ["quality", "refine", "tier", "ilvl"].every(key => item[key] === undefined || Number.isFinite(item[key]))
    && Array.isArray(item.cards) && item.cards.every(card => card === null || Number.isFinite(card))
    && (item.affixes === undefined || Array.isArray(item.affixes) && item.affixes.every(a => isRecord(a) && Number.isFinite(a.value)))
    && (item.jewels === undefined || Array.isArray(item.jewels) && item.jewels.every(j => j === null || typeof j === "string"));
}

function validAccount(account) {
  return isRecord(account) && ["cards", "materials", "jewels"].every(key =>
    account[key] === undefined || isNumberMap(account[key]))
    && ["kafra", "dust"].every(key => account[key] === undefined || Number.isFinite(account[key]))
    && (account.inventory === undefined || Array.isArray(account.inventory) && account.inventory.every(validGear))
    && (account.unlocks === undefined || Array.isArray(account.unlocks));
}

function validCharacter(character, rules) {
  return isRecord(character)
    && typeof character.id === "string" && /^[\w-]{1,40}$/.test(character.id)
    && typeof character.name === "string" && /^[\p{L}\p{N} _-]{2,16}$/u.test(character.name)
    && typeof character.job === "string" && rules.isJob(character.job)
    && isCount(character.slot) && character.slot < rules.maxCharacters
    && (character.level === undefined || Number.isFinite(character.level))
    && (character.jobLevel === undefined || Number.isFinite(character.jobLevel))
    && isRecord(character.look) && ["m", "f"].includes(character.look.gender)
    && ["hair", "hairColor", "cloth"].every(key => isCount(character.look[key]))
    && isRecord(character.record)
    && (character.equipped === undefined || isRecord(character.equipped))
    && (character.stagesCleared === undefined || Array.isArray(character.stagesCleared))
    && validAccount(character);
}

function validRun(run, isStage) {
  return isRecord(run) && run.v === 1 && typeof run.stage === "string" && isStage(run.stage)
    && Number.isFinite(run.time) && run.time >= 0
    && isRecord(run.player) && ["x", "y"].every(key => Number.isFinite(run.player[key]))
    && isRecord(run.charExp)
    && ["slots", "weapons", "passives", "passiveRank", "runItems", "runLoot", "runCards", "bosses", "pickups"]
      .every(key => Array.isArray(run[key]))
    && run.weapons.every(weapon => isRecord(weapon) && typeof weapon.id === "string" && Array.isArray(weapon.history))
    && ["passives", "passiveRank", "runItems", "killsBy", "dmgLog", "dmgSince", "dmgMax"]
      .every(key => run[key] === undefined || Array.isArray(run[key]) && run[key].every(Array.isArray))
    && run.runItems.every(([, item]) => isRecord(item) && Array.isArray(item.vals))
    && ["bosses", "pickups", "runLoot"].every(key => run[key].every(isRecord))
    && ["runEggs", "mvpsKilled", "runJewels", "runBalls"].every(key => run[key] === undefined || Array.isArray(run[key]));
}

function readSave(text, rules) {
  const save = JSON.parse(text.replace(/^\uFEFF/, ""), (key, value) => {
    if (unsafeKeys.has(key)) throw new Error("Invalid save key");
    return value;
  });
  if (!isRecord(save) || save.format !== format || save.version !== version
      || typeof save.exportedAt !== "string" || !Number.isFinite(Date.parse(save.exportedAt))
      || !isRecord(save.data)) throw new Error("Invalid save header");

  const data = save.data;
  const characters = data[charactersKey];
  if (!Array.isArray(characters) || characters.length > rules.maxCharacters
      || !characters.every(character => validCharacter(character, rules))) throw new Error("Invalid characters");
  const ids = new Set(characters.map(character => character.id));
  if (ids.size !== characters.length || new Set(characters.map(character => character.slot)).size !== characters.length) {
    throw new Error("Duplicate characters or slots");
  }
  for (const [key, value] of Object.entries(data)) {
    if (key === charactersKey) continue;
    if (!isProgressKey(key)) throw new Error("Unknown save entry");
    if (key === mailKey && !validMailState(value)) throw new Error("Invalid mail status");
    if (key === accountKey && !validAccount(value)) throw new Error("Invalid inventory");
    if (key === petsKey && (!isRecord(value) || !isRecord(value.pets))) throw new Error("Invalid pets");
    if (key === achievementsKey && !isRecord(value)) throw new Error("Invalid achievements");
    if (key === cosmeticsKey && (!isRecord(value) || !Array.isArray(value.owned) || !isRecord(value.worn))) {
      throw new Error("Invalid cosmetics");
    }
    if (key.startsWith(runPrefix) && !validRun(value, rules.isStage)) throw new Error("Invalid suspended run");
    if (key.startsWith(seenPrefix) && (!Array.isArray(value) || !value.every(stage => typeof stage === "string"))) {
      throw new Error("Invalid stage history");
    }
  }
  return save;
}

function replaceProgress(storage, previous, data, check) {
  const prefix = savePrefix();
  const next = new Map(Object.entries(data).map(([key, value]) => [key, JSON.stringify(value)]));
  const writes = [...next.keys()].filter(key => previous.get(key) !== next.get(key));
  const obsolete = [...previous.keys()].filter(key => !next.has(key));
  if (typeof storage.replace === "function") {
    const changes = new Map(writes.map(key => [prefix + key, next.get(key)]));
    for (const key of obsolete) changes.set(prefix + key, null);
    return storage.replace(changes, check);
  }
  // Browsers with no IndexedDB support still use the old storage adapter.
  const applied = [];
  // setItem preserves the old value on failure. Shrink existing entries first
  // and only remove obsolete entries early if their space is actually needed.
  const growth = key => next.get(key).length - (previous.get(key)?.length ?? 0);
  writes.sort((a, b) => growth(a) - growth(b));
  function removeObsolete() {
    for (const key of obsolete) {
      storage.removeItem(prefix + key);
      applied.push(key);
      if (storage.getItem(prefix + key) !== null) throw new Error("Save removal failed");
    }
    obsolete.length = 0;
  }
  try {
    for (const key of writes) {
      let value;
      try {
        value = writeSaveJSON(storage, prefix + key, next.get(key));
      } catch (error) {
        if (error?.name !== "QuotaExceededError" || !obsolete.length) throw error;
        removeObsolete();
        value = writeSaveJSON(storage, prefix + key, next.get(key));
      }
      applied.push(key);
      if (storage.getItem(prefix + key) !== value) throw new Error("Save write failed");
    }
    removeObsolete();
  } catch (error) {
    // Undo only successful mutations, in reverse order to free space before
    // restoring larger values. A blocked key must not stop other recoveries.
    for (const key of applied.reverse()) {
      try {
        if (previous.has(key)) storage.setItem(prefix + key, previous.get(key));
        else storage.removeItem(prefix + key);
      } catch (rollbackError) {
        console.error("Save rollback", rollbackError);
      }
    }
    throw error;
  }
}

function prepareDownload(save, prefix) {
  const blob = new Blob([JSON.stringify(save, null, 2)], {type: "application/json"});
  const url = URL.createObjectURL(blob);
  const date = save.exportedAt.replace(/[:.]/g, "-");
  const link = document.createElement("a");
  link.href = url;
  link.download = `ro-survivors-${prefix}-${date}.json`;
  return {link, url};
}

function download(link) {
  const trigger = link.cloneNode();
  trigger.hidden = true;
  document.body.appendChild(trigger);
  try {
    trigger.click();
  } finally {
    trigger.remove();
  }
}

export function installSaveTransfer({translate, dialog, describeCharacter, describeEquipment, refresh, setPlayBlocked, checkpointRun, pauseProgressSync, friendGame, ...rules}) {
  const actions = document.getElementById("save-transfer-actions");
  if (!actions) return;
  const exportButton = document.getElementById("save-export");
  const importButton = document.getElementById("save-import");
  const input = document.getElementById("save-import-file");
  const historyButton = document.getElementById("save-history");
  const copyButton = document.getElementById("save-copy-code");
  const pasteButton = document.getElementById("save-paste-code");
  const isSelecting = () => !document.getElementById("charselect").classList.contains("hidden");
  const exportTitle = () => translate("Exportar partida", "Export save", "匯出存檔", "Exportar save", "セーブを書き出す");
  const importTitle = () => translate("Importar partida", "Import save", "匯入存檔", "Importar save", "セーブを読み込む");
  const okay = () => translate("Vale", "OK", "確定", "OK", "OK");
  const historyTitle = () => translate("Historial de partidas", "Save history", "存檔紀錄", "Histórico de saves", "セーブ履歴");
  const restoreTitle = () => translate("Restaurar partida", "Restore save", "還原存檔", "Restaurar save", "セーブを復元");
  const historyError = () => translate("No se pudo acceder al historial.", "Save history unavailable. Check browser storage.",
    "無法讀寫存檔紀錄，請檢查瀏覽器的儲存權限及剩餘空間。", "Histórico indisponível. Verifique o armazenamento.", "履歴にアクセスできません。空き容量と権限を確認してください。");
  let backupUrl, writing = false;

  const canManage = () => isSelecting()
    || !document.getElementById("splash").matches(".hidden, .menu, .leaving");
  const canRestore = () => canManage() && document.getElementById("npc-dialog").classList.contains("hidden")
    && document.getElementById("charcreate").classList.contains("hidden");

  function summarize(save) {
    const characters = save.data[charactersKey];
    const runs = characters.filter(character => save.data[runPrefix + character.id]).length;
    const summary = document.createDocumentFragment();
    const count = document.createElement("p");
    const counts = [
      [translate("Personajes", "Characters", "角色", "Personagens", "キャラクター"), characters.length],
      [translate("Partidas en curso", "Suspended runs", "未完成的關卡", "Partidas em andamento", "中断中のプレイ"), runs],
    ];
    count.textContent = counts.map(([label, total]) => `${label} ${total}`).join(" · ");
    summary.appendChild(count);
    if (characters.length) {
      const list = document.createElement("ul");
      const sorted = [...characters].sort((left, right) => left.slot - right.slot);
      for (const character of sorted) {
        const row = document.createElement("li");
        row.textContent = `${character.name} · ${describeCharacter(character)} · Lv ${character.level ?? 1}`;
        list.appendChild(row);
      }
      summary.appendChild(list);
    }
    return summary;
  }

  function applySave(save, previous, record, isCurrent, offerBackup) {
    const prefix = savePrefix();
    const check = () => isCurrent() && prefix === savePrefix() && sameProgress(readProgress(progressStorage), previous);
    if (!check()) {
      throw new Error("Progress or active screen changed while saving");
    }
    if (backupUrl) URL.revokeObjectURL(backupUrl);
    if (offerBackup) {
      const file = backupFile(record);
      backupUrl = file.url;
      offerBackup(file.link);
    }
    return replaceProgress(progressStorage, previous, save.data, check);
  }

  function openPanel(title) {
    dialog(title, "", [{label: translate("Cerrar", "Close", "關閉", "Fechar", "閉じる")}]);
    const panel = document.createElement("div");
    panel.className = "save-panel";
    document.getElementById("npc-text").append(panel);
    panel.closest(".ro-body").scrollTop = 0;
    return panel;
  }

  function checkedSave(text) {
    if (new Blob([text]).size > maxFileBytes) throw new Error("Save too large");
    return readSave(text, rules);
  }

  function snapshot(entries, reason) {
    const sorted = new Map([...entries].sort(([a], [b]) => a.localeCompare(b)));
    const savedAt = new Date().toISOString();
    try {
      const save = makeSave(sorted, savedAt);
      checkedSave(JSON.stringify(save));
      return {savedAt, reason, content: JSON.stringify(save.data)};
    } catch (error) {
      // A broken active save must not prevent restoring an intact one. Keep
      // its original strings for recovery, but never let the game import them.
      if (reason === "manual") throw error;
      return {savedAt, reason, damaged: true, content: JSON.stringify(Object.fromEntries(sorted))};
    }
  }

  async function backupBeforeRestore(previous, automatic) {
    let timer;
    try {
      const record = snapshot(previous, "restore");
      const saved = saveHistory(record);
      if (automatic) {
        // IndexedDB can stall without firing an error. The captured snapshot
        // can still finish saving after the account has entered the game.
        await Promise.race([saved, new Promise(resolve => { timer = setTimeout(resolve, 3000); })]);
      } else {
        await saved;
      }
      return record;
    } catch (error) {
      // Manual restores and guest transfers still require a durable backup.
      if (!automatic) throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function unpack(row) {
    if (row.damaged) throw new Error("Damaged progress");
    return checkedSave(JSON.stringify({format, version, exportedAt: row.savedAt, data: JSON.parse(row.content)}));
  }

  function backupFile(row) {
    if (!row.damaged) return prepareDownload(unpack(row), "backup");
    return prepareDownload({format: "ro-survivors-recovery", exportedAt: row.savedAt, raw: JSON.parse(row.content)}, "recovery");
  }

  function historyRow(row) {
    const item = document.createElement("div");
    item.className = "save-history-row";
    const info = document.createElement("div");
    const source = document.createElement("strong");
    source.textContent = row.reason === "upgrade"
      ? translate("Antes de actualizar", "Before upgrade", "升級前", "Antes da atualização", "更新前")
      : row.reason === "import"
      ? translate("Antes de importar", "Before import", "匯入前", "Antes da importação", "読み込み前")
      : row.reason === "restore" ? translate("Antes de restaurar", "Before restore", "還原前", "Antes da restauração", "復元前")
      : translate("Manual", "Manual backup", "手動備份", "Backup manual", "手動バックアップ");
    const time = document.createElement("time");
    time.dateTime = row.savedAt;
    time.textContent = new Date(row.savedAt).toLocaleString(document.documentElement.lang);
    const summary = document.createElement("p");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ro-btn small";
    info.append(source, time, summary);
    item.append(info, button);
    try {
      const save = unpack(row);
      const chars = save.data[charactersKey];
      const top = [...chars].sort((a, b) => (b.level ?? 1) - (a.level ?? 1))[0];
      summary.textContent = translate("Personajes", "Characters", "角色", "Personagens", "キャラクター") +
        " " + chars.length + (top ? ` · ${top.name} Lv.${top.level ?? 1}` : "");
      button.textContent = translate("Vista previa", "Preview", "預覽", "Prévia", "プレビュー");
      button.onclick = () => preview(save, false, true);
    } catch {
      summary.className = "save-warning";
      summary.textContent = translate("Datos dañados", "Cannot restore damaged data", "資料損毀，無法還原", "Dados corrompidos", "データ破損");
      if (!row.damaged) button.remove();
      else {
        button.textContent = translate("Descargar", "Download raw", "下載原始資料", "Baixar", "ダウンロード");
        button.onclick = () => {
          const file = backupFile(row);
          download(file.link);
          setTimeout(() => URL.revokeObjectURL(file.url), 60000);
        };
      }
    }
    return item;
  }

  async function showHistory() {
    const panel = openPanel(historyTitle());
    const note = document.createElement("p");
    note.className = "save-note";
    note.textContent = translate("Solo las 3 últimas copias distintas en este navegador. Borrar datos del sitio las elimina.",
      "Keeps the last 3 distinct backups in this browser. Clearing site data deletes them.",
      "保留最近 3 份不同進度。僅存於此瀏覽器，清除網站資料也會刪除紀錄。",
      "Mantém os 3 backups diferentes mais recentes. Limpar os dados do site apaga o histórico.",
      "このブラウザーに異なる直近3件を保存。サイトデータの消去で履歴も消えます。");
    const list = document.createElement("div");
    list.className = "save-history-list";
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    const manual = document.createElement("button");
    manual.type = "button";
    manual.className = "ro-btn primary";
    manual.id = "save-history-backup";
    manual.textContent = translate("Guardar copia ahora", "Back up now", "立即備份", "Fazer backup agora", "今すぐバックアップ");
    panel.append(note, list, manual, status);
    async function update(backup) {
      manual.disabled = true;
      status.textContent = "";
      let record;
      try {
        if (backup) record = snapshot(readProgress(progressStorage), "manual");
        const rows = await saveHistory(record);
        if (!panel.isConnected) return;
        list.replaceChildren(...rows.map(historyRow));
        if (!rows.length) list.textContent = translate("Aún no hay copias.", "No backups yet.", "尚無紀錄。可立即備份，匯入或還原前也會自動備份。", "Nenhum backup.", "履歴はまだありません。");
        status.className = "save-status";
        if (backup) status.textContent = translate("Copia guardada.", "Backed up.", "已備份目前進度。", "Backup salvo.", "バックアップしました。");
      } catch {
        status.className = "save-warning";
        status.textContent = backup && !record
          ? translate("Partida no válida.", "Current save failed validation.", "目前存檔未通過檢查，未新增紀錄。", "Save inválido.", "現在のセーブが無効です。")
          : historyError();
      } finally {
        manual.disabled = false;
      }
    }
    manual.onclick = () => update(true);
    await update(false);
  }

  function showMessage(title, message, backup) {
    dialog(title, "", [{label: okay(), primary: true}]);
    const body = document.getElementById("npc-text");
    const note = document.createElement("p");
    note.textContent = message;
    body.appendChild(note);
    if (backup) {
      backup.textContent = translate("Descargar respaldo", "Download backup", "下載原有存檔備份", "Baixar backup", "バックアップをダウンロード");
      body.appendChild(backup);
    }
  }

  function replacementError(error, previous, backup) {
    if (!backup) return translate(
      "No se pudo iniciar el cambio. Comprueba la cuenta y vuelve a abrir la vista previa.",
      "Could not start the replacement. Check the current account and preview the save again.",
      "未能取代存檔。請確認目前帳號與進度，再重新預覽存檔。",
      "Não foi possível iniciar a troca. Confira a conta e visualize o save novamente.",
      "セーブを変更できません。アカウントと進行状況を確認し、もう一度プレビューしてください。");
    let intact = false;
    try { intact = sameProgress(readProgress(progressStorage), previous); }
    catch { /* Storage access may have been revoked during the replacement. */ }
    if (!intact) return translate(
      "No se pudo verificar la partida original. Descarga el respaldo y revisa el historial antes de jugar.",
      "Could not verify the original save. Download the backup and check save history before playing.",
      "未能取代存檔，也無法確認原進度是否完整。請先下載備份，並在「存檔紀錄」確認進度後再遊玩。",
      "Não foi possível verificar o save original. Baixe o backup e confira o histórico antes de jogar.",
      "元のセーブを確認できません。プレイ前にバックアップをダウンロードし、履歴を確認してください。");
    if (error?.name === "QuotaExceededError") return translate(
      "No hay espacio suficiente en este navegador. La partida original se conserva. Prueba con otro navegador o dispositivo.",
      "Not enough browser storage. Your original save is unchanged. Try another browser or device.",
      "瀏覽器儲存空間不足，未能取代存檔。原進度已保留，請改用其他瀏覽器或裝置重試。",
      "Espaço insuficiente no navegador. O save original foi mantido. Tente outro navegador ou dispositivo.",
      "ブラウザーの空き容量が足りません。元のセーブは保持されています。別のブラウザーか端末でお試しください。");
    if (error?.name === "SecurityError" || error?.name === "NotAllowedError") return translate(
      "El navegador bloqueó la escritura. La partida original se conserva. Revisa los permisos de almacenamiento del sitio.",
      "Your browser blocked the write. Your original save is unchanged. Check storage permissions for this site.",
      "瀏覽器禁止寫入，未能取代存檔。原進度已保留，請檢查此網站的儲存權限。",
      "O navegador bloqueou a gravação. O save original foi mantido. Confira as permissões de armazenamento do site.",
      "ブラウザーが書き込みを拒否しました。元のセーブは保持されています。サイトの保存権限を確認してください。");
    return translate("No se pudo cambiar la partida. Se conserva la original.", "Could not replace the save. Your original save is unchanged.",
      "未能取代存檔，原進度已保留。", "Não foi possível substituir o save. O original foi mantido.", "セーブを変更できません。元のセーブは保持されています。");
  }

  async function importSave(save, restoring) {
    if (!isSelecting() || writing) return;
    const prefix = savePrefix();
    writing = true;
    const title = restoring ? restoreTitle() : importTitle();
    let previous, backup, committed = false;
    try {
      previous = readProgress(progressStorage);
      const record = snapshot(previous, restoring ? "restore" : "import");
      dialog(title, "", []);
      document.getElementById("npc-text").textContent = translate("Guardando copia…", "Backing up…", "正在備份目前進度…", "Fazendo backup…", "バックアップ中…");
      await saveHistory(record);
      committed = true;
      await applySave(save, previous, record, () => prefix === savePrefix() && isSelecting(), link => { backup = link; });
    } catch (error) {
      console.error("Save transfer", error);
      const reason = committed ? replacementError(error, previous, backup)
        : historyError() + " " + translate("Sin cambios.", "Save unchanged.", "目前進度未變更。", "Save inalterado.", "セーブは変更されていません。");
      showMessage(title, reason, backup);
      return;
    } finally {
      writing = false;
    }
    // File, save code and local history imports require a separate cloud decision.
    window.dispatchEvent(new Event("ro-local-save-replaced"));
    refresh();
    showMessage(title, restoring
      ? translate("Partida restaurada.", "Save restored.", "已還原存檔。", "Save restaurado.", "復元しました。")
      : translate("Partida importada.", "Save imported.", "存檔已匯入。", "Save importado.", "セーブを読み込みました。"), backup);
  }

  function exportSave(save) {
    if (!isSelecting()) return;
    const file = prepareDownload(save, "save");
    try {
      download(file.link);
    } finally {
      setTimeout(() => URL.revokeObjectURL(file.url), 60_000);
    }
  }

  function exportError(error) {
    console.error("Export save", error);
    showMessage(exportTitle(), translate("No se pudo exportar la partida.", "The save could not be exported.", "無法匯出存檔。", "Não foi possível exportar o save.", "セーブを書き出せませんでした。"));
  }

  function preview(save, exporting, restoring = false) {
    const characters = save.data[charactersKey];
    const runs = characters.filter(character => save.data[runPrefix + character.id]).length;
    const confirm = exporting ? {
      label: translate("Descargar JSON", "Download JSON", "下載 JSON", "Baixar JSON", "JSON をダウンロード"),
      primary: true,
      run: () => {
        try {
          exportSave(save);
        } catch (error) {
          exportError(error);
        }
      },
    } : {
      label: restoring
        ? translate("Cargar partida", "Load save", "讀取存檔", "Carregar save", "セーブを読み込む")
        : translate("Respaldar e importar", "Back up and import", "備份並匯入", "Fazer backup e importar", "バックアップして読み込む"),
      primary: true,
      run: () => importSave(save, restoring),
    };
    dialog(exporting ? exportTitle() : restoring ? restoreTitle() : importTitle(), "", [
      restoring ? {label: translate("Volver", "Back", "返回", "Voltar", "戻る"), run: showHistory}
        : {label: translate("Cancelar", "Cancel", "取消", "Cancelar", "キャンセル")},
      confirm,
    ]);
    const body = document.getElementById("npc-text");
    body.closest(".ro-body").scrollTop = 0;
    // The game focuses the last dialog action. Require an explicit choice
    // before destructive operations instead of confirming with a stray Enter.
    if (!exporting) document.querySelector("#npc-options button")?.focus();
    const date = document.createElement("p");
    date.textContent = translate("Fecha del respaldo", "Save date", "存檔時間", "Data do save", "保存日時") +
      " · " + new Date(save.exportedAt).toLocaleString(document.documentElement.lang);
    body.appendChild(date);
    const count = document.createElement("p");
    const counts = [
      [translate("Personajes", "Characters", "角色", "Personagens", "キャラクター"), characters.length],
      [translate("Partidas en curso", "Suspended runs", "未完成的關卡", "Partidas em andamento", "中断中のプレイ"), runs],
    ];
    count.textContent = counts.map(([label, total]) => `${label} ${total}`).join(" · ");
    body.appendChild(count);

    const sorted = [...characters].sort((left, right) => left.slot - right.slot);
    const account = save.data[accountKey];
    const inventory = account?.inventory ?? sorted.flatMap(character => character.inventory ?? []);
    const cardStores = account?.cards ? [account.cards] : sorted.map(character => character.cards ?? {});
    const cardCount = cardStores.flatMap(Object.values).reduce((total, amount) => total + amount, 0);
    const overview = document.createElement("p");
    overview.textContent = [
      [translate("Piezas de equipo", "Gear pieces", "裝備", "Peças de equipamento", "装備"), inventory.length],
      [translate("Cartas", "Cards", "卡片", "Cartas", "カード"), cardCount],
      [translate("Mascotas", "Pets", "寵物", "Pets", "ペット"), Object.keys(save.data[petsKey]?.pets ?? {}).length],
      [translate("Cosméticos", "Cosmetics", "外觀", "Cosméticos", "外見"), save.data[cosmeticsKey]?.owned?.length ?? 0],
    ].map(([label, total]) => `${label} ${total}`).join(" · ");
    body.appendChild(overview);

    if (exporting) {
      const entries = document.createElement("div");
      entries.className = "save-preview-characters";
      for (const [index, character] of sorted.entries()) {
        const details = document.createElement("details");
        details.open = index === 0;
        const heading = document.createElement("summary");
        heading.textContent = `${character.name} · ${describeCharacter(character)} · Base Lv ${character.level ?? 1} · Job Lv ${character.jobLevel ?? 1}`;
        details.appendChild(heading);
        const equipped = describeEquipment(character, inventory);
        const itemList = document.createElement("ul");
        for (const text of equipped.length ? equipped : [
          translate("Sin equipo puesto", "No equipment worn", "未穿戴裝備", "Sem equipamento equipado", "装備なし"),
        ]) {
          const item = document.createElement("li");
          item.textContent = text;
          itemList.appendChild(item);
        }
        details.appendChild(itemList);
        entries.appendChild(details);
      }
      body.appendChild(entries);
      return;
    }

    if (characters.length) {
      const list = document.createElement("ul");
      for (const character of sorted) {
        const row = document.createElement("li");
        row.textContent = `${character.name} · ${describeCharacter(character)} · Lv ${character.level ?? 1}`;
        list.appendChild(row);
      }
      body.appendChild(list);
    }
    const note = document.createElement("p");
    note.className = "save-warning";
    note.textContent = translate(
      "Se guardará la partida actual en el historial y se reemplazará todo el progreso.",
      "Your current save will be backed up in history. All characters and shared progress will be replaced.",
      "確認後會先將目前進度存入「存檔紀錄」，再取代所有角色與共用資料，無法合併。",
      "O progresso atual será salvo no histórico. Todos os personagens e dados compartilhados serão substituídos.",
      "現在のセーブを履歴に保存し、全キャラクターと共有データを上書きします。"
    );
    body.insertBefore(note, body.firstChild);
  }

  function updateLabels() {
    exportButton.textContent = exportTitle();
    importButton.textContent = importTitle();
    historyButton.textContent = historyTitle();
    copyButton.textContent = translate("Copiar código", "Copy save code", "複製存檔碼", "Copiar código", "コードをコピー");
    pasteButton.textContent = translate("Pegar código", "Paste save code", "貼上存檔碼", "Colar código", "コードを貼り付け");
  }

  updateLabels();
  // Capture the old shared data before Auth can select a slot. IndexedDB
  // keeps the first copy even on subsequent visits or concurrent upgrades.
  try {
    const archived = "ro-survivors.slot.v1:archived";
    const shared = !localStorage.getItem(archived) && Object.keys(localStorage).some(key => key.startsWith("ro-survivors.cloud-auth.v1:") &&
      (key.endsWith(":progress") || key.endsWith(":progress:import")));
    if (shared) {
      const original = readProgress(progressStorage, "");
      if (original.size) void saveHistory(snapshot(original, "upgrade"))
        .then(() => localStorage.setItem(archived, "1"))
        .catch(error => console.warn("Save history", error));
    }
  } catch { /* The legacy keys remain untouched when storage is unavailable. */ }
  window.addEventListener("ro-lang", updateLabels);
  actions.classList.remove("hidden");
  void installCloudSave({
    friendGame,
    translate,
    setPlayBlocked,
    checkpointRun,
    pauseProgressSync,
    canManage,
    canRestore,
    refresh,
    readGuest: () => readProgress(progressStorage, guestPrefix),
    readLocal: () => readProgress(progressStorage),
    snapshot: makeSave,
    hasLocal: save => hasProgress(save.data),
    validate: save => checkedSave(JSON.stringify(save)),
    summarize,
    restore: async (save, previous, isCurrent, {automatic = false, offerBackup, beforeApply}) => {
      if (writing) throw new Error("A save transfer is already running");
      if (!isCurrent()) throw new Error("Save owner or screen changed");
      writing = true;
      try {
        const record = await backupBeforeRestore(previous, automatic);
        if (beforeApply) {
          if (!isCurrent() || !sameProgress(readProgress(progressStorage), previous)) throw new Error("Local progress changed");
          await beforeApply();
        }
        await applySave(save, previous, record, isCurrent, offerBackup);
        refresh();
      } finally {
        writing = false;
      }
    },
  });
  const codeActions = document.getElementById("save-code-actions");
  codeActions.classList.remove("hidden");
  // The character selector also binds Enter to start the game.
  codeActions.addEventListener("keydown", event => {
    if (event.key === "Enter") event.stopPropagation();
  });
  exportButton.onclick = () => {
    try {
      preview(makeSave(readProgress(progressStorage)), true);
    } catch (error) {
      exportError(error);
    }
  };
  historyButton.onclick = showHistory;
  // The code dialog is optional. Load it only after the player opens it,
  // keeping the IndexedDB startup path within the title request budget.
  async function openCodePanel(button) {
    const prefix = savePrefix();
    const panel = openPanel(button.textContent);
    panel.textContent = translate("Cargando…", "Loading…", "載入中…", "Carregando…", "読み込み中…");
    const active = () => panel.isConnected && isSelecting() && prefix === savePrefix();
    try {
      const {showCopyCode, showPasteCode} = await import("./save-code-ui.js");
      if (!active()) return;
      panel.replaceChildren();
      if (button === copyButton) {
        const save = checkedSave(JSON.stringify(makeSave(readProgress(progressStorage))));
        await showCopyCode(panel, save, translate);
      } else {
        showPasteCode(panel, previewText, translate);
      }
    } catch (error) {
      if (!active()) return;
      console.error("Save code panel", error);
      panel.textContent = translate("Usa un archivo JSON.", "Use a JSON file instead.",
        "暫時無法使用存檔碼，請改用 JSON 檔案。", "Use um arquivo JSON.", "JSON ファイルをご利用ください。");
    }
  }
  function previewText(text) {
    const save = checkedSave(text);
    if (isSelecting()) preview(save, false);
  }
  copyButton.onclick = () => openCodePanel(copyButton);
  pasteButton.onclick = () => openCodePanel(pasteButton);
  importButton.onclick = () => input.click();
  input.onchange = async () => {
    const prefix = savePrefix();
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    importButton.disabled = true;
    try {
      if (file.size > maxFileBytes) throw new Error("Save file is too large");
      const text = await file.text();
      if (savePrefix() === prefix) previewText(text);
    } catch (error) {
      console.error("Read save", error);
      if (isSelecting()) {
        showMessage(importTitle(), translate("Elige un archivo JSON de RO Survivors compatible.", "Choose a compatible RO Survivors JSON save.", "請選擇相容的 RO Survivors JSON 存檔。", "Escolha um save JSON compatível de RO Survivors.", "対応する RO Survivors の JSON セーブを選んでください。"));
      }
    } finally {
      importButton.disabled = false;
    }
  };
}
