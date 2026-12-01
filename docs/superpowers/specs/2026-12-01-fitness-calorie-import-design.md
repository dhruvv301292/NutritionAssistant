# Import the calorie goal from Fitness

Date: 2026-12-01
Status: draft, awaiting approval

## Why

The user wants their eating goal to match what they actually burn, taken
from the iPhone Fitness app rather than typed by hand: **Move goal +
average daily resting (passive) calories**.

## What

- Goals screen, Calories card: an **"Import from Fitness"** button.
- First tap: iOS Health permission prompt (read Activity summary and
  resting energy).
- The app reads:
  - **Move goal**: today's Activity summary `activeEnergyBurnedGoal`
    (kcal), e.g. 600.
  - **Resting energy**: daily `basalEnergyBurned` totals for the **last 7
    complete days** (today excluded, it's partial); average of the days
    that have data.
- A confirm sheet shows the maths: "Move goal 600 + resting avg 1,950 =
  2,550 kcal" → **Use 2,550** / Cancel. Use saves through the existing
  `PUT /goals` (calorie_goal), rounded to the nearest 10.
- One-off import, no live sync; −/+ still work afterwards.
- No resting data (no days in the window) or no Move goal: message
  "Couldn't find resting/Move data in Health" and the goal is unchanged.
- iOS only; hidden on Android and on builds without the module.

## Approaches

- **@kingstinct/react-native-healthkit** (picked): maintained, Expo config
  plugin sets entitlement + usage strings, reads activity summary and
  statistics directly.
- react-native-health: works but older API, slower updates.
- Own Swift Expo module: most control, most code for two numbers.

## Constraints

- New native module → **new EAS build**; lazy-require behind a module
  check, like the camera, so OTA updates can't crash older installs.
- HealthKit read-only; nothing written to Health.
- Usage string: "Allow Nutrition Assistant to read your Move goal and
  resting calories to suggest a calorie goal."
- The sum/average is plain app code (pure function, unit tested):
  `fitnessCalorieGoal(moveGoal, restingDailyTotals) → { total, restingAvg } | null`.

## Non-goals

- Deficit/surplus options, auto-refresh, Android Health Connect, writing
  meals to Health.

## Left to the builder

- Button and sheet styling within the Goals card.
