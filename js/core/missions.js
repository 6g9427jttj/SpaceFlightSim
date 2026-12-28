import { len } from './vec.js';
import { frame3 } from './orbit3.js';
import { link } from './power.js';
import { crewed } from './vessel.js';

const orbit = (system, s) => frame3(system[s.body].mu, s.r, s.v);
const aloft = (s, body) => s.status === 'flying' && s.body === body;

export const CONDITIONS = {
  hop: (system, s, m) => s.status === 'landed' && s.body === 'home' && s.peak >= m.altitude,
  altitude: (system, s, m) => aloft(s, 'home') && len(s.r) - system.home.radius >= m.altitude,
  orbit: (system, s, m) => aloft(s, 'home') && orbit(system, s).periapsis - system.home.radius >= m.altitude,
  circular: (system, s, m) => {
    if (!aloft(s, 'home')) return false;
    const o = orbit(system, s);
    const want = system.home.radius + m.altitude;
    return Math.abs(o.periapsis - want) <= m.tolerance && Math.abs(o.apoapsis - want) <= m.tolerance;
  },
  body: (system, s, m) => s.body === m.body,
  landed: (system, s, m) => s.status === 'landed' && s.body === m.body,
  returned: (system, s) => s.status === 'landed' && s.body === 'home' && s.visitedMoon,
  docked: (system, s) => s.status === 'docked',
  parked: (system, s) => s.fleet.some((c) => c.status === 'orbit'),
  relayed: (system, s, m, sim) => link(sim)?.length > 0,
  // A station with `count` ships joined to it.
  assembled: (system, s, m) => (s.attached?.modules.length ?? 0) >= m.count ||
    s.fleet.some((c) => (c.modules?.length ?? 1) - 1 >= m.count),
  joined: (system, s) => s.status === 'docked' && s.fleet.some((c) => c.id === s.dockedTo),
  // An uncrewed craft left in orbit around `body` with its wings out.
  satellite: (system, s, m, sim) => s.fleet.some((c) => c.status === 'orbit' && c.body === m.body && c.deploy && !crewed(sim.parts, c.stages)),
};

// Ids of missions fulfilled right now that are not in `done` yet.
export function completed(missions, sim, done) {
  return missions
    .filter((m) => !done.includes(m.id) && CONDITIONS[m.type](sim.system, sim.state, m, sim))
    .map((m) => m.id);
}
