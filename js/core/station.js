// Things to meet in space: the station and craft parked earlier, and docking with them.
import { vec, polar, sub, scale, len, dot, unit } from './vec.js';
import { propagate } from './orbit.js';

export const STATION = 'station';
export const DOCK = { distance: 3, speed: 0.5, angle: (10 * Math.PI) / 180 };

export function stationState(system, t) {
  const { radius, mu } = system.home;
  const orbit = radius + system.station.altitude;
  const rate = Math.sqrt(mu / orbit ** 3);
  const a = system.station.phase + rate * t;
  return { r: polar(a, orbit), v: polar(a + Math.PI / 2, orbit * rate) };
}

// A parked craft coasts on its orbit, or stays where it landed.
export function craftState(system, craft, t) {
  if (craft.status === 'landed') return { r: craft.r, v: vec() };
  const { r, v } = propagate(system[craft.body].mu, craft.r, craft.v, t - craft.t);
  return { r, v };
}

export const findCraft = (s, id) => s.fleet.find((c) => c.id === id);

// Ids of everything around the same body as the ship.
export const targetIds = (system, s) => [
  ...(s.body === 'home' && system.station ? [STATION] : []),
  ...s.fleet.filter((c) => c.body === s.body).map((c) => c.id),
];

export function targetState(system, s, id, t = s.time) {
  if (!targetIds(system, s).includes(id)) return null;
  return id === STATION ? stationState(system, t) : craftState(system, findCraft(s, id), t);
}

function measure(system, s, id) {
  const at = targetState(system, s, id);
  const offset = sub(at.r, s.r);
  const velocity = sub(s.v, at.v);
  const craft = id === STATION ? null : findCraft(s, id);
  return { id, craft, name: craft?.name ?? 'Station', at, offset, velocity, distance: len(offset), speed: len(velocity) };
}

// The current target as seen from the ship: the docked one, the chosen one or else the nearest.
export function target(system, s) {
  const ids = targetIds(system, s);
  const wanted = s.status === 'docked' ? s.dockedTo ?? STATION : s.selected;
  if (ids.includes(wanted)) return measure(system, s, wanted);
  return ids.map((id) => measure(system, s, id)).sort((a, b) => a.distance - b.distance)[0] ?? null;
}

export function cycleTarget(system, s) {
  const ids = targetIds(system, s);
  if (!ids.length || s.status === 'docked') return null;
  const now = target(system, s).id;
  s.selected = ids[(ids.indexOf(now) + 1) % ids.length];
  return target(system, s);
}

export const hasPart = (s, id) => s.stages.some((stage) => stage.parts.includes(id));

// Ports face backwards along the orbit, so the ship arrives nose first, facing prograde.
export function canDock(system, s, forward) {
  const t = target(system, s);
  if (!t || t.distance > DOCK.distance || t.speed > DOCK.speed || !hasPart(s, 'port')) return false;
  if (t.craft && (t.craft.status === 'landed' || !hasPart(t.craft, 'port'))) return false;
  return Math.acos(Math.min(1, dot(forward, unit(t.at.v)))) <= DOCK.angle;
}

// How the ship sits on the line into the target's port, or null if the two cannot dock.
export function dockingGuide(system, s, forward) {
  const t = target(system, s);
  if (!t || !hasPart(s, 'port') || (t.craft && (t.craft.status === 'landed' || !hasPart(t.craft, 'port')))) return null;
  const axis = unit(t.at.v);
  const along = dot(t.offset, axis); // how far the ship is behind the port
  const lateral = len(sub(t.offset, scale(axis, along)));
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(forward, axis))));
  return { id: t.id, distance: t.distance, along, lateral, angle, speed: t.speed,
    aligned: lateral <= 1.5 && angle <= DOCK.angle, slow: t.speed <= DOCK.speed };
}

// Smallest distance to a target within the next orbit: { distance, t }.
export function closestApproach(system, s, span, id = STATION) {
  let best = { distance: Infinity, t: s.time };
  const look = (dt) => {
    const p = propagate(system[s.body].mu, s.r, s.v, dt).r;
    const d = len(sub(p, targetState(system, s, id, s.time + dt).r));
    if (d < best.distance) best = { distance: d, t: s.time + dt };
  };
  const N = 360;
  for (let i = 0; i <= N; i++) look((span * i) / N);
  let width = span / N;
  for (let pass = 0; pass < 3; pass++) {
    const middle = best.t - s.time;
    for (let i = -10; i <= 10; i++) look(Math.max(0, middle + (width * i) / 10));
    width /= 10;
  }
  return best;
}
