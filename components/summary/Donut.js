import { View } from 'react-native'
import Svg, { Circle, G } from 'react-native-svg'
import { useColors } from '@context/themeContext'

/**
 * Donut chart with rounded caps and small gaps between segments.
 * @param {{ values: number[], segmentColors: string[], size?: number, stroke?: number, activeIndex?: number|null, children?: any }} props
 */
export default function Donut({ values, segmentColors, size = 188, stroke = 20, activeIndex = null, children }) {
  const colors = useColors()
  const total = values.reduce((s, v) => s + Math.abs(v), 0) || 1
  // Leave room for the thicker active segment so it isn't clipped at the edges
  const r = (size - stroke - 4) / 2
  const c = 2 * Math.PI * r
  // Round caps extend stroke/2 past each end, so the gap must cover a full stroke
  const gap = values.length > 1 ? stroke + 5 : 0

  let offset = 0
  const segments = values.map((v, i) => {
    const len = (Math.abs(v) / total) * c
    const visible = Math.max(0.001, len - gap)
    const seg = { i, dash: `${visible} ${c - visible}`, offset: -(offset + gap / 2) }
    offset += len
    return seg
  })

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.surface} strokeWidth={stroke} fill="none" />
        <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
          {segments.map((s) => (
            <Circle
              key={s.i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={segmentColors[s.i]}
              strokeOpacity={activeIndex === null || activeIndex === s.i ? 1 : 0.22}
              strokeWidth={activeIndex === s.i ? stroke + 4 : stroke}
              strokeDasharray={s.dash}
              strokeDashoffset={s.offset}
              strokeLinecap={values.length > 1 ? 'round' : 'butt'}
              fill="none"
            />
          ))}
        </G>
      </Svg>
      {children}
    </View>
  )
}
