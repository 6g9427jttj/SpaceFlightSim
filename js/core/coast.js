// Exact coasting with event search: ground contact and gravity-zone changes.
import { add, sub, len, dot } from './vec.js';
import { propagate } from './orbit.js';
import { bodyState } from './bodies.js';

const MIN_STEP = 0.05;

// Negative once an event has happened. `orbit` = { body, t, r, v } (relative to body).
function margins(system, orbit, t, floor) {
  const body = system[orbit.body];
  const state = propagate(body.mu, orbit.r, orbit.v, t - orbit.t);
  const out = { state, ground: len(state.r) - (floor ?? body.radius) };
  if (orbit.body === 'home') {
    out.zone = len(sub(state.r, bodyState(system, 'moon', t).r)) - system.moon.soi;
  } else {
    out.zone = system.moon.soi - len(state.r);
  }
  return out;
}

// Fastest rate at which either margin can shrink while above the ground.
function maxClosingSpeed(system, orbit) {
  const body = system[orbit.body];
  const energy = dot(orbit.v, orbit.v) / 2 - body.mu / len(orbit.r);
  const top = Math.sqrt(Math.max(0, 2 * (energy + body.mu / body.radius)));
  return Math.max(1, top + (orbit.body === 'home' ? system.moon.rate * system.moon.orbitRadius : 0));
}

// First event in (from, to]: { type: 'ground' | 'zone', t, state } or null.
// With `floor` set, 'ground' means that radius, for instance the top of the atmosphere.
export function findEvent(system, orbit, from, to, maxSteps = 20000, floor = undefined) {
  const speed = maxClosingSpeed(system, orbit);
  let t = from;
  let m = margins(system, orbit, t, floor);
  for (let i = 0; t < to && i < maxSteps; i++) {
    const near = Math.min(Math.max(m.ground, 0), Math.max(m.zone, 0));
    const next = Math.min(to, t + Math.max(MIN_STEP, near / speed));
    const n = margins(system, orbit, next, floor);
    const hitGround = n.ground <= 0 && n.ground < m.ground;
    const hitZone = n.zone <= 0 && n.zone < m.zone;
    if (hitGround || hitZone) {
      const type = hitGround ? 'ground' : 'zone';
      let lo = t, hi = next;
      for (let k = 0; k < 50 && hi - lo > 1e-4; k++) {
        const mid = (lo + hi) / 2;
        if (margins(system, orbit, mid, floor)[type] <= 0) hi = mid; else lo = mid;
      }
      return { type, t: hi, state: margins(system, orbit, hi, floor).state };
    }
    t = next;
    m = n;
  }
  return t < to ? { type: 'limit', t, state: m.state } : null;
}

// Re-express a state around the other body.
export function switchBody(system, bodyId, state, t) {
  const moon = bodyState(system, 'moon', t);
  return bodyId === 'home'
    ? { body: 'moon', t, r: sub(state.r, moon.r), v: sub(state.v, moon.v) }
    : { body: 'home', t, r: add(state.r, moon.r), v: add(state.v, moon.v) };
}

// The coming path: the current leg and, after an encounter or exit, the next one.
export function predict(system, orbit, time, legs = 2) {
  const out = [];
  let leg = orbit;
  let from = time;
  for (let i = 0; i < legs; i++) {
    const body = system[leg.body];
    const state = propagate(body.mu, leg.r, leg.v, from - leg.t);
    const speed2 = dot(state.v, state.v);
    const alpha = 2 / len(state.r) - speed2 / body.mu;
    const horizon = alpha > 0 ? 2 * Math.PI / Math.sqrt(body.mu * alpha ** 3) : 5 * 86400;
    const event = findEvent(system, leg, from, from + horizon, 4000);
    out.push({ orbit: leg, from, state, event });
    if (!event || event.type !== 'zone') break;
    leg = switchBody(system, leg.body, event.state, event.t);
    from = event.t;
  }
  return out;
}
