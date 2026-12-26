import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Text from '@components/Text'
import { Button, HapticPressable, Icon, Sheet } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import getCurrentDate from '@utils/getCurrentDay'
import { statementCycle } from '@utils/cardDates'
import { radius, space } from '@theme/tokens'

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)

// 31 days in rows of 7 across the sheet's width: the open tab's day filled in lime, the other
// tab's day with a soft ring, so both dates show on one grid
function DayGrid({ value, other, onPick, a11y }) {
  const colors = useColors()
  const [width, setWidth] = useState(0)
  const gap = 6
  const cell = width ? Math.floor((width - gap * 6) / 7) : 40
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
      {DAYS.map((d) => {
        const on = d === value
        const ringed = !on && d === other
        return (
          <HapticPressable
            key={d}
            haptic="selection"
            pressScale={0.9}
            onPress={() => onPick(d)}
            accessibilityRole="button"
            accessibilityLabel={a11y(d)}
            accessibilityState={{ selected: on }}
            style={{
              width: cell,
              height: 36,
              borderRadius: 11,
              borderCurve: 'continuous',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? colors.tintFill : colors.surfaceStrong,
              borderWidth: ringed ? 2 : 0,
              borderColor: colors.tertiaryLabel,
            }}
          >
            <Text variant="callout" weight={on ? 'bold' : 'medium'} style={{ color: on ? colors.onTint : colors.label, fontVariant: ['tabular-nums'] }}>
              {d}
            </Text>
          </HapticPressable>
        )
      })}
    </View>
  )
}

// One half of the selector: what it sets, and its day
function Tab({ label, value, active, onPress }) {
  const colors = useColors()
  return (
    <HapticPressable
      haptic="selection"
      pressScale={0.97}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label}: ${value}`}
      style={{
        flex: 1,
        paddingVertical: space.s,
        paddingHorizontal: space.m,
        borderRadius: 12,
        borderCurve: 'continuous',
        backgroundColor: active ? colors.label : 'transparent',
      }}
    >
      <Text variant="caption" weight="medium" numberOfLines={1} style={{ color: active ? colors.background : colors.secondaryLabel }}>{label}</Text>
      <Text variant="callout" weight="bold" numberOfLines={1} style={{ color: active ? colors.background : colors.label }}>{value}</Text>
    </HapticPressable>
  )
}

// A step of the month's line: a dot on the rail, its date and what happens then
function Step({ dot, title, sub, subColor, last }) {
  const colors = useColors()
  return (
    <View style={{ flexDirection: 'row', gap: space.m }}>
      <View style={{ width: 14, alignItems: 'center' }}>
        <View style={{ marginTop: 5, width: 12, height: 12, borderRadius: 6, ...dot }} />
        {last ? null : <View style={{ flex: 1, width: 2, marginVertical: 3, backgroundColor: colors.separator }} />}
      </View>
      <View style={{ flex: 1, paddingBottom: last ? 0 : space.m, gap: 1 }}>
        <Text variant="subhead" weight="semibold">{title}</Text>
        <Text variant="footnote" style={{ color: subColor ?? colors.secondaryLabel }}>{sub}</Text>
      </View>
    </View>
  )
}

/**
 * "Fechas de <tarjeta>": a card's cutoff day (required to buy a meses) and its payment due date
 * (optional), on one grid with a tab for each, and the month they make: what goes on the next
 * statement, when it closes, and how many days there are to pay. Under 10 or over 30 days between
 * cutoff and due date it warns (likely a mistyped day) and still saves. From the expense form when
 * the card has none ("Guardar y seguir" saves both and the expense; `onSkip` saves it as a regular
 * expense), and from the card's sheet, its reminders and the plan's detail to change them.
 * Closing it loses nothing of the form behind it.
 * `onSave({ cutoffDay, dueDay })`; `allowClear`: offers to take the cutoff off (Cartera);
 * `initialTab`: 'due' to open on the due date.
 */
export default function CutoffSheet({ visible, onClose, cardName, cutoffDay, dueDay, onSave, onSkip, saveLabel, allowClear = false, initialTab = 'cutoff' }) {
  const colors = useColors()
  const strings = useTranslation()
  const t = strings.cardDates
  const ti = strings.installments
  const [cutoff, setCutoff] = useState(cutoffDay ?? null)
  const [due, setDue] = useState(dueDay ?? null)
  const [tab, setTab] = useState('cutoff')
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    if (!visible) return
    setCutoff(cutoffDay ?? null)
    setDue(dueDay ?? null)
    setTab(initialTab === 'due' && cutoffDay ? 'due' : 'cutoff')
    setMissing(false)
  }, [visible, cutoffDay, dueDay, initialTab])

  const save = () => {
    if (!cutoff && !allowClear) {
      haptics.error()
      setMissing(true)
      setTab('cutoff')
      return
    }
    onSave({ cutoffDay: cutoff, dueDay: cutoff ? due : null })
  }

  const onCutoffTab = tab === 'cutoff'
  const pick = (d) => {
    if (onCutoffTab) {
      setCutoff(d)
      setMissing(false)
    } else setDue(d === due ? null : d)
  }
  const cycle = cutoff ? statementCycle(cutoff, due, getCurrentDate()) : null

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t.sheetTitle(cardName)}
      // A fixed height, like the other tall sheets: grown to fit it would reach the form's toolbar
      snapPoints={['90%']}
      footer={
        <View style={{ gap: space.s }}>
          <Button title={saveLabel ?? ti.saveAndContinue} onPress={save} />
          {onSkip ? (
            // Its own pressable: a Button keeps one line and this sentence needs two on a small phone
            <HapticPressable haptic="light" onPress={onSkip} accessibilityRole="button" style={{ paddingVertical: space.s, alignItems: 'center' }}>
              <Text variant="callout" weight="semibold" style={{ textAlign: 'center' }}>{ti.skipCutoff}</Text>
            </HapticPressable>
          ) : null}
        </View>
      }
    >
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: space.xs, padding: space.xs, borderRadius: 16, borderCurve: 'continuous', backgroundColor: colors.surfaceStrong }}>
        <Tab label={t.cutoffTab} value={cutoff ? t.tabDay(cutoff) : t.tabPick} active={onCutoffTab} onPress={() => setTab('cutoff')} />
        <Tab label={t.dueTab} value={due ? t.tabDay(due) : t.tabOptional} active={!onCutoffTab} onPress={() => setTab('due')} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
        <Text variant="footnote" color="secondaryLabel" style={{ flex: 1 }}>{onCutoffTab ? t.cutoffHint : t.dueHint}</Text>
        {/* Takes the open tab's day off: the due date always, the cutoff only where it may go */}
        {(onCutoffTab ? allowClear && cutoff : due) ? (
          <HapticPressable
            haptic="light"
            hitSlop={10}
            onPress={() => (onCutoffTab ? setCutoff(null) : setDue(null))}
            accessibilityRole="button"
            accessibilityLabel={onCutoffTab ? t.clearCutoff : t.clearDue}
          >
            <Text variant="footnote" weight="semibold" color="tint">{t.clear}</Text>
          </HapticPressable>
        ) : null}
      </View>

      <DayGrid value={onCutoffTab ? cutoff : due} other={onCutoffTab ? due : cutoff} onPick={pick} a11y={t.dayA11y} />
      {missing ? <Text variant="footnote" color="danger">{ti.pickCutoff}</Text> : null}

      {cycle ? (
        <View style={{ padding: space.l, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: space.m }}>
          <Text variant="footnote" color="secondaryLabel">{t.monthTitle(cardName)}</Text>
          <View>
            <Step dot={{ backgroundColor: colors.tertiaryLabel }} title={t.range(cycle.start, cycle.cutoff)} sub={t.rangeSub} />
            <Step
              dot={{ borderWidth: 2, borderColor: colors.highlight }}
              title={t.cutoffStep(cycle.cutoff)}
              sub={t.cutoffStepSub}
              last={!cycle.due}
            />
            {cycle.due ? (
              <Step
                dot={{ backgroundColor: colors.tintFill }}
                title={t.dueStep(cycle.due)}
                sub={cycle.odd ? t.oddGap(cycle.gap) : t.dueStepSub(cycle.gap)}
                subColor={cycle.odd ? colors.warningText : undefined}
                last
              />
            ) : null}
          </View>
          {cycle.due ? null : (
            <HapticPressable haptic="light" onPress={() => setTab('due')} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
              <Icon name="plus.circle" md="add_circle" size={15} color={colors.tint} />
              <Text variant="footnote" weight="medium" color="tint" style={{ flex: 1 }}>{t.noDueStep}</Text>
            </HapticPressable>
          )}
        </View>
      ) : null}
    </Sheet>
  )
}
