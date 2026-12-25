import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Text from '@components/Text'
import { Button, FieldLabel, HapticPressable, Icon, Sheet } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { space } from '@theme/tokens'

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)

// 31 days in rows of 7 across the sheet's width, the picked one in lime
function DayGrid({ value, onPick, a11y }) {
  const colors = useColors()
  const [width, setWidth] = useState(0)
  const cell = width ? Math.floor((width - space.s * 6) / 7) : 40
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
      {DAYS.map((d) => {
        const on = d === value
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
              height: 44,
              borderRadius: 12,
              borderCurve: 'continuous',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? colors.tintFill : colors.surfaceStrong,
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

/**
 * Asks for a card's cutoff day (required to buy a meses) and its due day (optional). From the
 * expense form when the card has none ("Guardar y seguir" saves both and the expense; `onSkip`
 * saves it as a regular expense), and from the card's sheet and the plan's detail to change them.
 * Closing it loses nothing of the form behind it.
 * `onSave({ cutoffDay, dueDay })`; `allowClear`: offers to take the cutoff off (Cartera).
 */
export default function CutoffSheet({ visible, onClose, cardName, cutoffDay, dueDay, onSave, onSkip, saveLabel, allowClear = false }) {
  const colors = useColors()
  const t = useTranslation().installments
  const [cutoff, setCutoff] = useState(cutoffDay ?? null)
  const [due, setDue] = useState(dueDay ?? null)
  const [dueOpen, setDueOpen] = useState(false)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    if (!visible) return
    setCutoff(cutoffDay ?? null)
    setDue(dueDay ?? null)
    setDueOpen(false)
    setMissing(false)
  }, [visible, cutoffDay, dueDay])

  const save = () => {
    if (!cutoff && !allowClear) {
      haptics.error()
      setMissing(true)
      return
    }
    onSave({ cutoffDay: cutoff, dueDay: cutoff ? due : null })
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t.cutoffSheetTitle}
      // A fixed height, like the other tall sheets: grown to fit both grids it would reach the
      // form's toolbar
      snapPoints={['85%']}
      footer={
        <View style={{ gap: space.s }}>
          <Button title={saveLabel ?? t.saveAndContinue} onPress={save} />
          {onSkip ? (
            // Its own pressable: a Button keeps one line and this sentence needs two on a small phone
            <HapticPressable haptic="light" onPress={onSkip} accessibilityRole="button" style={{ paddingVertical: space.s, alignItems: 'center' }}>
              <Text variant="callout" weight="semibold" style={{ textAlign: 'center' }}>{t.skipCutoff}</Text>
            </HapticPressable>
          ) : null}
        </View>
      }
    >
      <Text variant="title3" weight="bold">{t.cutoffTitle(cardName)}</Text>
      <Text variant="subhead" color="secondaryLabel">{t.cutoffBody}</Text>
      <DayGrid value={cutoff} onPick={(d) => { setCutoff(d); setMissing(false) }} a11y={t.cutoffDayA11y} />
      {missing ? <Text variant="footnote" color="danger">{t.pickCutoff}</Text> : null}
      {allowClear && cutoff ? (
        <HapticPressable haptic="light" onPress={() => setCutoff(null)} style={{ alignSelf: 'flex-start', paddingVertical: space.xs }}>
          <Text variant="subhead" weight="medium" color="secondaryLabel">{t.noCutoff}</Text>
        </HapticPressable>
      ) : null}

      <View style={{ gap: space.m }}>
        <HapticPressable
          haptic="light"
          pressScale={0.98}
          onPress={() => setDueOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={`${t.dueLabel}: ${due ? t.dueDay(due) : t.dueNone}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <FieldLabel>{t.dueLabel}</FieldLabel>
            <Text variant="footnote" color="tertiaryLabel">{t.dueHint}</Text>
          </View>
          <View style={{ paddingHorizontal: space.m, height: 32, borderRadius: 16, justifyContent: 'center', backgroundColor: colors.surfaceStrong }}>
            <Text variant="subhead" weight="semibold">{due ? t.dueDay(due) : t.dueNone}</Text>
          </View>
          <Icon name={dueOpen ? 'chevron.up' : 'chevron.down'} md={dueOpen ? 'expand_less' : 'expand_more'} size={13} color={colors.tertiaryLabel} weight="semibold" />
        </HapticPressable>
        {dueOpen ? (
          <>
            <DayGrid value={due} onPick={(d) => setDue(d === due ? null : d)} a11y={t.cutoffDayA11y} />
            {due ? (
              <HapticPressable haptic="light" onPress={() => setDue(null)} style={{ alignSelf: 'flex-start', paddingVertical: space.xs }}>
                <Text variant="subhead" weight="medium" color="secondaryLabel">{t.dueNone}</Text>
              </HapticPressable>
            ) : null}
          </>
        ) : null}
      </View>
    </Sheet>
  )
}
