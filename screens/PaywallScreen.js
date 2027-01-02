import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Linking, Platform, ScrollView, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated'
import { router, useIsFocused, useNavigation, useRoute } from 'expo-router'
import Text from '@components/Text'
import Aurora from '@components/paywall/Aurora'
import ProDemo, { FULL_MIN, HERO_MAX, HERO_MIN, sceneLight, scenesOf, useDemoClock } from '@components/paywall/ProDemo'
import Sheen from '@components/paywall/Sheen'
import WordsHeading from '@components/paywall/WordsHeading'
import { EASE_OUT, ENTRANCE, pop, rise } from '@components/paywall/motion'
import { Button, Card, ColorTile, GlassIconButton, HapticPressable, Icon, LiquidOrb, screenBackground } from '@components/ui'
import { useAuth } from '@context/authContext'
import { useSubscription } from '@context/subscriptionContext'
import { useColors } from '@context/themeContext'
import useProOffer from '@hooks/useProOffer'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { hasPro, planState, PRODUCTS, showCredits } from '../services/subscriptionService'
import { managesSource } from '../services/store'
import { formatPlanDate, legalUrl, planLabel, showStoreOutcome } from '@utils/plan'
import { priceLike, priceWithCurrency, shortPrice, spokenPrice, yearlySaving } from '@utils/storePrice'
import { TRIAL_REMINDER_DAYS } from '@utils/trialReminder'
import haptics from '@utils/haptics'
import { inkOn } from '@theme/colors'
import { radius, space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'
import { MCP_ENABLED } from '../constants/features'

const BENEFIT_ICONS = {
  voice: { name: 'mic.fill', md: 'mic' },
  photo: { name: 'camera.fill', md: 'photo_camera' },
  capture: { name: 'camera.fill', md: 'photo_camera' },
  pdf: { name: 'doc.text.fill', md: 'description' },
  sync: { name: 'icloud.fill', md: 'cloud' },
  mcp: { name: 'bubble.left.and.text.bubble.right.fill', md: 'forum' },
}
// With Expensia in AI assistants on (constants/features), voice and photo share a line
// ("Dicta o tómale foto a tu ticket") and the MCP takes the freed one: still five lines. The demo
// plays them in this order (backup has no scene), so the lit line walks down the list, ending on
// the orb's credits with the chat
const BENEFITS = MCP_ENABLED ? ['capture', 'pdf', 'sync', 'mcp', 'credits'] : ['voice', 'photo', 'pdf', 'sync', 'credits']
// The benefits each entry leads with: its own, and for the AI features the credits right after
const LEADS = MCP_ENABLED
  ? { voice: ['capture', 'credits'], photo: ['capture', 'credits'], pdf: ['pdf', 'credits'], chat: ['credits'], sync: ['sync'], mcp: [] }
  : { voice: ['voice', 'credits'], photo: ['photo', 'credits'], pdf: ['pdf', 'credits'], chat: ['credits'], sync: ['sync'] }
// Below this height (iPhone SE, 667 pt) the spacing tightens so the trial timeline shows whole
// above the button without scrolling; taller iPhones keep the regular spacing
const COMPACT_HEIGHT = 700

// A benefit's icon, lit while the demo plays the scene that shows it: a ring and a small lift
function BenefitMark({ clock, scenes, lighting, round, children }) {
  const colors = useColors()
  const lift = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.08 * (lighting ? sceneLight(clock.get(), scenes) : 0) }] }), [lighting])
  const ring = useAnimatedStyle(() => ({ opacity: lighting ? sceneLight(clock.get(), scenes) : 0 }), [lighting])
  return (
    <Animated.View style={lift}>
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            inset: -3,
            borderRadius: round ? 999 : 11,
            borderCurve: 'continuous',
            borderWidth: 1.5,
            borderColor: colors.tint,
            boxShadow: `0 0 10px ${colors.tintWash}`,
          },
          ring,
        ]}
      />
      {children}
    </Animated.View>
  )
}

// Choosing a plan: the card springs back from a small press, its border flashes a glow and its
// price rolls in, with a light tap. With Reduce Motion only the glow (a fade) stays.
function PlanCard({ product, selected, onSelect, name, perShort, equivalent, badge, a11y, reduce }) {
  const colors = useColors()
  const scale = useSharedValue(1)
  const glow = useSharedValue(0)
  const roll = useSharedValue(1)
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true
      return
    }
    if (!selected) return
    glow.set(withSequence(withTiming(1, { duration: 140 }), withTiming(0, { duration: 900, easing: EASE_OUT })))
    if (reduce) return
    scale.set(withSequence(withTiming(0.97, { duration: 90 }), withSpring(1, { duration: 450, dampingRatio: 0.55 })))
    roll.set(0)
    roll.set(withDelay(60, withTiming(1, { duration: 320, easing: EASE_OUT })))
  }, [selected])
  const cardStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }))
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.get() }))
  const priceStyle = useAnimatedStyle(() => ({ opacity: 0.2 + 0.8 * roll.get(), transform: [{ translateY: (1 - roll.get()) * 14 }] }))
  return (
    <HapticPressable
      haptic="none"
      pressScale={0.98}
      onPress={() => {
        if (!selected) haptics.light()
        onSelect()
      }}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={a11y}
    >
      <Animated.View
        style={[
          cardStyle,
          {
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
          },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              inset: -2,
              borderRadius: radius.xl,
              borderCurve: 'continuous',
              borderWidth: 2,
              borderColor: colors.tint,
              boxShadow: `0 0 18px ${colors.tint}`,
            },
            glowStyle,
          ]}
        />
        <View
          style={{ width: 20, height: 20, borderRadius: 10, borderWidth: selected ? 6 : 1.5, borderColor: selected ? colors.tint : colors.tertiaryLabel }}
        />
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
        <View style={{ alignItems: 'flex-end', overflow: 'hidden' }}>
          <Animated.View style={priceStyle}>
            <Text variant="title2" style={{ fontVariant: ['tabular-nums'] }}>
              {shortPrice(product)}
            </Text>
          </Animated.View>
          <Text variant="caption" color="secondaryLabel">
            {perShort}
          </Text>
        </View>
      </Animated.View>
    </HapticPressable>
  )
}

// The timeline draws itself once the plans are in: the line grows left to right and each dot
// fills as the line reaches it
const LINE_MS = 700

function TimelineDot({ color, at, reduce }) {
  const colors = useColors()
  const fill = useSharedValue(reduce ? 1 : 0)
  useEffect(() => {
    if (!reduce) fill.set(withDelay(at, withSpring(1, { duration: 420, dampingRatio: 0.6 })))
  }, [])
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, fill.get() * 1.5), transform: [{ scale: 0.3 + 0.7 * fill.get() }] }))
  return (
    <View
      style={{
        width: 16,
        height: 16,
        borderRadius: 8,
        borderWidth: 3,
        borderColor: color,
        backgroundColor: colors.background,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Animated.View style={[{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }, style]} />
    </View>
  )
}

// Today, the reminder, the charge: days from the product's free trial, the reminder 5 before its end
function TrialTimeline({ days, price, credits, t, reduce }) {
  const colors = useColors()
  const line = useSharedValue(reduce ? 1 : 0)
  useEffect(() => {
    if (!reduce) line.set(withDelay(ENTRANCE.timeline, withTiming(1, { duration: LINE_MS, easing: EASE_OUT })))
  }, [])
  const lineStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: line.get() }] }))
  const remindDay = days - TRIAL_REMINDER_DAYS
  const steps = [
    { label: t.timelineToday, body: t.timelineTodayBody(credits), color: colors.tint },
    remindDay >= 1 ? { label: t.timelineDay(remindDay), body: t.timelineRemind, color: colors.positive } : null,
    { label: t.timelineDay(days), body: t.timelineCharge(price), color: colors.secondaryLabel },
  ].filter(Boolean)
  return (
    <View accessible accessibilityLabel={`${t.timelineLabel}: ${steps.map((s) => `${s.label}, ${s.body}`).join('; ')}`}>
      <Animated.View
        style={[
          { position: 'absolute', left: '16%', right: '16%', top: 7, height: 2, borderRadius: 1, backgroundColor: colors.separator, transformOrigin: 'left' },
          lineStyle,
        ]}
      />
      <View style={{ flexDirection: 'row' }}>
        {steps.map((step, i) => (
          <View key={step.label} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            <TimelineDot color={step.color} reduce={reduce} at={ENTRANCE.timeline + (steps.length > 1 ? (i / (steps.length - 1)) * LINE_MS * 0.8 : 0)} />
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
export default function PaywallScreen({ source = 'settings', onClose, onPurchased, sheet: asSheet = false }) {
  // Clear of a side tab bar; a centered column on a window wider than a phone, measured on the
  // screen itself so a sheet on an iPad goes by its own width
  const layout = useWindowLayout()
  const sides = layout.pad()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  // A link that opens the app on the paywall leaves nothing behind it: then it's the stack's first
  // screen, a full page rather than a sheet, and it has to keep clear of the status bar itself.
  // (canGoBack() can't tell: on a sheet's first render the stack doesn't list it yet.)
  const navigation = useNavigation()
  const route = useRoute()
  // Android has no page sheet: a modal there is always the full page
  const [sheet] = useState(() => process.env.EXPO_OS !== 'android' && asSheet && navigation.getState()?.routes?.[0]?.key !== route.key)
  const compact = useWindowDimensions().height < COMPACT_HEIGHT
  // As a page sheet it starts lower still, so it tightens one step more
  const tight = compact && sheet
  const reduceMotion = useReducedMotion()
  const lang = useLanguage()
  const t = useTranslation().subscription
  const focused = useIsFocused()
  const { isLoggedIn, backendUser } = useAuth()
  const { subscription, planCredits, loading, canBuy, canManage, phase, purchase, restore, manage, appleIdTaken, offerState, retryOffer, endsAt, isGuest } = useSubscription()
  const { products, monthly, annual, trialDaysOf } = useProOffer()
  const verified = isLoggedIn && backendUser?.emailVerified !== false
  // Pay first, account later: with no account signed in, buying and Restore go straight to the
  // store (the purchase is claimed for an invisible account). Only an account still verifying its
  // email is asked to finish that first.
  const canPay = verified || !isLoggedIn
  // Whose plan shows: the verified account's, or the invisible one's
  const owns = verified || isGuest

  const [selectedId, setSelectedId] = useState(PRODUCTS.annual)
  const selected = (selectedId === PRODUCTS.monthly ? monthly : annual) ?? annual ?? monthly
  const trialDays = trialDaysOf(selected)
  const saving = yearlySaving(monthly, annual)
  const [footerHeight, setFooterHeight] = useState(0)
  // The demo takes the room left at the top, above the title: measured, never a fixed
  // height. It depends only on what's around it, so it keeps its size while its scenes change and
  // the plans and the button never move.
  const [viewportHeight, setViewportHeight] = useState(0)
  const [topHeight, setTopHeight] = useState(0)
  const [plansHeight, setPlansHeight] = useState(0)
  // Five benefits leave the demo little room, so on tall screens the spacing stays snug, and with
  // the trial's timeline a step snugger (and the title a size smaller) so its one-row form fits
  const dense = !compact && !!(trialDays && selected)
  const gap = compact || dense ? space.s : space.l
  // Room kept above the button's own fade
  const tail = compact ? space.l : space.s
  // Benefit icons: a size smaller on small screens, where five rows have to fit with the plans
  const mark = compact ? 24 : 28
  const room = viewportHeight - (footerHeight + tail) - topHeight - plansHeight - 2 * gap
  // The full demo (with its list) when it fits, else its one row at its own height; none on
  // small screens
  const measured = !compact && viewportHeight > 0 && topHeight > 0 && plansHeight > 0
  const heroHeight = !measured ? 0 : room >= FULL_MIN ? Math.min(room, HERO_MAX) : room >= HERO_MIN ? HERO_MIN : 0
  // Loops (demo, aurora, sheen) only while the paywall is on screen, and never with Reduce Motion
  const running = focused && !reduceMotion
  const demoClock = useDemoClock(running)
  // The benefit the demo's scene shows lights up, right below it
  const lighting = running && heroHeight > 0

  const state = planState(subscription)
  // A payment Apple keeps retrying (billing_retry) has no Pro, but the subscription is still
  // there: the fix is in the App Store, so the plan shows with "Manage", never sold again
  const billing = owns && subscription?.status === 'billing_retry'
  const active = (owns && hasPro(subscription)) || billing
  // Opened by a link with nothing behind it (a cold start), closing goes to the home screen
  const close = onClose ?? (() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/(summary)')))

  // This Apple ID already pays for Pro on another Expensia account: nothing to sell here (Apple
  // would charge it again and the plan would stay on the other account). Checked on StoreKit's
  // current entitlements each time the paywall shows.
  const [taken, setTaken] = useState(false)
  useEffect(() => {
    if (!focused || !canPay || !canBuy || active) return
    let live = true
    void appleIdTaken().then((v) => live && setTaken(v))
    return () => {
      live = false
    }
  }, [focused, canPay, canBuy, active, backendUser?.id])

  const lead = LEADS[source] ?? []
  const benefitOrder = [...lead, ...BENEFITS.filter((k) => !lead.includes(k))]

  // What to do once the sign-in modal closes: buy this product, or restore
  const resume = useRef(null)

  // A purchase that went through opens "Ya eres Pro"; anything else is said in an alert
  const buy = async (sku) => {
    const outcome = await purchase(sku)
    if (!outcome.ok) return showStoreOutcome(outcome, lang)
    haptics.success()
    if (onPurchased) onPurchased(outcome)
    else {
      router.replace('/pro-welcome')
      // Bought without an account: "Guarda tu cuenta" over "Ya eres Pro"
      if (outcome.claimed) setTimeout(() => router.push({ pathname: '/auth/save', params: { from: 'purchase' } }), 450)
    }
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
    if (!canPay) needAccount(selected.id)
    else void buy(selected.id)
  }

  const onRestore = () => {
    if (!canPay) needAccount('restore')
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
        reduce={reduceMotion}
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
      {managesSource(subscription?.source) && canManage ? (
        // The way back for a plan that won't renew, as much as for a payment to fix
        <Button title={t.manage} variant={billing || endsAt ? 'primary' : 'glass'} onPress={() => manage().catch(() => {})} />
      ) : null}
      <Button title={t.close} variant="plain" onPress={close} />
    </>
  ) : canBuy && !(taken && canPay) ? (
    <>
      <Button
        title={phase === 'verifying' ? t.verifying : trialDays ? t.ctaTrial(trialDays) : t.ctaSubscribe}
        loading={busy && phase !== 'verifying'}
        disabled={!selected || busy}
        onPress={onSubscribe}
        overlay={<Sheen running={running && !!selected && !busy} />}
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
    <View onLayout={layout.measure} style={[{ flex: 1 }, screenBackground()]}>
      <Aurora running={running} />
      {/* The X is there from the first frame, in a row of its own: it never covers the text */}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'flex-end',
          ...sides,
          paddingTop: sheet ? (tight ? space.s : space.l) : insets.top + space.s,
          paddingBottom: space.xs,
        }}
      >
        <GlassIconButton icon="xmark" md="close" size={40} color={colors.label} accessibilityLabel={t.close} onPress={close} />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        onLayout={(e) => setViewportHeight(e.nativeEvent.layout.height)}
        contentContainerStyle={{ flexGrow: 1, ...sides, gap, paddingBottom: footerHeight + tail }}
      >
        {/* Tall screens: Pro at work, first thing on the screen */}
        {heroHeight ? (
          <Animated.View entering={rise(reduceMotion, ENTRANCE.demo, 14, 420)}>
            <ProDemo height={heroHeight} clock={demoClock} running={running} />
          </Animated.View>
        ) : (
          // Without the demo, the room left goes above the title, so the plans sit right over the button
          <View style={{ flexGrow: 1 }} />
        )}

        <View style={{ gap }} onLayout={(e) => setTopHeight(e.nativeEvent.layout.height)}>
          <WordsHeading source={source} size={compact ? 28 : dense ? 30 : 34} reduce={reduceMotion} />

          {/* One line each, the source's own benefit first */}
          <View style={{ gap: space.xs }}>
            {benefitOrder.map((key, i) => (
              <Animated.View
                key={key}
                entering={rise(reduceMotion, ENTRANCE.benefits + i * ENTRANCE.benefitStep, 8, 320)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}
              >
                <Animated.View entering={pop(reduceMotion, ENTRANCE.benefits + i * ENTRANCE.benefitStep + 60)}>
                  <BenefitMark clock={demoClock} scenes={scenesOf(key)} lighting={lighting} round={key === 'credits'}>
                    {key === 'credits' ? (
                      // The AI's own face, as in the chat; still with Reduce Motion or off screen
                      <LiquidOrb size={mark} glow={false} still={!running} />
                    ) : (
                      <ColorTile color={colors.tintFill} size={mark}>
                        <Icon name={BENEFIT_ICONS[key].name} md={BENEFIT_ICONS[key].md} size={mark / 2} color={inkOn(colors.tintFill)} />
                      </ColorTile>
                    )}
                  </BenefitMark>
                </Animated.View>
                <Text variant="headline" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{ flex: 1 }}>
                  {key === 'credits' ? t.benefits.credits(planCredits.pro) : t.benefits[key]}
                </Text>
              </Animated.View>
            ))}
          </View>
        </View>

        {/* Room the demo doesn't use (past its largest size) goes here, so the plans sit over the button */}
        {heroHeight ? <View style={{ flexGrow: 1, marginTop: -gap }} /> : null}

        <Animated.View
          entering={rise(reduceMotion, ENTRANCE.plans, 18, 420)}
          onLayout={(e) => setPlansHeight(e.nativeEvent.layout.height)}
          style={{ gap: compact || dense ? space.s : space.l }}
        >
          {active ? (
            <Card style={{ gap: space.xs }}>
              <Text variant="headline">{billing ? t.billingTitle : t.activeTitle}</Text>
              <Text variant="subhead" color="secondaryLabel" style={state.kind === 'problem' ? { color: colors.warning } : null}>
                {planLabel(subscription, lang, endsAt)}
              </Text>
              {endsAt ? (
                <Text variant="footnote" color="secondaryLabel">
                  {t.endsHint}
                </Text>
              ) : null}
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
          ) : taken && canPay ? (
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
              {trialDays && selected ? (
                <TrialTimeline days={trialDays} price={shortPrice(selected)} credits={planCredits.trial} t={t} reduce={reduceMotion} />
              ) : null}
            </>
          )}
        </Animated.View>
      </ScrollView>

      <Animated.View
        entering={rise(reduceMotion, ENTRANCE.cta, 12, 380)}
        onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          gap: space.m,
          ...sides,
          paddingTop: tight ? space.s : compact ? space.m : space.xl,
          paddingBottom: Math.max(insets.bottom, space.l),
          experimental_backgroundImage: colors.footerFade,
        }}
      >
        {footer}
      </Animated.View>
    </View>
  )
}
