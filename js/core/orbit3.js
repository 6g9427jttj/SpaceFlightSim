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
