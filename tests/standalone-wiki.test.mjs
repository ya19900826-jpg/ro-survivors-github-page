import assert from "node:assert/strict";
import test from "node:test";
import { findWikiMatches, fold } from "../ro-survivors-frontend-2026-12-02/standalone-wiki.js";

function entry(title, body = "", position = 1) {
  return { title, heading:fold(title), key:fold(title + " " + body), position };
}

test("wiki search prioritizes names over references, retaining duplicates in different chapters", () => {
  const skill = entry("螺旋擊刺"), job = entry("騎士領主","螺旋擊刺"), extra = entry("螺旋擊刺 Deity");
  const second = entry("螺旋擊刺","第二條路線");
  const index = [job, extra, skill, second];
  assert.deepEqual(findWikiMatches(index," 螺旋擊刺 "),[skill,second,extra,job]);
  assert.deepEqual(findWikiMatches(index,"刺  領主"),[job]);
  assert.deepEqual(findWikiMatches(index,"刺"),[extra,skill,second,job]);
  assert.deepEqual(findWikiMatches(index," \t "),[]);
});

test("stage names precede matching achievements without hiding them or outranking an exact match", () => {
  const achievement = { ...entry("古城騎士團 1 樓","首次通關"), page:{id:"more"} };
  const stage = { ...entry("古城騎士團 1 樓","GS 580"), page:{id:"stages"} };
  const exact = entry("古城");
  const rows = [achievement,stage,exact];
  assert.deepEqual(findWikiMatches(rows,"古城騎士團 1 樓"),[stage,achievement]);
  assert.deepEqual(findWikiMatches(rows,"古城"),[exact,stage,achievement]);
  assert.deepEqual(findWikiMatches(rows,"首次通關"),[achievement]);
});

test("wiki search handles localized names, full-width text and literal punctuation", () => {
  const rows = [entry("Glást Heim","GS 460"),entry("卡片 [獎品]")];
  for (const query of ["glast","GLaST  ＧＳ","４６０ heim"]) {
    assert.deepEqual(findWikiMatches(rows,query),[rows[0]]);
  }
  assert.deepEqual(findWikiMatches(rows,"[獎"),[rows[1]]);
  assert.deepEqual(findWikiMatches(rows,".*"),[]);
});
