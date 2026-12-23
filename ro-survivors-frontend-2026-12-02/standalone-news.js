// Keep the standalone announcement in release.json; the native news parser
// renders it alongside the bundled original release history.
let notes = "", brazilianNotes = "";
let latestRelease = null;
// The title screen's 今日更新 lists every release that shares the latest
// release's date, newest first, so a second release on the same day does not
// hide the first one there. The news window still shows one tab per release.
let todayReleases = [];

export function standaloneReleaseNotes(language) {
  return language === "pt-BR" ? brazilianNotes : notes;
}

export function standaloneLatestRelease() {
  return latestRelease;
}

export function standaloneTodayReleases() {
  return todayReleases;
}

function localizedRelease(entry, language) {
  if (language !== "pt-BR") return entry;
  const changes = entry.translations?.[language];
  const date = (entry.date ?? "").replace(/^(\d{4}) 年 (\d{1,2}) 月 (\d{1,2}) 日$/, (_, y, m, d) =>
    d.padStart(2, "0") + "/" + m.padStart(2, "0") + "/" + y);
  // A fork may publish only the original notes or a partial translation.
  return { ...entry, date, changes: entry.changes.map((change, i) =>
    Array.isArray(changes) && typeof changes[i] === "string" && changes[i].trim() ? changes[i] : change) };
}

export function renderSplashRelease(release, root = globalThis.document?.getElementById("sp-today"), language) {
  const pt = language === "pt-BR";
  const releases = Array.isArray(release) ? release.filter(Boolean)
    : !release ? [] : release === latestRelease && todayReleases.length ? todayReleases : [release];
  if (!root) return;
  const status = root.querySelector("[data-sp-today-status]");
  const list = root.querySelector("[data-sp-today-list]");
  const metadata = root.querySelector("[data-sp-today-meta]");
  if (!status || !list || !metadata) return;
  root.setAttribute("aria-busy", "false");
  list.replaceChildren();
  status.hidden = !!releases.length;
  list.hidden = !releases.length;
  metadata.hidden = !releases.length;
  if (!releases.length) {
    status.textContent = pt ? "Não foi possível exibir as novidades. Atualize a página mais tarde." : "今日更新暫時無法顯示，請稍後重新整理。";
    return;
  }
  const entries = releases.map(entry => localizedRelease(entry, language));
  const versions = entries.map(entry => entry.version).join(pt ? ", " : "、");
  metadata.textContent = entries[0].date ? `${versions} — ${entries[0].date}` : versions;
  const document = root.ownerDocument;
  for (const change of entries.flatMap(entry => entry.changes)) {
    const item = document.createElement("li");
    const text = change.replace(/^\[[^\]]+\]\s*/, "")
      .replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1");
    const colon = text.search(/：|: /);
    if (colon > 0) {
      const topic = document.createElement("strong");
      topic.textContent = text.slice(0, colon + 1);
      item.append(topic, document.createTextNode(text.slice(colon + 1)));
    } else item.textContent = text;
    list.append(item);
  }
}

function releaseEntry(release) {
  return {
    version: release.version.trim(),
    date: typeof release.date === "string" ? release.date.trim() : "",
    ...(release.translations && { translations: release.translations }),
    changes: release.changes.filter(change => typeof change === "string" && change.trim()),
  };
}

function releaseBlock(release, heading = "更新內容") {
  if (!release || typeof release.version !== "string" || !release.version.trim()
      || !Array.isArray(release.changes)) return "";
  const changes = release.changes.filter(change => typeof change === "string" && change.trim());
  if (!changes.length) return "";
  const date = typeof release.date === "string" ? release.date.trim() : "";
  const title = date ? `${release.version} — ${date}` : release.version;
  return `## ${title}\n\n### ${heading}\n\n${changes.map(change => `- ${change}`).join("\n")}\n\n`;
}

export async function loadStandaloneReleaseNotes() {
  try {
    const response = await fetch(new URL("./release.json", import.meta.url));
    if (!response.ok) return "";
    const release = await response.json();
    const current = releaseBlock(release);
    if (!current) return "";
    latestRelease = releaseEntry(release);
    todayReleases = [latestRelease];
    const entries = [latestRelease];
    // Keep prior custom releases as separate native tabs. Older release.json
    // files without history remain supported; invalid/duplicate archives skip.
    const seen = new Set([release.version]);
    const history = Array.isArray(release.history) ? release.history : [];
    let sameDay = !!latestRelease.date;
    const previous = history.flatMap(entry => {
      const block = releaseBlock(entry);
      if (!block || seen.has(entry.version)) return [];
      seen.add(entry.version);
      const archived = releaseEntry(entry);
      entries.push(archived);
      // History runs newest first: stop at the first release from another day.
      sameDay &&= archived.date === latestRelease.date;
      if (sameDay) todayReleases.push(archived);
      return [block];
    });
    notes = current + previous.join("");
    brazilianNotes = entries.map(entry => releaseBlock(localizedRelease(entry, "pt-BR"), "Novidades")).join("");
    return notes;
  } catch {
    // A missing or invalid announcement must not prevent opening the game
    // or reading the original news.
    return "";
  }
}
