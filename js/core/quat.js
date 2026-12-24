import { vec, cross3, dot, unit, add, scale } from './vec.js';

export const quat = (x = 0, y = 0, z = 0, w = 1) => ({ x, y, z, w });

export function fromAxis(axis, angle) {
  const s = Math.sin(angle / 2);
  return quat(axis.x * s, axis.y * s, axis.z * s, Math.cos(angle / 2));
}

export const multiply = (a, b) => quat(
  a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
);

export function normalize(q) {
  const n = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return quat(q.x / n, q.y / n, q.z / n, q.w / n);
}

export function rotate(q, v) {
  const t = scale(cross3(q, v), 2);
  return add(add(v, scale(t, q.w)), cross3(q, t));
}

// Turns q (world frame) so that direction `from` approaches `to` by at most `most` radians.
export function turnTowards(q, from, to, most) {
  const c = Math.max(-1, Math.min(1, dot(from, to)));
  const angle = Math.acos(c);
  if (angle < 1e-6) return q;
  let axis = cross3(from, to);
  // Exactly opposite: any axis at right angles will do.
  if (Math.hypot(axis.x, axis.y, axis.z) < 1e-6) {
    axis = cross3(from, Math.abs(from.x) < 0.9 ? vec(1) : vec(0, 1));
  }
  return normalize(multiply(fromAxis(unit(axis), Math.min(angle, most)), q));
}
