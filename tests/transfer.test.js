import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transferKind, findTransfer, planTransfer, AIM, HOME_AIM } from '../js/core/transfer.js';
import { nodePreview, nodeVector, addNode, nodeToApsis, nodeToCircle } from '../js/core/node.js';
import { createSim, tick, stage, openChute } from '../js/core/sim.js';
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
  s.assist = 'node'; // turns the ship while waiting
  while (s.time < ignite) tick(sim);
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

// Flies the planned node with full throttle, as the hints describe it.
function burnNode(sim) {
  const s = sim.state;
  const burn = burnTime(s.stages, len(nodeVector(sim.system, s)));
  assert.ok(burn.enough && burn.stageEnough, `${burn.seconds}`);
  const ignite = s.node.t - burn.seconds / 2;
  s.assist = 'node'; // turns the ship while waiting
  while (s.time < ignite) tick(sim);
  for (let i = 0; i < 120 * 600 && s.node; i++) {
    s.throttle = 1;
    tick(sim);
  }
  s.throttle = 0;
  assert.equal(s.node, null, 'the burn completes');
}

// Lets the ship drift until the condition holds.
function drift(sim, until) {
  const s = sim.state;
  for (let i = 0; i < 2e6 && !until(); i++) {
    s.warpIndex = 7;
    tick(sim);
  }
  assert.ok(until(), `still at ${s.body} ${len(s.r)} ${s.status} ${s.message}`);
}

test('from a lunar orbit the planned course leads home and survives the way down', () => {
  for (const attitude of [undefined, spatial]) {
    const sim = inOrbit({ design: MOON_SHIP, attitude });
    const s = sim.state;
    stage(sim);
    s.stages[0].fuel *= 0.5; // the way there has used some
    const r = sim.system.moon.radius + 40000;
    Object.assign(s, { body: 'moon', r: vec(0, r), v: vec(-Math.sqrt(sim.system.moon.mu / r)), visitedMoon: true });
    assert.equal(transferKind(sim.system, s), 'return');
    const plan = planTransfer(sim.system, s);
    assert.ok(plan);
    assert.ok(plan.dv.prograde > 200 && plan.dv.prograde < 450, `${plan.dv.prograde}`);
    assert.ok(Math.abs(plan.periapsis - HOME_AIM) < 15000, `${plan.periapsis}`);
    burnNode(sim);
    drift(sim, () => s.body === 'home' && transferKind(sim.system, s) === 'homing');
    const fix = planTransfer(sim.system, s);
    assert.ok(fix, 'a correction on the way');
    if (!fix.onCourse) burnNode(sim);
    drift(sim, () => len(s.r) - R < 80000);
    s.warpIndex = 0;
    // Shield first, then the parachute.
    s.assist = 'retrograde';
    // The air may take several passes: skip the time in between.
    for (let i = 0; i < 120 * 4000 && s.status === 'flying'; i++) {
      if (!s.chute && len(s.r) - R < 5000 && len(s.v) < 250) openChute(sim);
      s.warpIndex = len(s.r) - R > 90000 ? 6 : 0;
      tick(sim);
    }
    assert.equal(s.status, 'landed', s.message);
  }
});

test('the node can be made into a circle', () => {
  const sim = inOrbit();
  const s = sim.state;
  s.v = vec(s.v.x * 1.1, 0, 0); // an ellipse
  addNode(sim.system, s);
  nodeToApsis(sim.system, s, 'apo');
  assert.ok(nodeToCircle(sim.system, s));
  const leg = nodePreview(sim.system, s).legs[0].orbit;
  const after = frame3(sim.system.home.mu, leg.r, leg.v);
  assert.ok(after.e < 1e-6, `${after.e}`);
  assert.ok(after.periapsis > R + 100000);
  assert.ok(s.node.dv.prograde > 0);
});

// Falling back from the Moon's distance towards a low point `height` above the ground, shield first.
function fallHome(height, fuel) {
  const sim = inOrbit({ design: MOON_SHIP });
  const s = sim.state;
  stage(sim);
  s.stages[0].fuel *= fuel;
  const mu = sim.system.home.mu, far = 12e6, low = R + height, r = R + 80000;
  const speed = Math.sqrt(mu * (2 / r - 2 / (far + low)));
  const side = Math.sqrt((2 * mu * far * low) / (far + low)) / r;
  Object.assign(s, { r: vec(0, r), v: vec(-side, -Math.sqrt(speed ** 2 - side ** 2)), assist: 'retrograde' });
  for (let i = 0; i < 120 * 4000 && s.status === 'flying'; i++) {
    if (!s.chute && len(s.r) - R < 5000 && len(s.v) < 250) openChute(sim);
    s.warpIndex = len(s.r) - R > 90000 ? 6 : 0;
    tick(sim);
  }
  return s;
}

test('from the Moon, entries between 30 and 40 km survive and a steep one does not', () => {
  for (const height of [30000, 35000, 40000]) {
    const s = fallHome(height, 0.4);
    assert.equal(s.status, 'landed', `${height}: ${s.message}`);
  }
  assert.equal(fallHome(15000, 0.4).status, 'crashed');
});

test('a course that is already right needs no burn', () => {
  const sim = inOrbit({ design: MOON_SHIP });
  const s = sim.state;
  const mu = sim.system.home.mu, far = 12e6, low = R + HOME_AIM, r = 9e6;
  const speed = Math.sqrt(mu * (2 / r - 2 / (far + low)));
  const side = Math.sqrt((2 * mu * far * low) / (far + low)) / r;
  Object.assign(s, { r: vec(0, r), v: vec(-side, -Math.sqrt(speed ** 2 - side ** 2)) });
  assert.equal(transferKind(sim.system, s), 'homing');
  assert.ok(planTransfer(sim.system, s).onCourse);
  assert.equal(s.node, null);
});
