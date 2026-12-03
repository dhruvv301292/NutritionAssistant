// Reads what the Fitness calorie import needs from Apple Health: the Move
// goal and daily resting (basal) calories. Read-only.
//
// The HealthKit module is a Nitro module created at import time, and
// installs from before this feature don't have it (an OTA update can still
// reach them). So it's required lazily, only once healthAvailable() has
// confirmed the native side exists.
import { Platform, TurboModuleRegistry } from 'react-native';
import type * as HealthKitTypes from '@kingstinct/react-native-healthkit';
import { restingDaysInWindow } from './fitnessGoal';

export function healthAvailable(): boolean {
  if (Platform.OS !== 'ios') return false;
  try {
    return TurboModuleRegistry.get('NitroModules') != null;
  } catch {
    return false;
  }
}

const RESTING_DAYS = 7;

// Move goal (kcal) from the most recent Activity summary that has one, and
// resting calories for each of the RESTING_DAYS complete days before today.
export async function readFitnessGoalInputs(
  now: Date
): Promise<{ moveGoal: number | null; restingDailyTotals: number[] }> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const HK = require('@kingstinct/react-native-healthkit') as typeof HealthKitTypes;
  await HK.requestAuthorization({
    toRead: ['HKActivitySummaryTypeIdentifier', 'HKQuantityTypeIdentifierBasalEnergyBurned'],
  });

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const windowStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - RESTING_DAYS);

  const summaries = await HK.queryActivitySummary({ date: { startDate: windowStart, endDate: now } });
  const withGoal = summaries.filter((s) => s.activeEnergyBurnedGoal.quantity > 0);
  const moveGoal = withGoal.length > 0 ? withGoal[withGoal.length - 1].activeEnergyBurnedGoal.quantity : null;

  const days = await HK.queryStatisticsCollectionForQuantity(
    'HKQuantityTypeIdentifierBasalEnergyBurned',
    ['cumulativeSum'],
    windowStart,
    { day: 1 },
    { filter: { date: { startDate: windowStart, endDate: startOfToday, strictStartDate: true, strictEndDate: true } }, unit: 'kcal' }
  );
  const buckets = days.map((d) => ({ startDate: d.startDate, kcal: d.sumQuantity?.quantity ?? 0 }));
  return { moveGoal, restingDailyTotals: restingDaysInWindow(buckets, windowStart, startOfToday) };
}

// Total calories burned (active + resting) per local date (YYYY-MM-DD) for
// the given dates, from Health. Days without data are left out.
export async function readDailyBurned(dates: string[]): Promise<Record<string, number>> {
  if (dates.length === 0) return {};
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const HK = require('@kingstinct/react-native-healthkit') as typeof HealthKitTypes;
  await HK.requestAuthorization({
    toRead: ['HKQuantityTypeIdentifierActiveEnergyBurned', 'HKQuantityTypeIdentifierBasalEnergyBurned'],
  });
  const sorted = [...dates].sort();
  const [fy, fm, fd] = sorted[0].split('-').map(Number);
  const [ly, lm, ld] = sorted[sorted.length - 1].split('-').map(Number);
  const start = new Date(fy, fm - 1, fd);
  const end = new Date(ly, lm - 1, ld + 1);
  const key = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const totals: Record<string, number> = {};
  for (const type of ['HKQuantityTypeIdentifierActiveEnergyBurned', 'HKQuantityTypeIdentifierBasalEnergyBurned'] as const) {
    const buckets = await HK.queryStatisticsCollectionForQuantity(type, ['cumulativeSum'], start, { day: 1 }, {
      filter: { date: { startDate: start, endDate: end, strictStartDate: true, strictEndDate: true } },
      unit: 'kcal',
    });
    for (const b of buckets) {
      if (!b.startDate) continue;
      const k = key(new Date(b.startDate));
      if (!dates.includes(k)) continue;
      totals[k] = (totals[k] ?? 0) + (b.sumQuantity?.quantity ?? 0);
    }
  }
  return totals;
}
