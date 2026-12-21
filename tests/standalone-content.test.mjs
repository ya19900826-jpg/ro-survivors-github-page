import test from "node:test";
import assert from "node:assert/strict";
import {
  createStandaloneCollectionStore, showStandaloneCollection,
  STANDALONE_GEAR_IDS, STANDALONE_CARD_IDS,
} from "../ro-survivors-frontend-2026-12-02/standalone-content.js";

const bonus = { apply(stats, multiplier) { stats.armor += multiplier; }, text() { return "+1 armor"; } };

function fixture(overrides = {}, initial = {}) {
  let account = {
    kafra: 10_000, inventory: [{ uid: "existing", itemId: 2301, cards: [], jewels: ["g.str.4"] }],
    cards: { 4003: 2, 4001: 1 }, materials: { 1010: 3 }, jewels: { "g.str.4": 1 }, dust: 50,
    ...initial,
  };
  const hero = { id: "hero", job: "swordsman", look: { gender: "m", cloth: 0 }, equipped: { armor: "existing" } };
  let current = hero, standalone = true, commits = 0, serial = 0;
  const pets = { poring: { intimacy: 999 } }, dyes = new Set(["Blood Savage"]);
  const gearDefinitions = Object.fromEntries(STANDALONE_GEAR_IDS.map((id) => [id,
    { id, slot: "armor", bonuses: [bonus] }]));
  gearDefinitions[1913] = { id: 1913, slot: "weapon", wtype: "악기", gender: "m", bonuses: [bonus] };
  const cardDefinitions = Object.fromEntries(STANDALONE_CARD_IDS.map((id) => [id, { id, bonuses: [bonus] }]));
  const adapters = {
    isStandalone: () => standalone,
    getCharacter: (id) => id === "hero" ? current : null,
    getStash: () => account,
    saveStash: (next) => { account = next; commits++; },
    gearDefinitions, cardDefinitions,
    canEquip: () => true,
    cardSlots: (_id, quality) => { assert.equal(quality, 0); return 2; },
    makeItem: (id, slots) => ({ uid: `new-${++serial}`, itemId: id, cards: Array(slots).fill(null) }),
    gearSellPrice: () => 20,
    cardSellPrice: () => 150,
    ...overrides,
  };
  return {
    store: createStandaloneCollectionStore(adapters), adapters, hero, pets, dyes,
    read: () => account, replace: (next) => { account = next; }, commits: () => commits,
    setCharacter: (next) => { current = next; }, setStandalone: (next) => { standalone = next; },
  };
}
const fails = (fn, code) => assert.throws(fn, (error) => error.code === code);

test("only the reviewed gear and five cards are offered, without pet or dye claim APIs", () => {
  assert.equal(STANDALONE_GEAR_IDS.length, 63);
  assert.equal(new Set(STANDALONE_GEAR_IDS).size, 63);
  assert.deepEqual(STANDALONE_CARD_IDS, [4003, 4007, 4085, 4143, 4144]);
  const f = fixture();
  for (const id of [1801, 1413, 1530, 2357, 2410, 2629, 2630, 7619, 7620, 1101, "5038", NaN]) {
    fails(() => f.store.buyGear("hero", id), "invalid");
  }
  for (const id of [4147, 4001, "4003", -1]) fails(() => f.store.buyCard("hero", id), "invalid");
  assert.equal(typeof f.store.claimPet, "undefined");
  assert.equal(typeof f.store.claimDye, "undefined");
  assert.equal("pet" in f.store.catalog("hero"), false);
  assert.equal("dyes" in f.store.catalog("hero"), false);
  assert.deepEqual(Object.keys(f.store).sort(), ["buyCard", "buyGear", "catalog"]);
  assert.equal(f.commits(), 0);
});

test("gear purchase makes one immutable fresh commit at 5x sale price, with no equip change", () => {
  const f = fixture();
  const original = f.read(), before = structuredClone(original), look = structuredClone(f.hero);
  const result = f.store.buyGear("hero", 5038);
  assert.equal(result.price, 100);
  assert.equal(f.read().kafra, 9900);
  assert.deepEqual(result.item, {
    itemId: 5038, quality: 0, tier: 1, affixes: [], cards: [null, null], uid: "new-1", isNew: true,
  });
  assert.deepEqual(f.read().inventory, [...before.inventory, result.item]);
  for (const key of ["cards", "materials", "jewels", "dust"]) assert.deepEqual(f.read()[key], before[key]);
  assert.deepEqual(original, before);
  assert.deepEqual(f.hero, look);
  assert.equal(f.commits(), 1);
});

test("card purchase charges 2x its sale price and preserves gear, sockets and unrelated keys", () => {
  const f = fixture(), original = f.read(), before = structuredClone(original);
  assert.equal(f.store.buyCard("hero", 4003).price, 300);
  assert.equal(f.read().kafra, 9700);
  assert.deepEqual(f.read().cards, { 4003: 3, 4001: 1 });
  assert.deepEqual(f.read().inventory, before.inventory);
  assert.deepEqual(f.read().jewels, before.jewels);
  assert.deepEqual(f.read().materials, before.materials);
  assert.deepEqual(original, before);
  assert.equal(f.commits(), 1);
});

test("both paid categories have a 60 point floor", () => {
  const f = fixture({ gearSellPrice: () => 0, cardSellPrice: () => 1 });
  assert.equal(f.store.buyGear("hero", 5038).price, 60);
  assert.equal(f.store.buyCard("hero", 4003).price, 60);
  assert.equal(f.read().kafra, 9880);
});

test("browsing grants nothing, and purchases reread the wallet rather than trusting a displayed offer", () => {
  const f = fixture();
  assert.equal(f.store.catalog("hero").gear.length, 63);
  assert.equal(f.commits(), 0);
  f.replace({ ...f.read(), kafra: 99, cards: { 4003: 20 } });
  fails(() => f.store.buyGear("hero", 5038), "funds");
  assert.equal(f.commits(), 0);
  f.replace({ ...f.read(), kafra: 400 });
  f.store.buyCard("hero", 4003);
  assert.equal(f.read().cards[4003], 21);
  assert.equal(f.read().kafra, 100);
});

test("mode, character and equip restrictions are checked again when buying", () => {
  const f = fixture();
  f.store.catalog("hero");
  f.setStandalone(false);
  for (const action of [() => f.store.buyGear("hero", 5038), () => f.store.buyCard("hero", 4003)]) {
    fails(action, "standalone");
  }
  f.setStandalone(true);
  fails(() => f.store.buyGear("missing", 5038), "character");
  f.setCharacter({ ...f.hero, id: "other" });
  fails(() => f.store.buyCard("hero", 4003), "character");
  f.setCharacter({ ...f.hero, look: { gender: "f" } });
  assert(!f.store.catalog("hero").gear.some((offer) => offer.id === 1913));
  fails(() => f.store.buyGear("hero", 1913), "unavailable");
  const noEquip = fixture({ canEquip: () => false });
  assert.deepEqual(noEquip.store.catalog("hero").gear, []);
  fails(() => noEquip.store.buyGear("hero", 5038), "unavailable");
  assert.equal(f.commits(), 0);
});

test("incomplete registry entries cannot be purchased or offered", () => {
  const f = fixture();
  delete f.adapters.gearDefinitions[5038];
  f.adapters.gearDefinitions[1913] = { slot: "weapon", bonuses: [bonus] };
  f.adapters.cardDefinitions[4144] = { bonuses: [{ text: () => "missing apply" }] };
  fails(() => f.store.buyGear("hero", 5038), "unavailable");
  fails(() => f.store.buyGear("hero", 1913), "unavailable");
  fails(() => f.store.buyCard("hero", 4144), "unavailable");
  const catalog = f.store.catalog("hero");
  assert(!catalog.gear.some((offer) => [5038, 1913].includes(offer.id)));
  assert(!catalog.cards.some((offer) => offer.id === 4144));
});

test("unsafe balances, prices, quantities and malformed item factories never save", () => {
  for (const kafra of [NaN, Infinity, -1, 1.2, Number.MAX_SAFE_INTEGER + 1]) {
    const f = fixture({}, { kafra });
    fails(() => f.store.buyGear("hero", 5038), "invalid");
    assert.equal(f.commits(), 0);
  }
  for (const sell of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER]) {
    const f = fixture({ gearSellPrice: () => sell, cardSellPrice: () => sell });
    fails(() => f.store.buyGear("hero", 5038), "overflow");
    fails(() => f.store.buyCard("hero", 4003), "overflow");
    assert.equal(f.commits(), 0);
  }
  for (const count of [-1, 1.5, Number.MAX_SAFE_INTEGER]) {
    const f = fixture({}, { cards: { 4003: count } });
    fails(() => f.store.buyCard("hero", 4003), "overflow");
    assert.equal(f.commits(), 0);
  }
  for (const generated of [null, { uid: "" }, { uid: "existing" }]) {
    const f = fixture({ makeItem: () => generated });
    fails(() => f.store.buyGear("hero", 5038), "invalid");
    assert.equal(f.commits(), 0);
  }
  const badSlots = fixture({ cardSlots: () => 100 });
  fails(() => badSlots.store.buyGear("hero", 5038), "invalid");
});

test("item factory cannot sneak high quality, affixes, ownership or fitted cards into a purchase", () => {
  const f = fixture({ makeItem: () => ({ uid: "forged", quality: 5, tier: 3, cards: [4144],
    owner: "other", jewels: ["g.str.4"], affixes: [{ stat: "str", value: 999 }] }) });
  const { item } = f.store.buyGear("hero", 5038);
  assert.deepEqual(item, { uid: "forged", itemId: 5038, quality: 0, tier: 1,
    affixes: [], cards: [null, null], isNew: true });
});

test("reentrant callbacks cannot start a second transaction", () => {
  let store, writes = 0;
  const f = fixture({ saveStash: () => {
    writes++;
    fails(() => store.buyCard("hero", 4003), "busy");
    fails(() => store.buyGear("hero", 5038), "busy");
  } });
  store = f.store;
  store.buyGear("hero", 5038);
  assert.equal(writes, 1);
});

test("a failed save leaves its input unchanged and releases the reentrancy lock", () => {
  let failSave = true;
  const f = fixture({ saveStash: () => { if (failSave) throw new Error("disk full"); } });
  const before = structuredClone(f.read());
  assert.throws(() => f.store.buyCard("hero", 4003), /disk full/);
  assert.deepEqual(f.read(), before);
  failSave = false;
  assert.doesNotThrow(() => f.store.buyCard("hero", 4003));
});

test("shop browsing and purchases preserve previously owned dyes, pets and the character look", () => {
  const f = fixture({}, { dyes: ["Bronze Sentry", "Black Guard", "Shadow"] });
  const before = structuredClone(f.read()), hero = structuredClone(f.hero);
  f.pets.dark_snake_lord = { intimacy: 910, at: 1, name: "Existing snake pet" };
  const petsBefore = structuredClone(f.pets);
  const dyesBefore = [...f.dyes];
  f.store.catalog("hero");
  assert.equal(f.commits(), 0);
  f.store.buyGear("hero", 5038);
  f.store.buyCard("hero", 4003);
  assert.deepEqual([...f.dyes], dyesBefore);
  assert.deepEqual(f.read().dyes, before.dyes);
  assert.deepEqual(f.pets, petsBefore);
  assert.deepEqual(f.hero, hero);
  assert.equal(f.read().kafra, before.kafra - 400);
  assert.equal(f.commits(), 2);
});

test("synchronous adapter contract rejects async item factories", () => {
  const f = fixture({ makeItem: async () => ({ uid: "async" }) });
  fails(() => f.store.buyGear("hero", 5038), "invalid");
  assert.equal(f.commits(), 0);
});

function dialogFixture(f, presentation = {}) {
  let latest, categories = [], purchases = [], input, removed = 0;
  const wrapper = { remove() { removed++; } };
  const root = {
    querySelectorAll: (selector) => selector === "[data-sc-category]" ? categories
      : selector === "[data-sc-buy]" ? purchases : [],
    querySelector: (selector) => selector === ".standalone-collection" ? wrapper : input,
  };
  let backs = 0;
  const view = showStandaloneCollection({
    characterId: "hero", onBack: () => { backs++; }, ...f.adapters,
    translate: (...args) => { assert.equal(args.length, 5); return args[2]; },
    itemName: (id) => id === 5038 ? '<img src=x onerror="bad()">' : `Item ${id}`,
    cardName: (id) => `Card <${id}>`, itemIcon: () => 'x" onerror="bad()',
    cardIcon: () => "card.png", getDialogRoot: () => root,
    showDialog: (title, html, options) => {
      latest = { title, html, options };
      categories = [...html.matchAll(/data-sc-category="([^"]+)"/g)]
        .map((match) => ({ dataset: { scCategory: match[1] } }));
      purchases = [...html.matchAll(/data-sc-buy="([^"]+)"/g)]
        .map((match) => ({ dataset: { scBuy: match[1] } }));
      input = html.includes("data-sc-search") ? { value: "", selectionStart: 0, focus() {}, setSelectionRange() {} } : null;
    },
    ...presentation,
  });
  return { view, latest: () => latest, category: (id) => categories.find((entry) => entry.dataset.scCategory === id),
    purchase: (id) => purchases.find((entry) => entry.dataset.scBuy === String(id)), input: () => input,
    backs: () => backs, removed: () => removed };
}

test("collection contents own their scrolling wrapper and image/text row layouts, and Back cleans up", () => {
  const f = fixture(), dialog = dialogFixture(f);
  assert(dialog.latest().html.startsWith('<div class="standalone-collection">'));
  assert(dialog.latest().html.includes('class="ore-row sc-item-row"'));
  const textOnly = dialogFixture(f, { itemIcon: () => "" });
  assert(textOnly.latest().html.includes('class="ore-row sc-item-row sc-item-row--text"'));
  assert(!textOnly.latest().html.includes("<img"));
  dialog.latest().options[0].run();
  assert.equal(dialog.removed(), 1);
  assert.equal(dialog.backs(), 1);
});

test("existing-dialog UI escapes names, attributes and searches; its purchase and back controls work", () => {
  const f = fixture(), dialog = dialogFixture(f);
  assert.equal(dialog.latest().title, "收藏商店");
  assert.equal(dialog.category("pet"), undefined);
  assert.equal(dialog.category("dye"), undefined);
  assert(!dialog.latest().html.includes("免費領取"));
  assert(!dialog.latest().html.includes("dark_snake_lord"));
  assert(dialog.latest().html.includes("&lt;img src=x onerror=&quot;bad()&quot;&gt;"));
  assert(dialog.latest().html.includes('src="x&quot; onerror=&quot;bad()"'));
  assert(!dialog.latest().html.includes('<img src=x onerror="bad()">'));
  dialog.input().value = "5038";
  dialog.input().selectionStart = 4;
  dialog.input().oninput();
  assert(dialog.purchase(5038));
  assert.equal(dialog.purchase(5038).onclick instanceof Function, true);
  dialog.purchase(5038).onclick();
  assert.equal(f.read().inventory.length, 2);
  assert(dialog.latest().html.includes("已加入收藏。"));
  dialog.category("card").onclick();
  assert(dialog.latest().html.includes("Card &lt;4003&gt;"));
  dialog.purchase(4003).onclick();
  assert.equal(f.read().cards[4003], 3);
  const staleButton = dialog.purchase(4003);
  dialog.latest().options[0].run();
  assert.equal(dialog.backs(), 1);
  const count = f.commits();
  dialog.view.close();
  staleButton.onclick();
  assert.equal(f.commits(), count);
});

test("the dialog reports a stale unaffordable offer without modifying the account", () => {
  const f = fixture(), dialog = dialogFixture(f);
  f.replace({ ...f.read(), kafra: 0 });
  dialog.purchase(5038).onclick();
  assert(dialog.latest().html.includes("卡普拉點數不足。"));
  assert.equal(f.commits(), 0);
});

test("wiki section lists collection-only gear, skipping stage drops, with equippable jobs", async () => {
  const { createStandaloneWikiSection } = await import("../ro-survivors-frontend-2026-12-02/standalone-content.js");
  const gearDefinitions = {
    13301: { id: 13301, slot: "weapon", wtype: "수리검", jobs: ["ninja"] },
    1950: { id: 1950, slot: "weapon", wtype: "채찍", jobs: ["bard"], gender: "f" },
    1901: { id: 1901, slot: "weapon", wtype: "악기", jobs: ["bard"], gender: "m" },
    1124: { id: 1124, slot: "head_top" },
    2299: { id: 2299, slot: "armor" },
  };
  const section = createStandaloneWikiSection({
    translate: (_es, en) => en,
    gearDefinitions,
    itemName: (id) => `Item <${id}>`,
    itemIcon: (id) => `icon-${id}.png`,
    canEquip: (character, definition) => (!definition.jobs || definition.jobs.includes(character.job))
      && (!definition.gender || definition.gender === character.look.gender),
    droppedIds: () => new Set([2299]),
    jobs: () => [{ key: "ninja", name: "Ninja" }, { key: "thief", name: "Thief" },
      { key: "bard", job: { id: "bard" }, name: "Bard" }, { key: "dancer", job: { id: "bard" }, name: "Dancer" }],
    weaponTypeName: (wtype) => (wtype === "수리검" ? "Huuma" : null),
    slotName: (slot) => slot,
    image: (src) => `<img src="${src}">`,
    banner: (title) => `<banner>${title}</banner>`,
    paragraph: (text) => `<p>${text}</p>`,
    box: (title, body) => `<box>${title}${body}</box>`,
  });
  const html = section.render();
  assert.match(html, /Huuma/);
  assert.match(html, /Item &lt;13301&gt;/);
  assert.match(html, /<small>Ninja<\/small>/);
  assert.match(html, /Item &lt;1950&gt;<\/b><small>Dancer<\/small>/);
  assert.match(html, /Item &lt;1901&gt;<\/b><small>Bard<\/small>/);
  assert.match(html, /All jobs/);
  assert.doesNotMatch(html, /Item &lt;2299&gt;/);
});
