// A station on a fixed circular orbit around the home planet, and docking.
import { polar, sub, len, dot, unit } from './vec.js';

export const DOCK = { distance: 1, speed: 0.5, angle: (10 * Math.PI) / 180 };

export function stationState(system, t) {
  const { radius, mu } = system.home;
  const orbit = radius + system.station.altitude;
  const rate = Math.sqrt(mu / orbit ** 3);
  const a = system.station.phase + rate * t;
  return { r: polar(a, orbit), v: polar(a + Math.PI / 2, orbit * rate) };
}

// Position and speed of the station as seen from the ship.
export function target(system, s) {
  if (s.body !== 'home' || !system.station) return null;
  const station = stationState(system, s.time);
  const offset = sub(station.r, s.r);
  const velocity = sub(s.v, station.v);
  return { station, offset, velocity, distance: len(offset), speed: len(velocity) };
}

export const hasPart = (s, id) => s.stages.some((stage) => stage.parts.includes(id));

// The port sits at the back of the station, so the ship arrives nose first, facing prograde.
export function canDock(system, s, forward) {
  const t = target(system, s);
  if (!t || t.distance > DOCK.distance || t.speed > DOCK.speed || !hasPart(s, 'port')) return false;
  return Math.acos(Math.min(1, dot(forward, unit(t.station.v)))) <= DOCK.angle;
}

// Smallest distance to the station within the next orbit: { distance, t }.
export function closestApproach(system, s, propagate, span) {
  let best = { distance: Infinity, t: s.time };
  const look = (dt) => {
    const p = propagate(system.home.mu, s.r, s.v, dt).r;
    const d = len(sub(p, stationState(system, s.time + dt).r));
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
