import { View } from 'react-native'
import Text from '@components/Text'
import { space } from '@theme/tokens'

/** Small tracked uppercase label above a form group (the app's kicker style), with an optional trailing element. */
export default function FieldLabel({ children, trailing, style }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xs, marginBottom: -space.xs }, style]}>
      <Text variant="caption2" color="secondaryLabel" style={{ textTransform: 'uppercase', letterSpacing: 1.6 }}>
        {children}
      </Text>
      {trailing}
    </View>
  )
}
