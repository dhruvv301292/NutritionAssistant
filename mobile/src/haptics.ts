// Haptic feedback, one place for the whole app. expo-haptics loads its
// native module optionally, so on installs built before haptics these
// calls reject; that's swallowed here (no vibration, no crash).
import * as Haptics from 'expo-haptics';

const quiet = (p: Promise<void>) => p.catch(() => {});

export const haptics = {
  // Every press (HapticPressable).
  tap: () => quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  // Choosing between options: slot chips, checkboxes, toggles, dates.
  select: () => quiet(Haptics.selectionAsync()),
  // Soft tick when a pager settles on another day/week/screen.
  tick: () => quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft)),
  // Something takes hold: long-press summary, mic starts listening.
  thump: () => quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  success: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  // A meal is logged: a soft tap as the check pops, then the success
  // double-tap as it settles.
  celebrate: () => {
    quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft));
    setTimeout(() => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)), 140);
  },
  warning: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  error: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
