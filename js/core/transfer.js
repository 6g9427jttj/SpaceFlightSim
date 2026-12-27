// Works out the burns to the Moon and back: leaving a low orbit, or a correction on the way.
import { add, scale, len, sub, dot } from './vec.js';
import { propagate, period } from './orbit.js';
import { frame3 } from './orbit3.js';
import { bodyState } from './bodies.js';
import { findEvent, switchBody } from './coast.js';
import { burnFrame } from './node.js';

export const AIM = 40000; // m above the Moon's surface at the closest point
export const HOME_AIM = 35000; // m above home on the way back: the air does the braking
const LEAD = 120; // s left to turn the ship before the burn
const MISSED = 1e8; // added to the score of a path that never reaches the Moon
const DAY = 86400;
const CLOSE = 30000; // m: a way home that misses the wanted height by more is no use
const FINE = { correct: 15000, homing: 3000 }; // m off: not worth a correction

// What can be planned from here: from a low orbit around home 'depart' and around the
// Moon 'return', on the long path between them 'correct' (outwards) or 'homing', or null.
export function transferKind(system, s) {
  if (s.status !== 'flying') return null;
  const { home, moon } = system;
  if (s.body === 'moon') {
    const orbit = frame3(moon.mu, s.r, s.v);
    return orbit.periapsis > moon.radius + 1000 && orbit.apoapsis < moon.soi / 4 ? 'return' : null;
  }
  const orbit = frame3(home.mu, s.r, s.v);
  const reach = moon.orbitRadius - moon.soi;
  const air = home.atmosphere?.top ?? 0;
  if (orbit.apoapsis >= reach) {
    // Falling back from far away; not offered once the air is about to take over.
    if (dot(s.r, s.v) < 0) return len(s.r) - home.radius > 10 * air ? 'homing' : null;
    return len(s.r) < reach && (!s.visitedMoon || len(s.r) < reach / 2) ? 'correct' : null;
  }
  return orbit.periapsis > home.radius + air && orbit.apoapsis < reach / 4 ? 'depart' : null;
}

export const towardsHome = (kind) => kind === 'return' || kind === 'homing';

const burned = (at, dv) => {
  const f = burnFrame(at.r, at.v);
  return add(at.v, add(scale(f.prograde, dv.prograde), add(scale(f.radial, dv.radial), scale(f.normal, dv.normal))));
};

// Judges a burn towards home: how far the lowest point is from the wanted height, in metres.
function judgeHome(system, body, at, t, dv) {
  let orbit = { body, t, r: at.r, v: burned(at, dv) };
  if (body === 'moon') {
    const event = findEvent(system, orbit, t, t + 3 * DAY, 3000);
    if (event?.type === 'ground') return { score: 2 * MISSED };
    if (event?.type !== 'zone') {
      // Still held by the Moon: the higher the path reaches, the closer it is to leaving.
      const high = frame3(system.moon.mu, orbit.r, orbit.v).apoapsis;
      return { score: MISSED + system.moon.soi - Math.min(high, system.moon.soi) };
    }
    orbit = switchBody(system, 'moon', event.state, event.t);
  }
  const periapsis = frame3(system.home.mu, orbit.r, orbit.v).periapsis - system.home.radius;
  return { score: Math.abs(periapsis - HOME_AIM), periapsis };
}

// Judges a burn towards the Moon: how far the closest pass is from the wanted height, in metres.
function judgeMoon(system, at, t, dv, horizon) {
  const v = burned(at, dv);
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

// Tries a burn at every point of one orbit, then improves on the best few.
function search(period, from, stateAt, guess, judge, steps) {
  const tries = [];
  for (let i = 0; i < 120; i++) {
    const t = from + (period * i) / 120;
    const at = stateAt(t);
    const dv = { prograde: guess(at), radial: 0, normal: 0 };
    tries.push({ t, dv, ...judge(at, t, dv) });
  }
  tries.sort((a, b) => a.score - b.score);
  let found = null;
  for (const start of tries.slice(0, 3)) {
    const next = refine({ t: start.t, ...start.dv }, { t: period / 240, ...steps },
      ({ t, ...dv }) => judge(stateAt(t), t, dv));
    if (!found || next.score < found.score) {
      const { t, ...dv } = next.values;
      found = { ...next, t, dv };
    }
    if (found.score <= 2000) break;
  }
  return found;
}

// { kind, t, dv, periapsis } for a burn that gets there, or null. Changes nothing.
export function findTransfer(system, s) {
  const kind = transferKind(system, s);
  if (!kind) return null;
  const { home, moon } = system;
  const body = system[s.body];
  const side = moon.tilt ? { normal: 24 } : {}; // in a flat world there is nothing to correct sideways
  const stateAt = (t) => propagate(body.mu, s.r, s.v, t - s.time);
  const T = period(body.mu, s.r, s.v);
  let found;

  if (kind === 'correct' || kind === 'homing') {
    const t = s.time + LEAD;
    const at = stateAt(t);
    const horizon = Math.min(Number.isFinite(T) ? T : 3 * DAY, 3 * DAY);
    const judge = (dv) => (kind === 'correct' ? judgeMoon(system, at, t, dv, horizon) : judgeHome(system, 'home', at, t, dv));
    const still = { prograde: 0, radial: 0, normal: 0 };
    const now = judge(still);
    if (now.score < FINE[kind]) return { kind, t, dv: still, periapsis: now.periapsis, onCourse: true };
    found = refine(still, { prograde: 16, radial: 16, ...(moon.tilt ? { normal: 32 } : {}) }, judge);
    found.t = t;
    found.dv = found.values;
  } else if (kind === 'depart') {
    // Half an ellipse out to the Moon's distance.
    const half = (at) => (len(at.r) + moon.orbitRadius) / 2;
    const horizon = 1.7 * Math.PI * Math.sqrt(half(stateAt(s.time)) ** 3 / home.mu);
    found = search(T, s.time + LEAD, stateAt,
      (at) => Math.sqrt(home.mu * (2 / len(at.r) - 1 / half(at))) - len(at.v),
      (at, t, dv) => judgeMoon(system, at, t, dv, horizon), { prograde: 8, ...side });
  } else {
    // Leave the Moon just fast enough to fall behind it, onto an ellipse that dips into the air.
    const out = moon.orbitRadius, low = home.radius + HOME_AIM;
    const excess = moon.rate * out - Math.sqrt((2 * home.mu * low) / (out * (out + low)));
    found = search(T, s.time + LEAD, stateAt,
      (at) => Math.sqrt(excess ** 2 + 2 * moon.mu * (1 / len(at.r) - 1 / moon.soi)) - len(at.v),
      (at, t, dv) => judgeHome(system, 'moon', at, t, dv), { prograde: 4, ...side });
  }
  const good = towardsHome(kind) ? found.score < CLOSE : found.score < MISSED;
  return good ? { kind, t: found.t, dv: found.dv, periapsis: found.periapsis } : null;
}

// Puts the node for it on the path, unless the ship is on course already.
export function planTransfer(system, s) {
  const plan = findTransfer(system, s);
  if (plan && !plan.onCourse) s.node = { body: s.body, t: plan.t, dv: { ...plan.dv }, left: null };
  return plan;
}
