import * as Haptics from 'expo-haptics'

// One vocabulary for haptics across the app:
//   selection → changing a tab, segment, picker value or toggling
//   light     → ordinary buttons
//   medium    → primary actions (add, confirm)
//   success   → something was saved
//   warning   → destructive confirmation shown / item deleted
//   error     → validation failed
const run = (fn) => {
  if (process.env.EXPO_OS === 'web') return
  fn().catch(() => {})
}

const haptics = {
  selection: () => run(() => Haptics.selectionAsync()),
  light: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  medium: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  rigid: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid)),
  success: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warning: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  error: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
}

export default haptics
