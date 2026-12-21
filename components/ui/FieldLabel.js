import { View } from 'react-native'
import Text from '@components/Text'
import { space } from '@theme/tokens'

/** Small uppercase label above a form group, with an optional trailing element. */
export default function FieldLabel({ children, trailing, style }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xs, marginBottom: -space.xs }, style]}>
      <Text variant="footnote" weight="bold" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 0.4 }}>
        {children}
      </Text>
      {trailing}
    </View>
  )
}
