import { View } from 'react-native'
import { router } from 'expo-router'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import Text from '@components/Text'
import { ColorTile, HapticPressable, Icon, Panel } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { useUncategorizedCount } from '@hooks/queries'
import getCurrentDate from '@utils/getCurrentDay'
import { UNCATEGORIZED_ICON } from '@utils/category'
import { inkOn } from '@theme/colors'
import { space } from '@theme/tokens'

/**
 * "3 gastos sin categoría · Categorizar": this month's movements with no category (the MCP,
 * ExpensIA's chat and the screenshot review can save them like that). A tap opens Transacciones
 * filtered to them; it goes away once none is left.
 */
export default function UncategorizedNotice() {
  const colors = useColors()
  const t = useTranslation().uncategorized
  const month = getCurrentDate().slice(0, 7)
  const { data: count = { e: 0, i: 0 } } = useUncategorizedCount(month)
  if (!count.e && !count.i) return null
  const label = t.notice(count.e, count.i)
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut}>
      <Panel padding={space.m}>
        <HapticPressable
          haptic="light"
          pressScale={0.98}
          onPress={() => router.navigate({ pathname: '/transactions', params: { uncategorized: month, at: String(Date.now()) } })}
          accessibilityRole="button"
          accessibilityLabel={`${label}. ${t.action}`}
          accessibilityHint={t.hint}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}
        >
          {/* The same gray tile as the "Sin categoría" row and the transaction's */}
          <ColorTile color={colors.uncategorized} size={30} icon={UNCATEGORIZED_ICON} iconSize={16} ink={inkOn(colors.uncategorized)} />
          <Text variant="subhead" color="secondaryLabel" numberOfLines={2} style={{ flex: 1 }}>
            {label}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text variant="subhead" color="tint" weight="medium">
              {t.action}
            </Text>
            <Icon name="chevron.right" md="chevron_right" size={11} color={colors.tint} weight="bold" />
          </View>
        </HapticPressable>
      </Panel>
    </Animated.View>
  )
}
