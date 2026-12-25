import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { snap, insert, insertPair, remove, move, moduleAbove, occupant, openSpots, CENTRE } from '../js/core/assembly.js';
import { checkDesign, STARTER, MOON_SHIP, GRID } from '../js/core/design.js';

const catalog = JSON.parse(fs.readFileSync(new URL('../data/parts.json', import.meta.url)));
const at = (cells, id) => cells.find((c) => c.id === id);
const base = () => [{ id: 'booster', x: 3, y: 0 }, { id: 'tankSmall', x: 3, y: 1 }, { id: 'pod', x: 3, y: 2 }];

test('a part held near the ship snaps onto a connection', () => {
  assert.deepEqual(snap(catalog, base(), 'chute', 3, 3.4), { x: 3, y: 3, mode: 'place' });
  assert.deepEqual(snap(catalog, base(), 'solar', 4.4, 1.5), { x: 4, y: 1, mode: 'place' });
  // One cell of air between: pulled onto the hull.
  assert.equal(snap(catalog, base(), 'chute', 3, 4.3).y, 3);
  assert.equal(snap(catalog, base(), 'chute', 0, 12).mode, 'float');
  assert.equal(snap(catalog, base(), 'chute', 9, 1), null);
  assert.ok(openSpots(catalog, base(), 'solar').some((s) => s.x === 2 && s.y === 1));
});

test('dropping onto a part inserts below or above it', () => {
  assert.equal(snap(catalog, base(), 'tankSmall', 3, 1.2).mode, 'insert');
  assert.equal(snap(catalog, base(), 'tankSmall', 3, 1.2).y, 1);
  assert.equal(snap(catalog, base(), 'tankSmall', 3, 1.8).y, 2);
  const next = insert(catalog, base(), 'tankLarge', 3, 1);
  assert.equal(at(next, 'pod').y, 4);
  assert.equal(at(next, 'tankSmall').y, 3);
  assert.deepEqual(checkDesign(catalog, next), []);
});

test('inserting into a ship that reaches the top pushes the lower part down', () => {
  const high = base().map((c) => ({ ...c, y: c.y + GRID.height - 3 }));
  const next = insert(catalog, high, 'tankSmall', 3, high[2].y);
  assert.ok(next.every((c) => c.y >= 0 && c.y < GRID.height));
  assert.equal(next.length, 4);
});

test('symmetry adds a mirrored side part, but not in the middle', () => {
  assert.equal(insertPair(catalog, base(), 'solar', 2, 1, true).length, 5);
  assert.equal(insertPair(catalog, base(), 'chute', CENTRE, 3, true).length, 4);
});

test('removing a part closes the gap', () => {
  const cells = base();
  const next = remove(catalog, cells, [cells[1]]);
  assert.equal(at(next, 'pod').y, 1);
  const side = insert(catalog, cells, 'solar', 4, 1);
  assert.equal(at(remove(catalog, side, [side.at(-1)]), 'pod').y, 2);
});

test('a module moves as one and never overlaps', () => {
  const cells = [...base(), { id: 'solar', x: 4, y: 1 }];
  const group = moduleAbove(catalog, cells, cells[1]);
  assert.deepEqual(group.map((c) => c.id).sort(), ['pod', 'solar', 'tankSmall']);
  assert.equal(at(move(catalog, cells, group, 0, 2), 'pod').y, 4);
  assert.equal(move(catalog, cells, [cells[2]], 0, -1), null);
});

test('the presets survive taking off and re-adding the nose', () => {
  for (const preset of [STARTER, MOON_SHIP]) {
    const chute = at(preset, 'chute');
    const without = remove(catalog, preset, [chute]);
    const to = snap(catalog, without, 'chute', chute.x, chute.y + 0.5);
    assert.deepEqual(checkDesign(catalog, insert(catalog, without, 'chute', to.x, to.y)), []);
    assert.equal(occupant(catalog, preset, chute.x, chute.y).id, 'chute');
  }
});
