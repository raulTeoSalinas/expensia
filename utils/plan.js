import { router } from 'expo-router'
import { es, en } from './languages'
import haptics from './haptics'
import { showAlert } from './keyboard'
import { ACCOUNT_REQUIRED, CREDITS_EXHAUSTED, PlanError, planState, SHEET_SOURCES, SUBSCRIPTION_REQUIRED } from '../services/subscriptionService'

// How Expensia Pro reads on screen, and what to do when the server refuses an AI call for it

/** "23 ene 2027" / "Jan 23, 2027" */
export function formatPlanDate(date, lang) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-MX', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** "18 ene" / "Jan 18": a date within the year, for the credits meter */
export function formatShortDate(date, lang) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-MX', { day: 'numeric', month: 'short' }).replace('.', '')
}

/**
 * Asks for Pro from a feature: its sheet (what the feature does, with an example) when it has
 * one, else the paywall. `source`: voice | photo | pdf | chat | sync | export | mcp | settings.
 */
export function openProSheet(source) {
  if (SHEET_SOURCES.includes(source)) router.push({ pathname: '/pro', params: { source } })
  else router.push({ pathname: '/paywall', params: { source: source ?? 'settings' } })
}

/**
 * Pay first, account later: what needs a saved account (chat, backup, the MCP) asked from Pro on
 * an invisible account. "Crea tu cuenta para usar esto", never the paywall: the plan is there.
 */
export function openAccountSheet(source) {
  router.push({ pathname: '/account-required', params: { source: source ?? 'sync' } })
}

/** Free, Trial until X, Pro until X, Payment issue */
export function planLabel(subscription, lang, ends = null) {
  const t = (lang === 'en' ? en : es).subscription
  // Auto-renew off: the date it ends, the same for a trial and a paid plan
  if (ends) return t.statusEnds(formatPlanDate(ends, lang))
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
 * For an AI feature's catch: a 402 opens the feature's sheet (no plan) or says when the credits
 * renew. Resolves true when it handled the error, so the screen shows nothing else.
 */
export function handlePlanError(error, lang, source) {
  if (!(error instanceof PlanError)) return false
  const t = (lang === 'en' ? en : es).subscription
  haptics.error()
  if (error.code === ACCOUNT_REQUIRED) {
    openAccountSheet(source)
    return true
  }
  if (error.code === SUBSCRIPTION_REQUIRED) {
    openProSheet(source)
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
  else if (outcome.accountExists) {
    // Pay first, account later: the purchase is a full account's. Signing in to it here delivers it.
    const tg = (lang === 'en' ? en : es).guest
    showAlert(tg.accountExistsTitle, tg.accountExistsBody, [
      { text: tg.notNow, style: 'cancel' },
      { text: tg.signIn, onPress: () => router.push('/auth') },
    ])
  }
  else if (outcome.familyShared) showAlert(t.familySharedTitle, t.familySharedBody)
  else if (outcome.later) showAlert(t.verifyLaterTitle, t.verifyLaterBody)
  else if (outcome.error) showAlert(t.errorTitle, t.errorBody)
}
