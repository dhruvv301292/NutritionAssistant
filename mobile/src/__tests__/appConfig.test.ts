import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// expo-image-picker's plugin treats microphonePermission:false as "delete
// NSMicrophoneUsageDescription", which would break voice logging.
test('the image picker plugin does not strip the microphone permission', () => {
  const app = JSON.parse(readFileSync(new URL('../../app.json', import.meta.url), 'utf8'));
  const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-image-picker');
  assert.ok(plugin, 'expo-image-picker plugin present');
  assert.notEqual(plugin[1].microphonePermission, false);
});
