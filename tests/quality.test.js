import test from 'node:test';
import assert from 'node:assert/strict';
import { createQuality } from '../js/3d/quality.js';

const run = (q, seconds, frames) => {
  let changes = 0;
  for (let i = 0; i < frames; i++) changes += q.frame(seconds) ? 1 : 0;
  return changes;
};

test('smooths edges only where the screen does not do it by itself', () => {
  assert.equal(createQuality('auto', 1).antialias, true);
  assert.equal(createQuality('auto', 3).antialias, false);
  assert.equal(createQuality('high', 3).antialias, true);
  assert.equal(createQuality('low', 1).antialias, false);
  assert.equal(createQuality('auto', 3).ratio, 2);
  assert.equal(createQuality('low', 3).ratio, 1);
  assert.equal(createQuality('low', 1).fine, false);
});

test('steps down while frames stay slow: first resolution, then ground detail', () => {
  const q = createQuality('auto', 2);
  assert.equal(run(q, 1 / 60, 600), 0);
  assert.equal(run(q, 1 / 30, 600), 0); // capped at 30 pictures a second, not slow
  run(q, 1 / 20, 60 * 5);
  assert.equal(q.ratio, 0.75);
  assert.equal(q.fine, true);
  assert.equal(run(q, 1 / 20, 60), 1);
  assert.equal(q.fine, false);
  assert.equal(run(q, 1 / 20, 600), 0);
});

test('keeps a chosen setting and ignores pauses', () => {
  const high = createQuality('high', 2);
  assert.equal(run(high, 1 / 10, 600), 0);
  const auto = createQuality('auto', 2);
  assert.equal(run(auto, 3, 600), 0);
});
