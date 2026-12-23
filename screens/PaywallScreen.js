import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Linking, View } from 'react-native'
import { router, Stack, useIsFocused } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import Toast from 'react-native-toast-message'
import Text from '@components/Text'
import { Button, Card, ColorTile, HapticPressable, Icon, Screen } from '@components/ui'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { hasPro, planState, PRODUCTS, showCredits } from '../services/subscriptionService'
import { introOfferEligible, loadProducts } from '../services/store'
import { formatPlanDate, legalUrl, planLabel, showStoreOutcome } from '@utils/plan'
import haptics from '@utils/haptics'
import { inkOn } from '@theme/colors'
import { radius, space } from '@theme/tokens'
import { OnboardingHeading } from './CreateAccountsScreen'

const BENEFIT_ICONS = [
  { name: 'icloud.fill', md: 'cloud' },
  { name: 'sparkles', md: 'auto_awesome' },
  { name: 'point.3.connected.trianglepath.dotted', md: 'hub' },
]

// Whole percent the yearly plan saves against twelve months, from StoreKit's prices
function yearlySaving(monthly, annual) {
  if (!monthly?.price || !annual?.price) return 0
  const pct = Math.floor((1 - annual.price / (monthly.price * 12)) * 100)
  return pct > 0 ? pct : 0
}

function PlanOption({ product, selected, onSelect, title, priceLine, note, badge }) {
  const colors = useColors()
  return (
    <HapticPressable
      haptic="selection"
      pressScale={0.98}
      onPress={onSelect}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={[title, priceLine, note, badge].filter(Boolean).join(', ')}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.m,
          padding: space.l,
          borderRadius: radius.xl,
          borderCurve: 'continuous',
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? colors.tint : colors.separator,
          backgroundColor: selected ? colors.surfaceStrong : 'transparent',
          // the border grows by 1pt when selected: keep the content still
          margin: selected ? 0 : 1,
        }}
      >
        <Icon
          name={selected ? 'checkmark.circle.fill' : 'circle'}
          md={selected ? 'check_circle' : 'radio_button_unchecked'}
          size={22}
          color={selected ? colors.tint : colors.tertiaryLabel}
        />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Text variant="headline">{title}</Text>
            {badge ? (
              <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.tintFill }}>
                <Text variant="caption" weight="bold" style={{ color: inkOn(colors.tintFill) }}>
                  {badge}
                </Text>
              </View>
            ) : null}
          </View>
          {note ? (
            <Text variant="footnote" color="secondaryLabel">
              {note}
            </Text>
          ) : null}
        </View>
        <Text variant="callout" weight="bold">
          {product.displayPrice}
        </Text>
      </View>
    </HapticPressable>
  )
}

/**
 * Expensia Pro: what it brings, the two plans with StoreKit's prices, and what Apple asks to show
 * next to the button. Opened from Settings, and when the server refuses an AI call or sync for
 * the plan (402). Buying needs an account: without one the sign-in modal opens first and the
 * purchase goes on once it closes.
 */
export default function PaywallScreen() {
  const colors = useColors()
  const lang = useLanguage()
  const t = useTranslation().subscription
  const focused = useIsFocused()
  const { isLoggedIn, backendUser } = useAuth()
  const { subscription, loading, canBuy, phase, purchase, restore, manage } = useSubscription()
  const verified = isLoggedIn && backendUser?.emailVerified !== false

  const products = useQuery({ queryKey: ['storeProducts'], queryFn: loadProducts, enabled: canBuy, staleTime: 10 * 60_000, retry: 1 })
  const monthly = products.data?.find((p) => p.id === PRODUCTS.monthly)
  const annual = products.data?.find((p) => p.id === PRODUCTS.annual)
  const groupId = (annual ?? monthly)?.groupId
  const eligible = useQuery({ queryKey: ['introEligible', groupId], queryFn: () => introOfferEligible(groupId), enabled: !!groupId })

  const [selectedId, setSelectedId] = useState(PRODUCTS.annual)
  const selected = (selectedId === PRODUCTS.monthly ? monthly : annual) ?? annual ?? monthly
  const trialDays = eligible.data && selected?.trialDays ? selected.trialDays : 0
  const priceLine = (p) => (p ? (p.period === 'year' ? t.perYear(p.displayPrice) : t.perMonth(p.displayPrice)) : '')
  const saving = yearlySaving(monthly, annual)

  const active = verified && hasPro(subscription)
  const state = planState(subscription)

  // What to do once the sign-in modal closes: buy this product, or restore
  const resume = useRef(null)

  // A purchase that went through closes the paywall; anything else is said in an alert
  const buy = async (sku) => {
    const outcome = await purchase(sku)
    if (!outcome.ok) return showStoreOutcome(outcome, lang)
    haptics.success()
    Toast.show({ type: 'success', text1: t.successTitle, text2: t.successBody })
    router.back()
  }

  const doRestore = async () => showStoreOutcome(await restore(), lang)

  const needAccount = (next) => {
    resume.current = next
    router.push(isLoggedIn ? '/auth/verify' : '/auth')
  }

  // Back from signing in: carry on with what was asked, unless the account turns out to have
  // Pro already (bought on another device)
  useEffect(() => {
    if (!focused || !verified || !resume.current || loading) return
    const next = resume.current
    resume.current = null
    if (hasPro(subscription)) return
    if (next === 'restore') void doRestore()
    else void buy(next)
  }, [focused, verified, loading, subscription])

  const onSubscribe = () => {
    if (!selected) return
    if (!verified) needAccount(selected.id)
    else void buy(selected.id)
  }

  const onRestore = () => {
    if (!verified) needAccount('restore')
    else void doRestore()
  }

  const busy = phase !== null
  const openLegal = (page) => Linking.openURL(legalUrl(page, lang)).catch(() => {})

  const footer = active ? (
    <>
      {subscription?.source === 'app_store' && canBuy ? <Button title={t.manage} variant="glass" onPress={() => manage().catch(() => {})} /> : null}
      <Button title={t.close} variant="plain" onPress={() => router.back()} />
    </>
  ) : canBuy ? (
    <>
      <Button
        title={phase === 'verifying' ? t.verifying : trialDays ? t.ctaTrial(trialDays) : t.ctaSubscribe}
        icon={trialDays ? 'sparkles' : undefined}
        iconMd="auto_awesome"
        loading={busy && phase !== 'verifying'}
        disabled={!selected || busy}
        onPress={onSubscribe}
      />
      {selected ? (
        <Text variant="footnote" color="secondaryLabel" style={{ textAlign: 'center' }}>
          {trialDays ? t.trialThen(trialDays, priceLine(selected)) : priceLine(selected)}
        </Text>
      ) : null}
    </>
  ) : null

  return (
    <Screen contentStyle={{ gap: space.xl }} footer={footer}>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel={t.close} onPress={() => router.back()} />
      </Stack.Toolbar>

      <OnboardingHeading step={t.name} title={t.titlePrefix} accent={t.titleAccent} after={t.titleAfter} subtitle={t.subtitle} />

      <View style={{ gap: space.l }}>
        {t.benefits.map((benefit, i) => (
          <View key={benefit.title} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.m }}>
            <ColorTile color={colors.tintFill} size={36}>
              <Icon name={BENEFIT_ICONS[i].name} md={BENEFIT_ICONS[i].md} size={17} color={inkOn(colors.tintFill)} />
            </ColorTile>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="headline">{benefit.title}</Text>
              <Text variant="subhead" color="secondaryLabel">
                {benefit.body}
              </Text>
            </View>
          </View>
        ))}
      </View>

      {active ? (
        <Card style={{ gap: space.xs }}>
          <Text variant="headline">{t.activeTitle}</Text>
          <Text variant="subhead" color="secondaryLabel" style={state.kind === 'problem' ? { color: colors.warning } : null}>
            {planLabel(subscription, lang)}
          </Text>
          {state.kind === 'problem' ? (
            <Text variant="footnote" color="secondaryLabel">
              {t.problemHint}
            </Text>
          ) : null}
          {showCredits(subscription) ? (
            <Text variant="footnote" color="secondaryLabel">
              {t.creditsLeft(subscription.credits.remaining, formatPlanDate(subscription.credits.resetsAt, lang))}
            </Text>
          ) : null}
        </Card>
      ) : !canBuy ? (
        <Text variant="callout" color="secondaryLabel">
          {t.unavailable}
        </Text>
      ) : products.isLoading ? (
        <ActivityIndicator color={colors.secondaryLabel} style={{ paddingVertical: space.xxl }} />
      ) : !annual && !monthly ? (
        <View style={{ gap: space.s, alignItems: 'flex-start' }}>
          <Text variant="callout" color="secondaryLabel">
            {t.plansError}
          </Text>
          <Button title={t.retry} variant="glass" size="s" fullWidth={false} onPress={() => products.refetch()} />
        </View>
      ) : (
        <View style={{ gap: space.m }} accessibilityRole="radiogroup">
          {annual ? (
            <PlanOption
              product={annual}
              selected={selected?.id === annual.id}
              onSelect={() => setSelectedId(annual.id)}
              title={t.annual}
              priceLine={priceLine(annual)}
              note={eligible.data && annual.trialDays ? t.trialThen(annual.trialDays, priceLine(annual)) : priceLine(annual)}
              badge={saving ? t.save(saving) : null}
            />
          ) : null}
          {monthly ? (
            <PlanOption
              product={monthly}
              selected={selected?.id === monthly.id}
              onSelect={() => setSelectedId(monthly.id)}
              title={t.monthly}
              priceLine={priceLine(monthly)}
              note={eligible.data && monthly.trialDays ? t.trialThen(monthly.trialDays, priceLine(monthly)) : priceLine(monthly)}
            />
          ) : null}
        </View>
      )}

      {!active && canBuy && !verified ? (
        <Text variant="footnote" color="secondaryLabel">
          {t.needsAccount}
        </Text>
      ) : null}

      {!active && canBuy && selected ? (
        <Text variant="caption" color="tertiaryLabel" style={{ lineHeight: 17 }}>
          {trialDays ? t.disclosureTrial(trialDays, priceLine(selected)) : t.disclosurePrice(priceLine(selected))} {t.disclosure}
        </Text>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.l }}>
        {canBuy && !active ? (
          <HapticPressable haptic="light" onPress={onRestore} disabled={busy} hitSlop={8} accessibilityRole="button">
            {phase === 'restoring' ? (
              <ActivityIndicator size="small" color={colors.tint} />
            ) : (
              <Text variant="footnote" weight="bold" color="tint">
                {t.restore}
              </Text>
            )}
          </HapticPressable>
        ) : null}
        <HapticPressable haptic="light" onPress={() => openLegal('terms')} hitSlop={8} accessibilityRole="link">
          <Text variant="footnote" weight="bold" color="tint">
            {t.terms}
          </Text>
        </HapticPressable>
        <HapticPressable haptic="light" onPress={() => openLegal('privacy')} hitSlop={8} accessibilityRole="link">
          <Text variant="footnote" weight="bold" color="tint">
            {t.privacy}
          </Text>
        </HapticPressable>
      </View>
    </Screen>
  )
}
