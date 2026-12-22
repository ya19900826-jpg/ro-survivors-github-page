import test from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {isCustomAsset,localGameTree} from "../scripts/game-content.mjs";

// Not part of test:ci: forks run that suite with their own files in place.
test("the shared project ships no custom artwork, so fork merges never conflict there",()=>{
  const paths=localGameTree(fileURLToPath(new URL("../",import.meta.url))).map(entry=>entry.path);
  assert.deepEqual(paths.filter(isCustomAsset),[]);
});
