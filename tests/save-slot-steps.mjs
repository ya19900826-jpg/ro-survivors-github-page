import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {accountSlot} from "../ro-survivors-frontend-2026-12-02/save-slots.js";

const chars = "ro-survivors.characters.v1";
const stash = "ro-survivors.account.v1";
const nameOf = row => row?.save.data[chars][0]?.name;
const password = "Test-123";

export async function verifySaveSlots({base, startDevice, authKey, character, storedName}) {
  const make = (name, kafra) => ({
    format: "ro-survivors-save", version: 1, exportedAt: new Date().toISOString(),
    data: {[chars]: [character("same-id", name)], [stash]: {inventory: [], kafra}},
  });
  const head = () => ({revision: randomUUID(), updated_at: new Date().toISOString()});
  const player = (email, save) => ({
    id: randomUUID(), email, token: randomUUID(), lease: randomUUID(),
    row: save ? {...head(), save} : null, history: [], writes: [],
  });
  const alice = player("alice@example.test", make("AliceHero", 430));
  const bob = player("bob@example.test", null);
  const empty = player("fresh@example.test", null);
  const players = [alice, bob, empty];
  const page = await startDevice(base, {width: 390, height: 740}, null, true, {});
  page.setDefaultTimeout(12000);
  await page.route("**/cloud-test/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const name = url.pathname.split("/").pop();
    const args = request.postDataJSON();
    if (name === "token") {
      const account = players.find(p => p.email === args.email);
      assert.ok(account);
      return route.fulfill({json: {access_token: account.token, refresh_token: randomUUID(), expires_in: 3600,
        user: {email: account.email, id: account.id, aud: "authenticated", app_metadata: {}, user_metadata: {}}}});
    }
    const headers = await request.allHeaders();
    const account = players.find(p => "Bearer " + p.token === headers.authorization);
    assert.ok(account, "authenticated request");
    const {row, lease} = account;
    if (name === "logout") return route.fulfill({status: 204});
    if (name === "ro_player_profiles" || name === "ro_cloud_saves") {
      assert.equal(url.searchParams.get("owner_id"), "eq." + account.id);
      return route.fulfill({json: name === "ro_player_profiles" || !row ? [] : [row]});
    }
    if (name === "ro_cloud_claim") return route.fulfill({json: {lease_id: lease,
      head: row && {revision: row.revision, updated_at: row.updated_at}}});
    assert.equal(args.p_lease, lease);
    if (name === "ro_cloud_release") return route.fulfill({json: true});
    assert.ok(["ro_cloud_commit", "ro_cloud_replace"].includes(name));
    if ((row?.revision ?? null) !== args.p_revision) return route.fulfill({json: {conflict: true}});
    if (name === "ro_cloud_replace") account.history.push(row);
    const next = head();
    account.row = {...next, save: args.p_save};
    account.writes.push(nameOf(account.row));
    return route.fulfill({json: next});
  });

  const login = page.locator("#sp-login-panel");
  const dialog = page.locator("#cloud-save");
  const slots = page.locator("#charselect:not(.hidden)");
  const open = async () => {
    await page.locator("#save-cloud").click();
    await dialog.getByRole("button", {name: "登出", exact: true}).waitFor();
  };
  const signIn = async account => {
    await page.locator("#sp-login-tab").click();
    await login.locator("input[name=email]").fill(account.email);
    await login.locator("input[name=password]").fill(password);
    await login.locator("input[name=password]").press("Enter");
    await slots.waitFor();
  };
  const logout = async () => {
    await open();
    await dialog.getByRole("button", {name:"登出", exact:true}).click();
    await dialog.locator("input[name=email]").waitFor();
    await page.locator("#cloud-save-close").click();
    await page.locator("#slots").getByText("GuestHero").waitFor();
    await page.locator("#pb-exit").click();
  };
  const importLocal = async save => {
    await page.locator("#save-import-file").setInputFiles({
      name:"save.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(save)),
    });
    await page.locator("#npc-options .primary").click();
    await page.locator("#npc-text").filter({hasText:"存檔已匯入"}).waitFor();
    await page.locator("#npc-options button:first-of-type").click();
  };
  const guest = make("GuestHero", 100);
  await page.locator("#sp-guest-tab").click();
  await page.locator("#sp-play").click();
  await importLocal(guest);
  await page.locator("#pb-exit").click();
  // Simulate a pending import left behind by the previous shared-save version.
  await page.evaluate(key => localStorage.setItem(key, crypto.randomUUID()), authKey(base) + ":progress:import");
  await signIn(alice);
  assert.equal(await storedName(page), "AliceHero");
  assert.equal(nameOf(alice.row), "AliceHero");
  await page.locator("#slots").getByText("AliceHero").waitFor();
  await page.locator("#pb-exit").click();
  await page.locator("#sp-guest-tab").click();
  await page.locator("#sp-play").click();
  await slots.waitFor();
  assert.equal(await storedName(page), "GuestHero");
  assert.equal(await page.locator("#pb-name").textContent(), "訪客");
  await page.reload({waitUntil: "domcontentloaded"});
  await page.locator("#sp-play.ready").click({timeout:60000});
  assert.equal(await storedName(page), "GuestHero");
  await page.locator("#pb-exit").click();
  await page.locator("#sp-login-tab").click();
  await slots.waitFor();
  assert.equal(await storedName(page), "AliceHero");
  await logout();
  await signIn(bob);
  assert.equal(await storedName(page), undefined, "new accounts never silently claim guest progress");
  assert.equal(bob.row, null);
  await page.locator("#btn-create").click();
  await page.locator("#cc-name").fill("BobHero");
  await page.locator("#cc-ok").click();
  await page.locator("#slots").getByText("BobHero").waitFor();
  await open();
  const transfer = dialog.getByRole("button", {name: "轉移訪客進度", exact:true});
  const confirm = dialog.getByRole("button", {name: "確認複製並取代"});
  await transfer.click();
  await dialog.getByText(/GuestHero/).waitFor();
  await dialog.getByText(/BobHero/).waitFor();
  await dialog.getByText(/bob@example.test/).waitFor();
  assert.equal(await dialog.locator("#cloud-save-status").textContent(), "");
  assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  if (process.env.SAVE_SCREENSHOTS) await page.screenshot({path:"test-results/guest-transfer.png"});
  await dialog.getByRole("button", {name:"取消",exact:true}).click();
  assert.equal(nameOf(bob.row), "BobHero");
  await transfer.click();
  await page.evaluate(async key => (await import("./save-storage.js")).progressStorage.setItem(key,JSON.stringify({kafra:101,inventory:[]})),stash);
  await confirm.click();
  await dialog.getByText(/本機進度已變更/).waitFor();
  assert.equal(nameOf(bob.row), "BobHero");
  await transfer.click();
  await confirm.click();
  await dialog.getByText(/訪客原檔已保留/).waitFor();
  assert.equal(nameOf(bob.row), "GuestHero");
  assert.equal(nameOf(bob.history[0]), "BobHero");
  assert.equal(bob.row.save.data[stash].kafra, 101);
  assert.equal(await storedName(page), "GuestHero");
  await page.locator("#cloud-save-close").click();
  await page.locator("#save-history").click();
  await page.locator(".save-history-row").getByText(/BobHero/).first().waitFor();
  await page.locator("#npc-options button").first().click();
  // An unconfirmed file import belongs to Bob, not to the guest or Alice.
  await importLocal(make("BobPending", 222));
  await page.locator("#charselect .cloud-sync-status").filter({hasText:/已匯入本機/}).waitFor();
  await logout();
  assert.equal(nameOf(bob.row), "GuestHero");
  await signIn(alice);
  assert.equal(await storedName(page), "AliceHero");
  assert.equal(nameOf(alice.row), "AliceHero");
  assert.ok(alice.writes.every(name => name === "AliceHero"));
  await page.locator("#save-history").click();
  await page.locator("#save-history-backup:enabled").waitFor();
  assert.doesNotMatch(await page.locator("#npc-text").innerText(), /BobHero|GuestHero/);
  await page.locator("#npc-options button").first().click();
  const prefixes = ["", ...[alice, bob].map(p => accountSlot(authKey(base), p.id))];
  assert.deepEqual(await page.evaluate(async ({prefixes,stash}) => {
    const {progressStorage} = await import("./save-storage.js");
    return prefixes.map(prefix => JSON.parse(progressStorage.getItem(prefix + stash)).kafra);
  }, {prefixes, stash}), [101,430,222]);
  assert.ok(await page.evaluate(prefix => !!localStorage.getItem(prefix + "progress:import"), prefixes[2]));
  await open();
  await transfer.click();
  alice.row = {...head(), save: make("OtherDevice", 777)};
  await confirm.click();
  await dialog.getByText(/另一台裝置已更新備份/).waitFor();
  assert.equal(nameOf(alice.row), "OtherDevice");
  assert.equal(await storedName(page), "AliceHero");
  assert.equal(alice.history.length, 0);
  await dialog.getByRole("button", {name:"登出",exact:true}).click();
  await dialog.locator("input[name=email]").waitFor();
  await page.locator("#cloud-save-close").click();
  await page.locator("#pb-exit").click();
  await signIn(empty);
  assert.equal(empty.row, null);
  await open();
  await transfer.click();
  await dialog.getByText(/fresh@example.test/).waitFor();
  await confirm.click();
  await dialog.getByText(/訪客原檔已保留/).waitFor();
  assert.equal(nameOf(empty.row), "GuestHero");
  assert.equal(empty.row.save.data[stash].kafra, 101);
  await page.locator("#cloud-save-close").click();
  await logout();
  await page.locator("#sp-login-tab").click();
  await login.locator("input[name=email]").fill(bob.email);
  await login.locator("input[name=password]").fill(password);
  await login.locator("input[name=password]").press("Enter");
  await login.getByText(/已匯入本機/).waitFor();
  assert.equal(await storedName(page), "BobPending");
  assert.equal(nameOf(bob.row), "GuestHero");
  assert.ok(await login.getByRole("button", {name:"開始遊玩"}).isDisabled());
  await page.locator("#sp-guest-tab").click();
  await page.locator("#sp-play").click();
  await slots.waitFor();
  assert.equal(await storedName(page), "GuestHero");
  await page.context().close();
}
