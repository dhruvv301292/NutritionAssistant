import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInFlight } from '../inFlight.ts';

test('a second start for the same key is refused until finish', () => {
  const guard = createInFlight();
  assert.equal(guard.start(3), true);
  assert.equal(guard.start(3), false); // double tap on Log
  guard.finish(3);
  assert.equal(guard.start(3), true);
});

test('different keys are independent', () => {
  const guard = createInFlight();
  assert.equal(guard.start(1), true);
  assert.equal(guard.start(2), true);
});
