import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mount, footprint, GAP } from '../js/core/mount.js';
import { checkDesign, toCells, STARTER, MOON_SHIP, SATELLITE } from '../js/core/design.js';
import { snap } from '../js/core/assembly.js';
import { createSim, tick, stage, toggleWings, serialize, restore } from '../js/core/sim.js';
import { equipment, updatePower } from '../js/core/power.js';
import { park } from '../js/core/fleet.js';
import { emptyRecords, flagProblem } from '../js/core/records.js';
import { designCatalog } from '../js/core/design.js';
import { vec, len } from '../js/core/vec.js';

const json = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const bodies = json('bodies.json'), catalog = json('parts.json');
const R = 600000;
const close = (a, b, label = '') => assert.ok(Math.abs(a - b) < 1e-9, `${label} ${a} != ${b}`);
const satellite = () => createSim(bodies, designCatalog(catalog, SATELLITE));
// The satellite alone in a circular orbit, both lower stages gone.
function inOrbit(altitude = 200000) {
  const sim = satellite();
  const r = R + altitude;
  Object.assign(sim.state, { status: 'flying', flown: true, r: vec(0, r), v: vec(-Math.sqrt(sim.system.home.mu / r), 0) });
  stage(sim);
  stage(sim);
  return sim;
}
const run = (sim, seconds) => { for (let i = 0; i < seconds * 120; i++) tick(sim); };

test('side parts sit flat against the hull and face away from it', () => {
  const cells = [{ id: 'tankLarge', x: 3, y: 0 }, { id: 'dish', x: 2, y: 0 }, { id: 'antenna', x: 4, y: 1 }];
  const [tank, dish, antenna] = mount(catalog, cells).parts;
  const r = catalog.parts.tankLarge.r;
  close(dish.x, tank.x - r, 'left surface');
  close(antenna.x, tank.x + r, 'right surface');
  close(dish.yaw, Math.PI);
  close(antenna.yaw, 0);
  close(antenna.y, 1.5, 'its own row of the tall tank');
  assert.equal(dish.face, 'side');
});

test('a side part above a hull stands on top of it', () => {
  const cells = [{ id: 'pod', x: 3, y: 0 }, { id: 'dish', x: 3, y: 1 }];
  const dish = mount(catalog, cells).parts[1];
  assert.equal(dish.face, 'top');
  close(dish.x, 0);
  close(dish.y, catalog.parts.pod.h);
});

test('neighbouring hulls touch and are braced', () => {
  const cells = [{ id: 'booster', x: 3, y: 0 }, { id: 'booster', x: 2, y: 0 }, { id: 'booster', x: 4, y: 0 }];
  const { parts, struts } = mount(catalog, cells);
  const r = catalog.parts.booster.r;
  close(parts[2].x - parts[0].x, 2 * r + GAP);
  close(parts[0].x - parts[1].x, 2 * r + GAP);
  assert.equal(struts.length, 4);
  assert.equal(footprint(parts).length, 3);
});

test('old list designs keep their side parts beside the hull', () => {
  const cells = toCells(catalog, ['pod', 'solar', 'tankSmall', 'booster']);
  const solar = cells.find((c) => c.id === 'solar');
  assert.notEqual(solar.x, 3);
  assert.deepEqual(checkDesign(catalog, cells), []);
});

test('every preset is a valid design', () => {
  for (const design of [STARTER, MOON_SHIP, SATELLITE]) assert.deepEqual(checkDesign(catalog, design), []);
});

test('uncrewed designs need a probe core; only they may carry a payload without a drive', () => {
  const without = SATELLITE.filter((c) => c.id !== 'probe');
  assert.ok(checkDesign(catalog, without).length);
  const manned = SATELLITE.map((c) => (c.id === 'probe' ? { ...c, id: 'pod' } : c));
  assert.ok(checkDesign(catalog, manned).some((p) => p.includes('Triebwerk')));
  const loose = [...STARTER, { id: 'dish', x: 0, y: 3 }];
  assert.ok(checkDesign(catalog, loose).includes('Anbauteile müssen am Rumpf sitzen'));
});

test('a side part snaps to the side of the hull under the pointer', () => {
  const base = [{ id: 'tankSmall', x: 3, y: 0 }, { id: 'pod', x: 3, y: 1 }];
  assert.deepEqual(snap(catalog, base, 'dish', 2.8, 0.5), { x: 2, y: 0, mode: 'place' });
  assert.deepEqual(snap(catalog, base, 'dish', 3.2, 0.5), { x: 4, y: 0, mode: 'place' });
  // The nearer side is taken: the other one.
  const taken = [...base, { id: 'antenna', x: 4, y: 0 }];
  assert.deepEqual(snap(catalog, taken, 'dish', 3.2, 0.5), { x: 2, y: 0, mode: 'place' });
  // Near the upper edge of the last part it goes on top.
  assert.deepEqual(snap(catalog, base, 'dish', 3, 1.9), { x: 3, y: 2, mode: 'place' });
  // Never floating in space.
  assert.equal(snap(catalog, base, 'dish', 0, 8), null);
});

test('folded wings make no power; opening them takes a moment', () => {
  const sim = inOrbit();
  const s = sim.state;
  const parts = sim.parts;
  close(equipment(parts, s.stages).solar, 0.4);
  close(equipment(parts, s.stages, 1).solar, 3.6);
  assert.ok(toggleWings(sim));
  run(sim, 1);
  assert.ok(s.panels > 0.3 && s.panels < 0.5, `${s.panels}`);
  run(sim, 2);
  assert.equal(s.panels, 1);
  s.charge = 100;
  updatePower(sim, 10);
  assert.ok(s.charge > 100 + 30, `${s.charge}`);
  assert.ok(toggleWings(sim));
  run(sim, 3);
  assert.equal(s.panels, 0);
});

test('a ship without wings says so', () => {
  const sim = createSim(bodies, catalog);
  assert.equal(toggleWings(sim), false);
  assert.match(sim.state.message, /Kein Solarflügel/);
});

test('open wings tear off in thick air at speed, folded ones survive', () => {
  for (const open of [true, false]) {
    const sim = inOrbit();
    const s = sim.state;
    Object.assign(s, { r: vec(0, R + 15000), v: vec(-450, 0), deploy: open, panels: open ? 1 : 0 });
    tick(sim);
    assert.equal(s.stages[0].parts.includes('solarWing'), !open);
    if (open) assert.match(s.message, /Abgerissen: Solarflügel/);
  }
});

test('the wings cannot be opened into fast thick air', () => {
  const sim = inOrbit();
  Object.assign(sim.state, { r: vec(0, R + 10000), v: vec(-600, 0) });
  assert.equal(toggleWings(sim), false);
  assert.equal(sim.state.deploy, false);
});

test('a satellite is parked as a probe and keeps its wings open', () => {
  const sim = inOrbit();
  toggleWings(sim);
  run(sim, 3);
  const craft = park(sim);
  assert.ok(craft, sim.state.message);
  assert.match(craft.name, /^Sonde /);
  assert.equal(craft.deploy, true);
  assert.ok(len(craft.r) > R);
});

test('no flags without a crew', () => {
  const sim = satellite();
  Object.assign(sim.state, { r: vec(R, 0), status: 'landed' });
  assert.equal(flagProblem(emptyRecords(), sim), 'Ohne Besatzung keine Flagge');
});

test('saves keep the wings; older saves load without them', () => {
  const sim = inOrbit();
  toggleWings(sim);
  run(sim, 3);
  const other = satellite();
  restore(other, serialize(sim));
  assert.equal(other.state.panels, 1);
  const old = JSON.parse(serialize(createSim(bodies, catalog)));
  delete old.deploy;
  delete old.panels;
  const fresh = createSim(bodies, catalog);
  restore(fresh, JSON.stringify(old));
  assert.equal(fresh.state.panels, 0);
});
