import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sodiumDanger } from '../macros.ts';

test('sodium is in danger only when more than 20% over the goal', () => {
  assert.equal(sodiumDanger(2400, 2000), false);
  assert.equal(sodiumDanger(2401, 2000), true);
  assert.equal(sodiumDanger(1500, 2000), false);
});

test('no danger without a goal', () => {
  assert.equal(sodiumDanger(5000, 0), false);
});
