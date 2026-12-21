import { useEffect } from 'react'
import { View } from 'react-native'
import Glass from './Glass'
import Icon from './Icon'
import Text from '@components/Text'
import haptics from '@utils/haptics'
import { colors } from '@theme/colors'
import { gutter, radius, space } from '@theme/tokens'

const KINDS = {
  success: { icon: 'checkmark.circle.fill', md: 'check_circle', color: colors.positive, haptic: 'success' },
  error: { icon: 'exclamationmark.triangle.fill', md: 'error', color: colors.danger, haptic: 'error' },
  info: { icon: 'info.circle.fill', md: 'info', color: colors.highlight, haptic: 'light' },
}

function GlassToast({ kind, text1, text2 }) {
  const k = KINDS[kind]
  useEffect(() => {
    haptics[k.haptic]()
  }, [k.haptic])

  return (
    <View style={{ width: '100%', paddingHorizontal: gutter }}>
      <Glass radius={radius.xl} style={{ boxShadow: '0 10px 30px rgba(0,0,0,0.35)' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m, paddingHorizontal: space.l }}>
          <Icon name={k.icon} md={k.md} size={24} color={k.color} />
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
