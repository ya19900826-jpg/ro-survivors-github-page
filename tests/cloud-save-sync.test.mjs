import assert from "node:assert/strict";
import {test} from "node:test";
import {createCheckpointBudget, progressDigest, reconcileProgress, recoverUpload, uploadReceipt} from "../ro-survivors-frontend-2026-12-02/cloud-save-sync.js";

test("important changes can upload back to back while sustained drops stay below the save limit", () => {
  const budget = createCheckpointBudget();
  for (let i = 0; i < 8; i++) {
    assert.equal(budget.delay(0), 0);
    budget.sent(0);
  }
  assert.equal(budget.delay(0), 2000);
  assert.equal(budget.delay(1500), 500);
  let count = 8;
  for (let time = 2000; time < 60000; time += 100) {
    if (budget.delay(time)) continue;
    budget.sent(time);
    count++;
  }
  assert.equal(count, 37);
  assert.equal(budget.delay(90000), 0);
});

test("progress identity ignores JSON object order and keeps array order", async () => {
  const a = {chars: [{id: "one", level: 12}, {id: "two", level: 3}], account: {kafra: 5}};
  const reordered = {account: {kafra: 5}, chars: [{level: 12, id: "one"}, {level: 3, id: "two"}]};
  assert.equal(await progressDigest(a), await progressDigest(reordered));
  assert.notEqual(await progressDigest(a), await progressDigest({...a, chars: [...a.chars].reverse()}));
});

test("only local changes against a verified cloud version upload automatically", () => {
  const owner = "player";
  const base = {owner, revision: "r1", digest: "saved"};
  const oldCloud = {revision: "r1", digest: "saved"};
  const newCloud = {revision: "r2", digest: "new"};
  const decide = fields => reconcileProgress({owner, base, local: "saved", cloud: oldCloud, hasLocal: true, ...fields});
  assert.equal(decide({}), "adopt");
  assert.equal(decide({local: "local"}), "upload");
  assert.equal(decide({local: "empty", hasLocal: false}), "restore");
  assert.equal(decide({local: "shared", legacy: true}), "restore");
  assert.equal(decide({legacy: true}), "adopt");
  assert.equal(decide({cloud: newCloud}), "restore");
  assert.equal(decide({cloud: newCloud, local: "local"}), "restore");
  assert.equal(decide({cloud: newCloud, local: "new"}), "adopt");
  assert.equal(decide({base: null, cloud: newCloud, local: "fresh", hasLocal: false}), "restore");
  assert.equal(decide({base: null, cloud: newCloud}), "restore");
  assert.equal(decide({base: null, cloud: null}), "upload");
  assert.equal(decide({base: null, cloud: null, hasLocal: false}), "idle");
  assert.equal(decide({owner: "different", local: "local"}), "restore");
  assert.equal(decide({cloud: null}), "missing");
  assert.equal(decide({owner: "different", cloud: null}), "missing");
});

test("a lost response advances only the verified checkpoint, including on first upload", async () => {
  const owner = "player", lease = "lease";
  const cloud = {revision: "r2", digest: "checkpoint", uploadId: "attempt"};
  for (const base of [null, {owner, revision: "r1", digest: "previous"}]) {
    const receipt = await uploadReceipt({owner, lease, revision: base?.revision,
      uploadId: cloud.uploadId, digest: cloud.digest});
    const recovered = await recoverUpload({owner, lease, base, receipt, cloud});
    assert.deepEqual(recovered, {owner, revision: "r2", digest: "checkpoint"});
    const decide = local => reconcileProgress({owner, base: recovered, local, cloud, hasLocal: true});
    assert.equal(decide("checkpoint"), "adopt");
    assert.equal(decide("later"), "upload");
  }
});

test("a different upload, progress, account, lease or base cannot authorize an upload", async () => {
  const owner = "player", lease = "lease";
  const base = {owner, revision: "r1", digest: "previous"};
  const cloud = {revision: "r2", digest: "checkpoint", uploadId: "attempt"};
  const receipt = await uploadReceipt({owner, lease, revision: base.revision,
    uploadId: cloud.uploadId, digest: cloud.digest});
  for (const override of [
    {receipt: null}, {cloud: null}, {cloud: {...cloud, uploadId: undefined}},
    {cloud: {...cloud, uploadId: "independent"}}, {cloud: {...cloud, digest: "other progress"}},
    {owner: "other", base: {...base, owner: "other"}}, {base: {...base, owner: "other"}},
    {lease: "new lease after takeover", cloud: {...cloud, revision: "restored"}},
    {base: null}, {base: {...base, revision: "new base"}},
  ]) {
    const input = {owner, lease, base, receipt, cloud, ...override};
    const recovered = await recoverUpload(input);
    assert.equal(recovered, null);
    assert.equal(reconcileProgress({...input, local: "local", hasLocal: true}), input.cloud ? "restore" : "missing");
  }
});
