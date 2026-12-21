import assert from "node:assert/strict";

export async function verifyPyramidPlayerContinuity(page) {
  const result = await page.evaluate(async () => {
    const t = window.__roTest, originalCharacter = structuredClone(t.st("browser-test"));
    const originalAccount = structuredClone(t.Pt()), originalAchievements = structuredClone(t.achievements());
    const {progressStorage} = await import("./save-storage.js");
    const runKey = "ro-survivors.run.v1.browser-test", originalRun = progressStorage.getItem(runKey);
    let w;
    const prepare = async (saved, bank = 1) => {
      t.close();
      await t.start(saved ? t.st("browser-test") : t.make("knight"), saved, { ...t.An, bank }, "pyramid");
      w = t.getWorld(); await w.world3d.whenReady();
      w.god = true; w.bossArena = true; w.walk.updateFlow(w.player.x, w.player.y);
    };
    const round = value => Math.round(value * 1e8) / 1e8;
    const state = () => {
      const left = value => round(Math.max(0, value - w.time));
      return { buffs: [...w.buffs].filter(([, buff]) => buff.until > w.time).map(([key, buff]) => ({ key, value: buff.value,
        remaining: buff.until === Infinity ? null : left(buff.until), total: buff.total,
        charges: !!buff.charges, stacks: buff.stacks ?? 0 })).sort((a, b) => a.key.localeCompare(b.key)),
        hidden: left(w.hiddenUntil), hideTotal: w.hiddenUntil > w.time ? w.hideTotal : 0,
        charge: left(w.chargeUntil), chargeLevel: w.chargeUntil > w.time ? w.chargeLevel : 0,
        fire: left(w.fireUntil), shield: left(w.pickShieldUntil),
        weapon: w.weapons.filter(weapon => weapon.id === "bash").map(weapon => ({ id: weapon.id,
          timer: round(Math.max(0, weapon.timer)), total: round(weapon.cdTotal), casts: weapon.casts, waiting: weapon.waiting })) };
    };
    const choices = [];
    try {
      await prepare(); w.addWeapon("bash");
      w.weapons.find(weapon => weapon.id === "bash").startCooldown(w);
      w.addBuff("speed", .5, 5, "concentration", 2);
      w.addBuff("slow", .25, 4, "decrease_agi");
      w.addChargeBuff("fervor", 3, "holy_smite", 5, 3); w.spendBuff("fervor");
      w.hidePlayer(6); w.chargeWeapon(2, 8); w.igniteWeapon(7); w.pickShield(1.5);
      for (let i = 0; i < 5; i++) w.tick(.05);
      const before = state(), initial = JSON.parse(JSON.stringify(w.snapshot())), resumes = [];
      for (let i = 0; i < 3; i++) {
        await prepare(i ? JSON.parse(JSON.stringify(w.snapshot())) : initial);
        resumes.push(state());
      }
      w.god = false; w.hp = w.stats.maxHp;
      const fullHp = w.hp;
      w.hurtPlayer(10, undefined, true);
      const shieldProtected = w.hp === fullHp;
      for (let i = 0; i < 40; i++) w.tick(.05);
      const activeTimer = w.weapons.find(weapon => weapon.id === "bash").timer;
      const vulnerableHp = w.hp; w.hurtPlayer(10, undefined, true);
      const shieldExpired = w.hp < vulnerableHp;
      w.spendBuff("fervor");
      await prepare(JSON.parse(JSON.stringify(w.snapshot())));
      const chargeAfterUse = w.buffValue("fervor");
      w.spendBuff("fervor");
      for (let i = 0; i < 180; i++) w.tick(.05);
      const expired = state();
      await prepare(JSON.parse(JSON.stringify(w.snapshot())));
      const expiredResume = state();
      const old = structuredClone(initial); delete old.pyramidPlayer;
      await prepare(old);
      const legacy = { speed: w.buffValue("speed"), charges: w.buffValue("fervor") };

      for (const { manual, bank, pending } of [{ manual: false, bank: 1, pending: 0 },
        { manual: true, bank: 1, pending: 0 }, { manual: true, bank: 0, pending: 1 }]) {
        await prepare(undefined, bank); w.addWeapon("bash"); w.level = t.skillDeityMinimum; w.recomputeStats();
        w.pendingLevelUps = pending;
        if (manual) w.openSkillDeity(); else w.askSkillDeity();
        const offered = w.skillDeitySkills(), snapshots = [];
        for (let i = 0; i < 2; i++) {
          await prepare(JSON.parse(JSON.stringify(w.snapshot())));
          snapshots.push({ state: w.state, pending: w.skillDeityPending, skills: w.skillDeitySkills(),
            visible: !document.getElementById("picker").classList.contains("hidden") });
        }
        const button = document.querySelector("#pk-cards .pk-slot:not([aria-hidden='true']) .pk-card[data-i='0']");
        if (!button) throw Error("Restored Deity choice is missing its card");
        // Respect the picker's entrance lock and delayed confirmation. Repeated
        // clicks must still commit one choice when the real UI becomes ready.
        for (let i = 0; i < 40 && !w.runItems.slots.has("skill"); i++) {
          button.click(); button.click();
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        const chosen = { item: w.runItems.slots.get("skill")?.item, state: w.state, pending: w.skillDeityPending,
          marker: w.snapshot().pyramidPlayer.deityOpen };
        const pendingAfterDeity = w.pendingLevelUps;
        if (pending) {
          for (let i = 0; i < 40 && w.pendingLevelUps; i++) {
            const card = document.querySelector("#pk-cards .pk-slot:not([aria-hidden='true']) .pk-card[data-i='0']");
            card?.click(); await new Promise(resolve => setTimeout(resolve, 100));
          }
        }
        const pendingAfterUpgrade = w.pendingLevelUps;
        await prepare(JSON.parse(JSON.stringify(w.snapshot())));
        choices.push({ manual, bank, pending, pendingAfterDeity, pendingAfterUpgrade, offered, snapshots, chosen,
          resumed: { item: w.runItems.slots.get("skill")?.item, state: w.state, needs: w.needsSkillDeity() } });
      }

      // An unlocked Deity must not replace a pending ordinary level/chest menu.
      const menus = [];
      for (const kind of ["level", "chest"]) {
        await prepare(); w.addWeapon("bash"); w.level = t.skillDeityMinimum; w.recomputeStats();
        if (kind === "level") w.pendingLevelUps = 1;
        else {
          w.zeny = 1000; w.dropPickup("chest", w.player.x, w.player.y, 0);
          w.tryOpenChest(w.pickups.at(-1));
        }
        w.pressBank();
        const hand = JSON.parse(JSON.stringify(w.hand)), money = w.zeny;
        await prepare(JSON.parse(JSON.stringify(w.snapshot())));
        menus.push({ kind, hand, restored: w.hand, state: w.state, money, restoredMoney: w.zeny });
      }
      return { before, resumes, shieldProtected, shieldExpired, activeTimer, chargeAfterUse,
        expired, expiredResume, legacy, choices, menus };
    } finally {
      t.close(); t.hideGameover();
      if (originalCharacter) t.io(originalCharacter);
      t.Yo(originalAccount); t.saveAchievements(originalAchievements);
      if (originalRun === null) progressStorage.removeItem(runKey); else progressStorage.setItem(runKey, originalRun);
    }
  });
  for (const state of result.resumes) assert.deepEqual(state, result.before);
  assert.ok(result.shieldProtected && result.shieldExpired);
  assert.ok(Math.abs(result.activeTimer - (result.before.weapon[0].timer - 2)) < 1e-6);
  assert.equal(result.chargeAfterUse, 1);
  assert.deepEqual(result.expiredResume, result.expired, "expired player buffs or spent charges restarted");
  assert.deepEqual(result.legacy, { speed: 0, charges: 0 });
  for (const choice of result.choices) {
    for (const saved of choice.snapshots) {
      assert.equal(saved.state, "levelup"); assert.ok(saved.pending && saved.visible);
      assert.deepEqual(saved.skills, choice.offered);
    }
    assert.deepEqual(choice.chosen, { item: choice.offered[0], state: choice.pending ? "levelup" : "playing", pending: false, marker: false });
    assert.equal(choice.pendingAfterDeity, choice.pending);
    assert.equal(choice.pendingAfterUpgrade, 0);
    assert.deepEqual(choice.resumed, { item: choice.offered[0], state: "playing", needs: false });
  }
  for (const menu of result.menus) {
    assert.equal(menu.state, "levelup");
    assert.deepEqual(menu.restored, menu.hand, `${menu.kind} choices changed after resume`);
    assert.equal(menu.restoredMoney, menu.money, "resume charged for the chest again");
  }
  return result;
}
