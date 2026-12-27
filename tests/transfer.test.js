import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transferKind, findTransfer, planTransfer, AIM } from '../js/core/transfer.js';
import { nodePreview, nodeVector } from '../js/core/node.js';
import { createSim, tick, stage } from '../js/core/sim.js';
import { burnTime } from '../js/core/vessel.js';
import { completed } from '../js/core/missions.js';
import { designCatalog, SATELLITE, MOON_SHIP } from '../js/core/design.js';
import { park } from '../js/core/fleet.js';
import { frame3 } from '../js/core/orbit3.js';
import { spatial } from '../js/core/attitude3d.js';
import { vec, len } from '../js/core/vec.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const bodies = json('bodies.json'), catalog = json('parts.json'), missions = json('missions.json');
const R = 600000;

// A ship coasting on a circle, leaning `tilt` degrees against the flat plane.
function inOrbit({ altitude = 100000, tilt = 0, attitude, design = MOON_SHIP, start = 0 } = {}) {
  const sim = createSim(bodies, designCatalog(catalog, design), attitude);
  const r = R + altitude, speed = Math.sqrt(sim.system.home.mu / r), a = (tilt * Math.PI) / 180;
  Object.assign(sim.state, {
    status: 'flying', flown: true, time: start, r: vec(0, r), v: vec(-speed * Math.cos(a), 0, speed * Math.sin(a)),
  });
  return sim;
}

// The height over the Moon at the closest point of the path the node leads to.
function arrival(sim) {
  const legs = nodePreview(sim.system, sim.state).legs;
  assert.equal(legs[1]?.orbit.body, 'moon', 'the planned path meets the Moon');
  return frame3(sim.system.moon.mu, legs[1].orbit.r, legs[1].orbit.v).periapsis - sim.system.moon.radius;
}

test('from a low orbit the planned burn reaches the Moon just above its surface', () => {
  for (const options of [{}, { altitude: 250000, start: 40000 }, { attitude: spatial }, { attitude: spatial, start: 90000 }]) {
    const sim = inOrbit(options);
    assert.equal(transferKind(sim.system, sim.state), 'depart');
    const plan = planTransfer(sim.system, sim.state);
    assert.ok(plan, JSON.stringify({ start: options.start ?? 0 }));
    assert.ok(plan.t >= sim.state.time + 60);
    assert.ok(plan.dv.prograde > 700 && plan.dv.prograde < 1000, `${plan.dv.prograde}`);
    assert.ok(Math.abs(arrival(sim) - AIM) < 15000, `${arrival(sim)}`);
  }
});

test('there is nothing to plan on the ground, in the air or around the Moon', () => {
  const sim = createSim(bodies, catalog);
  assert.equal(transferKind(sim.system, sim.state), null);
  const low = inOrbit({ altitude: 50000 });
  assert.equal(findTransfer(low.system, low.state), null);
  const moon = inOrbit();
  moon.state.body = 'moon';
  assert.equal(transferKind(moon.system, moon.state), null);
});

test('flying the planned burn still meets the Moon, and a correction trims it', () => {
  const sim = inOrbit({ attitude: spatial, design: SATELLITE });
  const s = sim.state;
  stage(sim); // the upper stage goes to the Moon
  planTransfer(sim.system, s);
  const burn = burnTime(s.stages, len(nodeVector(sim.system, s)));
  assert.ok(burn.stageEnough);
  const ignite = s.node.t - burn.seconds / 2;
  while (s.time < ignite) tick(sim);
  s.assist = 'node';
  for (let i = 0; i < 120 * 300 && s.node; i++) {
    s.throttle = 1;
    tick(sim);
  }
  s.throttle = 0;
  assert.equal(s.node, null, 'the burn completes');
  assert.equal(transferKind(sim.system, s), 'correct');
  const fix = planTransfer(sim.system, s);
  assert.ok(fix);
  assert.ok(Math.hypot(fix.dv.prograde, fix.dv.radial, fix.dv.normal) < 80, JSON.stringify(fix.dv));
  assert.ok(Math.abs(arrival(sim) - AIM) < 15000, `${arrival(sim)}`);
});

test('a probe parked with open wings completes the satellite missions', () => {
  const sim = inOrbit({ design: SATELLITE });
  stage(sim);
  stage(sim);
  sim.state.deploy = true;
  sim.state.panels = 1;
  assert.ok(park(sim));
  const done = completed(missions, sim, []);
  assert.ok(done.includes('satellite'));
  assert.ok(!done.includes('moonsat'));
  sim.state.fleet[0].body = 'moon';
  assert.ok(completed(missions, sim, []).includes('moonsat'));
  sim.state.fleet[0].deploy = false;
  assert.ok(!completed(missions, sim, []).includes('moonsat'));
});
