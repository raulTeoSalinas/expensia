import { useMemo } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import Text from '@components/Text'
import SyncStatusIcon from './SyncStatusIcon'
import { ColorTile, HapticPressable, Money } from '@components/ui'
import { useColors } from '@context/themeContext'
import Category from '@utils/category'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { categoryColor, palette, pickedColor } from '@theme/colors'
import { radius, space } from '@theme/tokens'

const CORNERS = {
  single: { borderRadius: radius.xxl },
  first: { borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl },
  last: { borderBottomLeftRadius: radius.xxl, borderBottomRightRadius: radius.xxl },
  middle: {},
}

/**
 * Transaction row for inset-grouped lists. `position` rounds the outer corners of a group.
 */
const TransactionCard = ({
  id,
  type,
  amount,
  description,
  syncStatus,
  accountName,
  globalCategoryId,
  customCategoryId,
  customCategoryName,
  customCategoryIcon,
  customCategoryColor,
  position = 'single',
}) => {
  const colors = useColors()
  const strings = useTranslation()
  const lang = useLanguage()

  const { categoryName, categoryIcon, categoryFill } = useMemo(() => {
    if (globalCategoryId) {
      const cat = Category.find((c) => c.id === globalCategoryId)
      return {
        categoryName: cat ? (lang === 'en' ? cat.nameEN : cat.nameES) : globalCategoryId,
        categoryIcon: cat?.icon ?? 'shape-outline',
        categoryFill: categoryColor({ id: globalCategoryId, type: cat?.type ?? type }),
      }
    }
    if (customCategoryId) {
      return {
        categoryName: customCategoryName ?? '',
        categoryIcon: customCategoryIcon || 'tag-outline',
        categoryFill: categoryColor({ id: customCategoryId, type, isCustom: true, color: customCategoryColor }),
      }
    }
    return { categoryName: '', categoryIcon: 'help-circle-outline', categoryFill: colors.surfaceStrong }
  }, [globalCategoryId, customCategoryId, customCategoryName, customCategoryIcon, customCategoryColor, lang, type, colors.scheme])

  const isIncome = type === 'i'
  const title = description && String(description).trim() ? description : categoryName || strings.transactionCard.noDescription
  const subtitle = [categoryName && title !== categoryName ? categoryName : null, accountName].filter(Boolean).join(' · ')
  const signedAmount = isIncome ? Math.abs(Number(amount)) : -Math.abs(Number(amount))
  const isLast = position === 'last' || position === 'single'

  return (
    <HapticPressable
      onPress={() => router.push({ pathname: '/transaction', params: { id: String(id) } })}
      pressScale={0.98}
      style={[{ backgroundColor: colors.surface, borderCurve: 'continuous' }, CORNERS[position]]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, paddingVertical: space.m }}>
        <ColorTile color={categoryFill} size={40} icon={categoryIcon} iconSize={19} ink={pickedColor(customCategoryId ? customCategoryColor : null, isIncome ? 'income' : 'expense') ? undefined : isIncome ? colors.onTint : palette.white} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="body" weight="medium" numberOfLines={1}>{title}</Text>
          {subtitle ? <Text variant="footnote" color="secondaryLabel" numberOfLines={1}>{subtitle}</Text> : null}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Money amount={signedAmount} variant="amount" tone={isIncome ? 'income' : 'expense'} signed />
          <SyncStatusIcon syncStatus={syncStatus} size={10} showSynced />
        </View>
      </View>
      {!isLast ? <View style={{ height: 0.5, backgroundColor: colors.separator, marginLeft: space.l + 40 + space.m }} /> : null}
    </HapticPressable>
  )
}

export default TransactionCard
