import { router } from 'expo-router'
import { es, en } from './languages'
import haptics from './haptics'
import { showAlert } from './keyboard'
import { CREDITS_EXHAUSTED, PlanError, planState, SUBSCRIPTION_REQUIRED } from '../services/subscriptionService'

// How Expensia Pro reads on screen, and what to do when the server refuses an AI call for it

/** "23 ene 2027" / "Jan 23, 2027" */
export function formatPlanDate(date, lang) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-MX', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** Free, Trial until X, Pro until X, Payment issue */
export function planLabel(subscription, lang) {
  const t = (lang === 'en' ? en : es).subscription
  const { kind, until } = planState(subscription)
  switch (kind) {
    case 'trial':
      return until ? t.statusTrial(formatPlanDate(until, lang)) : t.statusProNoDate
    case 'pro':
      return until ? t.statusPro(formatPlanDate(until, lang)) : t.statusProNoDate
    case 'problem':
      return t.statusProblem
    default:
      return t.statusFree
  }
}

/**
 * For an AI feature's catch: a 402 opens the paywall (no plan) or says when the credits renew.
 * Resolves true when it handled the error, so the screen shows nothing else.
 */
export function handlePlanError(error, lang) {
  if (!(error instanceof PlanError)) return false
  const t = (lang === 'en' ? en : es).subscription
  haptics.error()
  if (error.code === SUBSCRIPTION_REQUIRED) {
    router.push('/paywall')
    return true
  }
  if (error.code === CREDITS_EXHAUSTED) {
    const date = error.resetsAt ? formatPlanDate(error.resetsAt, lang) : ''
    showAlert(t.creditsTitle, date ? t.creditsBody(date) : t.creditsBodyNoDate)
    return true
  }
  return false
}

export const legalUrl = (page, lang) => `https://expensia.org${lang === 'en' ? '/en' : ''}/${page}`

/**
 * Says how a purchase or a restore ended, for every outcome but a purchase that went through
 * (the paywall closes then) and a cancelled one (nothing to say).
 */
export function showStoreOutcome(outcome, lang) {
  const t = (lang === 'en' ? en : es).subscription
  if (outcome.ok) {
    haptics.success()
    showAlert(t.restoredTitle, t.restoredBody)
  } else if (outcome.none) showAlert(t.restoreNoneTitle, t.restoreNoneBody)
  else if (outcome.deferred) showAlert(t.deferredTitle, t.deferredBody)
  else if (outcome.otherAccount) showAlert(t.otherAccountTitle, t.otherAccountBody)
  else if (outcome.later) showAlert(t.verifyLaterTitle, t.verifyLaterBody)
  else if (outcome.error) showAlert(t.errorTitle, t.errorBody)
}
