import { useEffect } from 'react'
import { View } from 'react-native'
import Glass from './Glass'
import Icon from './Icon'
import Text from '@components/Text'
import haptics from '@utils/haptics'
import { useColors } from '@context/themeContext'
import { gutter, radius, space } from '@theme/tokens'

// `color` names a token, read at render so it follows the theme.
const KINDS = {
  success: { icon: 'checkmark.circle.fill', md: 'check_circle', color: 'positive', haptic: 'success' },
  error: { icon: 'exclamationmark.triangle.fill', md: 'error', color: 'danger', haptic: 'error' },
  info: { icon: 'info.circle.fill', md: 'info', color: 'highlight', haptic: 'light' },
}

function GlassToast({ kind, text1, text2 }) {
  const colors = useColors()
  const k = KINDS[kind]
  useEffect(() => {
    haptics[k.haptic]()
  }, [k.haptic])

  return (
    <View style={{ width: '100%', paddingHorizontal: gutter }}>
      <Glass radius={radius.xl} style={{ boxShadow: colors.toastShadow }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m, paddingHorizontal: space.l }}>
          <Icon name={k.icon} md={k.md} size={24} color={colors[k.color]} />
          <View style={{ flex: 1, gap: 2 }}>
            {text1 ? <Text variant="headline" numberOfLines={2}>{text1}</Text> : null}
            {text2 ? <Text variant="footnote" color="secondaryLabel" numberOfLines={3}>{text2}</Text> : null}
          </View>
        </View>
      </Glass>
    </View>
  )
}

export const toastConfig = {
  success: (props) => <GlassToast kind="success" {...props} />,
  error: (props) => <GlassToast kind="error" {...props} />,
  info: (props) => <GlassToast kind="info" {...props} />,
}
