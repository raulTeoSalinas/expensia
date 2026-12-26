import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { router } from 'expo-router'
import Animated, { Easing, FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated'
import Text from '@components/Text'
import { HapticPressable, Icon, MappedIcon, Money } from '@components/ui'
import PlanTag, { rowPlan } from '@components/installments/PlanTag'
import { useMoneyText } from '@components/installments/PlanCard'
import Donut from './Donut'
import Category, { UNCATEGORIZED_ICON, UNCATEGORIZED_ID } from '@utils/category'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useCustomCategories, usePieChartCategoryTransactions } from '@hooks/queries'
import { useColors } from '@context/themeContext'
import { expenseSpectrum, incomeSpectrum, inkOn, palette, pickedColor } from '@theme/colors'
import { radius, space } from '@theme/tokens'

/** Text tab with an underline in its own color; replaces the gray segmented control. */
function TypeTab({ label, active, color, onPress }) {
  return (
    <HapticPressable haptic="selection" pressScale={0.96} onPress={onPress} hitSlop={8} accessibilityRole="tab" accessibilityState={{ selected: active }}>
      <View style={{ gap: 4, alignItems: 'flex-start' }}>
        <Text variant="subhead" weight="medium" color={active ? 'label' : 'tertiaryLabel'}>
          {label}
        </Text>
        <View style={{ height: 2, alignSelf: 'stretch', borderRadius: 1, backgroundColor: active ? color : 'transparent' }} />
      </View>
    </HapticPressable>
  )
}

const PAGE_SIZE = 20

// Rows glide into place with an ease-out curve, no spring overshoot.
const ROW_LAYOUT = LinearTransition.duration(240).easing(Easing.out(Easing.cubic))

function spectrum(type, n) {
  const pal = type === 'e' ? expenseSpectrum : incomeSpectrum
  if (n <= 1) return [pal[0]]
  return Array.from({ length: n }, (_, i) => pal[Math.round((i / (n - 1)) * (pal.length - 1))])
}

/**
 * Month category breakdown: Expenses/Income tabs, a donut with the total in the middle, and a
 * legend whose rows expand into that category's transactions for the month.
 */
export default function CategoryBreakdown({ breakdown, month }) {
  const colors = useColors()
  const strings = useTranslation()
  const lang = useLanguage()
  const moneyText = useMoneyText()
  const { data: customCats = [] } = useCustomCategories()
  const hasExpenses = Object.keys(breakdown.typeE).length > 0
  const hasIncome = Object.keys(breakdown.typeI).length > 0
  const [type, setType] = useState(hasExpenses || !hasIncome ? 'e' : 'i')
  const [selected, setSelected] = useState(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  useEffect(() => {
    setSelected(null)
  }, [type, month])
  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [selected])

  const data = type === 'e' ? breakdown.typeE : breakdown.typeI
  const keys = Object.keys(data)
  const values = Object.values(data)
  const total = values.reduce((s, v) => s + v, 0)
  // The type's ramp by position, except custom categories with a picked color, which keep it, and
  // "Sin categoría" (always last), which is a neutral gray off both ramps
  const segmentColors = useMemo(() => {
    const ramp = spectrum(type, keys.filter((key) => key !== UNCATEGORIZED_ID).length)
    return keys.map((key, i) =>
      key === UNCATEGORIZED_ID ? colors.uncategorized : pickedColor(customCats.find((c) => c.id === key)?.color, type === 'i' ? 'income' : 'expense') ?? ramp[i]
    )
  }, [type, keys.join('|'), customCats, colors.scheme])

  const categoryIsCustom = selected && selected.key !== UNCATEGORIZED_ID ? !Category.some((c) => c.id === selected.key) : false
  const { data: drill = [], isPending } = usePieChartCategoryTransactions(month, type, selected?.key ?? null, categoryIsCustom)

  const describe = (key) => {
    if (key === UNCATEGORIZED_ID) return { name: strings.uncategorized.name, icon: UNCATEGORIZED_ICON }
    const builtIn = Category.find((c) => c.id === key)
    if (builtIn) return { name: lang === 'en' ? builtIn.nameEN : builtIn.nameES, icon: builtIn.icon }
    const custom = customCats.find((c) => c.id === key)
    return { name: custom?.name ?? key, icon: custom?.icon ?? 'shape-outline' }
  }

  if (!hasExpenses && !hasIncome) return null

  const active = selected ? describe(selected.key) : null
  const centerAmount = selected ? values[selected.index] : total
  const pctOf = (v) => (total > 0 ? Math.round((v / total) * 100) : 0)

  const setTypeTo = (next) => {
    if (next !== type) setType(next)
  }

  return (
    <View style={{ gap: space.l }}>
      <View style={{ flexDirection: 'row', gap: space.xl }} accessibilityRole="tablist">
        <TypeTab label={strings.transactionsScreen.selectTypeExpenses} active={type === 'e'} color={colors.expense} onPress={() => setTypeTo('e')} />
        <TypeTab label={strings.transactionsScreen.selectTypeIncome} active={type === 'i'} color={colors.income} onPress={() => setTypeTo('i')} />
      </View>

      {keys.length === 0 ? (
        <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center', paddingVertical: space.xl }}>
          {strings.pieChartCategory.emptyList}
        </Text>
      ) : (
        <>
          <View style={{ alignItems: 'center', paddingVertical: space.s }}>
            <Donut values={values} segmentColors={segmentColors} activeIndex={selected?.index ?? null}>
              <View style={{ alignItems: 'center', maxWidth: 130, gap: 2 }}>
                <Text variant="caption" color="secondaryLabel" numberOfLines={1}>
                  {active ? active.name : type === 'e' ? strings.transactionsScreen.selectTypeExpenses : strings.transactionsScreen.selectTypeIncome}
                </Text>
                <Money amount={centerAmount} variant="amountL" tone={type === 'e' ? 'expense' : 'income'} />
                {total > 0 ? (
                  <Text variant="caption" color="tertiaryLabel">
                    {pctOf(centerAmount)}%
                  </Text>
                ) : null}
              </View>
            </Donut>
          </View>

          <View>
            {keys.map((key, i) => {
              const { name, icon } = describe(key)
              const expanded = selected?.key === key
              return (
                <Animated.View key={key} layout={ROW_LAYOUT}>
                  <HapticPressable
                    haptic="selection"
                    pressScale={0.98}
                    onPress={() => setSelected((prev) => (prev?.key === key ? null : { key, index: i }))}
                    accessibilityState={{ expanded }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 54, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }}
                  >
                    <View
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 9,
                        borderCurve: 'continuous',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: segmentColors[i],
                      }}
                    >
                      <MappedIcon name={icon} size={16} color={key === UNCATEGORIZED_ID ? inkOn(colors.uncategorized) : type === 'e' ? palette.white : colors.onTint} />
                    </View>
                    <Text variant="subhead" weight={expanded ? 'medium' : undefined} numberOfLines={1} style={{ flex: 1 }}>
                      {name}
                    </Text>
                    <Text variant="caption" color="tertiaryLabel" style={{ fontVariant: ['tabular-nums'], minWidth: 34, textAlign: 'right' }}>
                      {pctOf(values[i])}%
                    </Text>
                    <Money amount={values[i]} variant="amountS" style={{ minWidth: 76, textAlign: 'right' }} />
                    <Icon name={expanded ? 'chevron.up' : 'chevron.down'} md={expanded ? 'expand_less' : 'expand_more'} size={11} color={colors.tertiaryLabel} weight="bold" />
                  </HapticPressable>

                  {expanded ? (
                    <Animated.View
                      entering={FadeIn.duration(200).delay(60)}
                      exiting={FadeOut.duration(100)}
                      style={{
                        marginTop: space.xs,
                        marginBottom: space.s,
                        padding: space.m,
                        borderRadius: radius.l,
                        borderCurve: 'continuous',
                        backgroundColor: colors.surface,
                        gap: space.s,
                      }}
                    >
                      {isPending ? (
                        <ActivityIndicator color={segmentColors[i]} />
                      ) : drill.length === 0 ? (
                        <Text variant="footnote" color="secondaryLabel">
                          {strings.pieChartCategory.emptyList}
                        </Text>
                      ) : (
                        <>
                          {drill.slice(0, visibleCount).map((row) => {
                            const plan = rowPlan(row)
                            return (
                            <HapticPressable
                              key={row.id}
                              onPress={() => router.push({ pathname: '/transaction', params: { id: String(row.id) } })}
                              style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}
                            >
                              <Text variant="caption" color="tertiaryLabel" style={{ fontVariant: ['tabular-nums'], width: 42 }}>
                                {row.date.slice(8)}/{row.date.slice(5, 7)}
                              </Text>
                              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 }}>
                                <Text variant="footnote" numberOfLines={1} style={{ flexShrink: 1 }}>
                                  {row.description?.trim() || '—'}
                                </Text>
                                {/* A purchase a meses counts in full the month it's bought: the tag says why */}
                                {plan ? <PlanTag months={plan.months} withInterest={plan.withInterest} /> : null}
                              </View>
                              <View style={{ alignItems: 'flex-end' }}>
                                <Money
                                  amount={row.type === 'e' ? -Math.abs(row.amount) : Math.abs(row.amount)}
                                  variant="amountS"
                                  tone={row.type === 'e' ? 'expense' : 'income'}
                                  signed
                                  style={{ fontSize: 13 }}
                                />
                                {plan ? (
                                  <Text variant="caption" color="secondaryLabel" style={{ fontVariant: ['tabular-nums'] }}>
                                    {strings.installments.perMonth(moneyText(plan.monthly))}
                                  </Text>
                                ) : null}
                              </View>
                            </HapticPressable>
                            )
                          })}
                          {drill.length > visibleCount ? (
                            <HapticPressable haptic="selection" onPress={() => setVisibleCount((v) => v + PAGE_SIZE)} style={{ paddingTop: space.xs }}>
                              <Text variant="footnote" color="tint" weight="bold">
                                {strings.pieChartCategory.moreCount(drill.length - visibleCount)}
                              </Text>
                            </HapticPressable>
                          ) : null}
                        </>
                      )}
                    </Animated.View>
                  ) : null}
                </Animated.View>
              )
            })}
          </View>
        </>
      )}
    </View>
  )
}
