// Fast-forward: the next moment worth stopping at, and how fast to run towards it.
import { len } from './vec.js';
import { period } from './orbit.js';
import { apsisTimes } from './orbit3.js';
import { findEvent } from './coast.js';
import { nodeVector } from './node.js';
import { burnTime } from './vessel.js';
import { target, closestApproach } from './station.js';
import { WARPS } from './sim.js';

export const LEAD = 10; // s left to get ready
const NODE_LEAD = 30; // more before a burn: the ship has to turn first

// { t, label } or null.
export function nextStop(system, s) {
  if (s.status !== 'flying') return null;
  const body = system[s.body];
  const orbit = { body: s.body, t: s.time, r: s.r, v: s.v };
  const T = period(body.mu, s.r, s.v);
  const horizon = Number.isFinite(T) ? Math.min(T, 5 * 86400) : 5 * 86400;
  const stops = [];
  // Anything already as good as reached is skipped, so pressing again moves on.
  const add = (t, label) => { if (t > s.time + 2) stops.push({ t, label }); };
  // Beyond an impact, the air or another zone the path is a different one.
  const event = findEvent(system, orbit, s.time, s.time + horizon, 4000);
  let wall = event && event.type !== 'limit' ? event.t : Infinity;

  if (s.node && s.node.body === s.body) {
    add(s.node.t - burnTime(s.stages, len(nodeVector(system, s))).seconds / 2 - NODE_LEAD, 'Zündung');
  }
  const { e, peri, apo } = apsisTimes(body.mu, s.r, s.v);
  const top = body.radius + (body.atmosphere?.top ?? 0);
  // On a circle every point is as high as any other.
  if (e > 0.003) {
    if (apo !== null) add(s.time + apo - LEAD, 'Apoapsis');
    if (peri !== null && len(s.r) > top) add(s.time + peri - LEAD, 'Periapsis');
  }
  if (event?.type === 'zone') add(event.t + 1, s.body === 'home' ? 'Einflussbereich des Mondes' : 'Verlassen des Mondes');
  if (body.atmosphere) {
    if (len(s.r) > top) {
      const entry = findEvent(system, orbit, s.time, s.time + horizon, 4000, top);
      if (entry?.type === 'ground') {
        add(entry.t - LEAD, 'Atmosphäre');
        wall = Math.min(wall, entry.t);
      }
    }
  } else if (event?.type === 'ground') {
    // Time enough to brake away all the speed, and some to spare.
    add(event.t - burnTime(s.stages, len(event.state.v)).seconds - 20, 'Anflug auf den Boden');
  }
  const near = target(system, s);
  if (near && near.craft?.status !== 'landed' && near.distance > 2000) {
    const approach = closestApproach(system, s, horizon, near.id);
    if (approach.distance < 10000) add(approach.t - 3 * LEAD, `Annäherung an ${near.name}`);
  }
  // Only the zone change itself is aimed at just past its moment.
  const reachable = stops.filter((stop) => stop.t <= wall + (event?.type === 'zone' ? 1 : 0));
  return reachable.sort((a, b) => a.t - b.t)[0] ?? null;
}

// The warp step for `left` seconds of flight still to skip. It slows down towards the end.
export function skipIndex(left) {
  let i = 0;
  while (i + 1 < WARPS.length && WARPS[i + 1] <= left / 0.3) i++;
  return i;
}
