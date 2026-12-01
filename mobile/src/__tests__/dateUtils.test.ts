import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shiftSelection } from '../dateUtils.ts';

test('swiping a week keeps the same weekday selected', () => {
  assert.equal(shiftSelection('2026-11-26', -7, '2026-11-30'), '2026-11-19');
  assert.equal(shiftSelection('2026-11-19', 7, '2026-11-30'), '2026-11-26');
});

test('crosses month boundaries', () => {
  assert.equal(shiftSelection('2026-12-03', -7, '2026-12-10'), '2026-11-26');
});

test('a future day in the current week falls back to today', () => {
  assert.equal(shiftSelection('2026-11-29', 7, '2026-12-01'), '2026-12-01');
});

test('arriving at the current week selects today, even for an earlier weekday', () => {
  // Today is Thursday Dec 3; Monday Nov 23 + 7 lands on Monday Nov 30, in this week.
  assert.equal(shiftSelection('2026-11-23', 7, '2026-12-03'), '2026-12-03');
});
