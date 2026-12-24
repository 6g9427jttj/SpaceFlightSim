// Vectors in three dimensions. The 2D game simply keeps z = 0.
export const vec = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const add = (a, b) => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a, b) => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a, s) => vec(a.x * s, a.y * s, a.z * s);
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => a.x * b.y - a.y * b.x;
export const len = (a) => Math.hypot(a.x, a.y, a.z);
export const cross3 = (a, b) =>
  vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const unit = (a) => scale(a, 1 / (len(a) || 1));
export const polar = (angle, r = 1) => vec(Math.cos(angle) * r, Math.sin(angle) * r);
export const angleOf = (a) => Math.atan2(a.y, a.x);
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
