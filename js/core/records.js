// Personal bests and flags, kept across flights.
import { sub, len, vec } from './vec.js';
import { crewed } from './vessel.js';

export const MAX_FLAGS = 20;
export const PAD_CLEARANCE = 100; // m: flags are planted away from the launch site

export const emptyRecords = () => ({
  launches: 0, landings: { home: 0, moon: 0 }, crashes: 0, dockings: 0, height: 0, speed: 0, flags: [],
});

// Whatever the storage holds, the result has the right shape.
export function readRecords(data) {
  const records = emptyRecords();
  if (!data || typeof data !== 'object') return records;
  const count = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  for (const key of ['launches', 'crashes', 'dockings', 'height', 'speed']) records[key] = count(data[key]);
  for (const key of ['home', 'moon']) records.landings[key] = count(data.landings?.[key]);
  records.flags = (Array.isArray(data.flags) ? data.flags : [])
    .filter((f) => ['home', 'moon'].includes(f?.body) && [f.r?.x, f.r?.y, f.r?.z].every(Number.isFinite))
    .slice(-MAX_FLAGS);
  return records;
}

// Notes what has happened since the ship had the status `before`. Returns whether anything changed.
export function track(records, sim, before) {
  const s = sim.state;
  let changed = false;
  const count = (object, key) => { object[key]++; changed = true; };
  const atPad = s.body === 'home' && len(sub(s.r, vec(0, sim.system.home.radius))) < PAD_CLEARANCE;
  if (s.status !== before) {
    if (before === 'landed' && s.status === 'flying' && atPad) count(records, 'launches');
    if (before === 'flying' && s.status === 'landed') count(records.landings, s.body);
    if (s.status === 'crashed') count(records, 'crashes');
    if (before === 'flying' && s.status === 'docked') count(records, 'dockings');
  }
  if (s.status === 'flying') {
    const height = s.body === 'home' ? len(s.r) - sim.system.home.radius : 0;
    // Small steps are not worth writing down.
    if (height > records.height + 100) { records.height = height; changed = true; }
    if (len(s.v) > records.speed + 5) { records.speed = len(s.v); changed = true; }
  }
  return changed;
}

export function flagProblem(records, sim) {
  const s = sim.state;
  if (s.status !== 'landed') return 'Zuerst landen';
  if (!crewed(sim.parts, s.stages)) return 'Ohne Besatzung keine Flagge';
  if (s.body === 'home' && len(sub(s.r, vec(0, sim.system.home.radius))) < PAD_CLEARANCE) return 'Nicht auf dem Startplatz';
  if (records.flags.some((f) => f.body === s.body && len(sub(f.r, s.r)) < 20)) return 'Hier steht schon eine Flagge';
  return null;
}

export function plantFlag(records, sim) {
  if (flagProblem(records, sim)) return false;
  const { body, r } = sim.state;
  records.flags = [...records.flags, { body, r: { x: r.x, y: r.y, z: r.z ?? 0 } }].slice(-MAX_FLAGS);
  return true;
}
