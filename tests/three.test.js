import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSim, tick, stage, serialize, restore } from '../js/core/sim.js';
import { spatial } from '../js/core/attitude3d.js';
import { rotate, fromAxis } from '../js/core/quat.js';
import { propagate, period } from '../js/core/orbit.js';
import { frame3 } from '../js/core/orbit3.js';
import { vec, len, sub, unit, dot } from '../js/core/vec.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const fresh = () => createSim(json('bodies.json'), json('parts.json'), spatial);
const close = (a, b, tol, label = '') => assert.ok(Math.abs(a - b) <= tol, `${label} ${a} != ${b} ±${tol}`);
const near = (a, b, tol = 1e-6) => close(len(sub(a, b)), 0, tol, JSON.stringify(a));

test('quaternion rotation', () => {
  near(rotate(fromAxis(vec(0, 0, 1), Math.PI / 2), vec(1)), vec(0, 1));
});

test('the ship starts upright and pitching down tilts east', () => {
  const sim = fresh();
  near(spatial.forward(sim.state), vec(0, 1));
  sim.state.status = 'flying';
  sim.state.r = vec(0, 700000);
  for (let i = 0; i < 60; i++) spatial.steer(sim.state, { pitch: -1 });
  const f = spatial.forward(sim.state);
  assert.ok(f.x < -0.4 && Math.abs(f.z) < 1e-9, JSON.stringify(f));
});

test('assist turns to prograde, retrograde and normal', () => {
  const sim = fresh();
  const s = sim.state;
  Object.assign(s, { status: 'flying', r: vec(700000), v: vec(0, 2000, 1000) });
  for (const [mode, want] of [['prograde', unit(s.v)], ['retrograde', unit(vec(0, -2, -1))], ['normal', unit(vec(0, -1, 2))]]) {
    s.assist = mode;
    for (let i = 0; i < 120 * 4; i++) spatial.steer(s, {});
    near(spatial.forward(s), want, 1e-3);
  }
});

test('a tilted orbit keeps its plane and closes after one period', () => {
  const mu = 3.5316e12;
  const r = vec(700000);
  const v = vec(0, 2000, 1200);
  const before = frame3(mu, r, v);
  const half = propagate(mu, r, v, period(mu, r, v) / 2.7);
  close(dot(half.r, before.normal), 0, 1e-3);
  close(frame3(mu, half.r, half.v).inclination, before.inclination, 1e-9);
  near(propagate(mu, r, v, period(mu, r, v)).r, r, 1);
  near(before.at(before.nu), r, 1e-3);
});

test('sideways thrusters move the ship and count as powered flight', () => {
  const sim = fresh();
  Object.assign(sim.state, { status: 'flying', r: vec(700000), v: vec(0, 2246) });
  const right = rotate(sim.state.q, vec(1));
  const free = propagate(sim.system.home.mu, sim.state.r, sim.state.v, 5);
  for (let i = 0; i < 600; i++) tick(sim, { right: 1 });
  close(dot(sub(sim.state.r, free.r), right), 25, 1);
});

test('3D pad to orbit with the pitch controls', () => {
  const sim = fresh();
  const s = sim.state;
  const { home } = sim.system;
  const orbit = () => frame3(home.mu, s.r, s.v);
  s.throttle = 1;
  let coasting = false;
  for (let i = 0; i < 120 * 900 && orbit().periapsis < home.radius + 70000; i++) {
    const height = len(s.r) - home.radius;
    if (s.stages.length > 1 && s.stages[0].fuel === 0) stage(sim);
    if (orbit().apoapsis > home.radius + 90000) coasting = true;
    const up = unit(s.r);
    const climbing = dot(up, s.v);
    const tilt = coasting ? Math.PI / 2 : Math.min(Math.PI / 2, (Math.PI / 2) * (height / 45000) ** 0.6);
    const now = Math.acos(Math.min(1, dot(spatial.forward(s), up)));
    tick(sim, {
      pitch: s.status === 'flying' && Math.abs(tilt - now) > 0.01 ? Math.sign(now - tilt) : 0,
      throttle: !coasting || climbing < 40 ? 1 : -1,
    });
    assert.notEqual(s.status, 'crashed', s.message);
  }
  assert.ok(orbit().periapsis >= home.radius + 70000);
  close(orbit().inclination, 0, 1e-6);
});

test('a tilted ship or sideways drift crashes, an upright one lands', () => {
  for (const [v, pitch, expected] of [[vec(0, -3), 0, 'landed'], [vec(0, -3, 3), 0, 'crashed'], [vec(0, -3), 0.3, 'crashed']]) {
    const sim = fresh();
    const s = sim.state;
    Object.assign(s, { status: 'flying', body: 'moon', r: vec(0, sim.system.moon.radius + 1), v });
    if (pitch) s.q = fromAxis(vec(0, 0, 1), pitch);
    while (s.status === 'flying') tick(sim);
    assert.equal(s.status, expected, s.message);
  }
});

test('3D saves round-trip', () => {
  const a = fresh();
  a.state.throttle = 1;
  for (let i = 0; i < 600; i++) tick(a, { roll: 1 });
  const b = fresh();
  restore(b, serialize(a));
  assert.deepEqual(b.state, a.state);
});

test('normal assist holds still on a purely vertical flight', () => {
  const sim = fresh();
  Object.assign(sim.state, { status: 'flying', r: vec(0, 700000), v: vec(0, -5), assist: 'normal' });
  const before = { ...sim.state.q };
  for (let i = 0; i < 240; i++) spatial.steer(sim.state, {});
  assert.deepEqual(sim.state.q, before);
});
