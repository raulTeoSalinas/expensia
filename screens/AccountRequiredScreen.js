import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import { Button, IconBadge } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { gutter, space } from '@theme/tokens'

/**
 * Pay first, account later: what needs a saved account (chat, backup, the MCP), asked from Pro on
 * an invisible account, before it calls the server or when the server answers 403
 * ACCOUNT_REQUIRED. Leads to "Guarda tu cuenta", never to the paywall: the plan is already there.
 */
export default function AccountRequiredScreen() {
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const t = useTranslation().guest
  // The chat says why: it reads the expenses backed up in the cloud
  const { source } = useLocalSearchParams()
  const chat = source === 'chat'
  return (
    <View style={{ paddingHorizontal: gutter, paddingTop: space.xxxl, paddingBottom: Math.max(insets.bottom, space.l), gap: space.l }}>
      <IconBadge icon="person.crop.circle.badge.plus" md="person_add" color={colors.highlight} size={44} />
      <View style={{ gap: space.s }}>
        <Text variant="title2" weight="bold" accessibilityRole="header">
          {chat ? t.chatSheetTitle : t.sheetTitle}
        </Text>
        <Text variant="subhead" color="secondaryLabel">
          {chat ? t.chatSheetBody : t.saveBody}
        </Text>
      </View>
      <View style={{ gap: space.s, marginTop: space.s }}>
        <Button title={t.createBtn} onPress={() => router.replace({ pathname: '/auth/save', params: { from: 'feature' } })} />
        <Button title={t.notNow} variant="plain" onPress={() => router.back()} />
      </View>
    </View>
  )
}
