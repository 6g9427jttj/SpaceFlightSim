// Electricity and radio links.
import { vec, add, sub, scale, len, dot, unit, polar } from './vec.js';
import { bodyState } from './bodies.js';
import { craftState, stationState } from './station.js';

export const SUN = unit(vec(0.5, 0.866));
export const USE = { idle: 0.02, turn: 1, rcs: 0.5 }; // per second, per radian, per second
const DOCK_FLOW = 5;
const GROUND_STATIONS = 6;

// What a set of stages brings along: battery size, solar output and antenna range.
// `open` says how far the folding wings are out, 0 to 1; folded ones make nothing.
export function equipment(parts, stages, open = 0) {
  const all = stages.flatMap((s) => s.parts).map((id) => parts[id]);
  return {
    battery: all.reduce((sum, p) => sum + (p.battery ?? 0), 0),
    solar: all.reduce((sum, p) => sum + (p.solar ?? 0) + (p.wing ?? 0) * open, 0),
    range: all.reduce((most, p) => Math.max(most, p.range ?? 0), 0),
  };
}

// False behind a planet or moon, seen from the sun.
export function sunlit(system, at) {
  return [system.home, system.moon].every((body) => {
    const d = sub(at.p, at.centres[body.id]);
    const along = dot(d, SUN);
    return along >= 0 || len(sub(d, scale(SUN, along))) >= body.radius - 1;
  });
}

const centres = (system, t) => ({ home: vec(), moon: bodyState(system, 'moon', t).r });

export function position(system, body, r, t) {
  const c = centres(system, t);
  return { p: add(c[body], r), centres: c };
}

export const inSunlight = (sim) => sunlit(sim.system, position(sim.system, sim.state.body, sim.state.r, sim.state.time));

export const powered = (s) => s.charge > 0.5;

// One step of charging and draining. `spent` is what steering has used.
export function updatePower(sim, dt, spent = 0) {
  const s = sim.state;
  const gear = equipment(sim.parts, s.stages, s.panels);
  const gain = gear.solar && inSunlight(sim) ? gear.solar : 0;
  let charge = s.charge + (gain - USE.idle) * dt - spent;
  if (s.status === 'docked') {
    const other = s.fleet.find((c) => c.id === s.dockedTo);
    if (!other) charge += DOCK_FLOW * dt; // the station supplies plenty
    else {
      // A station of your own keeps charging from all its solar cells.
      if (other.modules && inSunlight(sim)) {
        const own = equipment(sim.parts, other.stages, other.deploy ? 1 : 0);
        other.charge = Math.min(own.battery, other.charge + own.solar * dt);
      }
      // The two batteries even out.
      const size = equipment(sim.parts, other.stages).battery;
      const level = (charge + other.charge) / (gear.battery + size);
      const move = Math.max(-DOCK_FLOW * dt, Math.min(DOCK_FLOW * dt, level * gear.battery - charge));
      charge += move;
      other.charge -= move;
    }
  }
  s.charge = Math.max(0, Math.min(gear.battery, charge));
}

// Does the straight line between two points miss the planet and the moon?
function clear(system, c, a, b) {
  const d = sub(b, a);
  return [system.home, system.moon].every((body) => {
    const from = sub(a, c[body.id]);
    const f = Math.max(0, Math.min(1, -dot(from, d) / (dot(d, d) || 1)));
    return len(add(from, scale(d, f))) >= body.radius - 1;
  });
}

export const groundStations = (system) => Array.from({ length: GROUND_STATIONS },
  (_, i) => polar(Math.PI / 2 + (i * 2 * Math.PI) / GROUND_STATIONS, system.home.radius + 10));

// The chain from the ship to the ground: names of the relays used, or null without a link.
export function link(sim) {
  const { system, state: s, parts } = sim;
  if (!powered(s)) return null;
  const c = centres(system, s.time);
  const grounds = groundStations(system);
  const relays = s.fleet.map((craft) => ({
    name: craft.name,
    p: add(c[craft.body], craftState(system, craft, s.time).r),
    range: equipment(parts, craft.stages).range,
    // A parked craft with solar cells keeps its radio running.
    on: equipment(parts, craft.stages, craft.deploy ? 1 : 0).solar > 0 || craft.charge > 0,
  })).filter((r) => r.on && r.range);
  // Aerials brought to the built-in station make it a relay as well.
  const added = equipment(parts, (s.attached?.modules ?? []).flatMap((m) => m.stages)).range;
  if (added && system.station) relays.push({ name: 'Station', p: stationState(system, s.time).r, range: added });
  const queue = [{ p: add(c[s.body], s.r), range: equipment(parts, s.stages).range, via: [] }];
  const used = new Set();
  for (const node of queue) {
    if (grounds.some((g) => len(sub(g, node.p)) <= node.range && clear(system, c, node.p, g))) return node.via;
    for (const relay of relays) {
      const d = len(sub(relay.p, node.p));
      if (used.has(relay) || d > Math.min(node.range, relay.range) || !clear(system, c, node.p, relay.p)) continue;
      used.add(relay);
      queue.push({ ...relay, via: [...node.via, relay.name] });
    }
  }
  return null;
}
