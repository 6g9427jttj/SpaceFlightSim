// How finely the 3D view is drawn. 'auto' starts fine and steps down while frames stay slow.
const SAMPLES = 60;
const SLOW = 1 / 27; // seconds per frame; a screen capped at 30 pictures a second is not slow
const STEP = 0.25;
const FLOOR = 0.75;

export function createQuality(mode, dpr) {
  const native = Math.min(dpr || 1, 2);
  let ratio = mode === 'low' ? Math.min(native, 1) : native;
  let fine = mode !== 'low';
  let spent = 0, frames = 0;
  return {
    mode,
    // Dense screens hide jagged edges by themselves; smoothing them is wasted work there.
    antialias: mode === 'high' || (mode === 'auto' && native < 1.5),
    get ratio() { return ratio; }, // device pixels per screen pixel
    get fine() { return fine; }, // whether the ground gets its smallest details
    // Takes the duration of one frame; true when something changed.
    frame(elapsed) {
      // A pause is not a slow frame.
      if (mode !== 'auto' || !(elapsed > 0) || elapsed > 0.25) return false;
      spent += elapsed;
      if (++frames < SAMPLES) return false;
      const slow = spent / frames > SLOW;
      spent = frames = 0;
      if (!slow) return false;
      if (ratio > FLOOR) ratio = Math.max(FLOOR, ratio - STEP);
      else if (fine) fine = false;
      else return false;
      return true;
    },
  };
}
