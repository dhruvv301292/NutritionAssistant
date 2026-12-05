import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blobPath, washSpots } from '../watercolor.ts';

test('blobPath is a closed curve of eight smooth segments', () => {
  const d = blobPath(100, 80, 40, 30, 1);
  assert.match(d, /^M[-\d.]+ [-\d.]+/);
  assert.ok(d.endsWith('Z'));
  assert.equal((d.match(/Q/g) ?? []).length, 8);
});

test('blobPath is the same every time for the same seed', () => {
  assert.equal(blobPath(100, 80, 40, 30, 5), blobPath(100, 80, 40, 30, 5));
  assert.notEqual(blobPath(100, 80, 40, 30, 5), blobPath(100, 80, 40, 30, 6));
});

test('washSpots gives seven pools of colour sized to the tile', () => {
  const spots = washSpots(174, 168);
  assert.equal(spots.length, 7);
  assert.ok(spots.every((s) => s.d.startsWith('M') && /^#[0-9a-f]{6}$/i.test(s.color)));
});

test('washSpots is empty before the tile has been measured', () => {
  assert.deepEqual(washSpots(0, 0), []);
});
