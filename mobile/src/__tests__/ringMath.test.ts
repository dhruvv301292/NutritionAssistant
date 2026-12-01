import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringLaps, pointOnRing } from '../ringMath.ts';

test('under the goal the ring fills partway, no second lap', () => {
  assert.deepEqual(ringLaps(50), { base: 50, overflow: null });
  assert.deepEqual(ringLaps(100), { base: 100, overflow: null });
  assert.deepEqual(ringLaps(-5), { base: 0, overflow: null });
});

test('past the goal the ring is full and the rest goes on a second lap', () => {
  assert.deepEqual(ringLaps(130), { base: 100, overflow: 30 });
});

test('the second lap stops just short of closing so the shadow stays visible', () => {
  assert.deepEqual(ringLaps(250), { base: 100, overflow: 97 });
});

test('pointOnRing starts at 12 o\'clock and runs clockwise', () => {
  const top = pointOnRing(50, 40, 0);
  assert.ok(Math.abs(top.x - 50) < 1e-9 && Math.abs(top.y - 10) < 1e-9);
  const right = pointOnRing(50, 40, 25);
  assert.ok(Math.abs(right.x - 90) < 1e-9 && Math.abs(right.y - 50) < 1e-9);
});
