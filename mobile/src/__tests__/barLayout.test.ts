import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barText, numberSide } from '../barLayout.ts';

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

// bar 350, thumb 26, name 100 wide (starts at 12), amount 60, gap 6
test('short fill: name and amount move after the thumb, into the track', () => {
  assert.deepEqual(barText(350, 40, 26, 100, 60, 6), { labelLeft: 46, labelOnFill: false, amountLeft: 278, amountOnFill: false });
});

test('fill past the name: amount after the thumb when it fits', () => {
  assert.deepEqual(barText(350, 200, 26, 100, 60, 6), { labelLeft: 12, labelOnFill: true, amountLeft: 206, amountOnFill: false });
});

test('nearly full: amount before the thumb, inside the fill', () => {
  assert.deepEqual(barText(350, 340, 26, 100, 60, 6), { labelLeft: 12, labelOnFill: true, amountLeft: 248, amountOnFill: true });
});

test('fill just past the name but no room after the thumb: amount at the far end of the track is not possible, so it goes before the thumb if it clears the name', () => {
  // fill 300: after-thumb room 50 < 72; before thumb 300-26-6-60=208 >= 12+100+6=118
  assert.deepEqual(barText(350, 300, 26, 100, 60, 6), { labelLeft: 12, labelOnFill: true, amountLeft: 208, amountOnFill: true });
});
