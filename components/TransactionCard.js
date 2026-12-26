import { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Text from '@components/Text'
import SyncStatusIcon from './SyncStatusIcon'
import AccountTile from './AccountTile'
import { ColorTile, HapticPressable, Money } from '@components/ui'
import { useColors } from '@context/themeContext'
import Category, { UNCATEGORIZED_ICON, isAdjustmentCategory } from '@utils/category'
import { isTransferCategory } from '@utils/transfers'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useAccounts } from '@hooks/queries'
import { accountColorMap, accountInk, categoryColor, flattenOver, inkOn, palette, pickedColor } from '@theme/colors'
import { radius, space } from '@theme/tokens'
import PlanTag, { rowPlan } from './installments/PlanTag'
import { useMoneyText } from './installments/PlanCard'

const CORNERS = {
  single: { borderRadius: radius.xxl },
  first: { borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl },
  last: { borderBottomLeftRadius: radius.xxl, borderBottomRightRadius: radius.xxl },
  middle: {},
}

const TILE = 40
const BADGE = 18
const RING = 2

/**
 * For the lists of transaction rows: a function from an account id to what its badge draws (the
 * account's icon, its color as in Cartera, and the ink on it), or null when there is no such account.
 */
export function useAccountBadges() {
  const colors = useColors()
  const { data: accounts = [] } = useAccounts()
  return useMemo(() => {
    const colorOf = accountColorMap(accounts)
    const byId = new Map(accounts.map((a) => [a.id, { icon: a.icon, color: colorOf.get(a.id), ink: accountInk(a) }]))
    return (id) => (id == null ? null : byId.get(id) ?? null)
  }, [accounts, colors.scheme])
}

/**
 * Transaction row for inset-grouped lists. `position` rounds the outer corners of a group.
 * `account` ({ icon, color, ink }, from useAccountBadges) puts the account's tile, its bank's logo
 * or its icon, on the corner of the category's; without it the row has no badge. Its ring is the
 * card's color made solid; `ringColor` overrides it where the card sits on something other than
 * the app's background.
 */
const TransactionCard = ({
  id,
  type,
  amount,
  description,
  syncStatus,
  accountName,
  account,
  ringColor,
  globalCategoryId,
  customCategoryId,
  customCategoryName,
  customCategoryIcon,
  customCategoryColor,
  transferIsCard,
  installments,
  installmentAmount,
  position = 'single',
}) => {
  const colors = useColors()
  const strings = useTranslation()
  const lang = useLanguage()

  const { categoryName, categoryIcon, categoryFill, uncategorized } = useMemo(() => {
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
    // No category (the MCP, ExpensIA's chat or the screenshot review can save one like that): says so
    return { categoryName: strings.uncategorized.name, categoryIcon: UNCATEGORIZED_ICON, categoryFill: colors.uncategorized, uncategorized: true }
  }, [globalCategoryId, customCategoryId, customCategoryName, customCategoryIcon, customCategoryColor, lang, type, colors.scheme, strings])

  const isIncome = type === 'i'
  // A half of a transfer or card payment is neither spent nor earned: neutral arrows, the amount in
  // the text color with no sign, and what it is ("Pago de tarjeta · Nu") instead of its category
  const isTransfer = isTransferCategory(globalCategoryId)
  // A balance adjustment isn't spent or earned either, but it does raise or lower the balance:
  // neutral tile and color, with its sign
  const isAdjustment = isAdjustmentCategory(globalCategoryId)
  const label = isTransfer ? (transferIsCard ? strings.payments.cardPaymentLabel : strings.payments.transferLabel) : categoryName
  const title = description && String(description).trim() ? description : label || strings.transactionCard.noDescription
  // A purchase a meses: its "12 MSI" tag by the title and "$1,000/mes" in the subtitle
  const plan = rowPlan({ amount, installments, installmentAmount })
  const money = useMoneyText()
  // (before the account's name, which is the part that gets cut when the line is long)
  const subtitle = [label && title !== label ? label : null, plan ? strings.installments.perMonth(money(plan.monthly)) : null, accountName]
    .filter(Boolean).join(' · ')
  const signedAmount = isTransfer ? Math.abs(Number(amount)) : isIncome ? Math.abs(Number(amount)) : -Math.abs(Number(amount))
  const isLast = position === 'last' || position === 'single'

  return (
    <HapticPressable
      onPress={() => router.push({ pathname: '/transaction', params: { id: String(id) } })}
      pressScale={0.98}
      style={[{ backgroundColor: colors.surface, borderCurve: 'continuous' }, CORNERS[position]]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, paddingVertical: space.m }}>
        <View>
          {isTransfer || isAdjustment ? (
            <ColorTile color={colors.surfaceStrong} size={TILE} icon={isTransfer ? 'bank-transfer' : categoryIcon} iconSize={19} ink={colors.label} />
          ) : (
            <ColorTile color={categoryFill} size={TILE} icon={categoryIcon} iconSize={19} ink={uncategorized ? inkOn(categoryFill) : pickedColor(customCategoryId ? customCategoryColor : null, isIncome ? 'income' : 'expense') ? undefined : isIncome ? colors.onTint : palette.white} />
          )}
          {account ? (
            // The account's name is already in the subtitle, so the badge stays out of the row's label.
            // Its ring, the card's color, cuts the badge out of the category's tile.
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: 'absolute',
                right: -5 - RING,
                bottom: -5 - RING,
                padding: RING,
                borderRadius: BADGE * 0.3 + RING,
                borderCurve: 'continuous',
                backgroundColor: ringColor ?? flattenOver(colors.surface, colors.background),
              }}
            >
              <AccountTile icon={account.icon} color={account.color} size={BADGE} iconSize={11} ink={account.ink} />
              {/* On the light card a white logo (Santander) or a pale tile would lose its square */}
              {colors.scheme === 'light' ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    top: RING,
                    left: RING,
                    width: BADGE,
                    height: BADGE,
                    borderRadius: BADGE * 0.3,
                    borderCurve: 'continuous',
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.separator,
                  }}
                />
              ) : null}
            </View>
          ) : null}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text variant="body" weight="medium" numberOfLines={1} style={{ flexShrink: 1 }}>{title}</Text>
            {plan ? <PlanTag months={plan.months} withInterest={plan.withInterest} /> : null}
          </View>
          {subtitle ? <Text variant="footnote" color="secondaryLabel" numberOfLines={1}>{subtitle}</Text> : null}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Money amount={signedAmount} variant="amount" tone={isTransfer || isAdjustment ? 'label' : isIncome ? 'income' : 'expense'} signed={!isTransfer} />
          <SyncStatusIcon syncStatus={syncStatus} size={10} showSynced />
        </View>
      </View>
      {!isLast ? <View style={{ height: 0.5, backgroundColor: colors.separator, marginLeft: space.l + TILE + space.m }} /> : null}
    </HapticPressable>
  )
}

export default TransactionCard
