import { serialize, restore } from '../core/sim.js';

// The 3D game passes slots such as '3d.auto', so the two never mix.
const key = (slot) => `spaceflightsim.${slot}`;

// Storage can be blocked or full; the game keeps running without it.
export function save(sim, slot) {
  try {
    localStorage.setItem(key(slot), serialize(sim));
    return true;
  } catch {
    return false;
  }
}

export function load(sim, slot) {
  try {
    const text = localStorage.getItem(key(slot));
    if (!text) return false;
    restore(sim, text);
    return true;
  } catch {
    return false;
  }
}
