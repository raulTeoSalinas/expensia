import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Platform, ScrollView, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { Easing, FadeInDown, useReducedMotion } from 'react-native-reanimated'
import { router, useIsFocused } from 'expo-router'
import Text from '@components/Text'
import ProHeading from '@components/ProHeading'
import { Button, Card, ColorTile, GlassIconButton, HapticPressable, Icon, screenBackground } from '@components/ui'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import useProOffer from '@hooks/useProOffer'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { hasPro, planState, PRODUCTS, showCredits } from '../services/subscriptionService'
import { formatPlanDate, legalUrl, planLabel, showStoreOutcome } from '@utils/plan'
import { priceLike, priceWithCurrency, shortPrice, spokenPrice, yearlySaving } from '@utils/storePrice'
import { TRIAL_REMINDER_DAYS } from '@utils/trialReminder'
import haptics from '@utils/haptics'
import { inkOn } from '@theme/colors'
import { gutter, radius, space } from '@theme/tokens'

const BENEFIT_ICONS = {
  voice: { name: 'mic.fill', md: 'mic' },
  pdf: { name: 'doc.text.fill', md: 'description' },
  sync: { name: 'icloud.fill', md: 'cloud' },
  credits: { name: 'sparkles', md: 'auto_awesome' },
}
const BENEFITS = ['voice', 'pdf', 'sync', 'credits']
// The benefits each entry leads with: its own, and for the AI features the credits right after
const LEADS = { voice: ['voice', 'credits'], photo: ['voice', 'credits'], pdf: ['pdf', 'credits'], chat: ['credits'], sync: ['sync'] }
// Below this height (iPhone SE, 667 pt) the spacing tightens so the trial timeline shows whole
// above the button without scrolling; taller iPhones keep the regular spacing
const COMPACT_HEIGHT = 700

// Title, benefits and plans come in one after another, all within 400 ms
const enter = (reduce, i) => (reduce ? undefined : FadeInDown.delay(i * 70).duration(220).easing(Easing.out(Easing.cubic)))

function PlanCard({ product, selected, onSelect, name, perShort, equivalent, badge, a11y }) {
  const colors = useColors()
  return (
    <HapticPressable
      haptic="light"
      pressScale={0.98}
      onPress={onSelect}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={a11y}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.m,
          paddingVertical: space.m,
          paddingHorizontal: space.l,
          borderRadius: radius.xl,
          borderCurve: 'continuous',
          borderWidth: 2,
          borderColor: selected ? colors.tint : colors.separator,
          backgroundColor: selected ? colors.tintWash : colors.surface,
        }}
      >
        <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: selected ? 6 : 1.5, borderColor: selected ? colors.tint : colors.tertiaryLabel }} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, flexWrap: 'wrap' }}>
            <Text variant="headline">{name}</Text>
            {badge ? (
              <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: colors.tintFill }}>
                <Text variant="caption" weight="bold" style={{ color: inkOn(colors.tintFill) }}>
                  {badge}
                </Text>
              </View>
            ) : null}
          </View>
          {equivalent ? (
            <Text variant="footnote" color="secondaryLabel">
              {equivalent}
            </Text>
          ) : null}
        </View>
        {/* What is charged is the biggest price on the screen (App Review 3.1.2) */}
        <View style={{ alignItems: 'flex-end' }}>
          <Text variant="title2" style={{ fontVariant: ['tabular-nums'] }}>
            {shortPrice(product)}
          </Text>
          <Text variant="caption" color="secondaryLabel">
            {perShort}
          </Text>
        </View>
      </View>
    </HapticPressable>
  )
}

// Today, the reminder, the charge: days from the product's free trial, the reminder 5 before its end
function TrialTimeline({ days, price, credits, t }) {
  const colors = useColors()
  const remindDay = days - TRIAL_REMINDER_DAYS
  const steps = [
    { label: t.timelineToday, body: t.timelineTodayBody(credits), color: colors.tint },
    remindDay >= 1 ? { label: t.timelineDay(remindDay), body: t.timelineRemind, color: colors.positive } : null,
    { label: t.timelineDay(days), body: t.timelineCharge(price), color: colors.secondaryLabel },
  ].filter(Boolean)
  return (
    <View accessible accessibilityLabel={`${t.timelineLabel}: ${steps.map((s) => `${s.label}, ${s.body}`).join('; ')}`}>
      <View style={{ position: 'absolute', left: '16%', right: '16%', top: 7, height: 2, borderRadius: 1, backgroundColor: colors.separator }} />
      <View style={{ flexDirection: 'row' }}>
        {steps.map((step) => (
          <View key={step.label} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            <View style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: step.color, backgroundColor: colors.background }} />
            <Text variant="footnote" weight="bold">
              {step.label}
            </Text>
            <Text variant="caption" color="secondaryLabel" style={{ textAlign: 'center' }}>
              {step.body}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}

/**
 * Expensia Pro: what it saves you, the two plans with StoreKit's prices, how the free trial goes
 * and what Apple asks to show by the button. `source` (onboarding | voice | photo | pdf | chat |
 * sync | settings) picks the title and the benefit that goes first. Buying needs an account:
 * without one the sign-in modal opens first and the purchase goes on once it closes.
 * `onClose` / `onPurchased`: the onboarding's own way out; by default the modal closes, and a
 * purchase opens "Ya eres Pro" (app/pro-welcome) in its place. `sheet`: shown as a page sheet,
 * which already starts below the status bar.
 */
export default function PaywallScreen({ source = 'settings', onClose, onPurchased, sheet = false }) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const compact = useWindowDimensions().height < COMPACT_HEIGHT
  // As a page sheet it starts lower still, so it tightens one step more
  const tight = compact && sheet
  const reduceMotion = useReducedMotion()
  const lang = useLanguage()
  const t = useTranslation().subscription
  const focused = useIsFocused()
  const { isLoggedIn, backendUser } = useAuth()
  const { subscription, planCredits, loading, canBuy, canManage, phase, purchase, restore, manage, appleIdTaken, offerState, retryOffer } = useSubscription()
  const { products, monthly, annual, trialDaysOf } = useProOffer()
  const verified = isLoggedIn && backendUser?.emailVerified !== false

  const [selectedId, setSelectedId] = useState(PRODUCTS.annual)
  const selected = (selectedId === PRODUCTS.monthly ? monthly : annual) ?? annual ?? monthly
  const trialDays = trialDaysOf(selected)
  const saving = yearlySaving(monthly, annual)
  const [footerHeight, setFooterHeight] = useState(0)

  const state = planState(subscription)
  // A payment Apple keeps retrying (billing_retry) has no Pro, but the subscription is still
  // there: the fix is in the App Store, so the plan shows with "Manage", never sold again
  const billing = verified && subscription?.status === 'billing_retry'
  const active = (verified && hasPro(subscription)) || billing
  const close = onClose ?? (() => router.back())

  // This Apple ID already pays for Pro on another Expensia account: nothing to sell here (Apple
  // would charge it again and the plan would stay on the other account). Checked on StoreKit's
  // current entitlements each time the paywall shows.
  const [taken, setTaken] = useState(false)
  useEffect(() => {
    if (!focused || !verified || !canBuy || active) return
    let live = true
    void appleIdTaken().then((v) => live && setTaken(v))
    return () => {
      live = false
    }
  }, [focused, verified, canBuy, active, backendUser?.id])

  const lead = LEADS[source] ?? []
  const benefitOrder = [...lead, ...BENEFITS.filter((k) => !lead.includes(k))]

  // What to do once the sign-in modal closes: buy this product, or restore
  const resume = useRef(null)

  // A purchase that went through opens "Ya eres Pro"; anything else is said in an alert
  const buy = async (sku) => {
    const outcome = await purchase(sku)
    if (!outcome.ok) return showStoreOutcome(outcome, lang)
    haptics.success()
    if (onPurchased) onPurchased()
    else router.replace('/pro-welcome')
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
  const perShort = (p) => (p?.period === 'year' ? t.perYearShort : t.perMonthShort)

  const planCard = (product, name) => {
    const isOn = selected?.id === product.id
    const equivalent = product.period === 'year' ? priceLike(product.displayPrice, product.price / 12) : null
    const badge = product.period === 'year' && saving ? t.save(saving) : null
    return (
      <PlanCard
        key={product.id}
        product={product}
        selected={isOn}
        onSelect={() => setSelectedId(product.id)}
        name={name}
        perShort={perShort(product)}
        equivalent={equivalent ? t.perMonth(equivalent) : null}
        badge={badge}
        a11y={t.planA11y(name, spokenPrice(product, lang), perShort(product), badge, isOn)}
      />
    )
  }

  const links = (
    <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space.xl }}>
      {canBuy && !active ? (
        <HapticPressable haptic="light" onPress={onRestore} disabled={busy} hitSlop={8} accessibilityRole="button" accessibilityLabel={t.restore}>
          {phase === 'restoring' ? (
            <ActivityIndicator size="small" color={colors.tint} />
          ) : (
            <Text variant="footnote" weight="bold" color="secondaryLabel">
              {t.restoreShort}
            </Text>
          )}
        </HapticPressable>
      ) : null}
      <HapticPressable haptic="light" onPress={() => openLegal('terms')} hitSlop={8} accessibilityRole="link">
        <Text variant="footnote" weight="bold" color="secondaryLabel">
          {t.terms}
        </Text>
      </HapticPressable>
      <HapticPressable haptic="light" onPress={() => openLegal('privacy')} hitSlop={8} accessibilityRole="link">
        <Text variant="footnote" weight="bold" color="secondaryLabel">
          {t.privacy}
        </Text>
      </HapticPressable>
    </View>
  )

  const footer = active ? (
    <>
      {subscription?.source === 'app_store' && canManage ? (
        <Button title={t.manage} variant={billing ? 'primary' : 'glass'} onPress={() => manage().catch(() => {})} />
      ) : null}
      <Button title={t.close} variant="plain" onPress={close} />
    </>
  ) : canBuy && !(taken && verified) ? (
    <>
      <Button
        title={phase === 'verifying' ? t.verifying : trialDays ? t.ctaTrial(trialDays) : t.ctaSubscribe}
        loading={busy && phase !== 'verifying'}
        disabled={!selected || busy}
        onPress={onSubscribe}
      />
      {selected ? (
        <Text variant="caption" color="secondaryLabel" style={{ textAlign: 'center', lineHeight: 16 }}>
          {t.finePrint(trialDays, priceWithCurrency(selected), selected.period)}
        </Text>
      ) : null}
      {links}
    </>
  ) : (
    links
  )

  return (
    <View style={[{ flex: 1 }, screenBackground()]}>
      {/* The X is there from the first frame, in a row of its own: it never covers the text */}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: gutter, paddingTop: sheet ? (tight ? space.s : space.l) : insets.top + space.s, paddingBottom: space.xs }}>
        <GlassIconButton icon="xmark" md="close" size={40} color={colors.label} accessibilityLabel={t.close} onPress={close} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: gutter, gap: tight ? space.s : compact ? space.m : space.xl, paddingBottom: footerHeight + space.l }}
      >
        <Animated.View entering={enter(reduceMotion, 0)}>
          <ProHeading source={source} size={tight ? 28 : compact ? 30 : 34} />
        </Animated.View>

        {/* One line each, the source's own benefit first */}
        <Animated.View entering={enter(reduceMotion, 1)} style={{ gap: compact ? space.xs : space.s }}>
          {benefitOrder.map((key) => (
            <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
              <ColorTile color={colors.tintFill} size={28}>
                <Icon name={BENEFIT_ICONS[key].name} md={BENEFIT_ICONS[key].md} size={14} color={inkOn(colors.tintFill)} />
              </ColorTile>
              <Text variant="headline" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{ flex: 1 }}>
                {key === 'credits' ? t.benefits.credits(planCredits.pro) : t.benefits[key]}
              </Text>
            </View>
          ))}
        </Animated.View>

        <Animated.View entering={enter(reduceMotion, 2)} style={{ gap: compact ? space.s : space.l }}>
          {active ? (
            <Card style={{ gap: space.xs }}>
              <Text variant="headline">{billing ? t.billingTitle : t.activeTitle}</Text>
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
          ) : !canBuy && canManage && offerState === 'loading' ? (
            <ActivityIndicator color={colors.secondaryLabel} style={{ paddingVertical: space.xxl }} />
          ) : !canBuy && canManage && offerState === 'unknown' ? (
            // The server didn't answer whether it sells Pro: not "only on iPhone", just try again
            <View style={{ gap: space.s, alignItems: 'flex-start' }}>
              <Text variant="callout" color="secondaryLabel">
                {t.plansError}
              </Text>
              <Button title={t.retry} variant="glass" size="s" fullWidth={false} onPress={retryOffer} />
            </View>
          ) : !canBuy ? (
            // On an iPhone whose build has no store, "only on iPhone" would be wrong
            <Text variant="callout" color="secondaryLabel">
              {Platform.OS === 'ios' && !canManage ? t.storeUnavailable : t.unavailable}
            </Text>
          ) : taken && verified ? (
            <Card style={{ gap: space.xs }}>
              <Text variant="headline">{t.otherAccountTitle}</Text>
              <Text variant="subhead" color="secondaryLabel">
                {t.otherAccountBody}
              </Text>
            </Card>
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
            <>
              <View style={{ gap: tight ? space.xs : space.s }} accessibilityRole="radiogroup">
                {annual ? planCard(annual, t.annual) : null}
                {monthly ? planCard(monthly, t.monthly) : null}
              </View>
              {trialDays && selected ? <TrialTimeline days={trialDays} price={shortPrice(selected)} credits={planCredits.trial} t={t} /> : null}
            </>
          )}
        </Animated.View>
      </ScrollView>

      <View
        onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          gap: space.m,
          paddingHorizontal: gutter,
          paddingTop: tight ? space.s : compact ? space.m : space.xl,
          paddingBottom: Math.max(insets.bottom, space.l),
          experimental_backgroundImage: colors.footerFade,
        }}
      >
        {footer}
      </View>
    </View>
  )
}
