import { use, useCallback, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import { Button, Card, HapticPressable, Icon, Kicker, Money, Screen, Separator, formatMoney } from '@components/ui'
import { dateLabel } from '@components/chat/DraftCard'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useAccounts, useCustomCategories } from '@hooks/queries'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import Category from '@utils/category'
import haptics from '@utils/haptics'
import { peek, release } from '@utils/routeHandoff'
import { showAlert } from '@utils/keyboard'
import { formatLocalDate } from '@utils/dates'
import { signedAmount } from '@components/AccountSheet'
import { matchesId } from '../services/aiContext'
import { adjustmentDelta, formParams, freshLists } from '../services/chatDrafts'
import { batchRows, duplicateIds, isCardPayment, netTotal, savable, savedIds, statementCheck, statementTarget } from '../services/chatBatch'
import { space } from '@theme/tokens'

// The chat's batch review (proposal: propuesta-chat-voz-fotos-lotes.md, section 3): the drafts a
// ticket, a screenshot or a statement gave, each with a check. Everything comes checked but what
// looks already recorded ("Ya registrado") and what the phone can't save without the form (an
// account or category it doesn't have). A card's payment is listed, to be recorded as a transfer,
// and can't be checked. Tapping a row opens the transaction form with it, as Editar does; saving
// there saves that row with the draft's id, and the list shows it as saved. "Guardar N" saves the
// checked ones with their drafts' ids, so nothing is saved twice.
//
// The chat hands over { drafts, statement, onSaved } (utils/routeHandoff); onSaved gets every
// draft id saved by the time the sheet closes.

function CheckMark({ state, onPress, label }) {
  const colors = useColors()
  // on | off | saved | none (a card's payment: no check at all)
  if (state === 'none') {
    return (
      <View style={{ width: 26, alignItems: 'center' }}>
        <Icon name="arrow.left.arrow.right" md="swap_horiz" size={16} color={colors.tertiaryLabel} />
      </View>
    )
  }
  const on = state === 'on' || state === 'saved'
  return (
    <HapticPressable
      haptic="none"
      hitSlop={12}
      disabled={state === 'saved'}
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled: state === 'saved' }}
      accessibilityLabel={label}
      style={{ width: 26, alignItems: 'center' }}
    >
      <Icon
        name={on ? 'checkmark.circle.fill' : 'circle'}
        md={on ? 'check_circle' : 'radio_button_unchecked'}
        size={24}
        color={state === 'saved' ? colors.positive : on ? colors.tint : colors.tertiaryLabel}
      />
    </HapticPressable>
  )
}

function Tag({ text, tone }) {
  const colors = useColors()
  const color = tone === 'warning' ? colors.warning : tone === 'positive' ? colors.positive : colors.secondaryLabel
  return (
    <Text variant="caption" weight="bold" style={{ color }} numberOfLines={2}>
      {text}
    </Text>
  )
}

const ChatBatchScreen = () => {
  const colors = useColors()
  const lang = useLanguage()
  const strings = useTranslation()
  const t = strings.chatScreen.batch
  const td = strings.chatScreen.draft
  const ta = strings.walletScreen
  const { addDraftRows, addTransaction } = use(ExpensiaContext)
  const { data: accounts = [] } = useAccounts()
  const { data: customCats = [] } = useCustomCategories()

  const { batchKey } = useLocalSearchParams()
  // Read once: the handoff is released when the sheet goes, and a refresh may run that early
  const [handoff] = useState(() => peek(batchKey) ?? {})
  const drafts = handoff.drafts ?? []
  const statement = handoff.statement ?? null
  useEffect(() => () => release(batchKey), [batchKey])

  const [saved, setSaved] = useState(() => new Set())
  const [dupes, setDupes] = useState(() => new Set(drafts.filter((d) => d.possibleDuplicate).map((d) => d.id)))
  // What the user unchecked or checked by hand; the rest follows the defaults
  const [picked, setPicked] = useState(() => new Map())
  const [saving, setSaving] = useState(false)

  // Duplicates against this phone's rows, once its accounts are read
  useEffect(() => {
    if (!accounts.length) return
    let live = true
    duplicateIds(drafts, accounts)
      .then((ids) => live && setDupes(ids))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [drafts, accounts])

  // Back from the form: a row saved there is saved here too
  useFocusEffect(
    useCallback(() => {
      let live = true
      savedIds(drafts.map((d) => d.id))
        .then((ids) => live && setSaved(ids))
        .catch(() => {})
      return () => {
        live = false
      }
    }, [drafts]),
  )

  const { incomplete } = useMemo(() => batchRows(savable(drafts), accounts, customCats), [drafts, accounts, customCats])
  const stateOf = (d) => {
    if (isCardPayment(d)) return 'none'
    if (saved.has(d.id)) return 'saved'
    if (picked.has(d.id)) return picked.get(d.id) ? 'on' : 'off'
    return dupes.has(d.id) || incomplete.has(d.id) ? 'off' : 'on'
  }
  const checked = drafts.filter((d) => stateOf(d) === 'on')
  // A checked row that needs the form can't go in "Guardar N": it is counted only once reviewed
  const toSave = checked.filter((d) => !incomplete.has(d.id))
  const pendingForStatement = drafts.filter((d) => !isCardPayment(d) && !saved.has(d.id) && stateOf(d) === 'on')

  const statementAccount = statement ? accounts.find((a) => matchesId(a, statement.accountId)) ?? null : null
  const check = statementCheck(statement, statementAccount, statementAccount?.amount, pendingForStatement)

  const toggle = (d) => {
    haptics.selection()
    const next = new Map(picked)
    next.set(d.id, stateOf(d) !== 'on')
    setPicked(next)
  }

  const openRow = (d) => {
    if (isCardPayment(d) || saved.has(d.id)) return
    haptics.light()
    router.push({ pathname: '/transaction', params: { ...formParams(d.transaction ?? {}), draftId: d.id } })
  }

  const categoryOf = (tx, labels) => {
    if (tx.customCategoryId) return customCats.find((c) => matchesId(c, tx.customCategoryId))?.name ?? labels?.category ?? t.noCategory
    const global = Category.find((c) => c.id === tx.globalCategoryId)
    return global ? (lang === 'en' ? global.nameEN : global.nameES) : labels?.category ?? t.noCategory
  }
  const accountOf = (tx, labels) => accounts.find((a) => matchesId(a, tx.accountId))?.name ?? labels?.account ?? '—'

  // After saving: when the statement still doesn't match, the same adjustment as Editar cuenta
  const offerAdjustment = async () => {
    if (!statement || !statementAccount) return false
    const fresh = await freshLists().catch(() => null)
    const account = fresh?.accounts.find((a) => String(a.id) === String(statementAccount.id)) ?? statementAccount
    const current = Number(account.amount) || 0
    const isCC = !!account.isCC
    if (statement.closingBalance == null) return false
    const delta = adjustmentDelta(statementTarget(statement, isCC), current)
    if (!delta) return false
    const shown = formatMoney(isCC ? -current : current)
    return new Promise((resolve) => {
      showAlert(ta.adjustTitle, ta.adjustBody(isCC, shown, signedAmount(delta)), [
        { text: ta.adjustCancel, style: 'cancel', onPress: () => resolve(true) },
        {
          text: ta.adjustConfirm,
          onPress: async () => {
            try {
              await addTransaction({
                type: delta > 0 ? 'i' : 'e',
                amount: String(Math.abs(delta)),
                accountId: account.id,
                date: formatLocalDate(),
                globalCategoryId: delta > 0 ? 'adjustment_in' : 'adjustment_out',
                customCategoryId: null,
                description: ta.adjustmentDescription,
              })
              haptics.success()
            } catch {
              haptics.error()
            }
            resolve(true)
          },
        },
      ])
    })
  }

  const close = (ids) => {
    handoff.onSaved?.([...ids])
    router.back()
  }

  const save = async () => {
    if (saving) return
    const { rows } = batchRows(toSave, accounts, customCats)
    setSaving(true)
    try {
      const result = rows.length ? await addDraftRows(rows) : { saved: [], existing: [] }
      const all = new Set([...saved, ...result.saved, ...result.existing])
      setSaved(all)
      haptics.success()
      await offerAdjustment()
      close(all)
    } catch {
      haptics.error()
    } finally {
      setSaving(false)
    }
  }

  const savableCount = savable(drafts).length
  const accountNames = [...new Set(savable(drafts).map((d) => accountOf(d.transaction ?? {}, d.labels)))]

  return (
    <Screen
      contentStyle={{ gap: space.xl, paddingTop: space.l }}
      footer={
        <Button
          title={toSave.length ? t.saveBtn(toSave.length) : t.saveNone}
          icon="checkmark"
          iconMd="check"
          loading={saving}
          disabled={!toSave.length || saving}
          onPress={save}
        />
      }
    >
      <Stack.Screen options={{ title: '' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel={td.cancel} onPress={() => close(saved)} />
      </Stack.Toolbar>

      {/* What was found, and what the checked ones add up to */}
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Text variant="caption2" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6, textAlign: 'center' }}>
          {t.subtitle(savableCount, accountNames.length === 1 ? accountNames[0] : null)}
        </Text>
        <Money amount={netTotal(checked)} variant="display" tone="auto" signed style={{ fontSize: 44 }} />
        <Text variant="caption2" color="tertiaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>
          {t.checkedLabel(checked.length)}
        </Text>
      </View>

      {/* The statement's ending balance against the account's, with the checked ones */}
      {check ? (
        <Card style={{ gap: space.s, paddingVertical: space.m }}>
          <Text variant="subhead">{t.statementLine(check.isCC, formatMoney(check.end), formatMoney(check.after))}</Text>
          {check.delta ? (
            <Tag tone="warning" text={t.statementOff(check.isCC, formatMoney(Math.abs(check.delta)))} />
          ) : (
            <Tag tone="positive" text={t.statementMatches} />
          )}
        </Card>
      ) : null}

      <View style={{ gap: space.m }}>
        <Kicker label={t.listLabel} />
        <Card style={{ paddingVertical: 0 }}>
          {drafts.map((d, i) => {
            const tx = d.transaction ?? {}
            const state = stateOf(d)
            const payment = state === 'none'
            const tone = payment ? colors.secondaryLabel : tx.type === 'i' ? colors.income : colors.expense
            // One account for all: the header names it, and each row has room for its date
            const meta = [categoryOf(tx, d.labels), accountNames.length === 1 ? null : accountOf(tx, d.labels), dateLabel(tx.date, td, lang)].filter(Boolean).join(' · ')
            const tag = payment
              ? t.cardPayment
              : state === 'saved'
              ? t.saved
              : dupes.has(d.id)
              ? t.duplicate
              : incomplete.has(d.id)
              ? t.needsReview
              : null
            return (
              <View key={d.id}>
                {i > 0 ? <Separator inset={38} /> : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
                  <CheckMark state={state} onPress={() => toggle(d)} label={tx.description || formatMoney(tx.amount)} />
                  <HapticPressable
                    haptic="none"
                    pressScale={0.98}
                    disabled={payment || state === 'saved'}
                    onPress={() => openRow(d)}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m }}
                    accessibilityHint={payment || state === 'saved' ? undefined : t.openHint}
                  >
                    <View style={{ flex: 1, gap: 2, opacity: payment ? 0.7 : 1 }}>
                      <Text variant="subhead" weight="medium" numberOfLines={1}>
                        {tx.description || td.noDescription}
                      </Text>
                      <Text variant="footnote" color="secondaryLabel" numberOfLines={1}>
                        {meta}
                      </Text>
                      {tag ? <Tag text={tag} tone={state === 'saved' ? 'positive' : dupes.has(d.id) || incomplete.has(d.id) ? 'warning' : undefined} /> : null}
                    </View>
                    <Text variant="subhead" weight="bold" style={{ color: tone, fontVariant: ['tabular-nums'] }}>
                      {payment ? formatMoney(tx.amount) : signedAmount(tx.type === 'i' ? Number(tx.amount) : -Number(tx.amount))}
                    </Text>
                  </HapticPressable>
                </View>
              </View>
            )
          })}
        </Card>
      </View>
    </Screen>
  )
}

export default ChatBatchScreen
