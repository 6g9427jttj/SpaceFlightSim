// Plane vectors. The plan reserves z = 0 for a later 3D view.
export const vec = (x = 0, y = 0) => ({ x, y, z: 0 });
export const add = (a, b) => vec(a.x + b.x, a.y + b.y);
export const sub = (a, b) => vec(a.x - b.x, a.y - b.y);
export const scale = (a, s) => vec(a.x * s, a.y * s);
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const cross = (a, b) => a.x * b.y - a.y * b.x;
export const len = (a) => Math.hypot(a.x, a.y);
export const polar = (angle, r = 1) => vec(Math.cos(angle) * r, Math.sin(angle) * r);
export const angleOf = (a) => Math.atan2(a.y, a.x);
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
