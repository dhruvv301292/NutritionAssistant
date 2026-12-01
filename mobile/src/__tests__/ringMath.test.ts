import { test } from 'node:test';
import assert from 'node:assert/strict';
import { darken, gradientSegments, ringLaps, pointOnRing } from '../ringMath.ts';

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

test('darken scales each channel toward black', () => {
  assert.equal(darken('#ffffff', 0.5), '#808080');
  assert.equal(darken('#7B2FBE', 0.6), '#4a1c72');
});

test('darken leaves non-hex colours alone', () => {
  assert.equal(darken('rgba(1,2,3,0.5)', 0.5), 'rgba(1,2,3,0.5)');
});

test('gradientSegments covers the lap from light to dark', () => {
  const segs = gradientSegments(40, 4, 0.5);
  assert.equal(segs.length, 4);
  assert.equal(segs[0].from, 0);
  assert.equal(segs[3].to, 40);
  assert.equal(segs[0].shade, 1);
  assert.equal(segs[3].shade, 0.5);
  assert.ok(segs[1].shade < segs[0].shade && segs[2].shade < segs[1].shade);
});

test('gradientSegments overlap slightly so no seams show', () => {
  const segs = gradientSegments(40, 4, 0.5);
  assert.ok(segs[0].to > segs[1].from);
});
