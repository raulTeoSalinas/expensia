import AsyncStorage from '@react-native-async-storage/async-storage'

// The 10th expense typed by hand, for someone who never had Pro: one quiet card on Home invites to
// dictate the next one. { count, state: 'counting' | 'due' | 'done', dueAt?, doneAt? }. Once closed or used: never again.
const KEY = 'tenthExpense.v1'
export const TENTH_EXPENSE = 10
export const TENTH_EXPENSE_QUERY = ['tenthExpense']

export async function readTenthExpense() {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null')
    return parsed && Number.isFinite(parsed.count) ? parsed : { count: 0, state: 'counting' }
  } catch {
    return { count: 0, state: 'counting' }
  }
}

/**
 * A new expense was saved by hand. `neverHadPro` decides at the 10th: the card becomes due, or
 * (someone who already had Pro) it never shows. Returns whether anything changed.
 */
export async function countManualExpense(neverHadPro) {
  const stored = await readTenthExpense()
  if (stored.state !== 'counting') return false
  const count = stored.count + 1
  const state = count < TENTH_EXPENSE ? 'counting' : neverHadPro ? 'due' : 'done'
  // When it came up: the weekly Pro invitation leaves that day to it (utils/proNudgeRules)
  await AsyncStorage.setItem(KEY, JSON.stringify({ count, state, ...(state === 'due' ? { dueAt: Date.now() } : {}) }))
  return true
}

/** Closed or used: the card is done for good */
export async function finishTenthExpense() {
  const stored = await readTenthExpense()
  await AsyncStorage.setItem(KEY, JSON.stringify({ ...stored, state: 'done', doneAt: Date.now() }))
}
