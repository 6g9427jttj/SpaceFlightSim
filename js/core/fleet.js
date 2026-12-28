// Leaving a craft behind, flying another one, and sharing supplies between them.
import { vec, len, unit, scale, sub, polar, angleOf } from './vec.js';
import { frame3 } from './orbit3.js';
import { equipment } from './power.js';
import { gasCapacity, crewed } from './vessel.js';
import { craftState, findCraft, target, targetState, STATION } from './station.js';

export const MAX_FLEET = 8;
const APART = 40; // metres between craft parked on the ground

// Why the ship cannot be left behind right now, or null.
export function parkProblem(system, s) {
  if (s.status === 'docked') return 'Erst abdocken';
  if (s.status === 'crashed') return 'Das Schiff ist zerstört';
  if (!s.flown) return 'Die Rakete ist noch nicht gestartet';
  if (s.fleet.length >= MAX_FLEET) return `Höchstens ${MAX_FLEET} geparkte Schiffe`;
  if (s.status === 'landed') return null;
  const body = system[s.body];
  const orbit = frame3(body.mu, s.r, s.v);
  const floor = body.radius + (body.atmosphere?.top ?? 1000);
  const roof = s.body === 'moon' ? system.moon.soi : system.moon.orbitRadius - system.moon.soi;
  if (!(orbit.periapsis > floor && orbit.apoapsis < roof)) return 'Parken geht nur auf stabiler Umlaufbahn oder am Boden';
  return null;
}

const newName = (parts, s, number) => `${crewed(parts, s.stages) ? 'Schiff' : 'Sonde'} ${number}`;

function asCraft({ system, parts }, s) {
  if (!s.craftId) {
    s.craftId = `craft${++s.craftCount}`;
    s.name ??= newName(parts, s, s.craftCount);
  }
  let r = s.r;
  if (s.status === 'landed') {
    // Move aside, so the next rocket does not stand inside this one.
    const a = angleOf(r) - (APART * (1 + s.fleet.length % MAX_FLEET)) / len(r);
    r = { ...polar(a, Math.hypot(r.x, r.y)), z: r.z };
  }
  return {
    id: s.craftId, name: s.name, body: s.body, t: s.time, r, v: s.v,
    status: s.status === 'landed' ? 'landed' : 'orbit',
    stages: structuredClone(s.stages), deploy: s.deploy, charge: s.charge, gas: s.gas, ablator: s.ablator, peak: s.peak, visitedMoon: s.visitedMoon,
  };
}

// Puts the ship into the fleet. The caller then starts a new flight.
export function park(sim) {
  const s = sim.state;
  const problem = parkProblem(sim.system, s);
  if (problem) {
    s.message = problem;
    return null;
  }
  const craft = asCraft(sim, s);
  s.fleet.push(craft);
  // The ship now belongs to the fleet; this flight no longer carries its identity.
  s.craftId = s.name = null;
  return craft;
}

// What a new flight takes over from the old one.
export const world = (s) => structuredClone({
  time: s.time, fleet: s.fleet, craftCount: s.craftCount, stationFuel: s.stationFuel, attached: s.attached,
});

function swap(a, b, keys) {
  for (const k of keys) [a[k], b[k]] = [b[k], a[k]];
}

// Take over a parked craft. The one flown so far stays behind.
export function switchTo(sim, id) {
  const s = sim.state;
  const craft = findCraft(s, id);
  if (!craft) return false;
  // Flying a station would tear it apart at the next stage separation.
  if (craft.modules) {
    s.message = 'Eine Station lässt sich nicht fliegen';
    return false;
  }
  // Docked to it: only the seat changes.
  if (s.status === 'docked' && s.dockedTo === id) {
    if (!s.name) s.name = newName(sim.parts, s, ++s.craftCount);
    craft.gas ??= gasCapacity(sim.parts, craft.stages);
    craft.ablator ??= 1;
    craft.deploy ??= false;
    swap(s, craft, ['stages', 'name', 'charge', 'gas', 'ablator', 'deploy']);
    s.panels = s.deploy ? 1 : 0;
    s.message = `Steuerung: ${s.name}`;
    return true;
  }
  if (s.status === 'docked') undockShip(sim);
  if (s.status !== 'crashed' && s.flown) {
    const problem = parkProblem(sim.system, s);
    if (problem) {
      s.message = problem;
      return false;
    }
    s.fleet.push(asCraft(sim, s));
  }
  s.fleet.splice(s.fleet.indexOf(craft), 1);
  const at = craftState(sim.system, craft, s.time);
  // Its panels kept working while it was parked, about half the time in the sun.
  const gear = equipment(sim.parts, craft.stages, craft.deploy ? 1 : 0);
  const charge = Math.min(gear.battery, (craft.charge ?? gear.battery) + gear.solar * 0.5 * (s.time - craft.t));
  Object.assign(s, {
    charge, deploy: Boolean(craft.deploy), panels: craft.deploy ? 1 : 0, gas: craft.gas ?? gasCapacity(sim.parts, craft.stages), heat: 0, ablator: craft.ablator ?? 1, name: craft.name, craftId: craft.id, body: craft.body, r: at.r, v: at.v, stages: craft.stages,
    status: craft.status === 'landed' ? 'landed' : 'flying', flown: true, peak: craft.peak,
    visitedMoon: craft.visitedMoon, orbit: null, node: null, throttle: 0, chute: 0,
    warpIndex: 0, rcs: vec(), inAir: false, selected: null, dockedTo: null, assist: 'hold',
    message: `Steuerung: ${craft.name}`,
  });
  if (s.status === 'landed') sim.attitude.settle(s);
  else sim.attitude.face(s, scale(unit(s.v), -1));
  return true;
}

export function undockShip(sim) {
  const s = sim.state;
  if (s.status !== 'docked') return false;
  const at = targetState(sim.system, s, s.dockedTo ?? STATION);
  const back = unit(at.v);
  // Far enough away not to catch again at once.
  s.status = 'flying';
  s.r = sub(at.r, scale(back, 5));
  s.v = sub(at.v, scale(back, 0.3));
  s.orbit = null;
  s.dockedTo = null;
  s.message = 'Abgedockt';
  return true;
}

// Moves fuel between the docked pair: to the ship, or (give) to the other craft.
// A station shares the tanks of all its modules.
export function transferFuel(sim, amount = 500, give = false) {
  const s = sim.state;
  if (s.status !== 'docked') return 0;
  const craft = target(sim.system, s)?.craft;
  if (give && !craft) return 0;
  const own = s.stages[0];
  const tanks = craft ? (craft.modules ? craft.stages : [craft.stages[0]]) : [];
  const stored = craft ? tanks.reduce((n, t) => n + t.fuel, 0) : s.stationFuel;
  const room = tanks.reduce((n, t) => n + t.capacity - t.fuel, 0);
  const moved = Math.max(0, Math.min(amount, ...(give ? [own.fuel, room] : [stored, own.capacity - own.fuel])));
  own.fuel += give ? -moved : moved;
  if (!craft) s.stationFuel -= moved;
  let left = moved;
  for (const tank of tanks) {
    const share = Math.min(left, give ? tank.capacity - tank.fuel : tank.fuel);
    tank.fuel += give ? share : -share;
    left -= share;
  }
  s.message = moved ? `${Math.round(moved)} kg Treibstoff übertragen` : 'Nichts zu übertragen';
  return moved;
}
