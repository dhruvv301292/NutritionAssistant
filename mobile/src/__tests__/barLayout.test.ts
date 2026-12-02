import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numberSide } from '../barLayout.ts';

// bar 350 wide, number 60 wide, 6pt gap either side of the thumb
test('number goes right of the thumb when the empty track has room', () => {
  assert.equal(numberSide(350, 200, 60, 6), 'right'); // 150 left after the fill
});

test('number goes left of the thumb when the bar is nearly full', () => {
  assert.equal(numberSide(350, 320, 60, 6), 'left'); // only 30 after the fill
});

test('exactly enough room still fits on the right', () => {
  assert.equal(numberSide(350, 278, 60, 6), 'right'); // 72 = 60 + 2 * 6
});
