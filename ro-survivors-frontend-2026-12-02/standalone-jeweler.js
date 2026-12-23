/** Local transactions for the existing jeweler UI. Equipped jewels live in
 * inventory[].jewels; the quantities in stash.jewels are loose jewels only. */
export class StandaloneJewelerError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "StandaloneJewelerError";
    this.code = code;
  }
}

/** The most gems one batch can craft. */
export const MAX_CRAFT_COUNT = 9999;

export function createStandaloneJeweler({
  readStash,
  writeStash,
  parseJewel,
  jewelKey,
  canCraftJewel,
  rules,
  random = Math.random,
  errorMessage,
}) {
  for (const dependency of [
    readStash,
    writeStash,
    parseJewel,
    jewelKey,
    canCraftJewel,
    random,
  ]) {
    if (typeof dependency !== "function") {
      throw new TypeError("The standalone jeweler requires synchronous adapters.");
    }
  }

  const safeAmount = (value) => Number.isSafeInteger(value) && value >= 0;
  const craftDust = rules?.craftDust;
  const craftKafra = rules?.craftKafra;
  const craftWeights = [...(rules?.craftWeights ?? [])];
  const breakDust = [...(rules?.breakDust ?? [])];
  const totalWeight = craftWeights.reduce((sum, weight) => sum + weight, 0);
  if (
    !safeAmount(craftDust) ||
    !safeAmount(craftKafra) ||
    craftWeights.length !== 5 ||
    craftWeights.some((weight) => !Number.isFinite(weight) || weight < 0) ||
    !Number.isFinite(totalWeight) ||
    totalWeight <= 0 ||
    breakDust.length !== 5 ||
    breakDust.some((amount) => !safeAmount(amount))
  ) {
    throw new TypeError("Invalid standalone jeweler rules.");
  }

  let busy = false;
  const fail = (code) => {
    const messages = {
      invalid: "This jewel transaction is invalid.",
      missing: "You no longer have the materials needed for this transaction.",
      overflow: "This transaction exceeds the supported inventory amount.",
      busy: "Another jewel transaction is already in progress.",
    };
    throw new StandaloneJewelerError(
      code,
      errorMessage?.(code) ?? messages[code],
    );
  };
  const checkedAmount = (value) => {
    if (!safeAmount(value)) fail("invalid");
    return value;
  };
  const checkedSum = (left, right) => {
    const result = left + right;
    if (!safeAmount(result)) fail("overflow");
    return result;
  };
  const checkedJewel = (key) => {
    if (typeof key !== "string") fail("invalid");
    const jewel = parseJewel(key);
    if (
      !jewel ||
      !Number.isInteger(jewel.quality) ||
      jewel.quality < 0 ||
      jewel.quality >= breakDust.length ||
      jewelKey(jewel) !== key
    ) {
      fail("invalid");
    }
    return jewel;
  };
  const transact = (prepare) => {
    if (busy) fail("busy");
    busy = true;
    try {
      const stash = readStash();
      if (!stash || typeof stash !== "object" || Array.isArray(stash)) {
        fail("invalid");
      }
      const loose = stash.jewels ?? {};
      if (!loose || typeof loose !== "object" || Array.isArray(loose)) {
        fail("invalid");
      }
      const { next, result } = prepare(stash, loose);
      // All validation finishes before the sole persistence call. Never mutate
      // the source stash or any inventory[].jewels arrays while preparing it.
      writeStash(next);
      return result;
    } finally {
      busy = false;
    }
  };

  // A batch is one transaction: every gem rolls its own quality, and the whole
  // cost and all the gems are saved together or not at all.
  const craftMany = (spec, characterId, count) => {
    if (!Number.isInteger(count) || count < 1 || count > MAX_CRAFT_COUNT) fail("invalid");
    return transact((stash, loose) => {
      if (typeof spec !== "string") fail("invalid");
      const recipe = checkedJewel(`${spec}.0`);
      // The save parser also accepts retired gems. Only current recipes may
      // be crafted; legacy jewels can still be broken into dust.
      if (!canCraftJewel(recipe, characterId)) fail("invalid");
      const dust = checkedAmount(stash.dust ?? 0);
      const kafra = checkedAmount(stash.kafra ?? 0);
      if (dust < craftDust * count || kafra < craftKafra * count) fail("missing");

      const jewels = { ...loose };
      const keys = [];
      for (let made = 0; made < count; made++) {
        const roll = random();
        if (!Number.isFinite(roll) || roll < 0 || roll >= 1) fail("invalid");
        const target = roll * totalWeight;
        let quality = 0;
        let cumulative = craftWeights[0];
        while (quality < craftWeights.length - 1 && target >= cumulative) {
          cumulative += craftWeights[++quality];
        }
        const key = jewelKey({ ...recipe, quality });
        checkedJewel(key);
        jewels[key] = checkedSum(checkedAmount(jewels[key] ?? 0), 1);
        keys.push(key);
      }
      return {
        next: {
          ...stash,
          dust: dust - craftDust * count,
          kafra: kafra - craftKafra * count,
          jewels,
        },
        result: keys,
      };
    });
  };

  return {
    craft(spec, characterId) {
      return craftMany(spec, characterId, 1)[0];
    },

    craftMany,

    breakJewels(selections) {
      return transact((stash, loose) => {
        if (!Array.isArray(selections) || selections.length === 0) {
          fail("invalid");
        }
        const quantities = new Map();
        for (const selection of selections) {
          if (!Array.isArray(selection) || selection.length !== 2) {
            fail("invalid");
          }
          const [key, count] = selection;
          checkedJewel(key);
          if (!Number.isSafeInteger(count) || count <= 0) fail("invalid");
          quantities.set(key, checkedSum(quantities.get(key) ?? 0, count));
        }

        let gained = 0;
        for (const [key, count] of quantities) {
          if (checkedAmount(loose[key] ?? 0) < count) fail("missing");
          const reward = breakDust[checkedJewel(key).quality] * count;
          if (!safeAmount(reward)) fail("overflow");
          gained = checkedSum(gained, reward);
        }
        const dust = checkedSum(checkedAmount(stash.dust ?? 0), gained);
        const jewels = { ...loose };
        for (const [key, count] of quantities) {
          const remaining = jewels[key] - count;
          if (remaining) jewels[key] = remaining;
          else delete jewels[key];
        }
        return { next: { ...stash, dust, jewels }, result: gained };
      });
    },
  };
}
