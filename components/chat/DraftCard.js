import { View } from 'react-native'
import Animated, { Easing, FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated'
import Text from '@components/Text'
import { Glass, HapticPressable, Icon } from '@components/ui'
import { formatMoney } from '@components/ui/Money'
import { useColors } from '@context/themeContext'
import { matchesId } from '../../services/aiContext'
import { formatLocalDate } from '@utils/dates'
import { inkOn } from '@theme/colors'
import { radius, space } from '@theme/tokens'

const rise = FadeInDown.delay(120).duration(240).easing(Easing.out(Easing.cubic))

/** "hoy" / "ayer" / "22 dic" (with the year when it isn't this one) */
export function dateLabel(iso, t, lang) {
  if (!iso) return ''
  const today = new Date()
  if (iso === formatLocalDate(today)) return t.today
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (iso === formatLocalDate(yesterday)) return t.yesterday
  const [y, m, d] = iso.split('-').map(Number)
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'es-MX', {
      day: 'numeric',
      month: 'short',
      ...(y === today.getFullYear() ? {} : { year: 'numeric' }),
    }).format(new Date(y, m - 1, d))
  } catch {
    return iso
  }
}

/** One line per field the edit changes: [before, after] */
function changeLines(draft, accounts, t, lang) {
  const { changes = {}, before = {}, transaction = {}, labels = {} } = draft
  const lines = []
  if ('type' in changes) lines.push([before.type === 'i' ? t.income : t.expense, transaction.type === 'i' ? t.income : t.expense])
  if ('amount' in changes) lines.push([formatMoney(before.amount), formatMoney(transaction.amount)])
  if ('globalCategoryId' in changes || 'customCategoryId' in changes) lines.push([labels.beforeCategory ?? '—', labels.category ?? '—'])
  if ('accountId' in changes) {
    const was = accounts.find((a) => matchesId(a, before.accountId))?.name ?? '—'
    lines.push([was, labels.account ?? '—'])
  }
  if ('date' in changes) lines.push([dateLabel(before.date, t, lang), dateLabel(transaction.date, t, lang)])
  if ('description' in changes) lines.push([before.description || t.noDescription, transaction.description || t.noDescription])
  return lines
}

function Pill({ label, onPress, primary, disabled }) {
  const colors = useColors()
  const fill = primary ? colors.tintFill : colors.surfaceStrong
  return (
    <HapticPressable
      haptic="none"
      pressScale={0.95}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      style={{ paddingVertical: 8, paddingHorizontal: 16, borderRadius: 999, borderCurve: 'continuous', backgroundColor: fill, opacity: disabled ? 0.5 : 1 }}
    >
      <Text variant="footnote" weight="bold" style={{ color: primary ? inkOn(fill) : colors.label }}>
        {label}
      </Text>
    </HapticPressable>
  )
}

function StatusLine({ status, doneText, t }) {
  const colors = useColors()
  const done = status === 'confirmed'
  const text = done ? doneText : status === 'replaced' ? t.replaced : t.cancelled
  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Icon
        name={done ? 'checkmark.circle.fill' : 'xmark.circle'}
        md={done ? 'check_circle' : 'cancel'}
        size={14}
        color={done ? colors.positive : colors.tertiaryLabel}
      />
      <Text variant="footnote" weight={done ? 'bold' : undefined} color={done ? undefined : 'secondaryLabel'} style={done ? { color: colors.positive } : undefined}>
        {text}
      </Text>
    </Animated.View>
  )
}

/** A transfer draft's lines: "Transferir $2,000.00" / "BBVA → Nu · hoy", or "Pagar AMEX $X" / "desde BBVA · hoy" */
function transferView(draft, accounts, t, lang) {
  const tr = draft.transfer ?? {}
  const labels = draft.labels ?? {}
  // The names as they are on this phone (a renamed account), else the server's
  const from = accounts.find((a) => matchesId(a, tr.fromAccountId))
  const to = accounts.find((a) => matchesId(a, tr.toAccountId))
  const fromName = from?.name ?? labels.from ?? '—'
  const toName = to?.name ?? labels.to ?? '—'
  const isPayment = from && to ? !!to.isCC && !from.isCC : !!draft.isCardPayment
  const money = formatMoney(tr.amount)
  return {
    title: isPayment ? `${t.pay(toName)} ${money}` : `${t.transfer} ${money}`,
    subject: isPayment ? [t.fromAccount(fromName), dateLabel(tr.date, t, lang)] : [`${fromName} → ${toName}`, dateLabel(tr.date, t, lang)],
    doneText: isPayment ? t.confirmedPayment : t.confirmedTransfer,
  }
}

/** An adjust draft's lines: "Ajustar Nu" / "Saldo real $12,500.00 · en Expensia $12,830.00" */
function adjustView(draft, accounts, pending, matched, t) {
  const adj = draft.adjust ?? {}
  const account = accounts.find((a) => matchesId(a, adj.accountId))
  const isCC = !!adj.isCreditCard
  const real = isCC ? t.realDebt(formatMoney(adj.realDebt)) : t.realBalance(formatMoney(adj.realBalance))
  // While it waits, what Expensia has now (what Confirmar squares against); a card's as its debt
  const current = account ? Number(account.amount) || 0 : null
  const now = pending && current != null ? t.inExpensia(formatMoney(isCC ? -current : current)) : null
  return {
    title: t.adjust(account?.name ?? draft.labels?.account ?? '—'),
    subject: [real, now],
    doneText: matched ? t.matched : t.confirmedAdjust,
  }
}

/**
 * A draft ExpensIA proposes, under its message. create: "Registrar $250.00" and
 * "Alimentos · Nu · hoy", with Confirmar / Editar / Cancelar. edit: "Cambiar", which transaction,
 * and a line per change ("Alimentos → Transporte"), with Confirmar / Cancelar. transfer:
 * "Transferir $2,000.00" / "BBVA → Nu · hoy" (a card payment: "Pagar AMEX $X" / "desde BBVA"), with
 * Confirmar / Editar / Cancelar. adjust: "Ajustar Nu" / the real balance, with Confirmar / Cancelar.
 * `status`: pending (only the newest draft can be), confirmed, cancelled or replaced. `matched`: an
 * adjustment confirmed when the balance already matched, so nothing was recorded.
 */
export default function DraftCard({ draft, status, matched, busy, accounts, t, lang, onConfirm, onEdit, onCancel }) {
  const colors = useColors()
  const tx = draft.transaction ?? {}
  const labels = draft.labels ?? {}
  const pending = status === 'pending'
  const kind = draft.kind

  let view
  if (kind === 'transfer') view = transferView(draft, accounts, t, lang)
  else if (kind === 'adjust') view = adjustView(draft, accounts, pending, matched, t)
  else if (kind === 'edit') {
    // Which row an edit is about: as it was
    view = {
      title: t.edit,
      subject: [draft.before?.description || formatMoney(draft.before?.amount), labels.account, dateLabel(draft.before?.date, t, lang)],
      lines: changeLines(draft, accounts, t, lang),
      doneText: t.confirmedEdit,
    }
  } else {
    view = {
      title: `${t.create} ${formatMoney(tx.amount)}`,
      tone: tx.type === 'i' ? colors.income : colors.expense,
      subject: [labels.category, labels.account, dateLabel(tx.date, t, lang)],
      note: tx.description,
      doneText: t.confirmedCreate,
    }
  }
  const { title, tone, subject, note, lines = [], doneText } = view
  const canEdit = kind === 'create' || kind === 'transfer'
  const a11y = [title, subject.filter(Boolean).join(', '), note, lines.map(([a, b]) => `${a} → ${b}`).join(', ')].filter(Boolean).join('. ')

  return (
    <Animated.View entering={rise} layout={LinearTransition.duration(200)}>
      <Glass radius={radius.l} style={{ paddingVertical: space.m, paddingHorizontal: 14, gap: space.m }}>
        <View accessible accessibilityLabel={a11y} style={{ gap: 4, opacity: pending ? 1 : 0.6 }}>
          <Text variant="headline" style={tone ? { color: tone } : undefined}>
            {title}
          </Text>
          <Text variant="footnote" color="secondaryLabel">
            {subject.filter(Boolean).join(' · ')}
          </Text>
          {note ? (
            <Text variant="footnote" color="tertiaryLabel" numberOfLines={2}>
              {note}
            </Text>
          ) : null}
          {lines.map(([was, now], i) => (
            <Text key={i} variant="subhead" style={{ marginTop: i === 0 ? 4 : 0 }}>
              <Text variant="subhead" color="secondaryLabel">{was}</Text>
              <Text variant="subhead" color="tertiaryLabel">{'  →  '}</Text>
              <Text variant="subhead" weight="bold">{now}</Text>
            </Text>
          ))}
        </View>
        {pending ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}>
            <Pill primary label={t.confirm} onPress={onConfirm} disabled={busy} />
            {canEdit ? <Pill label={t.editBtn} onPress={onEdit} disabled={busy} /> : null}
            <HapticPressable haptic="none" disabled={busy} onPress={onCancel} hitSlop={8} accessibilityRole="button" style={{ paddingVertical: 8, paddingHorizontal: 8 }}>
              <Text variant="footnote" weight="bold" color="secondaryLabel">
                {t.cancel}
              </Text>
            </HapticPressable>
          </View>
        ) : (
          <StatusLine status={status} doneText={doneText} t={t} />
        )}
      </Glass>
    </Animated.View>
  )
}
