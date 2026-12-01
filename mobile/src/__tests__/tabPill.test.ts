import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabPill } from '../tabPill.ts';

// Bar 370 wide, 3 tabs, 5pt padding, 4pt gaps: each tab is (370-10-8)/3 = 117.33.
test('pill is one tab wide and sits on the tab for whole positions', () => {
  const p0 = tabPill(0, 370, 3, 5, 4);
  assert.ok(Math.abs(p0.width - 117.333) < 0.01);
  assert.equal(p0.x, 0);
  assert.ok(Math.abs(tabPill(2, 370, 3, 5, 4).x - 2 * (117.333 + 4)) < 0.01);
});

test('pill moves proportionally mid-swipe', () => {
  assert.ok(Math.abs(tabPill(1.5, 370, 3, 5, 4).x - 1.5 * 121.333) < 0.01);
});
