// PostgreSQL JSONB may reorder object properties. Array order is progress.
export async function progressDigest(data) {
  const json = JSON.stringify(data, (_, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(json));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function sameProgress(left, right) {
  return left.size === right.size && [...left].every(([key, value]) => right.get(key) === value);
}

// Allow a short burst of sales, upgrades or drops. Sustained play uses 30
// writes/minute, leaving room under the 48/minute limit for handoff and exit.
export function createCheckpointBudget() {
  const interval = 2000;
  const capacity = 8 * interval;
  let credit = capacity, updated = 0;
  function refill(now) {
    credit = Math.min(capacity, credit + Math.max(0, now - updated));
    updated = now;
  }
  return {
    delay(now) {
      refill(now);
      return Math.max(0, interval - credit);
    },
    sent(now) {
      refill(now);
      credit = Math.max(0, credit - interval);
    },
  };
}

// A history restore can replay a complete save, including its upload ID.
// Bind the receipt to the original play lease without storing the token.
export function uploadReceipt({owner, lease, revision, uploadId, digest}) {
  return progressDigest([owner, lease, revision ?? null, uploadId, digest]);
}

// Only a fresh read of the exact attempted write can establish a new base.
export async function recoverUpload({owner, lease, base, receipt, cloud}) {
  if (!receipt || !cloud?.uploadId || !cloud.revision || !cloud.digest ||
      cloud.revision === base?.revision || (base && base.owner !== owner)) return null;
  const {revision, uploadId, digest} = cloud;
  const expected = await uploadReceipt({owner, lease, revision: base?.revision, uploadId, digest});
  return receipt === expected ? {owner, revision, digest} : null;
}

export function reconcileProgress({owner, base, local, cloud, hasLocal, legacy = false}) {
  if (!cloud) {
    if (!hasLocal) return "idle";
    // An existing account whose last cloud save disappeared is not a first upload.
    return base ? "missing" : "upload";
  }
  if (local === cloud.digest) return "adopt";
  // Only an unchanged, verified cloud version can accept local changes.
  // The old shared slot could also have been edited by a guest.
  if (hasLocal && !legacy && base?.owner === owner &&
      base.revision === cloud.revision && base.digest === cloud.digest) return "upload";
  return "restore";
}
