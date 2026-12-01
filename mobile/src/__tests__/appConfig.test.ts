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

test('the HealthKit plugin asks to read Move goal and resting calories', () => {
  const app = JSON.parse(readFileSync(new URL('../../app.json', import.meta.url), 'utf8'));
  const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === '@kingstinct/react-native-healthkit');
  assert.ok(plugin, 'healthkit plugin present');
  assert.equal(
    plugin[1].NSHealthShareUsageDescription,
    'Allow Nutrition Assistant to read your Move goal and resting calories to suggest a calorie goal.'
  );
});
