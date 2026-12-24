import { useEffect, useRef } from 'react'
import { router, useIsFocused } from 'expo-router'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { onForeground } from '@utils/foreground'
import { hasDueReminder, takeDueReminder } from '@utils/saveAccount'
import { capOpen, GRACE, inviteDue, inviteVariant, isActive, nextReminder, pickNudge, tenthCardBlocks } from '@utils/proNudgeRules'
import { readTenthExpense } from '@utils/tenthExpense'
import { firstSummaryAt, markShown, noteInviteShown, noteOpen, nudgeNow, readCap, readInvite, readLapse, writeLapse } from '@utils/proNudges'
import { querySQL } from '../services/db'
import { hasCloudCopies } from '../services/syncService'
import { hasPro } from '../services/subscriptionService'

// Set when the app opens (launch, back from the background) and spent the first moment the plan
// is known: signing in, buying or anything else during a visit never brings a modal up
let armed = true

const monthStart = (now) => {
  const d = new Date(now)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

async function expenseCounts(now) {
  try {
    const [month, all] = await Promise.all([
      // A balance adjustment isn't an expense the user typed
      querySQL("SELECT COUNT(*) AS n FROM transactions WHERE type = 'e' AND date >= ? AND (globalCategoryId IS NULL OR globalCategoryId != 'adjustment_out')", [monthStart(now)]),
      querySQL("SELECT COUNT(*) AS n FROM transactions WHERE type = 'e' AND (globalCategoryId IS NULL OR globalCategoryId != 'adjustment_out')"),
    ])
    return { monthExpenses: Number(month[0]?.n) || 0, localExpenses: Number(all[0]?.n) || 0 }
  } catch {
    return { monthExpenses: 0, localExpenses: 0 }
  }
}

/**
 * The one scheduler of the Pro modals that come up by themselves, as the app opens on Summary
 * (never over another screen, never during a visit). At most one a week in total, by priority:
 * - billing: Apple is retrying the payment (the paywall, to fix it);
 * - lapsed: Pro ended (the paywall, 3/7/14/30 days apart, none 60 days after it ended);
 * - "Guarda tu cuenta": Pro on an invisible account (1, 3, 7 and 14 days after buying);
 * - the invitation: active people without Pro (utils/proNudgeRules for the rhythm).
 */
export default function useProNudges() {
  const { isLoggedIn, guest } = useAuth()
  const { subscription, backup, lapsed, canBuy, canManage, planReady, isGuest } = useSubscription()
  const focused = useIsFocused()
  const state = useRef({})
  state.current = {
    focused,
    planReady,
    billing: backup === 'billing' && canManage,
    // 'paused' also covers an account that synced before plans were charged and never had Pro:
    // its banner says so, but the paywall doesn't come up by itself for it
    lapsed: backup === 'paused' && lapsed && canBuy,
    lapse: subscription?.expiresAt ?? 'unknown',
    guestId: isGuest ? guest?.id ?? null : null,
    invitable: canBuy && !hasPro(subscription) && !lapsed,
    isLoggedIn,
    cloudFlag: subscription?.backup?.hasCloudData,
  }

  const evaluate = async () => {
    if (!armed || !state.current.planReady) return
    armed = false
    const now = await nudgeNow()
    const activity = await noteOpen()
    const s = state.current
    if (!s.focused) return
    const first = await firstSummaryAt(now)

    const lapseNext = s.billing || s.lapsed ? nextReminder(await readLapse(), s.lapse, now) : null
    const saveDue = s.guestId ? await hasDueReminder(s.guestId, now) : false
    const inviteOk =
      s.invitable &&
      now - first >= GRACE &&
      isActive(activity, now) &&
      inviteDue(await readInvite(), now) &&
      !tenthCardBlocks(await readTenthExpense(), now)
    const pick = pickNudge({
      capOpen: capOpen(await readCap(), now),
      billing: s.billing && !!lapseNext,
      lapsed: s.lapsed && !!lapseNext,
      saveAccount: saveDue,
      invite: inviteOk,
    })
    if (!pick) return

    await markShown(now)
    if (pick === 'billing' || pick === 'lapsed') {
      await writeLapse(lapseNext)
      router.push({ pathname: '/paywall', params: { source: 'sync' } })
    } else if (pick === 'saveAccount') {
      if (await takeDueReminder(s.guestId, now)) router.push({ pathname: '/auth/save', params: { from: 'reminder' } })
    } else {
      const invite = await readInvite()
      const counts = await expenseCounts(now)
      // "Only on this iPhone" is said only when nothing is in the cloud: no account, or an account
      // whose rows never reached it (asked now: the context's own check may not have answered yet)
      const backedUp = s.isLoggedIn && (typeof s.cloudFlag === 'boolean' ? s.cloudFlag : await hasCloudCopies().catch(() => true))
      const variant = inviteVariant(invite?.count, { ...counts, backedUp })
      await noteInviteShown(now)
      const n = variant === 'month' ? counts.monthExpenses : variant === 'local' ? counts.localExpenses : 0
      router.push({ pathname: '/pro-invite', params: { variant, n: String(n) } })
    }
  }

  // At launch: once /me and /config have answered
  useEffect(() => {
    void evaluate()
  }, [planReady])

  // Back from the background counts as opening the app (not Control Center, Face ID or a system
  // sheet, which only leave it inactive)
  useEffect(
    () =>
      onForeground(() => {
        armed = true
        void evaluate()
      }),
    []
  )
}
