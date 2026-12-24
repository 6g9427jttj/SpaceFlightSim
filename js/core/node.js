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

// Moves the node to the next high ('apo') or low ('peri') point.
export function nodeToApsis(system, s, which) {
  if (!s.node) return false;
  const mu = system[s.body].mu;
  const T = period(mu, s.r, s.v);
  const span = Number.isFinite(T) ? T : 86400;
  const climb = (dt) => { const p = propagate(mu, s.r, s.v, dt); return dot(p.r, p.v); };
  const sign = which === 'apo' ? 1 : -1;
  const N = 720;
  let before = climb(1) * sign;
  for (let i = 1; i <= N; i++) {
    const t = 1 + (span * i) / N;
    const now = climb(t) * sign;
    if (before > 0 && now <= 0) {
      let lo = 1 + (span * (i - 1)) / N, hi = t;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (climb(mid) * sign > 0) lo = mid; else hi = mid;
      }
      s.node.t = s.time + hi;
      s.node.left = null;
      return true;
    }
    before = now;
  }
  return false;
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
