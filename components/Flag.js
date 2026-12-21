import { View } from 'react-native'
import { useColors } from '@context/themeContext'
import { flagColors as f } from '@theme/colors'

function Mexico({ height }) {
  const emblem = height * 0.34
  return (
    <View style={{ flex: 1, flexDirection: 'row' }}>
      <View style={{ flex: 1, backgroundColor: f.mxGreen }} />
      <View style={{ flex: 1, backgroundColor: f.mxWhite, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: emblem, height: emblem, borderRadius: emblem / 2, backgroundColor: f.mxEmblem }} />
      </View>
      <View style={{ flex: 1, backgroundColor: f.mxRed }} />
    </View>
  )
}

function UnitedStates({ width, height }) {
  return (
    <View style={{ flex: 1 }}>
      {Array.from({ length: 13 }, (_, i) => (
        <View key={i} style={{ flex: 1, backgroundColor: i % 2 === 0 ? f.usRed : f.usWhite }} />
      ))}
      <View style={{ position: 'absolute', left: 0, top: 0, width: width * 0.42, height: (height * 7) / 13, backgroundColor: f.usBlue }} />
    </View>
  )
}

/**
 * Small drawn flag (no emoji), 3:2 with rounded corners.
 * @param {{ code: 'mx'|'us', width?: number }} props
 */
export default function Flag({ code, width = 30 }) {
  const colors = useColors()
  const height = Math.round((width * 2) / 3)
  return (
    <View
      style={{
        width,
        height,
        borderRadius: 4,
        borderCurve: 'continuous',
        overflow: 'hidden',
        borderWidth: 0.5,
        borderColor: colors.border,
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {code === 'mx' ? <Mexico height={height} /> : <UnitedStates width={width} height={height} />}
    </View>
  )
}
