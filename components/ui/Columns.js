import { View } from 'react-native'
import { space } from '@theme/tokens'

/**
 * Two columns side by side, each a stack with `gap` between its children, for a wide window
 * (useWindowLayout().columns > 1). The screen decides when to use it, and on a phone lays the same
 * blocks out one after the other as before. Give the screen <Screen wide> so its content can grow
 * wide enough for two.
 */
export default function Columns({ left, right, gap = space.l }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap }}>
      <View style={{ flex: 1, gap }}>{left}</View>
      <View style={{ flex: 1, gap }}>{right}</View>
    </View>
  )
}
