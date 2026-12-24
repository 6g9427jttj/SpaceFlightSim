import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClock, STEP } from '../js/core/loop.js';
import { propagate, period, elements } from '../js/core/orbit.js';
import { findEvent, predict } from '../js/core/coast.js';
import { createSim, tick, stage, serialize, restore, touchdown, effectiveWarp, WARPS } from '../js/core/sim.js';
import { createStages, deltaV, totalMass } from '../js/core/vessel.js';
import { vec, len, sub, polar, angleOf, wrapAngle } from '../js/core/vec.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const bodies = json('bodies.json');
const catalog = json('parts.json');
const fresh = () => createSim(bodies, catalog);
const close = (a, b, tol, label = '') => assert.ok(Math.abs(a - b) <= tol, `${label} ${a} != ${b} ±${tol}`);

test('step 1: 60 Hz and 144 Hz screens run the same number of ticks', () => {
  for (const hz of [60, 144]) {
    const clock = createClock();
    let ticks = 0;
    for (let i = 0; i < hz * 10; i++) ticks += clock.advance(1 / hz);
    close(ticks, 1200, 1, `${hz} Hz`);
  }
});

test('step 2: starter rocket matches the plan', () => {
  const stages = createStages(catalog);
  const [lower, upper] = deltaV(stages);
  close(totalMass(stages.slice(1)), 6300, 1);
  close(upper, 3400, 30);
  close(lower, 3200, 50);
  close(stages[0].thrust / (totalMass(stages) * 9.81), 1.3, 0.01);
});

test('step 2: an empty tank stops the engine', () => {
  const sim = fresh();
  sim.state.stages[0].fuel = 500;
  sim.state.throttle = 1;
  for (let i = 0; i < 120 * 10; i++) tick(sim);
  assert.equal(sim.state.stages[0].fuel, 0);
});

test('step 3: a ship dropped from 1 km hits after about 14 s', () => {
  const sim = fresh();
  delete sim.system.home.atmosphere;
  Object.assign(sim.state, { status: 'flying', r: vec(0, sim.system.home.radius + 1000) });
  while (sim.state.status === 'flying') tick(sim);
  close(sim.state.time, 14.3, 0.1);
  assert.equal(sim.state.status, 'crashed');
});

const mu = 3.5316e12;
for (const [name, speed] of [['circular', 1], ['elliptical', 1.2], ['parabolic', Math.SQRT2], ['escape', 1.8]]) {
  test(`step 4: ${name} path keeps energy and reverses exactly`, () => {
    const r = vec(700000, 0);
    const v = vec(0, Math.sqrt(mu / 700000) * speed);
    const energy = (s) => (s.v.x ** 2 + s.v.y ** 2) / 2 - mu / len(s.r);
    for (const dt of [1, 600, 5000, 1e6]) {
      const out = propagate(mu, r, v, dt);
      assert.ok(out.iterations <= 20, `${out.iterations} iterations`);
      close(energy(out), energy({ r, v }), 0.01);
      close(len(sub(propagate(mu, out.r, out.v, -dt).r, r)), 0, 1, `dt ${dt}`);
    }
  });
}

test('step 4: a full low orbit ends where it began, within 1 m', () => {
  const r = vec(700000, 0);
  const v = vec(0, Math.sqrt(mu / 700000) * 1.02);
  close(len(sub(propagate(mu, r, v, period(mu, r, v)).r, r)), 0, 1);
});

test('step 5: 100 orbits at full warp leave apoapsis unchanged', () => {
  const sim = fresh();
  const r = vec(700000, 0);
  const v = vec(0, Math.sqrt(mu / 700000) * 1.05);
  Object.assign(sim.state, { status: 'flying', r, v, warpIndex: WARPS.length - 1 });
  const before = elements(sim.system.home.mu, r, v).apoapsis;
  const end = 100 * period(sim.system.home.mu, r, v);
  while (sim.state.time < end) tick(sim);
  close(elements(sim.system.home.mu, sim.state.r, sim.state.v).apoapsis, before, 1);
});

test('step 6: a burn of about 840 m/s from low orbit reaches the moon', () => {
  const sim = fresh();
  const { home, moon } = sim.system;
  close(moon.soi, 2.4e6, 5e4);
  const speed = Math.sqrt(home.mu / 700000) + 845;
  // Try departure angles until one meets the moon, as a player would by timing.
  let legs = null;
  for (let a = 0; a < 2 * Math.PI && !legs; a += 0.1) {
    const out = predict(sim.system, { body: 'home', t: 0, r: polar(a, 700000), v: polar(a + Math.PI / 2, speed) }, 0);
    if (out.length > 1) legs = out;
  }
  assert.ok(legs, 'no encounter found');
  assert.equal(legs[1].orbit.body, 'moon');
});

test('step 6: a coasting ship changes gravity zone under full warp', () => {
  const sim = fresh();
  const speed = Math.sqrt(sim.system.home.mu / 700000) + 845;
  for (let a = 0; a < 2 * Math.PI; a += 0.1) {
    const orbit = { body: 'home', t: 0, r: polar(a, 700000), v: polar(a + Math.PI / 2, speed) };
    const event = findEvent(sim.system, orbit, 0, 40000);
    if (event?.type !== 'zone') continue;
    Object.assign(sim.state, { status: 'flying', r: orbit.r, v: orbit.v, warpIndex: WARPS.length - 1 });
    while (sim.state.body === 'home') tick(sim);
    close(len(sim.state.r), sim.system.moon.soi, 10);
    return;
  }
  assert.fail('no encounter');
});

test('step 7: landing limits', () => {
  const r = vec(0, 200000);
  assert.ok(touchdown(r, vec(1.9, -4.9), polar(Math.PI / 2 + 0.17)).safe);
  assert.ok(!touchdown(r, vec(0, -5.1), polar(Math.PI / 2)).safe);
  assert.ok(!touchdown(r, vec(2.1, -1), polar(Math.PI / 2)).safe);
  assert.ok(!touchdown(r, vec(0, -1), polar(Math.PI / 2 + 0.19)).safe);
});

test('step 7: the upper stage can brake and land on the moon', () => {
  const sim = fresh();
  const s = sim.state;
  s.status = 'flying';
  s.body = 'moon';
  s.r = vec(0, sim.system.moon.radius + 3000);
  stage(sim);
  for (let i = 0; i < 120 * 300 && s.status === 'flying'; i++) {
    const height = len(s.r) - sim.system.moon.radius;
    const target = -Math.min(60, 2 + height / 25);
    const want = s.v.y < target ? 1 : 0;
    tick(sim, { throttle: want > s.throttle ? 1 : -1 });
  }
  assert.equal(s.status, 'landed', s.message);
});

test('pad to orbit: a scripted gravity turn reaches orbit with fuel to spare', () => {
  const sim = fresh();
  const s = sim.state;
  const { home } = sim.system;
  const orbit = () => elements(home.mu, s.r, s.v);
  const lowest = home.radius + 70000;
  s.throttle = 1;
  let coasting = false;
  for (let i = 0; i < 120 * 900 && orbit().periapsis < lowest; i++) {
    const up = angleOf(s.r);
    const height = len(s.r) - home.radius;
    if (s.stages.length > 1 && s.stages[0].fuel === 0) stage(sim);
    if (orbit().apoapsis > home.radius + 90000) coasting = true;
    const climbing = (s.r.x * s.v.x + s.r.y * s.v.y) / len(s.r);
    const burn = !coasting || climbing < 40;
    // Tilt from vertical towards the horizon (clockwise), flatter with height.
    const tilt = coasting ? Math.PI / 2 : Math.min(Math.PI / 2, (Math.PI / 2) * Math.pow(height / 45000, 0.6));
    const turn = wrapAngle(up - tilt - s.angle);
    tick(sim, {
      turn: s.status === 'flying' && Math.abs(turn) > 0.01 ? Math.sign(turn) : 0,
      throttle: burn ? 1 : -1,
    });
    assert.notEqual(s.status, 'crashed', s.message);
  }
  assert.ok(orbit().periapsis >= lowest, `periapsis ${orbit().periapsis - home.radius}`);
  console.log('  fuel left in orbit (kg):', Math.round(s.stages.at(-1).fuel), 'stages:', s.stages.length);
});

test('warp is capped under power', () => {
  const sim = fresh();
  sim.state.warpIndex = 7;
  sim.state.throttle = 1;
  assert.equal(effectiveWarp(sim.state), 4);
});

test('saves round-trip and reject rubbish', () => {
  const a = fresh();
  a.state.throttle = 1;
  for (let i = 0; i < 600; i++) tick(a);
  const b = fresh();
  restore(b, serialize(a));
  assert.deepEqual(b.state, a.state);
  assert.throws(() => restore(b, '{"version":99}'));
  assert.equal(STEP, 1 / 120);
});

test('offline cache lists every file the game needs', async () => {
  const { readdirSync } = await import('node:fs');
  const root = new URL('../', import.meta.url);
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  for (const dir of ['js', 'css', 'data', 'vendor']) {
    for (const f of readdirSync(new URL(dir, root), { recursive: true })) {
      if (f.includes('.') && !f.endsWith('LICENSE')) assert.ok(sw.includes(`'${dir}/${f}'`), `${dir}/${f} missing in sw.js`);
    }
  }
});
