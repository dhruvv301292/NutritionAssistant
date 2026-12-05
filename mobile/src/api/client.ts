import { getStoredToken } from '../auth/tokenStorage';
import type { DraftRequest, Recipe, RecipeDraft, RecipeLabelResponse, RecipeSaveRequest, ChatMealResponse, CurrentItem, ItemResult, SuggestionsResponse, DailySummary, Food, FoodForm, Goals, MealLog, Nutrition, Slot, User } from '../types/api';

// Defaults to the deployed backend so the app works without any local setup.
// For local backend development, set EXPO_PUBLIC_API_BASE_URL to your
// machine's LAN IP (Expo's dev server prints this as "Metro waiting on
// exp://<ip>:8081") — "localhost" on a physical device/simulator refers to
// the phone itself, not the dev machine.
const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://nutritionassistant-1r9y.onrender.com';

// AuthProvider registers itself here on mount so this module (outside React)
// can trigger a sign-out when any request comes back 401 — e.g. an expired
// session token found during normal use, not just at cold start.
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getStoredToken();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
  if (res.status === 401) {
    onUnauthorized?.();
    throw new Error('session expired');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `request failed: ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export function googleLogin(idToken: string): Promise<{ token: string; user: User }> {
  return request('/auth/google', { method: 'POST', body: JSON.stringify({ id_token: idToken }) });
}

export function appleLogin(idToken: string, name: string): Promise<{ token: string; user: User }> {
  return request('/auth/apple', { method: 'POST', body: JSON.stringify({ id_token: idToken, name }) });
}

export function getMe(): Promise<User> {
  return request('/me');
}

// With current items the text is read as an edit to the card.
export function chatMeal(text: string, current: CurrentItem[] = []): Promise<ChatMealResponse> {
  const body = current.length > 0 ? { text, current_items: current } : { text };
  return request('/chat/meal', { method: 'POST', body: JSON.stringify(body) });
}

export class NoLabelError extends Error {}

// A nutrition label photo (resized JPEG, base64) plus "how much did you
// have"; returns one row like /chat/meal items. 422 means no label found.
export async function chatLabel(imageBase64: string, amountText: string): Promise<ItemResult> {
  try {
    return await request('/chat/label', {
      method: 'POST',
      body: JSON.stringify({ image_base64: imageBase64, media_type: 'image/jpeg', amount_text: amountText }),
    });
  } catch (e) {
    if (e instanceof Error && e.message.includes('no_label')) throw new NoLabelError();
    throw e;
  }
}

// Each item is a saved food or an unsaved draft; quantity is in that
// food's basis unit (g or ml).
export function saveMeal(
  items: ({ food_id: number; quantity: number } | { draft: Food; quantity: number })[],
  slot: Slot,
  // ISO time for a meal added to a past day (see backdatedLoggedAt).
  loggedAt?: string
): Promise<MealLog> {
  const body = loggedAt ? { slot, items, logged_at: loggedAt } : { slot, items };
  return request('/meals', { method: 'POST', body: JSON.stringify(body) });
}

// Values editor Save: label values for one serving, applied to a saved food
// (base_food_id) or an unsaved draft. Returns the user's own food.
export function saveFoodValues(req: {
  base_food_id?: number;
  draft?: Food;
  form: FoodForm;
  serving_size: number;
  per_serving: Nutrition;
}): Promise<Food> {
  return request('/foods/values', { method: 'PUT', body: JSON.stringify(req) });
}

// A food as this user sees it (their corrected copy if they have one).
export function getFood(id: number): Promise<Food> {
  return request(`/foods/${id}`);
}

// Change a cooked version's cooked ÷ raw weight ratio; returns it recomputed.
export function setCookedYield(id: number, cookedYield: number): Promise<Food> {
  return request(`/foods/${id}/cooked-yield`, { method: 'PUT', body: JSON.stringify({ cooked_yield: cookedYield }) });
}

// Usual foods per slot for Log a meal (empty until 3 days are logged).
export function getSuggestions(): Promise<SuggestionsResponse> {
  const tzOffsetMinutes = new Date().getTimezoneOffset();
  return request(`/meals/suggestions?tz_offset_minutes=${tzOffsetMinutes}`);
}

// Local date of the user's earliest meal (null if none): History goes back
// to 4 weeks before it.
export function getFirstLogDay(): Promise<{ first_day: string | null }> {
  const tzOffsetMinutes = new Date().getTimezoneOffset();
  return request(`/meals/first-day?tz_offset_minutes=${tzOffsetMinutes}`);
}

// Move a meal to another slot and/or change its items' amounts. Every item
// of the meal must be listed.
export function updateMeal(mealId: number, body: { slot: Slot; items: { id: number; quantity: number }[] }): Promise<void> {
  return request(`/meals/${mealId}`, { method: 'PUT', body: JSON.stringify(body) });
}

export function deleteMeal(mealId: number): Promise<void> {
  return request(`/meals/${mealId}`, { method: 'DELETE' });
}

export function dailySummary(date: string): Promise<DailySummary> {
  // Backend stores logged_at in UTC; tell it our local UTC offset (JS
  // Date.getTimezoneOffset() convention) so "date" is interpreted as our
  // local calendar day, not the server's UTC day.
  const tzOffsetMinutes = new Date().getTimezoneOffset();
  return request(`/summary/daily?date=${date}&tz_offset_minutes=${tzOffsetMinutes}`);
}

export function getGoals(): Promise<Goals> {
  return request('/goals');
}

export function putGoals(goals: Goals): Promise<Goals> {
  return request('/goals', { method: 'PUT', body: JSON.stringify(goals) });
}

// A label photo (resized JPEG, base64) read as an unsaved ingredient food.
// 422 means no label found.
export async function readRecipeLabel(imageBase64: string): Promise<RecipeLabelResponse> {
  try {
    return await request('/recipes/label', {
      method: 'POST',
      body: JSON.stringify({ image_base64: imageBase64, media_type: 'image/jpeg' }),
    });
  } catch (e) {
    if (e instanceof Error && e.message.includes('no_label')) throw new NoLabelError();
    throw e;
  }
}

// Parses a recipe description into a card (or a follow-up question); saves nothing.
export function draftRecipe(req: DraftRequest): Promise<RecipeDraft> {
  return request('/recipes/draft', { method: 'POST', body: JSON.stringify(req) });
}

export function saveRecipe(req: RecipeSaveRequest): Promise<Recipe> {
  return request('/recipes', { method: 'POST', body: JSON.stringify(req) });
}

export function updateRecipe(id: number, req: RecipeSaveRequest): Promise<Recipe> {
  return request(`/recipes/${id}`, { method: 'PUT', body: JSON.stringify(req) });
}

export function listRecipes(): Promise<Recipe[]> {
  return request('/recipes');
}

export function getRecipe(id: number): Promise<Recipe> {
  return request(`/recipes/${id}`);
}

export function deleteRecipe(id: number): Promise<void> {
  return request(`/recipes/${id}`, { method: 'DELETE' });
}
