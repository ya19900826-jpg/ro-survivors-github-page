import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { localizedAdminGift } from "../ro-survivors-frontend-2026-12-02/standalone-support-mail.js";
import { uiText } from "../ro-survivors-frontend-2026-12-02/standalone-pt-br.js";
import { partyErrorText } from "../ro-survivors-frontend-2026-12-02/standalone-party-client.js";
import { extensions } from "../ro-survivors-frontend-2026-12-02/extensions/index.js";

const root = new URL("../ro-survivors-frontend-2026-12-02/", import.meta.url);
const release = JSON.parse(readFileSync(new URL("release.json", root)));

test("Brazilian release notes retain the original order, badges and item counts", async t => {
  const news = await import(new URL("standalone-news.js?localized", root));
  const tags = { 新增: "Novo", 調整: "Ajuste", 改善: "Melhoria", 修正: "Correção" };
  for (const entry of [release, ...release.history]) {
    const changes = entry.translations?.["pt-BR"];
    if (!changes) continue; // Later releases may initially ship in one language.
    assert.equal(changes.length, entry.changes.length, entry.version);
    changes.forEach((line, index) => {
      const tag = entry.changes[index].match(/^\[([^\]]+)\]/)?.[1];
      if (tag) assert.ok(line.startsWith(`[${tags[tag]}] `), line);
      assert.doesNotMatch(line, /\p{Script=Han}/u);
    });
  }
  const current = [release, ...release.history].find(entry => entry.version === "2.6.0");
  const fixture = { ...current, history: [
    { version: "older", date: current.date, changes: ["one", "two"], translations: { "pt-BR": ["um", ""] } },
    { version: "legacy", changes: ["Original"] },
  ] };
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: () => fixture }));
  const original = await news.loadStandaloneReleaseNotes();
  const pt = news.standaloneReleaseNotes("pt-BR");
  assert.match(pt, /^## 2\.6\.0 — 22\/12\/2026\n\n### Novidades/);
  assert.match(pt, /Ilusão das Trevas.*610.*Zealotus/);
  assert.match(pt, /- um\n- two/);
  assert.match(pt, /- Original/);
  assert.equal(news.standaloneTodayReleases().length, 2);
  assert.equal(news.standaloneReleaseNotes("zh-TW"), original);
  assert.equal(news.standaloneReleaseNotes("en"), original);
});

test("only the published admin gift is translated and its links and reward are unchanged", () => {
  const invite = "https://discord.gg/XMHsHVp2Vf";
  const row = Object.freeze({ from_admin: true, subject: "謝謝你陪我們冒險！",
    reply: ["冒險者，你好！", "", "隨信送上黑暗之王卡片一張。按下「領取獎勵」就能收下，這張卡片可以鑲嵌在鞋子上。",
      invite, "https://example.org/untrusted", "其他內容"].join("\r\n"),
    reward: Object.freeze({4168:1}), id: "gift", claimed_at: "2026-12-21" });
  const pt = localizedAdminGift(row, "pt-BR");
  assert.match(pt.subject, /Obrigado/);
  assert.match(pt.reply, /^Olá, aventureiro!\n\n.*Carta Senhor das Trevas.*calçados/);
  assert.deepEqual(pt.reply.split("\n").slice(-3), [invite, "https://example.org/untrusted", "其他內容"]);
  assert.equal(pt.reward, row.reward);
  assert.equal(pt.claimed_at, row.claimed_at);
  assert.equal(pt.id, row.id);
  assert.equal(localizedAdminGift(row, "zh-TW"), row);
  for (const other of [{...row, from_admin:false}, {...row, subject:"Other"}, {...row, reward:{}}]) {
    assert.equal(localizedAdminGift(other, "pt-BR"), other);
  }
});

test("UI uses the selected locale, preserves player names and falls back on unknown keys", t => {
  const original = globalThis.document;
  t.after(() => { if (original) globalThis.document = original; else delete globalThis.document; });
  globalThis.document = { documentElement: { lang: "pt-BR" } };
  assert.equal(extensions.translate("pt-BR", "今日更新"), "Novidades de hoje");
  assert.equal(uiText("回到隊友身邊"), "Voltar para o grupo");
  assert.equal(uiText("選擇玩家 {0}", "組隊 $& {0}"), "Selecionar 組隊 $& {0}");
  assert.equal(uiText("unknown"), "unknown");
  assert.match(partyErrorText("shared_boss_full"), /chefe mundial/);
  document.documentElement.lang = "zh-TW";
  assert.equal(uiText("選擇玩家 {0}", "Alice"), "選擇玩家 Alice");
  assert.match(partyErrorText("shared_boss_full"), /世界王/);
});

test("advanced classes, including both performers, have Brazilian names and descriptions", async () => {
  const { glastAdvancement } = await import(new URL("standalone-glast-heim-story.js", root));
  const { advancedSkillsFor } = await import(new URL("standalone-advanced-skills.js", root));
  const seen = new Set();
  for (const job of ["knight", "crusader", "wizard", "sage", "hunter", "bard", "priest",
    "monk", "assassin", "rogue", "blacksmith", "alchemist"]) {
    for (const gender of job === "bard" ? ["m", "f"] : ["m"]) {
      const character = { job, look: { gender } };
      const advancement = glastAdvancement(character);
      assert.ok(advancement.pt);
      for (const skill of advancedSkillsFor({ ...character, advancedJob: advancement.id })) {
        seen.add(skill.id);
        assert.ok(skill.name[2]?.trim(), skill.id);
        assert.ok(skill.description[2]?.trim(), skill.id);
        assert.doesNotMatch(skill.name[2] + skill.description[2], /\p{Script=Han}/u);
      }
    }
  }
  assert.ok(seen.size >= 73);
});

test("2.7.0 includes all four pt-BR notes and both projectile speed bonuses", () => {
  const entry = [release, ...release.history].find(item => item.version === "2.7.0");
  const notes = entry.translations["pt-BR"];
  assert.equal(notes.length, 4);
  assert.match(notes[0], /Defesa do Acampamento Goblin/);
  assert.match(notes[1], /15%.*45%/);
  assert.match(notes[2], /Progresso não salvo.*Tentar de novo/);
  assert.match(notes[3], /fim da batalha/);
});

test("expedition labels follow the locale without changing the raid data", async t => {
  const { ABYSS_LEVELS, ABYSS_FLOORS } = await import(new URL("standalone-abyss-lake.js", root));
  const { raidJobHint, raidTankOption } = await import(new URL("standalone-dark-lord-raid.js", root));
  const original = globalThis.document;
  t.after(() => { if (original) globalThis.document = original; else delete globalThis.document; });
  globalThis.document = { documentElement: { lang: "pt-BR" } };
  assert.deepEqual(ABYSS_LEVELS.map(level => uiText(level.name)), ["Fácil", "Normal", "Difícil"]);
  for (const level of ABYSS_LEVELS) assert.match(uiText(level.note), /dificuldade para 5 jogadores/);
  for (const floor of ABYSS_FLOORS) assert.match(uiText(floor.title), /Lago do Abismo/);
  assert.match(raidTankOption(), /Postura de tanque/);
  assert.match(raidJobHint({ job: "knight" }), /Provocar/);
  document.documentElement.lang = "zh-TW";
  assert.match(raidTankOption(), /坦克姿態/);
  assert.equal(uiText(ABYSS_LEVELS[0].name), "簡單");
});

test("2.8.0 and 2.7.0 keep their own Brazilian notes when shown on the same day", async t => {
  const entries = [release, ...release.history];
  const versions = ["2.8.0", "2.7.0"].map(version => entries.find(entry => entry.version === version));
  const [current, previous] = versions;
  assert.equal(current.date, previous.date);
  assert.equal(current.translations["pt-BR"].length, 7);
  assert.match(current.translations["pt-BR"][0], /Lago do Abismo/);
  assert.match(current.translations["pt-BR"][1], /Postura de tanque.*15%.*20%/);
  assert.match(current.translations["pt-BR"][3], /31 habilidades.*50%.*Guerra de Clãs/);
  assert.match(previous.translations["pt-BR"][0], /Defesa do Acampamento Goblin/);
  const news = await import(new URL("standalone-news.js?same-day-pt-br", root));
  const fixture = { ...current, history: [previous] };
  t.mock.method(globalThis, "fetch", async () => ({ ok: true, json: () => fixture }));
  await news.loadStandaloneReleaseNotes();
  const notes = news.standaloneReleaseNotes("pt-BR");
  assert.doesNotMatch(notes, /\p{Script=Han}/u);
  assert.equal(news.standaloneTodayReleases().length, 2);
  assert.match(notes, /2\.8\.0.*Lago do Abismo.*2\.7\.0.*Defesa do Acampamento Goblin/s);
});
