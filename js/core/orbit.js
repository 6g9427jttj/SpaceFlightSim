// Two-body motion with universal variables (elliptic, parabolic, hyperbolic).
import { vec, add, scale, sub, dot, cross, len } from './vec.js';

function stumpff(z) {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * z)];
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return [(Math.cosh(s) - 1) / -z, (Math.sinh(s) - s) / (s * -z)];
  }
  return [1 / 2 - z / 24 + z * z / 720, 1 / 6 - z / 120 + z * z / 5040];
}

export function period(mu, r, v) {
  const alpha = 2 / len(r) - dot(v, v) / mu;
  return alpha > 0 ? 2 * Math.PI / Math.sqrt(mu * alpha ** 3) : Infinity;
}

// State after dt seconds. Returns { r, v, iterations }.
export function propagate(mu, r0, v0, dt) {
  const T = period(mu, r0, v0);
  if (Number.isFinite(T)) dt -= T * Math.round(dt / T);
  if (dt === 0) return { r: r0, v: v0, iterations: 0 };

  const sq = Math.sqrt(mu);
  const R = len(r0);
  const sigma = dot(r0, v0) / sq;
  const alpha = 2 / R - dot(v0, v0) / mu;

  const evaluate = (x) => {
    const z = alpha * x * x;
    const [C, S] = stumpff(z);
    const k = 1 - alpha * R;
    return {
      z, C, S,
      f: sigma * x * x * C + k * x ** 3 * S + R * x - sq * dt,
      df: sigma * x * (1 - z * S) + k * x * x * C + R,
      ddf: sigma * (1 - z * C) + k * x * (1 - z * S),
    };
  };

  let x = alpha > 0 ? sq * dt * alpha : sq * dt / R;
  if (alpha < -1e-12) {
    const a = 1 / alpha;
    const s = Math.sign(dt);
    const arg = (-2 * mu * alpha * dt) / (dot(r0, v0) + s * Math.sqrt(-mu * a) * (1 - R * alpha));
    if (arg > 0) x = s * Math.sqrt(-a) * Math.log(arg);
  }

  // f grows monotonically with x, so a bracket keeps the iteration safe.
  let lo = dt > 0 ? 0 : -Infinity;
  let hi = dt > 0 ? Infinity : 0;
  let e = evaluate(x);
  let iterations = 0;
  while (iterations < 100) {
    iterations++;
    if (Number.isFinite(e.f)) { if (e.f > 0) hi = x; else lo = x; }
    else if (x > 0) hi = x; else lo = x;
    const root = Math.sqrt(Math.abs(16 * e.df * e.df - 20 * e.f * e.ddf));
    let next = x - (5 * e.f) / (e.df + Math.sign(e.df || 1) * root);
    // A step smaller than rounding noise means we are there.
    if (Math.abs(next - x) <= 1e-9 * Math.max(1, Math.abs(x))) break;
    if (!(next > lo && next < hi)) {
      next = Number.isFinite(lo) && Number.isFinite(hi) ? (lo + hi) / 2 : x === 0 ? Math.sign(dt) : x * 2;
    }
    x = next;
    e = evaluate(x);
  }

  const f = 1 - (x * x / R) * e.C;
  const g = dt - (x ** 3 / sq) * e.S;
  const r = add(scale(r0, f), scale(v0, g));
  const Rn = len(r);
  const fd = (sq / (Rn * R)) * x * (e.z * e.S - 1);
  const gd = 1 - (x * x / Rn) * e.C;
  return { r, v: add(scale(r0, fd), scale(v0, gd)), iterations };
}

// Shape of the orbit, for readouts and drawing.
export function elements(mu, r, v) {
  const h = cross(r, v);
  const R = len(r);
  const ev = sub(scale(r, dot(v, v) / mu - 1 / R), scale(v, dot(r, v) / mu));
  const e = len(vec(ev.x, ev.y));
  const p = (h * h) / mu;
  const alpha = 2 / R - dot(v, v) / mu;
  const dir = h >= 0 ? 1 : -1;
  const omega = e > 1e-8 ? Math.atan2(ev.y, ev.x) : 0;
  let nu = (Math.atan2(r.y, r.x) - omega) * dir;
  nu = Math.atan2(Math.sin(nu), Math.cos(nu));
  return {
    h, e, p, dir, omega, nu,
    periapsis: p / (1 + e),
    apoapsis: alpha > 0 ? (1 + e) / alpha : Infinity,
  };
}
