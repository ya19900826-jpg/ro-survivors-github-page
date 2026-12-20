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

test("wiki search handles localized names, full-width text and literal punctuation", () => {
  const rows = [entry("Glást Heim","GS 460"),entry("卡片 [獎品]")];
  for (const query of ["glast","GLaST  ＧＳ","４６０ heim"]) {
    assert.deepEqual(findWikiMatches(rows,query),[rows[0]]);
  }
  assert.deepEqual(findWikiMatches(rows,"[獎"),[rows[1]]);
  assert.deepEqual(findWikiMatches(rows,".*"),[]);
});
