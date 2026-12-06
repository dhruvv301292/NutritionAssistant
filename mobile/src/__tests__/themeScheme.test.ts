import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseThemePreference, resolveScheme } from '../themeScheme.ts';

test('a saved choice is read back; nothing saved or junk means dark (the original look)', () => {
  assert.equal(parseThemePreference('light'), 'light');
  assert.equal(parseThemePreference('system'), 'system');
  assert.equal(parseThemePreference(null), 'dark');
  assert.equal(parseThemePreference('blue'), 'dark');
});

test('light and dark are used as chosen, whatever the iPhone is set to', () => {
  assert.equal(resolveScheme('light', 'dark'), 'light');
  assert.equal(resolveScheme('dark', 'light'), 'dark');
});

test('system follows the iPhone, and dark when it reports nothing', () => {
  assert.equal(resolveScheme('system', 'light'), 'light');
  assert.equal(resolveScheme('system', 'dark'), 'dark');
  assert.equal(resolveScheme('system', null), 'dark');
});
