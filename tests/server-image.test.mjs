// The battle service image copies single files from the frontend. An import that
// is missing there only fails once deployed, so check the whole chain here.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, matchesGlob, normalize } from "node:path";
import { fileURLToPath } from "node:url";

test("every file the battle service imports is copied into its image", () => {
  const root = fileURLToPath(new URL("..", import.meta.url)), docker = readFileSync(join(root, "server/Dockerfile"), "utf8");
  const copied = docker.split("\n").filter(line => line.startsWith("COPY ")).flatMap(line => line.split(/\s+/).slice(1, -1));
  const included = file => copied.some(source => source.endsWith("/") ? file.startsWith(source) : source === file || matchesGlob(file, source));
  // .dockerignore hides everything it does not re-include, and COPY then fails.
  const allowed = readFileSync(join(root, ".dockerignore"), "utf8").split("\n").filter(line => line.startsWith("!")).map(line => line.slice(1));
  const sent = file => allowed.some(rule => rule === file || matchesGlob(file, rule));
  const seen = new Set(), queue = ["server/party-server.mjs"];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    assert.ok(included(file), `${file} is not in server/Dockerfile`);
    assert.ok(sent(file), `${file} is hidden by .dockerignore`);
    for (const [, from] of readFileSync(join(root, file), "utf8").matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
      const next = normalize(join(dirname(file), from));
      if (existsSync(join(root, next))) queue.push(next);
    }
  }
  assert.ok(seen.has("ro-survivors-frontend-2026-12-02/standalone-world-boss-arena-protocol.js"));
});
