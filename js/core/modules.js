// Big stations: a docked ship joins for good and is moved by the station's arm to a free berth.
// Station frame: the docking port faces +Y. Modules only ever turn in quarter turns.
import { cellsOf, layoutHeight } from './design.js';
import { mount } from './mount.js';
import { findCraft, STATION } from './station.js';
import { equipment } from './power.js';
import { gasCapacity } from './vessel.js';

export const MAX_MODULES = 12;
const WING = 5; // how far an open solar wing reaches from the hull
const CORRIDOR = 2.2; // kept free in front of the port
const AXIS = [0, 1, 0];
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];

// Turns a point of something that points along +Y so that it points along `dir` instead.
export function turn([dx, dy, dz], [x, y, z]) {
  if (dy > 0.5) return [x, y, z];
  if (dy < -0.5) return [x, 0 - y, 0 - z];
  if (dx > 0.5) return [y, 0 - x, z];
  if (dx < -0.5) return [0 - y, x, z];
  if (dz > 0.5) return [x, 0 - z, y];
  return [x, z, 0 - y];
}

const sum = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

// A box [[x0, x1], [y0, y1], [z0, z1]] from two opposite corners of a module placed at `at`.
function box(at, dir, a, b) {
  const p = turn(dir, a), q = turn(dir, b);
  return [0, 1, 2].map((i) => [at[i] + Math.min(p[i], q[i]), at[i] + Math.max(p[i], q[i])]);
}

// The room the built-in station takes up and where things can be attached to it.
// It hangs behind its port, so all of it lies at negative y.
const cylinder = (r, low, high) => [[-r, r], [low, high], [-r, r]];
const CORE = {
  solid: [cylinder(1.4, -1.6, 0), cylinder(2.4, -6.6, -1.6), cylinder(1.5, -8.5, -6.6), cylinder(2.8, -12.4, -8.5),
    [[-17.2, 17.2], [-10, -4.6], [-0.3, 0.3]], // truss and wings
    cylinder(0.3, -15.2, -12.4), [[0.5, 2.8], [-13.4, -12.4], [-1.2, 1.2]]], // mast and dish
  berths: SIDES.map((d) => ({ p: [d[0] * 2.4, -3.2, d[2] * 2.4], d })),
};

// What one module fills, in its own frame: its height, hulls, open wings and hubs.
function shape(catalog, stages) {
  const { parts } = mount(catalog, cellsOf(catalog, stages));
  const hulls = parts.filter((p) => p.face === 'stack');
  const solid = hulls.map((p) => {
    const part = catalog.parts[p.id];
    const r = Math.max(part.r, part.top ?? 0);
    return [[p.x - r, p.y, -r], [p.x + r, p.y + p.h, r]];
  });
  const wings = parts.filter((p) => p.id === 'solarWing').map((p) => {
    const x = Math.round(Math.cos(p.yaw)), z = Math.round(-Math.sin(p.yaw)); // the way it unfolds
    const thick = [0.2 * Math.abs(z), 0.2 * Math.abs(x)];
    return [[p.x - thick[0], p.y + p.h / 2 - 0.75, p.z - thick[1]], [p.x + x * WING + thick[0], p.y + p.h / 2 + 0.75, p.z + z * WING + thick[1]]];
  });
  const hubs = hulls.filter((p) => catalog.parts[p.id].berths).map((p) => ({ x: p.x, y: p.y + p.h / 2, r: p.r }));
  return { height: layoutHeight(hulls), solid, wings, hubs };
}

// The pieces a station is made of, core first: [{ stages, at, dir, name }].
// The built-in station's own hull is not among them.
export function modulesOf(s, id) {
  if (id === STATION) return s.attached?.modules ?? [];
  const craft = findCraft(s, id);
  if (!craft) return [];
  if (!craft.modules) return [{ stages: craft.stages, at: [0, 0, 0], dir: AXIS, name: craft.name }];
  let end = 0;
  return craft.modules.map(({ count, ...m }) => ({ ...m, stages: craft.stages.slice(end, (end += count)) }));
}

// How many ships have been joined to a station. Its core does not count.
export const moduleCount = (s, id) => (id === STATION
  ? s.attached?.modules.length ?? 0
  : Math.max(0, (findCraft(s, id)?.modules?.length ?? 1) - 1));

// Everything filled and every berth of a station. `port` is the height of its docking port.
export function survey(catalog, s, id) {
  const builtin = id === STATION;
  const solid = builtin ? [...CORE.solid] : [], wings = [];
  const hubs = [], ends = [];
  let port = 0;
  modulesOf(s, id).forEach((m, i) => {
    const sh = shape(catalog, m.stages);
    if (!builtin && i === 0) port = sh.height;
    solid.push(...sh.solid.map(([a, b]) => box(m.at, m.dir, a, b)));
    wings.push(...sh.wings.map(([a, b]) => box(m.at, m.dir, a, b)));
    for (const h of sh.hubs) {
      for (const side of SIDES) {
        hubs.push({ p: sum(m.at, turn(m.dir, [h.x + side[0] * h.r, h.y, side[2] * h.r])), d: turn(m.dir, side) });
      }
    }
    ends.push({ p: m.at, d: m.dir.map((v) => 0 - v) }); // its far end
  });
  // Ships have to be able to get to the port.
  solid.push(cylinder(CORRIDOR, port, port + 80));
  return { solid, wings, port, berths: [...(builtin ? CORE.berths : []), ...hubs, ...ends] };
}

// Touching is fine, and so is the odd rivet.
const overlaps = (a, b) => [0, 1, 2].every((i) => a[i][0] < b[i][1] - 0.2 && b[i][0] < a[i][1] - 0.2);

// Where a ship would go: { at, dir } at the first berth with room, or null. Its nose meets
// the berth and its tail points outward.
export function fit(catalog, s, id, stages) {
  const station = survey(catalog, s, id);
  const own = shape(catalog, stages);
  // First with room for the solar wings as well, then hulls only.
  for (const careful of [true, false]) {
    const theirs = careful ? [...station.solid, ...station.wings] : station.solid;
    for (const { p, d } of station.berths) {
      const at = p.map((v, i) => v + d[i] * own.height), dir = d.map((v) => 0 - v);
      const mine = [...own.solid, ...(careful ? own.wings : [])].map(([a, b]) => box(at, dir, a, b));
      if (!mine.some((m) => theirs.some((t) => overlaps(m, t)))) return { at, dir };
    }
  }
  return null;
}

const catalogOf = (sim) => ({ parts: sim.parts });
const FULL = 'Kein freier Anlegeplatz: ein Verbindungsknoten schafft neue';

// Why the ship cannot be joined to the station it is docked at, or null.
export function joinProblem(sim) {
  const s = sim.state;
  if (s.status !== 'docked') return 'Erst andocken';
  const id = s.dockedTo ?? STATION;
  if (moduleCount(s, id) >= MAX_MODULES) return `Höchstens ${MAX_MODULES} Module je Station`;
  return fit(catalogOf(sim), s, id, s.stages) ? null : FULL;
}

// Makes the docked ship a module of the station. The caller then starts a new flight.
export function join(sim) {
  const s = sim.state;
  const problem = joinProblem(sim);
  if (problem) {
    s.message = problem;
    return null;
  }
  const id = s.dockedTo ?? STATION;
  const spot = fit(catalogOf(sim), s, id, s.stages);
  const stages = structuredClone(s.stages);
  const name = s.name ?? `Modul ${moduleCount(s, id) + 1}`;
  let station = 'Station';
  if (id === STATION) {
    s.attached ??= { modules: [] };
    // The fuel goes into the station's common tank.
    for (const stage of stages) {
      s.stationFuel += stage.fuel;
      stage.fuel = 0;
    }
    s.attached.modules.push({ stages, ...spot, name });
  } else {
    const craft = findCraft(s, id);
    if (!craft.modules) {
      craft.modules = [{ count: craft.stages.length, at: [0, 0, 0], dir: [...AXIS], name: craft.name }];
      if (/^(Schiff|Sonde) \d+$/.test(craft.name)) craft.name = `Station ${craft.name.split(' ')[1]}`;
    }
    craft.stages.push(...stages);
    craft.modules.push({ count: stages.length, ...spot, name });
    // Batteries and gas go into the common supply.
    craft.charge = Math.min(equipment(sim.parts, craft.stages).battery, (craft.charge ?? 0) + s.charge);
    craft.gas = Math.min(gasCapacity(sim.parts, craft.stages), (craft.gas ?? 0) + s.gas);
    craft.deploy = Boolean(craft.deploy || s.deploy);
    station = craft.name;
  }
  // The ship is part of the station now; this flight no longer carries its identity.
  s.craftId = s.name = null;
  return { station, count: moduleCount(s, id) };
}
