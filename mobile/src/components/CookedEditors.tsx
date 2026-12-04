import { useState } from 'react';
import ValuesEditorSheet from './ValuesEditorSheet';
import YieldEditorSheet from './YieldEditorSheet';
import { getFood } from '../api/client';
import { haptics } from '../haptics';
import type { ResultRow } from '../resultRows';
import type { Food, TrackedMacro } from '../types/api';

// Editors for a cooked-version row: its ratio, and its raw label (a cooked
// version's own values are never edited; they come from the raw label).
// `ctx` is whatever the caller needs to find the row again; `onUpdated`
// gets the cooked version with its recomputed values.
export function useCookedEditors<C>(trackedMacros: TrackedMacro[], onUpdated: (ctx: C, food: Food) => void) {
  const [ratio, setRatio] = useState<{ ctx: C; food: Food } | null>(null);
  const [raw, setRaw] = useState<{ ctx: C; cookedId: number; row: ResultRow } | null>(null);

  function editRatio(ctx: C, food: Food) {
    setRatio({ ctx, food });
  }

  async function editRawLabel(ctx: C, row: ResultRow) {
    const cooked = row.food;
    if (!cooked?.cooked_from_food_id) return;
    try {
      const rawFood = await getFood(cooked.cooked_from_food_id);
      setRaw({ ctx, cookedId: cooked.id, row: { ...row, food: rawFood, unit: rawFood.unit, isDraft: false } });
    } catch {
      haptics.error();
    }
  }

  const sheets = (
    <>
      <YieldEditorSheet
        food={ratio?.food ?? null}
        onClose={() => setRatio(null)}
        onSaved={(food) => {
          if (ratio) onUpdated(ratio.ctx, food);
          setRatio(null);
        }}
      />
      <ValuesEditorSheet
        row={raw?.row ?? null}
        trackedMacros={trackedMacros}
        subtitle="Raw label (before cooking) · the cooked values follow it"
        onClose={() => setRaw(null)}
        onSaved={async () => {
          const current = raw;
          setRaw(null);
          if (!current) return;
          try {
            onUpdated(current.ctx, await getFood(current.cookedId));
          } catch {
            haptics.error();
          }
        }}
      />
    </>
  );

  return { editRatio, editRawLabel, sheets };
}
