// Works out the burn to the Moon: leaving a low orbit, or a correction on the way out.
import { add, scale, len, sub, dot } from './vec.js';
import { propagate, period } from './orbit.js';
import { frame3 } from './orbit3.js';
import { bodyState } from './bodies.js';
import { findEvent, switchBody } from './coast.js';
import { burnFrame } from './node.js';

export const AIM = 40000; // m above the Moon's surface at the closest point
const LEAD = 120; // s left to turn the ship before the burn
const MISSED = 1e8; // added to the score of a path that never reaches the Moon
const DAY = 86400;

// 'depart' from a low orbit, 'correct' on a long path still heading out, or null.
export function transferKind(system, s) {
  if (s.status !== 'flying' || s.body !== 'home') return null;
  const { home, moon } = system;
  const orbit = frame3(home.mu, s.r, s.v);
  const reach = moon.orbitRadius - moon.soi;
  if (orbit.apoapsis >= reach) return dot(s.r, s.v) > 0 && len(s.r) < reach ? 'correct' : null;
  const low = orbit.periapsis > home.radius + (home.atmosphere?.top ?? 0);
  return low && orbit.apoapsis < reach / 4 ? 'depart' : null;
}

// Judges one burn: how far the closest pass is from the wanted height, in metres.
function judge(system, at, t, dv, horizon) {
  const f = burnFrame(at.r, at.v);
  const v = add(at.v, add(scale(f.prograde, dv.prograde), add(scale(f.radial, dv.radial), scale(f.normal, dv.normal))));
  const orbit = { body: 'home', t, r: at.r, v };
  const event = findEvent(system, orbit, t, t + horizon, 3000);
  if (event?.type === 'zone') {
    const near = switchBody(system, 'home', event.state, event.t);
    const periapsis = frame3(system.moon.mu, near.r, near.v).periapsis - system.moon.radius;
    return { score: Math.abs(periapsis - AIM), periapsis };
  }
  if (event?.type === 'ground') return { score: 2 * MISSED };
  // No encounter: the closest pass, roughly, so the search has a direction to go.
  let closest = Infinity;
  for (let i = 1; i <= 48; i++) {
    const time = t + (horizon * i) / 48;
    const p = propagate(system.home.mu, orbit.r, v, time - t);
    closest = Math.min(closest, len(sub(p.r, bodyState(system, 'moon', time).r)));
  }
  return { score: MISSED + closest };
}

// Tries changing one value at a time, with ever finer steps.
function refine(values, steps, score) {
  let best = score(values);
  for (let round = 0; round < 60 && best.score > 2000; round++) {
    let better = false;
    for (const key of Object.keys(steps)) {
      for (const sign of [1, -1]) {
        const next = { ...values, [key]: values[key] + sign * steps[key] };
        const result = score(next);
        if (result.score < best.score) {
          [values, best, better] = [next, result, true];
          break;
        }
      }
    }
    if (!better) {
      for (const key of Object.keys(steps)) steps[key] /= 2;
      if (Math.max(...Object.values(steps)) < 0.02) break;
    }
  }
  return { values, ...best };
}

// { t, dv, periapsis } for a burn that meets the Moon, or null. Changes nothing.
export function findTransfer(system, s) {
  const kind = transferKind(system, s);
  if (!kind) return null;
  const { home, moon } = system;
  const flat = !moon.tilt; // in a flat world there is nothing to correct sideways
  const stateAt = (t) => propagate(home.mu, s.r, s.v, t - s.time);
  let found;

  if (kind === 'correct') {
    const t = s.time + LEAD;
    const at = stateAt(t);
    const T = period(home.mu, s.r, s.v);
    const horizon = Math.min(Number.isFinite(T) ? T : 3 * DAY, 3 * DAY);
    found = refine({ prograde: 0, radial: 0, normal: 0 }, { prograde: 16, radial: 16, ...(flat ? {} : { normal: 32 }) },
      (dv) => judge(system, at, t, dv, horizon));
    found.t = t;
    found.dv = found.values;
  } else {
    const T = period(home.mu, s.r, s.v);
    // Half an ellipse out to the Moon's distance, started at every point of one orbit.
    const tries = [];
    for (let i = 0; i < 120; i++) {
      const t = s.time + LEAD + (T * i) / 120;
      const at = stateAt(t);
      const r = len(at.r), a = (r + moon.orbitRadius) / 2;
      const prograde = Math.sqrt(home.mu * (2 / r - 1 / a)) - len(at.v);
      const horizon = 1.7 * Math.PI * Math.sqrt(a ** 3 / home.mu);
      const dv = { prograde, radial: 0, normal: 0 };
      tries.push({ t, dv, horizon, ...judge(system, at, t, dv, horizon) });
    }
    tries.sort((a, b) => a.score - b.score);
    for (const start of tries.slice(0, 3)) {
      const next = refine({ t: start.t, ...start.dv }, { t: T / 240, prograde: 8, ...(flat ? {} : { normal: 24 }) },
        ({ t, ...dv }) => judge(system, stateAt(t), t, dv, start.horizon));
      if (!found || next.score < found.score) {
        const { t, ...dv } = next.values;
        found = { ...next, t, dv };
      }
      if (found.score <= 2000) break;
    }
  }
  return found.score < MISSED ? { t: found.t, dv: found.dv, periapsis: found.periapsis } : null;
}

// Puts the node for it on the path.
export function planTransfer(system, s) {
  const plan = findTransfer(system, s);
  if (plan) s.node = { body: 'home', t: plan.t, dv: { ...plan.dv }, left: null };
  return plan;
}
