import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSim, tick, stage, openChute, undock, transferFuel, planar } from '../js/core/sim.js';
import { spatial } from '../js/core/attitude3d.js';
import { addNode, adjustNode, nodeToApsis, nodeToPlane, planeAngle, nodeVector, nodePreview } from '../js/core/node.js';
import { stationState, target, cycleTarget, craftState, dockingGuide } from '../js/core/station.js';
import { landing, brakeHeight } from '../js/core/landing.js';
import { emptyRecords, readRecords, track, flagProblem, plantFlag } from '../js/core/records.js';
import { park, switchTo, world, parkProblem } from '../js/core/fleet.js';
import { serialize, restore } from '../js/core/sim.js';
import { checkDesign, toStages, toCells, layout, designStats, designCatalog, reach, STARTER, MOON_SHIP } from '../js/core/design.js';
import { createStages, burnTime, deltaV } from '../js/core/vessel.js';
import { nextStop, skipIndex } from '../js/core/warp.js';
import { WARPS } from '../js/core/sim.js';
import { SUN, updatePower, inSunlight, link } from '../js/core/power.js';
import { bodyState, moonNormal } from '../js/core/bodies.js';
import { completed } from '../js/core/missions.js';
import { frame3, apsisTimes } from '../js/core/orbit3.js';
import { propagate } from '../js/core/orbit.js';
import { vec, add, len, sub, scale, unit, dot, polar, angleOf } from '../js/core/vec.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const bodies = json('bodies.json'), catalog = json('parts.json'), missions = json('missions.json');
const fresh = (attitude = planar, parts = catalog) => createSim(bodies, parts, attitude);
const R = 600000;

function inOrbit(sim, altitude) {
  const r = R + altitude;
  Object.assign(sim.state, { status: 'flying', r: vec(r), v: vec(0, Math.sqrt(sim.system.home.mu / r)) });
}

test('step 8: two nodes circularise at 500 km within 2 km', () => {
  for (const attitude of [planar, spatial]) {
    const sim = fresh(attitude);
    const s = sim.state;
    const { mu } = sim.system.home;
    stage(sim);
    inOrbit(sim, 100000);
    stage(sim);
    const burn = () => {
      const t = s.node.t;
      const size = len(nodeVector(sim.system, s));
      const lead = size / (60000 / 6300) / 2;
      s.assist = 'node';
      s.warpIndex = 3;
      while (s.time < t - lead - 20) tick(sim);
      s.warpIndex = 0;
      while (s.time < t - lead) tick(sim);
      for (let i = 0; i < 120 * 300 && s.node; i++) {
        const left = len(nodeVector(sim.system, s));
        const want = Math.min(1, Math.max(0.05, left / 20));
        tick(sim, { throttle: s.throttle < want ? 1 : -1 });
      }
      assert.equal(s.node, null, 'burn finished');
    };
    const a = R + 100000, b = R + 500000;
    addNode(sim.system, s);
    adjustNode(s, 'prograde', Math.sqrt(mu / a) * (Math.sqrt((2 * b) / (a + b)) - 1));
    assert.ok(Math.abs(frame3(mu, nodePreview(sim.system, s).legs[0].state.r, nodePreview(sim.system, s).legs[0].state.v).apoapsis - b) < 100);
    burn();
    addNode(sim.system, s);
    assert.ok(nodeToApsis(sim.system, s, 'apo'));
    const at = nodePreview(sim.system, s).legs[0].state;
    adjustNode(s, 'prograde', Math.sqrt(mu / len(at.r)) - len(at.v));
    burn();
    const o = frame3(mu, s.r, s.v);
    assert.ok(Math.abs(o.apoapsis - b) < 2000 && Math.abs(o.periapsis - b) < 2000, `${o.periapsis - R} / ${o.apoapsis - R}`);
    assert.ok(completed(missions, sim, []).includes('high'));
  }
});

// Flies an entry from a 100 km orbit, shield first, until landed or destroyed.
function enter(periapsis, { shield = true, chute = true } = {}) {
  const sim = fresh();
  const s = sim.state;
  inOrbit(sim, 100000);
  stage(sim);
  const a = R + 100000, p = R + periapsis;
  s.v = vec(0, Math.sqrt(sim.system.home.mu / a) * Math.sqrt((2 * p) / (a + p)));
  s.assist = shield ? 'retrograde' : 'prograde';
  s.angle = angleOf(s.v) + (shield ? Math.PI : 0);
  let peak = 0;
  s.warpIndex = 4;
  for (let i = 0; i < 120 * 3000 && s.status === 'flying'; i++) {
    tick(sim);
    peak = Math.max(peak, s.heat);
    if (chute && !s.chute && len(s.r) - R < 4900 && len(s.v) < 250) openChute(sim);
  }
  return { sim, peak };
}

test('step 10: a shallow entry survives and lands on the parachute', () => {
  const { sim, peak } = enter(30000);
  console.log('  shallow peak heat', peak.toFixed(2), 'shield left', sim.state.ablator.toFixed(2), sim.state.message);
  assert.equal(sim.state.status, 'landed', sim.state.message);
});

test('step 10: a steep entry destroys the ship', () => {
  const sim = fresh();
  const s = sim.state;
  inOrbit(sim, 100000);
  stage(sim);
  s.r = vec(R + 80000);
  s.v = vec(-2600, 800);
  s.assist = 'retrograde';
  s.angle = angleOf(s.v) + Math.PI;
  for (let i = 0; i < 120 * 600 && s.status === 'flying'; i++) tick(sim);
  assert.equal(s.message, 'Beim Wiedereintritt verglüht');
});

test('step 10: without the shield facing forward the same shallow entry burns up', () => {
  assert.equal(enter(30000, { shield: false }).sim.state.message, 'Beim Wiedereintritt verglüht');
});

const withPort = () => designCatalog(catalog, [...STARTER, { id: 'port', x: 3, y: 14 }]);

test('step 11: docking, fuel transfer and undocking', () => {
  for (const attitude of [planar, spatial]) {
    const sim = fresh(attitude, withPort());
    const s = sim.state;
    stage(sim);
    s.status = 'flying';
    stage(sim);
    const station = stationState(sim.system, 0);
    const forward = unit(station.v);
    s.r = sub(station.r, scale(forward, 3));
    s.v = sub(station.v, scale(forward, -0.3));
    // Point prograde, then drift in.
    if (attitude === planar) s.angle = s.hold = angleOf(station.v);
    else s.assist = 'prograde';
    if (attitude === spatial) {
      const keep = { r: s.r, v: s.v, time: s.time };
      for (let i = 0; i < 400; i++) spatial.steer(s, {});
      Object.assign(s, keep);
    }
    for (let i = 0; i < 120 * 30 && s.status === 'flying'; i++) tick(sim);
    assert.equal(s.status, 'docked', `${target(sim.system, s)?.distance}`);
    assert.ok(completed(missions, sim, []).includes('dock'));
    s.stages[0].fuel -= 800;
    assert.equal(transferFuel(sim), 500);
    assert.ok(undock(sim));
    for (let i = 0; i < 240; i++) tick(sim);
    assert.equal(s.status, 'flying');
  }
});

test('step 12: designs split into stages and are checked', () => {
  assert.deepEqual(checkDesign(catalog, STARTER), []);
  assert.equal(toStages(catalog, STARTER).length, 2);
  assert.ok(checkDesign(catalog, ['tankSmall']).length > 0);
  assert.ok(checkDesign(catalog, ['pod', 'tankSmall']).length > 0);
  const [lower, upper] = designStats(catalog, STARTER);
  assert.ok(Math.abs(lower.deltaV - 3232) < 5 && Math.abs(upper.deltaV - 3410) < 5);
  const three = ['pod', 'tankSmall', 'vacuum', 'decoupler', 'tankLarge', 'vacuum', 'decoupler', 'tankLarge', 'tankLarge', 'booster'];
  assert.deepEqual(checkDesign(catalog, three), []);
  assert.equal(designStats(catalog, three).length, 3);
});

test('grid: stages, several engines and building rules', () => {
  const at = (id, x, y) => ({ id, x, y });
  // Two boosters side by side under two tanks.
  const wide = [at('booster', 3, 0), at('booster', 4, 0), at('tankSmall', 3, 1), at('tankSmall', 4, 1), at('pod', 3, 2)];
  assert.deepEqual(checkDesign(catalog, wide), []);
  const [stage1] = createStages(designCatalog(catalog, wide));
  assert.equal(stage1.thrust, 900000);
  assert.ok(Math.abs(stage1.isp - 290) < 1e-9);
  const xs = layout(catalog, [stage1]).map((p) => p.x);
  assert.deepEqual([...new Set(xs)].sort((a, b) => a - b), [0, 3.2]);

  const bad = (cells, word) => assert.ok(checkDesign(catalog, cells).some((p) => p.includes(word)), word);
  bad([at('pod', 3, 2), at('tankSmall', 3, 1), at('booster', 3, 0), at('tankSmall', 6, 1)], 'verbunden');
  bad([at('pod', 3, 1), at('tankSmall', 3, 1), at('booster', 3, 0)], 'überlappen');
  bad([at('pod', 3, 16)], 'Raster');
  bad([at('pod', 3, 2), at('booster', 3, 1), at('tankSmall', 3, 0)], 'frei');
  bad([at('pod', 3, 3), at('tankLarge', 3, 1), at('booster', 3, 0), at('decoupler', 4, 1)], 'Trennebene');
});

test('grid: older list designs and saves keep their shape', () => {
  const list = ['chute', 'pod', 'tankSmall', 'legs', 'vacuum'];
  assert.deepEqual(checkDesign(catalog, list), []);
  assert.equal(toCells(catalog, list).find((c) => c.id === 'pod').x, 3);
  const stages = createStages(designCatalog(catalog, STARTER));
  const height = (s) => Math.max(...layout(catalog, s).map((p) => p.y + p.h));
  const saved = stages.map(({ cells, ...s }) => s);
  assert.ok(Math.abs(height(stages) - height(saved)) < 1e-9);
});

test('step 9: missions complete once', () => {
  const sim = fresh();
  inOrbit(sim, 100000);
  const ids = completed(missions, sim, []);
  assert.deepEqual(ids, ['space', 'orbit']);
  assert.deepEqual(completed(missions, sim, ids), []);
});

test('mission 1 can be flown the way its hints describe', () => {
  const sim = fresh();
  const s = sim.state;
  const apoapsis = () => frame3(sim.system.home.mu, s.r, s.v).apoapsis - R;
  let burning = true;
  let done = [];
  s.warpIndex = 0;
  for (let i = 0; i < 120 * 1800 && s.status !== 'crashed' && !done.includes('hop'); i++) {
    if (s.chute >= 1) s.warpIndex = 3;
    if (burning && s.status === 'flying' && apoapsis() > 6000) burning = false;
    const falling = s.status === 'flying' && s.r.y * s.v.y < 0;
    if (falling && s.stages.length > 1) stage(sim);
    if (falling && !s.chute && len(s.r) - R < 4900 && len(s.v) < 250) openChute(sim);
    tick(sim, { throttle: burning ? 1 : -1 });
    done = [...done, ...completed(missions, sim, done)];
  }
  assert.ok(done.includes('hop'), `${s.status} ${s.message}`);
});

test('craft: park one in orbit, launch another, dock, share fuel and switch', () => {
  for (const attitude of [planar, spatial]) {
    const withPorts = () => fresh(attitude, withPort());
    const first = withPorts();
    assert.match(parkProblem(first.system, first.state), /nicht gestartet/);
    stage(first);
    inOrbit(first, 200000);
    first.state.flown = true;
    stage(first);
    first.state.time = 500;
    const craft = park(first);
    assert.equal(craft.name, 'Schiff 1');

    const sim = withPorts();
    const s = sim.state;
    Object.assign(s, world(first.state));
    s.status = 'flying';
    s.flown = true;
    stage(sim);
    stage(sim);
    s.time = 2000;
    s.selected = craft.id;
    const at = craftState(sim.system, craft, s.time);
    const forward = unit(at.v);
    s.r = sub(at.r, scale(forward, 3));
    s.v = sub(at.v, scale(forward, -0.3));
    attitude.face(s, forward);
    if (attitude === spatial) s.assist = 'prograde';
    for (let i = 0; i < 120 * 30 && s.status === 'flying'; i++) tick(sim);
    assert.equal(s.status, 'docked', `${target(sim.system, s).distance}`);
    assert.equal(s.dockedTo, craft.id);

    const before = s.stages[0].fuel;
    s.stages[0].fuel -= 700;
    assert.equal(transferFuel(sim), 500);
    assert.equal(transferFuel(sim, 100, true), 100);
    assert.equal(s.stages[0].fuel, before - 300);

    // Change seats while docked, then leave with the old craft.
    assert.ok(switchTo(sim, craft.id));
    assert.equal(s.name, 'Schiff 1');
    assert.equal(s.fleet[0].name, 'Schiff 2');
    assert.ok(undock(sim));
    for (let i = 0; i < 120; i++) tick(sim);
    assert.equal(s.status, 'flying');

    // And hop over to the other one.
    const saved = serialize(sim);
    assert.ok(switchTo(sim, s.fleet[0].id));
    assert.equal(s.name, 'Schiff 2');
    assert.equal(s.fleet.length, 1);
    const again = withPorts();
    restore(again, saved);
    assert.equal(again.state.fleet.length, 1);
  }
});

test('craft: parked orbits keep running and unstable ones cannot be parked', () => {
  const sim = fresh();
  const s = sim.state;
  inOrbit(sim, 100000);
  s.flown = true;
  s.v = scale(s.v, 0.8);
  assert.equal(park(sim), null);
  assert.equal(s.fleet.length, 0);
  inOrbit(sim, 100000);
  const craft = park(sim);
  const later = craftState(sim.system, craft, 1e6);
  assert.ok(Math.abs(len(later.r) - R - 100000) < 1);
  s.selected = null;
  assert.equal(cycleTarget(sim.system, s).id, 'station');
});

test('power: charges in sunlight, drains in shadow, steering needs charge', () => {
  for (const attitude of [planar, spatial]) {
    const sim = fresh(attitude);
    const s = sim.state;
    assert.equal(s.charge, 200);
    inOrbit(sim, 100000);
    s.charge = 50;
    s.r = scale(SUN, R + 100000);
    s.v = vec(-SUN.y * 2000, SUN.x * 2000);
    assert.ok(inSunlight(sim));
    updatePower(sim, 100);
    assert.ok(Math.abs(s.charge - 53) < 1e-6);
    s.r = scale(SUN, -(R + 100000));
    assert.ok(!inSunlight(sim));
    updatePower(sim, 100);
    assert.ok(Math.abs(s.charge - 51) < 1e-6);
    // Turning costs charge; an empty battery leaves the ship as it is.
    const turn = attitude === planar ? { turn: 1 } : { pitch: 1 };
    for (let i = 0; i < 120; i++) tick(sim, turn);
    assert.ok(s.charge < 50 && s.charge > 48, `${s.charge}`);
    s.charge = 0;
    const nose = attitude.forward(s);
    for (let i = 0; i < 60; i++) tick(sim, turn);
    assert.ok(len(sub(attitude.forward(s), nose)) < 1e-9);
  }
});

test('comms: ground coverage, range, line of sight and relays', () => {
  const sim = fresh();
  const s = sim.state;
  assert.deepEqual(link(sim), []);
  for (let a = 0; a < 6.3; a += 0.1) {
    s.r = polar(a, R + 100000);
    assert.ok(link(sim), `gap at ${a}`);
  }
  // Far behind the moon nothing gets through without help, and the small antenna is too weak anyway.
  const moonAt = bodyState(sim.system, 'moon', 0).r;
  const away = unit(moonAt);
  Object.assign(s, { body: 'moon', r: scale(away, 260000) });
  assert.equal(link(sim), null);
  s.stages.at(-1).parts.push('dish');
  assert.equal(link(sim), null);
  // A relay with its own dish, off to the side of the moon.
  const side = vec(-away.y, away.x);
  s.fleet = [{ id: 'craft1', name: 'Relais', body: 'moon', status: 'landed', charge: 100,
    r: add(scale(side, 1000000), scale(away, 200000)), v: vec(), t: 0, stages: [{ parts: ['pod', 'dish'] }] }];
  assert.deepEqual(link(sim), ['Relais']);
});

test('the moon rocket has more delta-v than the standard one and keeps its link at the moon', () => {
  assert.deepEqual(checkDesign(catalog, MOON_SHIP), []);
  const total = (d) => designStats(catalog, d).reduce((sum, st) => sum + st.deltaV, 0);
  assert.ok(total(MOON_SHIP) > total(STARTER) + 150);
  const sim = fresh(planar, designCatalog(catalog, MOON_SHIP));
  const moonAt = bodyState(sim.system, 'moon', 0).r;
  Object.assign(sim.state, { body: 'moon', r: scale(unit(moonAt), -260000) });
  assert.ok(link(sim));
});

test('new missions: park, join an own craft, relay', () => {
  const sim = fresh();
  const s = sim.state;
  assert.ok(!completed(missions, sim, []).includes('park'));
  inOrbit(sim, 100000);
  s.flown = true;
  const craft = park(sim);
  assert.ok(completed(missions, sim, []).includes('park'));
  assert.ok(!completed(missions, sim, []).includes('join'));
  Object.assign(s, { status: 'docked', dockedTo: craft.id });
  assert.ok(completed(missions, sim, []).includes('join'));
});

test('saves reject unknown parts and broken fleets', () => {
  const sim = fresh();
  const good = JSON.parse(serialize(sim));
  restore(fresh(), JSON.stringify(good));
  assert.throws(() => restore(fresh(), JSON.stringify({ ...good, stages: [{ parts: ['warp'] }] })));
  assert.throws(() => restore(fresh(), JSON.stringify({ ...good, fleet: [{ body: 'mars' }] })));
});

test('a renamed craft keeps its identity', () => {
  const sim = fresh();
  const s = sim.state;
  inOrbit(sim, 100000);
  s.flown = true;
  const first = park(sim);
  first.name = 'Relais';
  inOrbit(sim, 120000);
  assert.ok(switchTo(sim, first.id));
  assert.equal(s.fleet.length, 1);
  assert.notEqual(s.fleet[0].id, first.id);
  assert.ok(switchTo(sim, s.fleet[0].id));
  assert.deepEqual(s.fleet.map((c) => c.id), [first.id]);
});

test('thrusters run out of gas and are refilled at the station', () => {
  const sim = fresh();
  const s = sim.state;
  inOrbit(sim, 100000);
  s.gas = 1;
  for (let i = 0; i < 240; i++) tick(sim, { forward: 1 });
  assert.equal(s.gas, 0);
  assert.equal(s.message, 'Düsengas leer');
  s.status = 'docked';
  s.dockedTo = 'station';
  tick(sim);
  assert.equal(s.gas, 200);
});

test('the Moon orbit is tilted in 3D only, at the same distance', () => {
  const flat = fresh(), solid = fresh(spatial);
  for (const t of [0, 5000, 40000]) {
    const a = bodyState(flat.system, 'moon', t).r, b = bodyState(solid.system, 'moon', t).r;
    assert.ok(!a.z);
    assert.ok(Math.abs(len(a) - len(b)) < 1e-3);
  }
  const top = bodyState(solid.system, 'moon', (Math.PI / 2 - solid.system.moon.phase) / solid.system.moon.rate).r;
  assert.ok(Math.abs(top.z / len(top) - Math.sin(Math.PI / 30)) < 1e-6);
  assert.ok(Math.abs(top.z) < solid.system.moon.soi, 'still reachable without a plane change');
});

test('a plane change node tilts the orbit into the Moon plane', () => {
  const sim = fresh(spatial);
  const s = sim.state;
  inOrbit(sim, 100000);
  const normal = moonNormal(sim.system);
  addNode(sim.system, s);
  assert.ok(nodeToPlane(sim.system, s, normal));
  const after = nodePreview(sim.system, s).legs[0];
  const r = after.state.r, v = after.state.v;
  assert.ok(planeAngle({ r, v }, normal) < 1e-3);
  assert.ok(Math.abs(len(v) - len(s.v)) < 1, 'the speed stays the same');
});

test('lining up planes keeps a retrograde orbit retrograde', () => {
  const sim = fresh(spatial);
  const s = sim.state;
  inOrbit(sim, 100000);
  s.v = scale(s.v, -1);
  addNode(sim.system, s);
  assert.ok(nodeToPlane(sim.system, s, moonNormal(sim.system)));
  assert.ok(len(nodeVector(sim.system, s)) < 300);
});

test('new parts: more gas, less drag, and a heavy engine lifts more', () => {
  const plain = fresh(), s = plain.state;
  assert.equal(s.gas, 200);
  const tanks = { ...catalog, starterRocket: [['pod', 'gasTank', 'gasTank', 'tankSmall', 'heavy']] };
  assert.equal(fresh(planar, tanks).state.gas, 600);
  const speed = (list) => {
    const sim = fresh(planar, { ...catalog, starterRocket: [list] });
    Object.assign(sim.state, { status: 'flying', r: vec(0, R + 1000), v: vec(300, 0) });
    for (let i = 0; i < 1200; i++) tick(sim);
    return len(sim.state.v);
  };
  assert.ok(speed(['nose', 'pod', 'tankSmall']) > speed(['chute', 'pod', 'tankSmall']) + 1);
  const big = [{ id: 'heavy', x: 3, y: 0 }, { id: 'tankLarge', x: 3, y: 1 }, { id: 'pod', x: 3, y: 3 }, { id: 'nose', x: 3, y: 4 }];
  assert.deepEqual(checkDesign(catalog, big), []);
  assert.ok(designStats(catalog, big)[0].twr > 5);
});

test('braking height follows from speed, gravity and thrust', () => {
  // Straight down at 100 m/s with 20 m/s² against 10 m/s² of gravity: about 500 m.
  const height = brakeHeight(-100, 0, 10 * R ** 2, R, 20);
  assert.ok(height > 450 && height < 520, `${height}`);
  assert.equal(brakeHeight(-100, 0, 10 * R ** 2, R, 9), Infinity);
  // Sideways speed costs braking distance in time, which costs height too.
  assert.ok(brakeHeight(-100, 100, 10 * R ** 2, R, 20) > height);
});

test('the landing aid only speaks up on the way down', () => {
  const sim = fresh(spatial);
  const s = sim.state;
  assert.equal(landing(sim.system, s), null); // still on the pad
  Object.assign(s, { status: 'flying', r: vec(0, R + 1000), v: vec(10, -50) });
  const down = landing(sim.system, s);
  assert.ok(down.time > 9 && down.time < 20, `${down.time}`);
  assert.ok(Math.abs(len(down.spot) - R) < 1);
  assert.ok(down.spot.x > 0, 'touches down ahead of the ship');
  s.v = vec(0, 50);
  assert.equal(landing(sim.system, s), null);
  inOrbit(sim, 5000);
  s.v = add(s.v, vec(-5));
  assert.equal(landing(sim.system, s), null); // the orbit misses the ground
});

test('the docking guide measures the line into the port', () => {
  const sim = fresh(planar);
  const s = sim.state;
  stage(sim);
  const port = stationState(sim.system, s.time);
  const axis = unit(port.v);
  Object.assign(s, { status: 'flying', selected: 'station', r: sub(port.r, scale(axis, 20)), v: port.v });
  s.stages[0].parts = [...s.stages[0].parts, 'port'];
  const guide = dockingGuide(sim.system, s, axis);
  assert.ok(Math.abs(guide.along - 20) < 1e-6 && guide.lateral < 1e-3);
  assert.ok(guide.aligned && guide.slow);
  assert.ok(!dockingGuide(sim.system, s, scale(axis, -1)).aligned);
  s.stages[0].parts = s.stages[0].parts.filter((p) => p !== 'port');
  assert.equal(dockingGuide(sim.system, s, axis), null);
});

test('flights are recorded and flags planted away from the pad', () => {
  const sim = fresh(spatial);
  const s = sim.state;
  const records = emptyRecords();
  assert.ok(flagProblem(records, sim), 'not on the pad');
  s.status = 'flying';
  s.r = vec(0, R + 500);
  s.v = vec(0, 100);
  assert.ok(track(records, sim, 'landed'));
  assert.equal(records.launches, 0); // already far above the pad
  s.r = vec(0, R + 1);
  track(records, sim, 'landed');
  assert.equal(records.launches, 1);
  Object.assign(s, { status: 'landed', body: 'moon', r: vec(sim.system.moon.radius), v: vec() });
  assert.ok(track(records, sim, 'flying'));
  assert.equal(records.landings.moon, 1);
  assert.ok(plantFlag(records, sim));
  assert.ok(!plantFlag(records, sim), 'only one flag per spot');
  assert.deepEqual(readRecords(JSON.parse(JSON.stringify(records))), records);
  assert.deepEqual(readRecords({ flags: [{ body: 'x' }], height: -5 }), emptyRecords());
});

test('the builder says how far a design gets', () => {
  assert.match(reach(designStats(catalog, MOON_SHIP)), /Mond/);
  assert.match(reach([{ twr: 0.5, deltaV: 9000 }]), /Hebt nicht ab/);
});

test('the times to the high and low point are exact', () => {
  const mu = 9.81 * R ** 2;
  for (const speed of [1.05, 1.2, 1.6]) { // two ellipses and one open path
    const r = vec(R + 100000), v = vec(150, speed * Math.sqrt(mu / (R + 100000)));
    const { peri, apo } = apsisTimes(mu, r, v);
    for (const t of [peri, apo]) {
      if (t === null) continue;
      const at = propagate(mu, r, v, t);
      assert.ok(Math.abs(dot(at.r, at.v)) / (len(at.r) * len(at.v)) < 1e-6, `${speed}: ${t}`);
    }
  }
});

test('a burn takes as long as the engines need, across stages', () => {
  const stages = createStages(catalog);
  const [first, second] = deltaV(stages);
  const short = burnTime(stages, 10);
  const mass = stages.reduce((m, s) => m + s.dry + s.fuel, 0);
  assert.ok(Math.abs(short.seconds - (mass * 10) / stages[0].thrust) < 0.05);
  assert.ok(short.enough && short.stageEnough);
  const long = burnTime(stages, first + second / 2);
  assert.ok(long.enough && !long.stageEnough && long.seconds > burnTime(stages, first).seconds);
  assert.ok(!burnTime(stages, first + second + 10).enough);
});

test('fast-forward stops short of the next thing to act on', () => {
  const sim = fresh(spatial);
  const s = sim.state;
  assert.equal(nextStop(sim.system, s), null); // on the pad
  inOrbit(sim, 100000);
  assert.equal(nextStop(sim.system, s), null); // a circle has nothing coming
  s.v = scale(s.v, 1.05);
  const high = nextStop(sim.system, s);
  assert.equal(high.label, 'Apoapsis');
  addNode(sim.system, s);
  s.node.t = s.time + 300;
  s.node.dv.prograde = 100;
  const node = nextStop(sim.system, s);
  assert.equal(node.label, 'Zündung');
  assert.ok(node.t < s.node.t && node.t > s.node.t - 60);
  // Falling back into the air.
  s.node = null;
  s.v = vec(0, len(s.v) * 0.9);
  assert.equal(nextStop(sim.system, s).label, 'Atmosphäre');
});

test('fast-forward never carries the ship into the ground', () => {
  const sim = fresh(spatial);
  const s = sim.state;
  const moon = sim.system.moon;
  // Falling straight at the Moon: first the braking point, then nothing more.
  Object.assign(s, { status: 'flying', body: 'moon', r: vec(moon.radius + 40000), v: vec(0, 30) });
  const stop = nextStop(sim.system, s);
  assert.equal(stop.label, 'Anflug auf den Boden');
  assert.ok(stop.t > s.time);
  s.r = vec(moon.radius + 500);
  s.v = vec(-40, 30);
  assert.equal(nextStop(sim.system, s), null); // the high point lies behind the impact
});

test('the warp never jumps past the destination', () => {
  for (const total of [30, 5000, 500000]) {
    let left = total, ticks = 0;
    while (left > 0.5 && ticks < 100000) {
      left -= WARPS[skipIndex(left)] / 120;
      ticks++;
      assert.ok(left > -0.02);
    }
    assert.ok(ticks / 120 < 25, `${total} s take ${ticks / 120} s to skip`);
  }
});
