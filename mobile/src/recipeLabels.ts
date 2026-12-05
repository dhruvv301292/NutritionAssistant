// Label photos attached to a recipe prompt (LabelPhotoStrip). Free of React
// for tests.
import type { DraftLabel, Food } from './types/api';

export type LabelPhoto = {
  id: number;
  uri: string;
  base64: string;
  // reading: the label request is in flight; error: no label could be read.
  status: 'reading' | 'ready' | 'error';
  // The user's name for the photo ("Kirkland ground chicken").
  label: string;
  // The read values, once status is 'ready'.
  values?: Food;
};

// The label field's prefill: the read food's brand + name.
export function labelName(food: Food): string {
  return [food.brand, food.name].filter((s) => s && s.trim()).join(' ').trim();
}

// Send waits for every read and for a name on each read photo. A photo
// that couldn't be read doesn't block the rest (it isn't sent).
export function canSendPhotos(photos: LabelPhoto[]): boolean {
  return photos.every((p) => p.status === 'error' || (p.status === 'ready' && p.label.trim() !== ''));
}

// The read photos as draft labels.
export function draftLabels(photos: LabelPhoto[]): DraftLabel[] {
  return photos.filter((p) => p.status === 'ready' && p.values).map((p) => ({ label: p.label.trim(), values: p.values! }));
}
