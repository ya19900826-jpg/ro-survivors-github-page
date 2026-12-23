// Keeps accelerated solo battles playable on slow phones.
//
// Batching: one rendered frame can need several fixed battle steps. Movement,
// collisions, damage and drops still run on every step. Monster sprites, effect
// layers, the camera and the weather are drawn once, after the last step.
//
// Pace levels: when a touch device stays slow at 2× or 3×, cap the frame rate and
// the render resolution one level at a time. The player's settings are never
// written, and they apply again at 1× or after the battle.

// fps 0 keeps the player's own cap.
export const PACE_LEVELS = Object.freeze([
  { fps: 0, resolution: Infinity },
  { fps: 30, resolution: 1 },
  { fps: 30, resolution: 0.75 },
  { fps: 20, resolution: 0.6 },
].map(Object.freeze));
const LEVEL_KEY = "ro-mod-speed-level";
const WARMUP_MS = 2000;
const SLOW_SECONDS = 2;

export function createBattlePace({ enabled = true, isTouch = () => true, storage = null } = {}) {
  const effects = new Set();
  let rain = null;
  let level = 0, active = false, elapsed = 0, frames = 0, slow = 0, warmup = 0;
  try {
    const saved = Number(storage?.getItem(LEVEL_KEY));
    if (PACE_LEVELS[saved]) level = saved;
  } catch { /* Storage may be blocked. Start from the player's settings. */ }

  // Shared and replayed battles keep the original update order.
  const supports = world => enabled && !(world.coop || world.standaloneParty || world.guildWar ||
    world.wbRun || world.pvp || world.deterministic);

  function restart() {
    elapsed = frames = slow = warmup = 0;
  }
  function setActive(value) {
    if (active === value) return;
    active = value;
    restart();
    pace.notify?.();
  }

  const pace = {
    batching: false,
    notify: null, // Set by the settings module; re-applies the resolution.
    supports,
    get level() { return active ? level : 0; },
    get cap() { return active ? PACE_LEVELS[level].fps : 0; },
    resolution: value => active ? Math.min(value, PACE_LEVELS[level].resolution) : value,

    // Advance only the timers of Monster.updateView. flush() draws the result.
    advanceEnemy(enemy, ms, now, fleeMs, fleeSpeed, dieMs) {
      enemy.stateTime += ms;
      const { sprite, def } = enemy;
      if (!(enemy.freezeUntil > now) && enemy.stunUntil <= now && enemy.sleepUntil <= now) {
        // Boss animations play sounds on specific frames, so they need every step.
        if (sprite.playSounds) sprite.update(ms);
        else sprite.time += ms * sprite.speed;
      }
      if (enemy.flash > 0) enemy.flash -= ms;
      if (enemy.state === "dead") {
        if (def.flee) {
          enemy.x += enemy.faceX * fleeSpeed * (ms / 1e3);
          enemy.y += enemy.faceY * fleeSpeed * (ms / 1e3);
          if (enemy.stateTime / fleeMs > 1) enemy.removed = true;
        } else if (enemy.stateTime / dieMs > 1.2) enemy.removed = true;
      } else if (def.fuse) {
        const ratio = Math.min(1, (now - enemy.bornAt) / def.fuse.secs);
        enemy.fusePhase += ms / 1e3 * (1 + 9 * ratio * ratio);
      }
      for (const overlay of enemy.overlays.values()) if (overlay.visible) overlay.update(ms);
    },
    // Both return true when the drawing is deferred to flush().
    deferEffect(effect, frame) {
      if (!pace.batching) return false;
      effect.pendingFrame = frame;
      effects.add(effect);
      return true;
    },
    deferRain(ambience, seconds, width, height) {
      if (!pace.batching) return false;
      const total = rain?.ambience === ambience ? rain.seconds + seconds : seconds;
      rain = { ambience, seconds: total, width, height };
      return true;
    },
    // Draw the state after the last step without advancing any timer.
    flush(world) {
      pace.batching = false;
      for (const enemy of world.enemies) enemy.updateView(0, world.time);
      for (const effect of effects) {
        if (effect.view.destroyed) continue;
        effect.data.layers.forEach((layer, index) => {
          const sprite = effect.sprites[index];
          if (sprite && !sprite.destroyed) effect.pose(sprite, layer.keys, effect.pendingFrame, layer.tex);
        });
      }
      effects.clear();
      const weather = rain;
      rain = null;
      if (weather && !weather.ambience.view.destroyed) {
        weather.ambience.drawRain(weather.seconds, weather.width, weather.height);
      }
    },

    // Called once per rendered frame. Returns the frame cap to use, 0 for none.
    frame(base, world, speed, ms) {
      setActive(!!world && speed > 1 && world.state !== "over" && isTouch() && supports(world));
      if (!active) return base;
      const cap = pace.cap;
      const limit = cap && base > 0 ? Math.min(base, cap) : cap || base;
      if (world.state !== "playing" || globalThis.document?.hidden || world.world3d.loading ||
          !(ms > 0 && ms < 1000)) {
        elapsed = frames = warmup = 0;
        return limit;
      }
      // Ignore the start of a battle and the moment after picking a card.
      if ((warmup += ms) < WARMUP_MS) return limit;
      elapsed += ms;
      frames++;
      if (elapsed < 1000) return limit;
      const fps = frames * 1000 / elapsed;
      elapsed = frames = 0;
      slow = fps < Math.min(limit || 60, 60) * 0.8 ? slow + 1 : 0;
      if (slow >= SLOW_SECONDS && level < PACE_LEVELS.length - 1) {
        level++;
        restart();
        try { storage?.setItem(LEVEL_KEY, String(level)); } catch { /* Keep it for this page only. */ }
        pace.notify?.();
      }
      return limit;
    },
  };
  return pace;
}

function sessionStore() {
  try { return globalThis.sessionStorage ?? null; } catch { return null; }
}

// ?nomod=mobile-speed restores the original updates for comparison.
export const battlePace = createBattlePace({
  enabled: !new URLSearchParams(globalThis.location?.search ?? "").getAll("nomod").includes("mobile-speed"),
  isTouch: () => document.documentElement.classList.contains("touch"),
  storage: sessionStore(),
});
