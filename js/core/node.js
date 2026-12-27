// Maneuver nodes: a planned burn on the current orbit.
import { vec, add, sub, scale, len, dot, unit, cross3 } from './vec.js';
import { propagate, period } from './orbit.js';
import { predict } from './coast.js';

const current = (s) => ({ r: s.r, v: s.v });

// State at time t if the ship only coasts from now on.
function stateAt(system, s, t) {
  if (t <= s.time) return current(s);
  return propagate(system[s.body].mu, s.r, s.v, t - s.time);
}

export function burnFrame(r, v) {
  const prograde = unit(v);
  const h = cross3(r, v);
  const normal = len(h) > 1e-6 ? unit(h) : vec(0, 0, 1);
  return { prograde, normal, radial: cross3(prograde, normal) };
}

// The velocity change still to be flown, in world coordinates.
export function nodeVector(system, s) {
  const node = s.node;
  if (!node) return null;
  if (node.left) return node.left;
  const at = stateAt(system, s, node.t);
  const f = burnFrame(at.r, at.v);
  const { prograde, radial, normal } = node.dv;
  return add(add(scale(f.prograde, prograde), scale(f.radial, radial)), scale(f.normal, normal));
}

export function addNode(system, s) {
  if (s.status !== 'flying') return false;
  const T = period(system[s.body].mu, s.r, s.v);
  s.node = { body: s.body, t: s.time + Math.min(Number.isFinite(T) ? T / 4 : 300, 3600), dv: { prograde: 0, radial: 0, normal: 0 }, left: null };
  return true;
}

export function adjustNode(s, field, delta) {
  if (!s.node) return;
  if (field === 't') s.node.t = Math.max(s.time, s.node.t + delta);
  else s.node.dv[field] += delta;
  s.node.left = null;
}

// First time after now at which `value` falls through zero, or null.
function nextDrop(value, span) {
  const N = 720;
  let before = value(1);
  for (let i = 1; i <= N; i++) {
    const now = value(1 + (span * i) / N);
    if (before > 0 && now <= 0) {
      let lo = 1 + (span * (i - 1)) / N, hi = 1 + (span * i) / N;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (value(mid) > 0) lo = mid; else hi = mid;
      }
      return hi;
    }
    before = now;
  }
  return null;
}

// Moves the node to the next high ('apo') or low ('peri') point.
export function nodeToApsis(system, s, which) {
  if (!s.node) return false;
  const mu = system[s.body].mu;
  const T = period(mu, s.r, s.v);
  const span = Number.isFinite(T) ? T : 86400;
  const sign = which === 'apo' ? 1 : -1;
  const dt = nextDrop((t) => { const p = propagate(mu, s.r, s.v, t); return sign * dot(p.r, p.v); }, span);
  if (dt === null) return false;
  s.node.t = s.time + dt;
  s.node.left = null;
  return true;
}

// Angle in radians between the flight path's plane and one given by its normal,
// whichever way round each is flown.
export const planeAngle = (s, normal) =>
  Math.acos(Math.min(1, Math.abs(dot(unit(cross3(s.r, s.v)), normal))));

// Puts the node where the path next crosses that plane, with the burn that turns into it.
export function nodeToPlane(system, s, normal) {
  if (!s.node) return false;
  // Keep the direction of travel: a retrograde orbit stays retrograde.
  if (dot(cross3(s.r, s.v), normal) < 0) normal = scale(normal, -1);
  const mu = system[s.body].mu;
  const T = period(mu, s.r, s.v);
  const span = Number.isFinite(T) ? T : 86400;
  const side = (t) => dot(propagate(mu, s.r, s.v, t).r, normal);
  const crossings = [nextDrop(side, span), nextDrop((t) => -side(t), span)].filter((t) => t !== null);
  if (!crossings.length || planeAngle(s, normal) < 1e-4) return false;
  const dt = Math.min(...crossings);
  const at = propagate(mu, s.r, s.v, dt);
  const up = unit(at.r);
  // Same climb and same speed along the ground, only the heading changes.
  const climb = scale(up, dot(at.v, up));
  const level = sub(at.v, climb);
  const turned = add(climb, scale(unit(cross3(normal, up)), len(level)));
  const dv = sub(turned, at.v);
  const f = burnFrame(at.r, at.v);
  s.node.t = s.time + dt;
  s.node.dv = { prograde: dot(dv, f.prograde), radial: dot(dv, f.radial), normal: dot(dv, f.normal) };
  s.node.left = null;
  return true;
}

// Sets the burn at the node so that the path is a circle from there on.
export function nodeToCircle(system, s) {
  if (!s.node || s.status !== 'flying' || s.node.body !== s.body) return false;
  const at = stateAt(system, s, Math.max(s.node.t, s.time));
  const along = unit(cross3(cross3(at.r, at.v), at.r));
  const dv = sub(scale(along, Math.sqrt(system[s.body].mu / len(at.r))), at.v);
  const f = burnFrame(at.r, at.v);
  s.node.dv = { prograde: dot(dv, f.prograde), radial: dot(dv, f.radial), normal: dot(dv, f.normal) };
  s.node.left = null;
  return true;
}

// Where the burn happens and the path that follows it.
export function nodePreview(system, s) {
  if (!s.node || s.status !== 'flying' || s.node.body !== s.body) return null;
  const t = Math.max(s.node.t, s.time);
  const at = stateAt(system, s, t);
  const orbit = { body: s.body, t, r: at.r, v: add(at.v, nodeVector(system, s)) };
  return { at: at.r, legs: predict(system, orbit, t) };
}

// Called with the velocity the engines have just added.
export function trackBurn(system, s, added) {
  if (!s.node) return false;
  if (!s.node.left) {
    const planned = nodeVector(system, s);
    if (len(planned) < 0.5) return false;
    s.node.left = planned;
    s.node.first = planned;
  }
  s.node.left = sub(s.node.left, added);
  if (len(s.node.left) < 0.3 || dot(s.node.left, s.node.first) <= 0) {
    s.node = null;
    return true;
  }
  return false;
}
