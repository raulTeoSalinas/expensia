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
function dateLabel(iso, t, lang) {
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

function StatusLine({ status, kind, t }) {
  const colors = useColors()
  const done = status === 'confirmed'
  const text = done ? (kind === 'edit' ? t.confirmedEdit : t.confirmedCreate) : status === 'replaced' ? t.replaced : t.cancelled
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

/**
 * A transaction ExpensIA proposes, under its message. create: "Registrar $250.00" and
 * "Alimentos · Nu · hoy", with Confirmar / Editar / Cancelar. edit: "Cambiar", which transaction,
 * and a line per change ("Alimentos → Transporte"), with Confirmar / Cancelar.
 * `status`: pending (only the newest draft can be), confirmed, cancelled or replaced.
 */
export default function DraftCard({ draft, status, busy, accounts, t, lang, onConfirm, onEdit, onCancel }) {
  const colors = useColors()
  const tx = draft.transaction ?? {}
  const labels = draft.labels ?? {}
  const isEdit = draft.kind === 'edit'
  const tone = tx.type === 'i' ? colors.income : colors.expense
  const pending = status === 'pending'

  const title = isEdit ? t.edit : `${t.create} ${formatMoney(tx.amount)}`
  // Which row an edit is about: as it was
  const subject = isEdit
    ? [draft.before?.description || formatMoney(draft.before?.amount), labels.account, dateLabel(draft.before?.date, t, lang)]
    : [labels.category, labels.account, dateLabel(tx.date, t, lang)]
  const lines = isEdit ? changeLines(draft, accounts, t, lang) : []
  const a11y = isEdit
    ? `${t.edit}. ${subject.filter(Boolean).join(', ')}. ${lines.map(([a, b]) => `${a} → ${b}`).join(', ')}`
    : `${title}. ${subject.filter(Boolean).join(', ')}${tx.description ? `. ${tx.description}` : ''}`

  return (
    <Animated.View entering={rise} layout={LinearTransition.duration(200)}>
      <Glass radius={radius.l} style={{ paddingVertical: space.m, paddingHorizontal: 14, gap: space.m }}>
        <View accessible accessibilityLabel={a11y} style={{ gap: 4, opacity: pending ? 1 : 0.6 }}>
          <Text variant="headline" style={isEdit ? undefined : { color: tone }}>
            {title}
          </Text>
          <Text variant="footnote" color="secondaryLabel">
            {subject.filter(Boolean).join(' · ')}
          </Text>
          {!isEdit && tx.description ? (
            <Text variant="footnote" color="tertiaryLabel" numberOfLines={2}>
              {tx.description}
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
            {isEdit ? null : <Pill label={t.editBtn} onPress={onEdit} disabled={busy} />}
            <HapticPressable haptic="none" disabled={busy} onPress={onCancel} hitSlop={8} accessibilityRole="button" style={{ paddingVertical: 8, paddingHorizontal: 8 }}>
              <Text variant="footnote" weight="bold" color="secondaryLabel">
                {t.cancel}
              </Text>
            </HapticPressable>
          </View>
        ) : (
          <StatusLine status={status} kind={draft.kind} t={t} />
        )}
      </Glass>
    </Animated.View>
  )
}
