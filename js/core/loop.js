export const STEP = 1 / 120;

// Turns variable frame times into a whole number of fixed physics ticks.
export function createClock(maxFrame = 0.25) {
  let rest = 0;
  return {
    advance(frameSeconds) {
      rest += Math.min(Math.max(frameSeconds, 0), maxFrame);
      const ticks = Math.floor(rest / STEP + 1e-9);
      rest -= ticks * STEP;
      return ticks;
    },
    get alpha() { return Math.min(Math.max(rest / STEP, 0), 1); },
  };
}
