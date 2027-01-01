import { useEffect, useState } from 'react'
import { Modal, Pressable, View } from 'react-native'
import Text from '@components/Text'
import { Button, Glass, GlassIconButton, HapticPressable } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { useCloseKeyboardWhen } from '@utils/keyboard'
import { gutter, radius, space } from '@theme/tokens'

/**
 * Month/year jump picker: year stepper + 12-month grid on a glass card.
 * @param {{ visible: boolean, month: string, monthNames: string[], onClose: () => void, onConfirm: (month: string) => void }} props
 */
export default function MonthPickerSheet({ visible, month, monthNames, onClose, onConfirm }) {
  const colors = useColors()
  const strings = useTranslation()
  const [year, setYear] = useState(Number(month.slice(0, 4)))
  const [selected, setSelected] = useState(Number(month.slice(5, 7)))
  useCloseKeyboardWhen(visible)

  useEffect(() => {
    if (visible) {
      setYear(Number(month.slice(0, 4)))
      setSelected(Number(month.slice(5, 7)))
    }
  }, [visible, month])

  const now = new Date()
  const isCurrent = (m) => year === now.getFullYear() && m === now.getMonth() + 1

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', paddingHorizontal: gutter }}>
        {/* As wide as on a phone, centered, on an iPad or an open Duo */}
        <Pressable onPress={() => {}} style={{ width: '100%', maxWidth: 420, alignSelf: 'center' }}>
          <Glass radius={radius.xxl} style={{ padding: space.xl, gap: space.l }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <GlassIconButton icon="chevron.left" md="chevron_left" size={36} haptic="selection" onPress={() => setYear((v) => v - 1)} />
              <Text variant="title2" style={{ fontVariant: ['tabular-nums'] }}>{year}</Text>
              <GlassIconButton icon="chevron.right" md="chevron_right" size={36} haptic="selection" onPress={() => setYear((v) => v + 1)} />
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.s }}>
              {monthNames.map((name, i) => {
                const m = i + 1
                const active = m === selected
                return (
                  <View key={name} style={{ width: '33.333%', paddingHorizontal: 4 }}>
                    <HapticPressable
                      haptic="none"
                      onPress={() => {
                        haptics.selection()
                        setSelected(m)
                      }}
                      style={{
                        height: 44,
                        borderRadius: radius.capsule,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: active ? colors.tintFill : colors.surface,
                        borderWidth: isCurrent(m) && !active ? 1 : 0,
                        borderColor: colors.tint,
                      }}
                    >
                      <Text variant="subhead" weight={active ? 'bold' : 'medium'} style={{ color: active ? colors.onTint : colors.label }}>{name.slice(0, 3)}</Text>
                    </HapticPressable>
                  </View>
                )
              })}
            </View>

            <Button
              title={strings.monthYearPicker?.confirm ?? 'OK'}
              onPress={() => onConfirm(`${year}-${String(selected).padStart(2, '0')}`)}
            />
          </Glass>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
