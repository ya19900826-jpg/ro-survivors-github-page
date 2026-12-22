// The title screen and both librarians share this reader. Build the index only
// on the first search of a visit, in an inert template (no image downloads).
const entrySelector = "[data-wk-entry], .wk-gear, .wk-skill, .wk-deity-sk, .wk-pet, .wk-item, .wk-npc, .wk-box, .wk-p:not(.wk-box *, [data-wk-entry] *)";
const pageSize = 36;
export const fold = value => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const escape = text => text.replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"})[c]);

export function findWikiMatches(index, query) {
  const terms = [...new Set(fold(query).split(/\s+/).filter(Boolean))];
  if (!terms.length) return [];
  const hits = [];
  for (const row of index) {
    if (!terms.every(term => row.key.includes(term))) continue;
    const score = row.heading === terms.join(" ") ? 4 : row.heading.startsWith(terms[0]) ? 3
      : terms.every(term => row.heading.includes(term)) ? 2 : row.position < 0 ? 1 : 0;
    // Stage names often match first-clear achievements. Open the map first on a name tie.
    const stageName = score >= 2 && row.page?.id === "stages";
    hits.push({ row, score, stageName });
  }
  return hits.sort((a,b) => b.score - a.score || b.stageName - a.stageName).map(hit => hit.row);
}

function indexPages(sections) {
  const rows = [], template = document.createElement("template");
  for (const page of sections) {
    if (page.id === "home") continue;
    const add = (title, body, position, target) => {
      rows.push({ page, title, body, position, target, heading: fold(title), key: fold(title + " " + body) });
    };
    add(page.name(), page.sub(), -1);
    for (const {title,body,target} of page.searchEntries?.() ?? []) add(title,body,undefined,target);
    template.innerHTML = page.render(true);
    const entries = [...template.content.querySelectorAll(entrySelector)];
    // Use the same position after rendering to reveal the correct tab and
    // row, including duplicate item names and the two performer routes.
    const blocks = new Map(entries.map(node => [node, []]));
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      const parent = node.parentElement;
      if (!parent || parent.closest("svg,option,script,style,[data-wk-skip]")) continue;
      const block = parent.closest(entrySelector);
      if (block) blocks.get(block).push(node.data);
    }
    entries.forEach((node, position) => {
      const title = node.dataset.wkEntry || node.querySelector(".box-title,b")?.textContent || page.name();
      const body = blocks.get(node).join(" ").replace(/\s+/g, " ").trim();
      if (body) add(title.trim(), body, position);
    });
  }
  return rows;
}

// Only mark text nodes. Neither search terms nor the contents of a snippet
// are interpreted as HTML. Map folded characters back to original offsets.
function highlight(root, query) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let node; (node = walker.nextNode());) {
    if (node.parentElement.closest("svg,option,script,style,[data-wk-skip]")) continue;
    if (root.matches(".wk-result") || node.parentElement.closest(entrySelector) === root) nodes.push(node);
  }
  for (const node of nodes) {
    const text = node.data, folded = fold(text);
    const term = terms.find(word => folded.includes(word));
    if (!term) continue;
    const start = folded.indexOf(term), end = start + term.length;
    let offset = text.length - text.trimStart().length, length = 0, from = offset;
    for (const char of text.trimStart()) {
      if (length <= start) from = offset;
      length += char === " " ? 1 : char.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").length;
      offset += char.length;
      if (length >= end) break;
    }
    const mark = document.createElement("mark");
    mark.textContent = text.slice(from,offset);
    node.replaceWith(text.slice(0,from), mark, text.slice(offset));
  }
}

export function openWiki({ sections, groups, translate: tr, initial, close }) {
  const root = document.getElementById("wiki");
  const get = id => root.querySelector("#wk-" + id);
  const nav = get("nav"), detail = get("detail"), search = get("search"), select = get("select");
  const pages = new Map(sections.map(page => [page.id, page]));
  const history = [], listeners = new AbortController();
  let current, index, timer, results, shown, lastPage = initial;
  const listen = (element, type, fn) => element.addEventListener(type, fn, {signal:listeners.signal});
  const back = get("back"), home = get("home"), status = get("status");
  const searchLabel = tr("Buscar en la wiki", "Search the wiki", "搜尋關卡、魔物、技能、裝備…", "Pesquisar na wiki", "ウィキを検索");
  search.placeholder = searchLabel;
  search.setAttribute("aria-label", searchLabel);
  select.setAttribute("aria-label", tr("Secciones","Chapters","選擇章節","Seções","章を選択"));
  back.textContent = "‹ " + tr("Atrás","Back","返回","Voltar","戻る");
  home.textContent = pages.get("home").name();
  nav.innerHTML = groups.map(([group, ids]) =>
    (group ? `<div class="wk-group">${group}</div>` : "") + ids.map(id => {
      const page = pages.get(id);
      return `<button type="button" class="stg-card wk-nav-card" data-sec="${id}">
        <span class="stg-face wk-face">${page.face()}</span>
        <span class="stg-card-info"><b>${page.name()}</b><small>${page.sub()}</small></span></button>`;
    }).join("")).join("");
  const label = tr("Resultados","Results","搜尋結果","Resultados","検索結果");
  select.innerHTML = `<option value="" disabled>${label}</option>` + groups.map(([group,ids]) => `<optgroup label="${group || home.textContent}">${ids.map(id =>
    `<option value="${id}">${pages.get(id).name()}</option>`).join("")}</optgroup>`).join("");

  function addResults() {
    const end = Math.min(results.length, shown + pageSize);
    const next = get("next");
    if (next) next.remove();
    const batch = document.createDocumentFragment();
    for (; shown < end; shown++) {
      const {page, title, body} = results[shown];
      const item = document.createElement("button");
      item.type = "button";
      item.className = "wk-result";
      item.dataset.res = page.id;
      item.dataset.index = shown;
      const match = fold(body).indexOf(fold(current.query).split(/\s+/)[0]);
      const from = Math.max(0, match - 35);
      const snippet = (from ? "…" : "") + body.slice(from,from+110) + (body.length > from+110 ? "…" : "");
      item.innerHTML = `<span class="stg-face wk-face">${page.face()}</span><span><b>${escape(title)}</b><small>${escape(snippet)}</small></span><em>${page.name()}</em>`;
      highlight(item, current.query);
      batch.append(item);
    }
    if (shown < results.length) {
      const more = document.createElement("button");
      more.type = "button";
      more.id = "wk-next";
      more.className = "ro-btn";
      more.textContent = tr("Más","Show more","顯示更多","Mais","もっと見る") + ` (${shown} / ${results.length})`;
      batch.append(more);
    }
    detail.append(batch);
    current.limit = shown;
  }

  function show(state, push = true) {
    clearTimeout(timer);
    if (current && push) {
      history.push({...current, scroll:detail.scrollTop,
        pane:detail.querySelector("[data-pane].on")?.dataset.pane,
        filter:detail.querySelector('[data-filter][aria-pressed="true"]')?.dataset.filter,
        expanded:[...detail.querySelectorAll("details")].map(el=>el.open)});
      if (history.length > 30) history.shift();
    }
    current = state;
    back.disabled = !history.length;
    home.disabled = state.id === "home";
    if (search.value !== (state.query || "")) search.value = state.query || "";
    select.value = state.id || "";
    for (const button of nav.querySelectorAll("[data-sec]")) {
      const selected = button.dataset.sec === state.id;
      button.classList.toggle("sel", selected);
      button.setAttribute("aria-current", selected ? "page" : "false");
      if (selected) button.scrollIntoView({block:"nearest", inline:"nearest"});
    }
    detail.scrollTop = 0;
    if (!state.id) {
      index ??= indexPages(sections);
      results = findWikiMatches(index,state.query);
      status.textContent = label + " · " + results.length;
      detail.innerHTML = `<div class="wk-heading">${label} <b>${results.length}</b></div>`;
      if (!results.length) detail.innerHTML += `<div class="info-panel">${tr("Prueba otra palabra.","Try another word or a shorter name.","找不到符合的項目。試試簡稱，或用魔物名查詢掉落物。","Tente outra palavra.","別のキーワードをお試しください。")}</div>`;
      shown = 0;
      const limit = state.limit;
      do { addResults(); } while (shown < limit && shown < results.length);
    } else {
      const page = pages.get(state.id);
      lastPage = state.id;
      status.textContent = page.name();
      page.prepare?.(state.pane ?? state.target);
      detail.innerHTML = page.render();
      page.bind?.(detail);
      const target = state.position >= 0 ? detail.querySelectorAll(entrySelector)[state.position]
        : state.target ? [...detail.querySelectorAll("[data-wk-key]")].find(el => el.dataset.wkKey.split(" ").includes(state.target)) : null;
      const pane = state.pane ?? target?.closest("[data-pane]")?.dataset.pane;
      if (pane) detail.querySelector(`[data-pane-tab="${CSS.escape(pane)}"]`)?.click();
      if (state.filter) detail.querySelector(`[data-filter="${state.filter}"]`)?.click();
      if (state.expanded) detail.querySelectorAll("details").forEach((el,i)=>el.open=state.expanded[i]);
      if (target) {
        const foldout = target.closest("details");
        if (foldout && !state.expanded) foldout.open = true;
        if (state.match) highlight(target,state.match);
        target.classList.add("wk-found");
        if (state.scroll == null) (target.querySelector("mark") || target).scrollIntoView({block:"center",behavior:"instant"});
      }
    }
    if (state.scroll != null) detail.scrollTop = state.scroll;
  }

  listen(nav, "click", event => {
    const button = event.target.closest("[data-sec]");
    if (button) show({id:button.dataset.sec});
  });
  listen(select, "change", () => show({id:select.value}));
  listen(home, "click", () => show({id:"home"}));
  listen(back, "click", () => { if (history.length) show(history.pop(),false); });
  listen(detail, "click", event => {
    const link = event.target.closest("[data-wk-go],[data-res],#wk-next");
    if (!link) return;
    if (link.id === "wk-next") return addResults();
    if (link.dataset.res) {
      const row = results[Number(link.dataset.index)];
      show({id:row.page.id, position:row.position, target:row.target, match:current.query});
    } else show({id:link.dataset.wkGo, target:link.dataset.target});
  });
  function searchNow() {
    const query = search.value;
    if (fold(query)) show({query},!!current.id);
    else if (!current.id && history.length) show(history.pop(),false);
  }
  listen(search, "compositionstart", () => clearTimeout(timer));
  listen(search, "input", event => {
    clearTimeout(timer);
    if (!event.isComposing) timer = setTimeout(searchNow, 130);
  });
  listen(search, "compositionend", searchNow);
  window.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    } else if (event.key === "Enter" || event.key === " ") {
      event.stopImmediatePropagation();
      if (event.key === "Enter" && event.target === search && fold(search.value)) {
        if (current.query !== search.value) searchNow();
        detail.querySelector("[data-res]")?.click();
      }
    }
  }, {capture:true, signal:listeners.signal});
  listen(get("close"), "click", close);
  show({id:pages.has(initial) ? initial : "home"});
  return () => {
    listeners.abort();
    clearTimeout(timer);
    detail.replaceChildren();
    nav.replaceChildren();
    return lastPage;
  };
}
