import assert from "node:assert/strict";

// Win the MVP's 1% egg roll, resume with the egg still on the ground, then hatch
// Zealotus and take her on an expedition through the normal screens.
export async function verifyZealotusPet(page, output) {
  const bare = await page.evaluate(async () => {
    const t = window.prison;
    t.cl();
    for (const id of ["gameover", "npc-dialog", "levelup"]) if (document.getElementById(id)) t.close(id);
    const game = await t.enter();
    const stats = { damage: game.stats.damageMult, crit: game.stats.critMult };
    t.cardRoll = 1;
    t.eggRoll = .009999;
    game.forceKill(game.spawnEnemy("zealotus", 1, false, { x: game.player.x + 150, y: game.player.y }));
    const save = JSON.parse(JSON.stringify(game.snapshot()));
    if (save.pickups.filter(p => p.kind === "egg" && p.ref === 9026).length !== 1) throw Error("Missing Zealotus Egg");
    t.cl();
    const resumed = await t.enter(save), egg = resumed.pickups.find(p => p.kind === "egg" && p.ref === 9026);
    if (!egg || !resumed.noEgg.has("zealotus")) throw Error("Egg or drop lock lost");
    resumed.state = "paused";
    resumed.collect(egg);
    egg.dead = true;
    if (!resumed.runEggs.includes(9026) || t.pets().pets.zealotus) throw Error("Incorrect hatch timing");
    t.settle(true);
    if (t.pets().pets.zealotus?.intimacy !== 250) throw Error("Zealotus did not hatch");
    t.cl();
    for (const id of ["gameover", "npc-dialog", "levelup", "drop-reveal"]) if (document.getElementById(id)) t.close(id);
    t.panel("cells");
    return stats;
  });
  await page.locator('#charpanel [data-tab="pets"]').click();
  await page.locator('#cp-pets [data-pet="zealotus"]').click();
  const detail = page.locator("#cp-pet-detail");
  assert.equal(await detail.locator(".eq-info > span.muted").textContent(), "牠的蛋由艾斯恩魔女掉落（古城監獄 2 樓）。");
  await detail.locator(".pet-portrait img").evaluate(img => img.decode());
  assert.ok(await detail.locator(".pet-portrait img").evaluate(img =>
    img.getAttribute("src") === window.prison.portrait("zealotus_pet", 1.5)));
  await detail.locator("[data-pet-use]").click();
  await page.screenshot({ path: output + "zealotus-pet.png", animations: "disabled" });

  const pet = await page.evaluate(async bare => {
    window.prison.close("charpanel");
    const t = window.prison, percent = n => Math.round(n * 1e4) / 100;
    async function bonus() {
      const game = await t.enter();
      return { game, gained: [percent(game.stats.damageMult - bare.damage), percent(game.stats.critMult - bare.crit)] };
    }
    const neutral = (await bonus()).gained;
    t.cl();
    t.awardIntimacy("zealotus", (910 - 250) * 5, []);
    const { game, gained: loyal } = await bonus();
    game.spawn = () => {};
    const start = game.pet?.x;
    game.player.x += 130;
    for (let i = 0; i < 20; i++) game.tick(.05);
    game.state = "paused";
    game.renderWorld();
    return { id: t.st("cells").pet, name: t.petName("zealotus"), egg: t.itemName(9026), neutral, loyal,
      texts: t.petTexts("zealotus", 1), owned: game.noEgg.has("zealotus"), height: game.pet?.sprite.texture.height,
      follows: game.pet?.x > start + 80 && Math.hypot(game.player.x - game.pet.x, game.player.y - game.pet.y) < 65 };
  }, bare);
  await page.screenshot({ path: output + "zealotus-follower.png" });
  assert.ok(pet.height > 50);
  delete pet.height;
  assert.deepEqual(pet, { id: "zealotus", name: "艾斯恩魔女", egg: "艾斯恩魔女寵物蛋", neutral: [2, 2.5], loyal: [4, 5],
    texts: ["+4% 傷害", "+5% 爆擊傷害"], owned: true, follows: true });
}
