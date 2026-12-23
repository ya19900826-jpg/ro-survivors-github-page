const LEVELS = ["low", "mid", "high"];
const DROP_SECONDS = 3;
const RECOVER_SECONDS = 6;

// Renderers read settings.fxQuality. Menus and storage always use the player's
// preference, even when saving another option during an accelerated battle.
// frameCap returns a temporary limit from battle pacing, or 0 for none.
export function createBattleEffects(settings, notify, frameCap = () => 0) {
  let preferred = settings.fxQuality;
  let elapsed = 0, frames = 0, slow = 0, smooth = 0;

  function suspend() {
    elapsed = frames = slow = smooth = 0;
  }

  function apply(quality) {
    suspend();
    if (settings.fxQuality === quality) return;
    settings.fxQuality = quality;
    notify();
  }

  // Count real frames in consecutive one-second windows. The simulation clock
  // is scaled by battle speed and clips long frames, so never use it here.
  function frame(ms) {
    if (!(ms > 0 && ms < 1000)) return suspend();
    elapsed += ms;
    frames++;
    // Fractional ticker timestamps can sum to 999.9999999999999 ms.
    const windowMs = Math.round(elapsed);
    if (windowMs < 1000) return;

    const target = Math.min(settings.fpsCap ? settings.fpsLimit : 60, frameCap() || 60);
    const fps = frames * 1000 / windowMs;
    elapsed = frames = 0;
    slow = fps < target * 0.75 ? slow + 1 : 0;
    smooth = fps >= target * 0.9 ? smooth + 1 : 0;

    const level = LEVELS.indexOf(settings.fxQuality);
    if (slow >= DROP_SECONDS && level > 0) apply(LEVELS[level - 1]);
    if (smooth >= RECOVER_SECONDS && level < LEVELS.indexOf(preferred)) apply(LEVELS[level + 1]);
  }

  return {
    get preferred() { return preferred; },
    settingsChanged(patch) {
      if ("fxQuality" in patch) preferred = patch.fxQuality;
      if ("fxQuality" in patch || "resolution" in patch || "fpsCap" in patch || "fpsLimit" in patch) suspend();
    },
    frame,
    suspend,
    reset() { apply(preferred); },
  };
}
