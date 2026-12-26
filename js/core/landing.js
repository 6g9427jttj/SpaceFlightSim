// What a pilot needs to know on the way down: when the ground arrives and when to brake.
import { vec, add, sub, scale, len, dot, unit } from './vec.js';
import { frame3 } from './orbit3.js';
import { totalMass } from './vessel.js';

// Height lost while braking against the direction of travel until nearly at rest,
// or Infinity if the engine cannot manage it. Fuel burned on the way is ignored,
// so the answer errs on the safe side.
export function brakeHeight(vertical, sideways, mu, radius, thrust) {
  const g = mu / radius ** 2;
  if (thrust <= g * 1.05) return Infinity;
  let up = vertical, along = Math.abs(sideways), height = 0, lowest = 0;
  const dt = Math.max(0.02, Math.hypot(up, along) / (thrust - g / 2) / 200);
  for (let i = 0; i < 2000; i++) {
    const speed = Math.hypot(up, along);
    if (speed <= thrust * dt * 1.5) break;
    // Going fast sideways holds the ship up: the ground curves away.
    up += (-(g - along ** 2 / radius) - (thrust * up) / speed) * dt;
    along -= ((thrust * along) / speed) * dt;
    height += up * dt;
    lowest = Math.min(lowest, height);
  }
  return -lowest;
}

// Null unless the ship is coming down onto the ground.
export function landing(system, s) {
  if (s.status !== 'flying') return null;
  const body = system[s.body];
  const distance = len(s.r);
  const height = distance - body.radius;
  const up = unit(s.r);
  const vertical = dot(s.v, up);
  const level = sub(s.v, scale(up, vertical));
  const sideways = len(level);
  if (vertical > -1 || height > (body.atmosphere ? 8000 : 30000)) return null;
  if (frame3(body.mu, s.r, s.v).periapsis > body.radius) return null;

  // Time to the ground if nothing changes (drag is ignored).
  const pull = Math.max(0.05, body.mu / distance ** 2 - sideways ** 2 / distance);
  const impact = Math.sqrt(vertical ** 2 + 2 * pull * Math.max(0, height));
  const time = (vertical + impact) / pull;
  const spot = height > 0 ? scale(unit(add(s.r, scale(level, time))), body.radius) : vec();
  const stage = s.stages[0];
  const thrust = stage.fuel > 0 ? stage.thrust / totalMass(s.stages) : 0;
  return { height, vertical, sideways, time, impact, spot, brake: brakeHeight(vertical, sideways, body.mu, distance, thrust) };
}
