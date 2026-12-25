// Six-axis flight. Ship axes: +Y nose, +X right, +Z towards the pilot's "up".
import { vec, unit, cross3, scale, len } from './vec.js';
import { fromAxis, multiply, normalize, rotate, turnTowards } from './quat.js';
import { STEP } from './loop.js';
import { RCS, FINE_RCS } from './sim.js';

export const MODES = ['hold', 'prograde', 'retrograde', 'normal', 'antinormal'];
export const RATE = Math.PI / 3;
export const ROLL_RATE = Math.PI / 2;

const X = vec(1), Y = vec(0, 1), Z = vec(0, 0, 1);

export function assistDirection(s) {
  if (s.assist === 'hold') return null;
  if (s.assist === 'node' || s.assist === 'target') return s.aim ? unit(s.aim) : null;
  if (len(s.v) < 0.1) return null;
  const prograde = unit(s.v);
  if (s.assist === 'prograde') return prograde;
  if (s.assist === 'retrograde') return scale(prograde, -1);
  // Straight up or down there is no orbit plane, so there is no normal either.
  const h = cross3(s.r, s.v);
  if (len(h) < 1e-3 * len(s.r) * len(s.v)) return null;
  return s.assist === 'normal' ? unit(h) : scale(unit(h), -1);
}

export const spatial = {
  tiltedMoon: true, // the flat game keeps everything in one plane
  modes: MODES,
  init(s) {
    // Nose up, pitching down tilts east, along the moon's direction of travel.
    s.q = fromAxis(Y, Math.PI / 2);
    s.rcs = vec();
    s.assist = 'hold';
  },
  forward: (s) => rotate(s.q, Y),
  face(s, direction) { s.q = turnTowards(s.q, rotate(s.q, Y), direction, Math.PI); },
  // On the ground the ship stands upright and keeps its heading.
  settle(s) {
    s.q = turnTowards(s.q, rotate(s.q, Y), unit(s.r), Math.PI);
    s.rcs = vec();
  },
  upright(s, most) { s.q = turnTowards(s.q, rotate(s.q, Y), unit(s.r), most); },
  extra(s) {
    if (!s.rcs.x && !s.rcs.y && !s.rcs.z) return null;
    return scale(rotate(s.q, s.rcs), s.fine ? FINE_RCS : RCS);
  },
  steer(s, input) {
    s.rcs = vec(input.right ?? 0, input.forward ?? 0, input.up ?? 0);
    const pitch = (input.pitch ?? 0) * RATE * STEP;
    const yaw = (input.yaw ?? 0) * RATE * STEP;
    const roll = (input.roll ?? 0) * ROLL_RATE * STEP;
    if (pitch || yaw || roll) {
      // Positive input: pitch up, yaw right, roll right. All about the ship's own axes.
      let q = s.q;
      if (pitch) q = multiply(q, fromAxis(X, pitch));
      if (yaw) q = multiply(q, fromAxis(Z, -yaw));
      if (roll) q = multiply(q, fromAxis(Y, roll));
      s.q = normalize(q);
      if (pitch || yaw) s.assist = 'hold';
      return;
    }
    const target = assistDirection(s);
    if (target) s.q = turnTowards(s.q, rotate(s.q, Y), target, RATE * STEP);
  },
};

