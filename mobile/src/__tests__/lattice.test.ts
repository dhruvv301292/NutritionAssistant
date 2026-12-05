import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latticeBands, LATTICE_BANDS } from '../lattice.ts';

test('latticeBands leaves the top-left (under the label) empty', () => {
  const bands = latticeBands(358, 168, 13);
  // No cube centred near the top-left corner appears in any band.
  for (const b of bands) assert.ok(!/M0(\.0)? 0(\.0)?L/.test(b.top));
  assert.ok(bands.every((b) => b.level >= 1 && b.level <= LATTICE_BANDS));
});

test('latticeBands draws its strongest band toward the bottom-right', () => {
  const bands = latticeBands(358, 168, 13);
  const levels = bands.map((b) => b.level);
  assert.ok(levels.includes(LATTICE_BANDS));
  assert.ok(bands.every((b) => b.top.length > 0 && b.left.length > 0));
});

test('latticeBands is empty before the tile has been measured', () => {
  assert.deepEqual(latticeBands(0, 0, 13), []);
});
