import assert from "node:assert/strict";

export async function verifyInventoryEquip(page) {
  await page.evaluate(() => {
    const t = window.__roTest, hero = t.make("assassin", "inventory-assassin");
    const add = (uid, id, card) => {
      const item = { ...t.Lh(id, t.ig(id, 4)), uid, quality: 4, tier: 3, affixes: [] };
      if (card) item.cards[0] = card;
      hero.inventory.push(item);
      return uid;
    };
    hero.equipped = {
      acc1: add("left", 2609), acc2: add("right", 2608, 4079),
      weapon: add("main", 1207), shield: add("off", 1216, 4115),
    };
    add("ring", 2607);
    add("dagger", 1219);
    add("sword", 1105);
    add("shield", 2104, 4322);
    add("katar", 1252);
    t.io(hero);
    t.LG(hero.id, { onBack() {} });
  });
  const inventory = page.locator('#charpanel [data-tab="inv"]');
  const openShields = async () => {
    await page.locator('#charpanel [data-tab="cos"]').click();
    await page.locator('#cp-cos-filters [data-s="shield"]').click();
  };
  const filter = id => page.locator(`#cp-inv-filters [data-f="${id}"]`);
  const cell = uid => page.locator(`#cp-inventory [data-uid="${uid}"]`);
  const targets = () => page.locator("#cp-inv-detail [data-equip-slot]").evaluateAll(
    buttons => buttons.map(button => button.dataset.equipSlot));
  const equip = slot => page.locator(`#cp-inv-detail [data-equip-slot="${slot}"]`).click();
  const transfer = page.locator("#npc-dialog:not(.hidden) #npc-options .primary");
  const state = () => page.evaluate(() => {
    const hero = window.__roTest.st("inventory-assassin");
    const cards = uid => hero.inventory.find(item => item.uid === uid).cards.filter(Boolean);
    return { ...hero.equipped, ring: cards("ring"), dagger: cards("dagger"), shieldCards: cards("shield") };
  });

  await inventory.click();
  await filter("acc").click();
  await cell("ring").click();
  assert.deepEqual(await targets(), ["acc1", "acc2"]);
  await equip("acc2");
  await transfer.click();
  assert.deepEqual(await state(), {
    acc1: "left", acc2: "ring", weapon: "main", shield: "off", ring: [4079], dagger: [], shieldCards: [4322],
  });
  assert.deepEqual(await targets(), [], "the same item cannot be worn twice");
  await cell("right").click();
  await equip("acc1");
  assert.equal((await state()).acc1, "right");

  await filter("shield").click();
  assert.equal(Number(await filter("shield").locator("small").innerText()), await page.locator("#cp-inventory [data-uid]").count());
  for (const uid of ["dagger", "sword", "shield"]) assert.equal(await cell(uid).count(), 1, uid);
  assert.equal(await cell("katar").count(), 0, "a two-handed weapon cannot go in the off hand");
  await cell("dagger").click();
  assert.deepEqual(await targets(), ["weapon", "shield"]);
  await equip("shield");
  await page.locator("#npc-options button").first().click();
  assert.equal((await state()).shield, "off", "cancelling the transfer leaves both weapons in place");
  await equip("shield");
  await transfer.click();
  assert.deepEqual(await state(), {
    acc1: "right", acc2: "ring", weapon: "main", shield: "dagger", ring: [4079], dagger: [4115], shieldCards: [4322],
  });
  await cell("shield").click();
  assert.deepEqual(await targets(), ["shield"]);
  await equip("shield");
  assert.equal((await state()).shield, "shield");
  await openShields();
  await page.locator("#cp-cos-shield-eye").click();
  await inventory.click();
  await cell("sword").click();
  await equip("shield");
  assert.deepEqual((await state()).shieldCards, [4322], "a shield card stays on its shield");
  assert.equal((await state()).shield, "sword");
  assert.deepEqual(await page.evaluate(() => {
    const t = window.__roTest;
    const gear = t.Qs(t.st("inventory-assassin"));
    return [gear.offhand, gear.hideShield];
  }), [1105, true], "hiding shields keeps the off-hand sword visible");

  await filter("weapon").click();
  await cell("off").click();
  await equip("weapon");
  assert.equal((await state()).weapon, "off");
  assert.equal((await state()).shield, "sword");
  await cell("katar").click();
  assert.deepEqual(await targets(), ["weapon"]);
  await equip("weapon");
  assert.equal((await state()).shield, undefined);
  await cell("main").click();
  await equip("weapon");
  await cell("off").click();
  await equip("shield");
  assert.equal((await state()).weapon, "main");
  assert.equal((await state()).shield, "off", "the Weapons category can fill an empty off hand");
  await page.locator("#cp-back").click();

  await page.evaluate(() => {
    const t = window.__roTest;
    t.LG(t.make("swordsman", "inventory-swordsman").id, { onBack() {} });
  });
  await inventory.click();
  await filter("shield").click();
  assert.equal(await cell("sword").count(), 0);
  await cell("shield").click();
  await equip("shield");
  await openShields();
  assert.equal(await page.locator("#cp-cos-shield-eye").getAttribute("aria-checked"), "true",
    "another character shows the same shield by default");
  await inventory.click();
  await filter("weapon").click();
  await cell("sword").click();
  assert.deepEqual(await targets(), ["weapon"]);
  await cell("off").click();
  assert.deepEqual(await targets(), [], "another character has this weapon equipped");
  await cell("katar").click();
  assert.deepEqual(await targets(), []);
  await page.locator("#cp-back").click();
  return { accessories: true, dualWield: true, cardTransfer: true, jobRestrictions: true };
}
