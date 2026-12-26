// Shape and orientation of a tilted orbit, for drawing and readouts.
import { add, sub, scale, dot, len, unit, cross3 } from './vec.js';

export function frame3(mu, r, v) {
  const R = len(r);
  const h = cross3(r, v);
  const ev = sub(scale(r, dot(v, v) / mu - 1 / R), scale(v, dot(r, v) / mu));
  const e = len(ev);
  const p = dot(h, h) / mu;
  const alpha = 2 / R - dot(v, v) / mu;
  const normal = unit(h);
  const P = e > 1e-8 ? unit(ev) : unit(r);
  const Q = cross3(normal, P);
  const nu = Math.atan2(dot(r, Q), dot(r, P));
  const at = (angle) => scale(add(scale(P, Math.cos(angle)), scale(Q, Math.sin(angle))), p / (1 + e * Math.cos(angle)));
  return {
    e, p, nu, normal, at,
    nuOf: (point) => Math.atan2(dot(point, Q), dot(point, P)),
    inclination: Math.acos(Math.max(-1, Math.min(1, normal.z))),
    periapsis: p / (1 + e),
    apoapsis: alpha > 0 ? (1 + e) / alpha : Infinity,
  };
}

// Seconds until the next low and high point. `apo` is null on an open path,
// `peri` once its only low point lies behind.
export function apsisTimes(mu, r, v) {
  const { e, p, nu } = frame3(mu, r, v);
  if (e < 1) {
    const n = Math.sqrt(mu / (p / (1 - e * e)) ** 3);
    const E = 2 * Math.atan(Math.sqrt((1 - e) / (1 + e)) * Math.tan(nu / 2));
    const M = E - e * Math.sin(E);
    const ahead = (angle) => (((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / n;
    return { e, peri: ahead(-M), apo: ahead(Math.PI - M) };
  }
  const n = Math.sqrt(mu / (p / (e * e - 1)) ** 3);
  const H = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(nu / 2));
  const M = e * Math.sinh(H) - H;
  return { e, peri: M < 0 ? -M / n : null, apo: null };
}
