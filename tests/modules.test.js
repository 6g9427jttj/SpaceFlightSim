import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSim, tick, transferFuel, serialize, restore } from '../js/core/sim.js';
import { turn, fit, join, joinProblem, modulesOf, moduleCount, survey, MAX_MODULES } from '../js/core/modules.js';
import { designCatalog, STARTER } from '../js/core/design.js';
import { createStages, gasCapacity } from '../js/core/vessel.js';
import { equipment } from '../js/core/power.js';
import { park, switchTo, world } from '../js/core/fleet.js';
import { stationState, STATION } from '../js/core/station.js';
import { completed } from '../js/core/missions.js';
import { vec } from '../js/core/vec.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const bodies = load('bodies'), catalog = load('parts'), missions = load('missions');
const fresh = () => createSim(bodies, designCatalog(catalog, STARTER));
const stagesOf = (...ids) => createStages(designCatalog(catalog, ids.map((id, y) => ({ id, x: 3, y }))));
const TANK = ['booster', 'tankSmall', 'port'];
const HUB = ['gasTank', 'battery', 'hub', 'probe', 'port'];

// Docks a ship made of these parts at the station with this id.
function arrive(sim, id, parts) {
  Object.assign(sim.state, { status: 'docked', dockedTo: id, stages: stagesOf(...parts), flown: true, gas: 150, charge: 100 });
}

test('a module can be turned to face any of the six ways', () => {
  for (const dir of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    assert.deepEqual(turn(dir, [0, 1, 0]), dir);
    // Lengths stay: it is a rotation.
    assert.equal(Math.hypot(...turn(dir, [1, 2, 3])), Math.hypot(1, 2, 3));
  }
});

// No two modules may fill the same room.
function separate(sim, id) {
  const all = modulesOf(sim.state, id);
  const boxes = all.map((m) => survey({ parts: sim.parts }, { attached: { modules: [m] } }, STATION).solid.slice(7, -1));
  const clash = (a, b) => [0, 1, 2].every((i) => a[i][0] < b[i][1] - 0.2 && b[i][0] < a[i][1] - 0.2);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = 0; j < i; j++) assert.ok(!boxes[i].some((a) => boxes[j].some((b) => clash(a, b))), `${i} and ${j}`);
  }
}

test('ships joined to the station get berths of their own and share its tank', () => {
  const sim = fresh();
  const s = sim.state;
  assert.equal(joinProblem(sim), 'Erst andocken');
  let added = 0;
  for (let i = 0; i < 4; i++) {
    arrive(sim, STATION, TANK);
    s.name = `Fähre ${i}`;
    added += s.stages[0].fuel;
    assert.deepEqual(join(sim), { station: 'Station', count: i + 1 });
  }
  assert.equal(s.stationFuel, 6000 + added);
  assert.equal(moduleCount(s, STATION), 4);
  assert.ok(modulesOf(s, STATION).every((m) => m.stages.every((st) => st.fuel === 0)));
  separate(sim, STATION);
  assert.ok(completed(missions, sim, []).includes('build'));
  // The next flight still has the station as it was built.
  const next = fresh();
  Object.assign(next.state, world(s));
  assert.equal(moduleCount(next.state, STATION), 4);
  const loaded = fresh();
  restore(loaded, serialize(next));
  assert.equal(moduleCount(loaded.state, STATION), 4);
});

test('a parked ship grows into a station that pools fuel, power and gas', () => {
  const sim = fresh();
  const s = sim.state;
  const r = 700000;
  Object.assign(s, { status: 'flying', flown: true, stages: stagesOf(...HUB), r: vec(r), v: vec(0, Math.sqrt(sim.system.home.mu / r)) });
  const core = park(sim);
  assert.equal(moduleCount(s, core.id), 0);
  for (let i = 0; i < 3; i++) {
    arrive(sim, core.id, TANK);
    assert.ok(join(sim), s.message);
  }
  assert.equal(core.name, 'Station 1');
  assert.equal(moduleCount(s, core.id), 3);
  assert.equal(modulesOf(s, core.id).length, 4);
  separate(sim, core.id);
  // Three tanks' worth of everything.
  const gear = equipment(sim.parts, core.stages);
  assert.equal(gear.battery, 1000 + 150);
  assert.ok(core.charge > 0 && core.charge <= gear.battery);
  assert.ok(core.gas > 0 && core.gas <= gasCapacity(sim.parts, core.stages));

  arrive(sim, core.id, TANK);
  s.stages[0].fuel = 0;
  assert.equal(transferFuel(sim, 5000), 2000, 'fuel comes from all the tanks together');
  assert.equal(transferFuel(sim, 500, true), 500);
  assert.equal(core.stages.reduce((n, st) => n + st.fuel, 0), 4500);
  // Thruster gas flows from the station's tanks.
  s.gas = 0;
  core.gas = 80;
  tick(sim);
  assert.equal(s.gas, 80);
  assert.equal(core.gas, 0);
  // It is a place to visit, not a ship to fly.
  assert.ok(!switchTo(sim, core.id));
  assert.match(s.message, /nicht fliegen/);

  const loaded = fresh();
  restore(loaded, serialize(sim));
  assert.equal(modulesOf(loaded.state, core.id).length, 4);
  const broken = JSON.parse(serialize(sim));
  broken.fleet[0].modules[0].count = 99;
  assert.throws(() => restore(fresh(), JSON.stringify(broken)));
});

test('hubs make room for more, and there is an end to it', () => {
  const sim = fresh();
  const s = sim.state;
  const catalogOnly = { parts: sim.parts };
  const free = survey(catalogOnly, s, STATION).berths.length;
  arrive(sim, STATION, HUB);
  join(sim);
  assert.equal(survey(catalogOnly, s, STATION).berths.length, free + 4 + 1);
  for (let i = 1; i < MAX_MODULES; i++) {
    arrive(sim, STATION, i % 3 ? TANK : HUB);
    assert.ok(join(sim), `${i}: ${s.message}`);
  }
  separate(sim, STATION);
  arrive(sim, STATION, TANK);
  assert.match(joinProblem(sim), /Höchstens/);
  assert.equal(join(sim), null);
  assert.equal(s.status, 'docked');
});

test('the side of the station near its port is filled first', () => {
  const sim = fresh();
  const spot = fit({ parts: sim.parts }, sim.state, STATION, stagesOf(...TANK));
  assert.ok(Math.abs(spot.at[1] + 3.2) < 1e-9);
  // Its nose meets the hull and its tail points away.
  assert.deepEqual(spot.dir.map(Math.abs), [1, 0, 0]);
  assert.equal(Math.sign(spot.at[0]), -Math.sign(spot.dir[0]));
});

test('berths that are taken or blocked are passed over', () => {
  const sim = fresh();
  const s = sim.state;
  const taken = [];
  for (let i = 0; i < 6; i++) {
    arrive(sim, STATION, TANK);
    assert.ok(join(sim), s.message);
    const { at, dir } = s.attached.modules.at(-1);
    taken.push([...at, ...dir].join());
  }
  assert.equal(new Set(taken).size, 6);
});
