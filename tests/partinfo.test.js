import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSim } from '../js/core/sim.js';
import { designCatalog, STARTER, SATELLITE, cellsOf } from '../js/core/design.js';
import { spatial } from '../js/core/attitude3d.js';
import { partInfo, shipParts, mainPart, samePart } from '../js/core/partinfo.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const bodies = load('bodies'), catalog = load('parts');
const ship = (design) => {
  const sim = createSim(bodies, designCatalog(catalog, design), spatial);
  return { sim, list: shipParts(sim, cellsOf(catalog, sim.state.stages)) };
};

test('every part of the standard designs has something to say', () => {
  for (const design of [STARTER, SATELLITE]) {
    const { sim, list } = ship(design);
    assert.equal(list.length, design.length);
    for (const entry of list) {
      const info = partInfo(sim, entry);
      assert.ok(info.title, entry.id);
      assert.ok(info.facts.length, entry.id);
      assert.ok(info.facts.every((line) => !/undefined|NaN|null/.test(line)), `${entry.id}: ${info.facts}`);
    }
  }
});

test('actions belong to the part that does them', () => {
  const { sim, list } = ship(STARTER);
  const of = (id) => partInfo(sim, list.find((p) => p.id === id)).actions;
  assert.equal(mainPart(sim, list).id, 'pod');
  assert.deepEqual(of('pod'), ['Digit4', 'Digit7']);
  assert.deepEqual(of('chute'), ['KeyP']);
  // Only the lowest stage can be dropped.
  assert.deepEqual(of('decoupler'), ['Space']);
  assert.deepEqual(of('booster'), ['Space']);
  assert.deepEqual(of('vacuum'), []);
  assert.ok(samePart(list[0].cell, { ...list[0].cell }));
  assert.ok(!samePart(list[0].cell, list[1].cell));
  assert.ok(!samePart(null, list[1].cell));
});
