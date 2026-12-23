import { View } from 'react-native'
import { Card, Icon, ListRow, Separator, Sheet } from '@components/ui'
import { useColors } from '@context/themeContext'
import { space } from '@theme/tokens'

/**
 * A sheet of choices: tapping one applies it right away and closes, with a check on the current one.
 * `options` are { value, label, leading } (leading: a 30 pt badge or a flag).
 */
export default function ChoiceSheet({ visible, onClose, title, options, value, onSelect }) {
  const colors = useColors()
  return (
    <Sheet visible={visible} onClose={onClose} title={title} scrollable={false}>
      <Card style={{ paddingHorizontal: space.l, paddingVertical: 0 }}>
        {options.map((o, i) => (
          <View key={o.value}>
            {i > 0 ? <Separator inset={44} /> : null}
            <ListRow
              leading={o.leading}
              title={o.label}
              haptic="selection"
              onPress={() => {
                onSelect(o.value)
                onClose()
              }}
              trailing={o.value === value ? <Icon name="checkmark" md="check" size={16} color={colors.tint} weight="bold" /> : null}
            />
          </View>
        ))}
      </Card>
    </Sheet>
  )
}
