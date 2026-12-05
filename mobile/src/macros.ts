import type { Goals, Nutrition, TrackedMacro } from './types/api';

type NumericGoalKey = 'calorie_goal' | 'protein_goal' | 'carb_goal' | 'fat_goal' | 'fiber_goal' | 'sodium_goal';

// Visual treatment for one macro: the solid tile it gets on Today/History
// and Goals, plus the chip colour used in meal cards and chat bubbles.
export type MacroStyle = {
  tileBg: string;
  fg: string; // main text on the tile
  sub: string; // secondary text on the tile
  ring: string; // progress ring stroke (drawn on a white disc)
  chip: string;
  chipFg: string;
  icon?: string; // 24x24 SVG path
  iconSize?: number; // rendered size in the tile ring; default 22
  texture?: 'lattice' | 'wash'; // drawn behind the tile's content
};

export type MacroDef = {
  key: TrackedMacro;
  label: string;
  color: string; // same as style.chip — kept for older call sites
  unit: string;
  goalKey: NumericGoalKey;
  // Limits (sodium, fat, carbs, calories) warn when exceeded; targets
  // (protein, fiber) are minimums to hit, so going over is fine/good.
  isLimit: boolean;
  style: MacroStyle;
};

// Same shape as MacroDef but for calories, which aren't toggleable/tracked
// like the others — kept separate so CaloriesCard can open
// MacroBreakdownSheet the same way MacroTile does.
export type CaloriesDef = {
  key: 'calories';
  label: string;
  color: string;
  unit: string;
  goalKey: 'calorie_goal';
  isLimit: true;
  style: MacroStyle;
};

export const CALORIES_MACRO: CaloriesDef = {
  key: 'calories',
  label: 'Calories',
  color: '#ffffff',
  unit: ' kcal',
  goalKey: 'calorie_goal',
  isLimit: true,
  style: { tileBg: '#ffffff', fg: '#0a0a0a', sub: '#5c5c62', ring: '#0a0a0a', chip: '#ffffff', chipFg: '#0a0a0a' },
};

const PROTEIN: MacroStyle = {
  tileBg: '#2563EB', fg: '#ffffff', sub: 'rgba(255,255,255,0.8)', ring: '#2563EB', chip: '#2563EB', chipFg: '#ffffff',
  icon: 'M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11',
};
const FIBER: MacroStyle = {
  tileBg: '#34C759', fg: '#0a0a0a', sub: 'rgba(0,0,0,0.65)', ring: '#1f9e43', chip: '#34C759', chipFg: '#0a0a0a',
  icon: 'M5 19C5 11 10 5.5 19 5c0 9-5 14-13 14M5 19l8-8',
  // Watercolour wash of leaf greens.
  texture: 'wash',
};
const SODIUM: MacroStyle = {
  tileBg: '#7B2FBE', fg: '#ffffff', sub: 'rgba(255,255,255,0.8)', ring: '#7B2FBE', chip: '#7B2FBE', chipFg: '#ffffff',
  icon: 'M14.02 14.65L18.61 10.05A1.5 1.5 0 0 0 18.61 7.93L15.79 5.1A1.5 1.5 0 0 0 13.66 5.1L9.07 9.7M14.37 15L8.71 9.34L7.58 10.48L13.24 16.13ZM12.89 15.78A3.5 3.5 0 0 1 7.94 10.83M16.85 11.82L10.84 7.93M9.99 15.42h.01M8.29 13.73h.01M8.5 15.21h.01M7.3 18.68h.01M4.97 17.19h.01M4.54 19.6h.01',
  // This shaker has fine detail, so it gets drawn larger than the others.
  iconSize: 34,
  // Faint cubes, after salt's cubic crystals.
  texture: 'lattice',
};
const CARBS: MacroStyle = {
  tileBg: '#FF9F0A', fg: '#0a0a0a', sub: 'rgba(0,0,0,0.65)', ring: '#e07f00', chip: '#FF9F0A', chipFg: '#0a0a0a',
  icon: 'M12 21V7M12 7c-2.5-.5-3.5-2.5-3.5-4.5C11 2.5 12 4.5 12 7zm0 0c2.5-.5 3.5-2.5 3.5-4.5C13 2.5 12 4.5 12 7zM12 12c-2.5-.5-4-2-4-4.5 2.5 0 4 2 4 4.5zm0 0c2.5-.5 4-2 4-4.5-2.5 0-4 2-4 4.5zM12 17c-2.5-.5-4-2-4-4.5 2.5 0 4 2 4 4.5zm0 0c2.5-.5 4-2 4-4.5-2.5 0-4 2-4 4.5z',
};
const FAT: MacroStyle = {
  tileBg: '#FFD60A', fg: '#0a0a0a', sub: 'rgba(0,0,0,0.65)', ring: '#c9a400', chip: '#FFD60A', chipFg: '#0a0a0a',
  icon: 'M12 3c4 3.5 6.5 7.5 6.5 11a6.5 6.5 0 0 1-13 0C5.5 10.5 8 6.5 12 3z',
};

// Single source of truth for every macro's display metadata, in the order
// the design lays tiles out: protein, fiber, sodium, carbs, fat.
export const MACROS: MacroDef[] = [
  { key: 'protein', label: 'Protein', color: PROTEIN.chip, unit: 'g', goalKey: 'protein_goal', isLimit: false, style: PROTEIN },
  { key: 'fiber', label: 'Fiber', color: FIBER.chip, unit: 'g', goalKey: 'fiber_goal', isLimit: false, style: FIBER },
  { key: 'sodium', label: 'Sodium', color: SODIUM.chip, unit: 'mg', goalKey: 'sodium_goal', isLimit: true, style: SODIUM },
  { key: 'carbs', label: 'Carbs', color: CARBS.chip, unit: 'g', goalKey: 'carb_goal', isLimit: true, style: CARBS },
  { key: 'fat', label: 'Fat', color: FAT.chip, unit: 'g', goalKey: 'fat_goal', isLimit: true, style: FAT },
];

export function macroDef(key: TrackedMacro): MacroDef {
  return MACROS.find((m) => m.key === key)!;
}

// Rows of Today's macro tiles. Sodium always gets a row to itself (its
// 4-digit numbers need the width). Every other tile pairs with the next one,
// even across sodium's row: a tile waiting for a partner keeps its place and
// the next tile joins it. A tile that never gets a partner takes the whole row.
export function tileRows<K extends string>(keys: K[]): K[][] {
  const rows: K[][] = [];
  let open: K[] | null = null;
  for (const key of keys) {
    if (key === 'sodium') {
      rows.push([key]);
    } else if (open) {
      open.push(key);
      open = null;
    } else {
      open = [key];
      rows.push(open);
    }
  }
  return rows;
}

export function trackedMacroDefs(tracked: TrackedMacro[]): MacroDef[] {
  return MACROS.filter((m) => tracked.includes(m.key));
}

export function macroValue(total: Nutrition, key: TrackedMacro): number {
  return total[key];
}

export function macroGoal(m: MacroDef, goals: Goals): number {
  return goals[m.goalKey];
}

export function macroExceeded(m: MacroDef | CaloriesDef, value: number, goals: Goals): boolean {
  return m.isLimit && value > goals[m.goalKey];
}

// "1,234"
export function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

// Red danger glow on a Today/History tile:
// - calories, sodium and fat: more than 20% over the limit (for a 2,000 mg sodium
//   limit that's 2,400 mg, just past the 2,300 mg daily maximum most
//   guidelines give);
// - fiber: above 55 g, or, on today from dinner time (4 pm), under 30% of
//   the goal. `now` is null for past days, which skips the time rule.
export const LIMIT_DANGER_RATIO = 1.2;
export const FIBER_DANGER_MAX = 55;
export const FIBER_DINNER_MIN_RATIO = 0.3;
const DINNER_HOUR = 16;

function overLimit(value: number, goal: number): boolean {
  return goal > 0 && value > goal * LIMIT_DANGER_RATIO;
}

export function caloriesDanger(value: number, goal: number): boolean {
  return overLimit(value, goal);
}

export function tileDanger(key: TrackedMacro, value: number, goal: number, now: Date | null): boolean {
  switch (key) {
    case 'sodium':
    case 'fat':
      return overLimit(value, goal);
    case 'fiber':
      if (value > FIBER_DANGER_MAX) return true;
      return !!now && now.getHours() >= DINNER_HOUR && goal > 0 && value < goal * FIBER_DINNER_MIN_RATIO;
    default:
      return false;
  }
}

// Calories, fat and sodium are limits: past the danger line (20% over, the
// same point the red glow starts) their ring shows a warning icon instead
// of the usual one.
export function overLimitWarning(key: TrackedMacro | 'calories', value: number, goal: number): boolean {
  return (key === 'calories' || key === 'fat' || key === 'sodium') && overLimit(value, goal);
}

// Which glows (red danger) a day's totals trigger: calories plus each
// tracked macro (see tileDanger).
export function dangerKeys(total: Nutrition, goals: Goals, now: Date | null): string[] {
  const keys: string[] = [];
  if (caloriesDanger(total.calories, goals.calorie_goal)) keys.push('calories');
  for (const m of trackedMacroDefs(goals.tracked_macros)) {
    if (tileDanger(m.key, total[m.key], goals[m.goalKey], now)) keys.push(m.key);
  }
  return keys;
}

// True when a refresh adds a danger glow that wasn't there before (null =
// first load, which shouldn't buzz).
export function newlyInDanger(prev: string[] | null, next: string[]): boolean {
  return prev !== null && next.some((k) => !prev.includes(k));
}
