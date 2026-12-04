import type { Food } from './types/api';

// Debugging aid: where a food's values came from, shown faintly under its
// name on the meal card. A draft is a page the AI read ("from tljus.com"), a
// label photo, or an AI estimate; anything else is already in the DB.
export function sourceLabel(food: Food, isDraft: boolean): string {
  if (!isDraft) return food.owner_user_id ? 'DB · yours' : `DB · ${food.source}`;
  const src = food.lookup_source;
  if (src === 'label') return 'label photo';
  // RN's URL polyfill has no hostname, so take it with a regex.
  const host = src?.match(/^https?:\/\/([^/?#:]+)/i)?.[1];
  return host ? `from ${host.replace(/^www\./i, '')}` : 'AI estimate';
}
