import { useEffect, useState } from 'react'
import { Text as RNText, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated'
import { router, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import Text from '@components/Text'
import Wordmark from '@components/Wordmark'
import ModalSelect from '@components/ModalSelect'
import { Button, ColorTile, Glass, GlassIconButton, HapticPressable, Icon, LiquidOrb, screenBackground, Sheet, Toggle } from '@components/ui'
import { stash } from '@utils/routeHandoff'
import haptics from '@utils/haptics'
import { useVoiceTransaction } from '@hooks/useVoiceTransaction'
import { useImageTransaction } from '@hooks/useImageTransaction'
import { useBankScreenshot } from '@hooks/useBankScreenshot'
import { handlePlanError } from '@utils/plan'
import CreditMeter from '@components/CreditMeter'
import { useSubscription } from '@context/subscriptionContext'
import { useAccounts } from '@hooks/queries'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import Category from '@utils/category'
import { accountColorMap, accountInk, accountSpectrum, brandGradient, categoryColor, categoryInk, colors, creditSpectrum, inkOn, palette } from '@theme/colors'
import AccountTile from '@components/AccountTile'
import { gutter, radius, space } from '@theme/tokens'
import { MAX_WIDTH, useWindowLayout } from '@hooks/useWindowLayout'
import { showAlert } from '@utils/keyboard'

const ORB = 132
const TABS = ['voice', 'receipt', 'bank']
const TAB_ICONS = {
  voice: { name: 'mic.fill', md: 'mic' },
  receipt: { name: 'receipt.fill', md: 'receipt_long' },
  bank: { name: 'building.columns.fill', md: 'account_balance' },
}

// ─── Mode switcher ───────────────────────────────────────────────────────────
// The native segmented control can't show an icon and a label in the same segment, so this one
// is drawn by hand: a glass track with a sliding pill under the active mode.

const SWITCH_H = 44
const SWITCH_PAD = 4

function ModeSwitcher({ tabs, labels, active, onChange }) {
  const colors = useColors()
  const [width, setWidth] = useState(0)
  const segment = width ? (width - SWITCH_PAD * 2) / tabs.length : 0
  const index = tabs.indexOf(active)
  const x = useSharedValue(0)

  useEffect(() => {
    x.value = withTiming(index * segment, { duration: 240, easing: Easing.out(Easing.cubic) })
  }, [index, segment, x])

  const pillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))

  return (
    <Glass
      radius={radius.capsule}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: SWITCH_H, padding: SWITCH_PAD, flexDirection: 'row' }}
      accessibilityRole="tablist"
    >
      {segment ? (
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: SWITCH_PAD,
              left: SWITCH_PAD,
              width: segment,
              height: SWITCH_H - SWITCH_PAD * 2,
              borderRadius: radius.capsule,
              backgroundColor: colors.surfacePressed,
              borderWidth: 1,
              borderColor: colors.border,
            },
            pillStyle,
          ]}
        />
      ) : null}
      {tabs.map((tab, i) => {
        const selected = tab === active
        return (
          <HapticPressable
            key={tab}
            haptic="none"
            pressScale={0.96}
            onPress={() => {
              if (selected) return
              haptics.selection()
              onChange(tab)
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={labels[i]}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
          >
            <Icon {...TAB_ICONS[tab]} size={15} weight="semibold" color={selected ? colors.tint : colors.secondaryLabel} />
            <Text variant="subhead" weight={selected ? 'bold' : 'medium'} color={selected ? 'label' : 'secondaryLabel'} numberOfLines={1}>
              {labels[i]}
            </Text>
          </HapticPressable>
        )
      })}
    </Glass>
  )
}

// ─── Voice orb ───────────────────────────────────────────────────────────────

function VoiceOrb({ state, meteringDb, onPress }) {
  const colors = useColors()
  const level = useSharedValue(0) // 0..1 voice volume

  useEffect(() => {
    if (state !== 'recording') {
      level.value = withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) })
      return
    }
    // meteringDb ranges -160 (silence) to 0 (max); use a tighter band for a stronger response
    const normalized = Math.max(0, Math.min(1, (meteringDb + 50) / 50))
    level.value = withTiming(normalized, { duration: 120, easing: Easing.out(Easing.quad) })
  }, [meteringDb, state, level])

  // A coral ring ripples out with the voice while recording
  const ring = useAnimatedStyle(() => ({
    opacity: level.value * 0.6,
    transform: [{ scale: 1.1 + level.value * 0.9 }],
  }))

  const recording = state === 'recording'
  const processing = state === 'processing'

  return (
    // The ring grows past this box on purpose (nothing clips it); the box only reserves layout space
    <View style={{ width: ORB * 1.7, height: ORB * 1.7, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', width: ORB, height: ORB, borderRadius: ORB / 2, borderWidth: 2, borderColor: colors.expense }, ring]}
      />
      {/* One orb in every state, so idle -> listening -> thinking is a single continuous creature.
          While processing it's not tappable; pointerEvents (not `disabled`) keeps it from dimming. */}
      <Animated.View entering={ZoomIn.duration(320).easing(Easing.out(Easing.cubic))} exiting={ZoomOut.duration(220)} pointerEvents={processing ? 'none' : 'auto'}>
        <HapticPressable haptic="none" pressScale={0.92} onPress={onPress} accessibilityRole="button" accessibilityLabel={recording ? 'Stop' : 'Record'}>
          <LiquidOrb size={ORB} active={recording} level={level}>
            {processing ? null : (
              // A glyph-shaped shadow (the wrapper has no background, so iOS traces the icon itself)
              // keeps the white mic legible over the lime and pale patches of the liquid
              <Animated.View
                key={recording ? 'stop' : 'mic'}
                entering={FadeIn.duration(180)}
                exiting={FadeOut.duration(140)}
                style={{ alignItems: 'center', justifyContent: 'center' }}
              >
                {/* Soft dark pocket behind the glyph, fading out well before the orb's edge */}
                <View
                  pointerEvents="none"
                  style={{ position: 'absolute', width: ORB * 0.62, height: ORB * 0.62, borderRadius: ORB, experimental_backgroundImage: `radial-gradient(circle at center, ${colors.orbGlyphHalo[0]} 0%, ${colors.orbGlyphHalo[1]} 70%)` }}
                />
                <View style={{ shadowColor: colors.orbGlyphShadow, shadowOpacity: 1, shadowRadius: 5, shadowOffset: { width: 0, height: 1 } }}>
                <Icon name={recording ? 'stop.fill' : 'mic.fill'} md={recording ? 'stop' : 'mic'} size={recording ? 38 : 44} color={palette.white} weight="bold" />
                </View>
              </Animated.View>
            )}
          </LiquidOrb>
        </HapticPressable>
      </Animated.View>
    </View>
  )
}

// ─── Source tiles (camera / gallery / pdf) ──────────────────────────────────

// A lime key with a coral bevel: the lower lip reads as depth, the light top edge as a catch light.
const KEY = 52

function SourceTile({ icon, md, label, onPress, disabled }) {
  const colors = useColors()
  return (
    <HapticPressable haptic="light" pressScale={0.94} onPress={onPress} disabled={disabled} style={{ flex: 1 }}>
      {/* Warm 1px rim around the glass, brighter along the top edge. */}
      <View style={{ borderRadius: radius.l + 1, borderCurve: 'continuous', borderWidth: 1, borderColor: colors.bevelEdge, borderTopColor: colors.bevelEdgeTop }}>
      <Glass radius={radius.l} interactive style={{ alignItems: 'center', justifyContent: 'center', gap: space.s, paddingVertical: space.xl }}>
        <View
          style={{
            width: KEY,
            height: KEY,
            borderRadius: KEY * 0.3,
            borderCurve: 'continuous',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.tintFill,
            experimental_backgroundImage: brandGradient,
            boxShadow: `inset 0 -4px 0 ${colors.bevelLip}, inset 0 2px 0 ${colors.bevelHighlight}, 0 6px 16px ${colors.bevelGlow}`,
          }}
        >
          <Icon name={icon} md={md} size={23} color={colors.onTint} style={{ marginTop: -2 }} />
        </View>
        <Text variant="caption2" color="secondaryLabel" style={{ textAlign: 'center', textTransform: 'uppercase', letterSpacing: 1.4 }}>{label}</Text>
      </Glass>
      </View>
    </HapticPressable>
  )
}

// ─── Mode previews ───────────────────────────────────────────────────────────
// A small "what goes in → what comes out" for the receipt and bank modes, drawn with the app's
// own pieces so it reads as the real result. Amounts are fixed examples, never the user's data.

const MONO = process.env.EXPO_OS === 'ios' ? 'Menlo' : 'monospace'
const mono = (extra) => ({ fontFamily: MONO, fontSize: 11.5, lineHeight: 17, color: colors.secondaryLabel, ...extra })

function PreviewPane({ label, children }) {
  const colors = useColors()
  return (
    <View style={{ flex: 1, gap: space.s, padding: space.m, borderRadius: radius.l, borderCurve: 'continuous', backgroundColor: colors.surface }}>
      <Text variant="caption2" color="tertiaryLabel" numberOfLines={1} style={{ letterSpacing: 1.4, textTransform: 'uppercase' }}>{label}</Text>
      {children}
    </View>
  )
}

function PreviewArrow() {
  const colors = useColors()
  return (
    <View style={{ justifyContent: 'center' }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tintWash }}>
        <Icon name="arrow.right" md="arrow_forward" size={12} color={colors.tint} weight="bold" />
      </View>
    </View>
  )
}

const ROW = 32 // bank rows on both sides share a height so each line lines up with its result

function MonoRow({ left, right, strong, tall }) {
  const colors = useColors()
  const style = mono(strong ? { color: colors.label, fontWeight: '700' } : undefined)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.xs, minHeight: tall ? ROW : undefined }}>
      <RNText style={style} numberOfLines={1}>{left}</RNText>
      <RNText style={style}>{right}</RNText>
    </View>
  )
}

function useCat(id) {
  useColors()
  const lang = useLanguage()
  const cat = Category.find((c) => c.id === id)
  return { ...cat, name: lang === 'en' ? cat.nameEN : cat.nameES, color: categoryColor(cat), ink: categoryInk(cat) }
}

function PreviewChip({ icon, md, children }) {
  const colors = useColors()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 2, paddingHorizontal: space.s, borderRadius: radius.capsule, backgroundColor: colors.surfaceStrong }}>
      <Icon name={icon} md={md} size={10} color={colors.secondaryLabel} />
      <Text variant="caption2" color="secondaryLabel" numberOfLines={1}>{children}</Text>
    </View>
  )
}

// Category on top, amount under it: the pane is too narrow to fit both on one line.
function ResultRow({ cat, amount, income }) {
  const colors = useColors()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: ROW }}>
      <ColorTile color={cat.color} size={24} icon={cat.icon} iconSize={13} ink={cat.ink} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="caption2" color="secondaryLabel" numberOfLines={1}>{cat.name}</Text>
        <Text variant="caption" weight="bold" style={{ color: income ? colors.income : colors.expense, fontVariant: ['tabular-nums'] }}>{amount}</Text>
      </View>
    </View>
  )
}

function ReceiptPreview({ p }) {
  const colors = useColors()
  const groceries = useCat('groceries')
  return (
    <View style={{ flexDirection: 'row', gap: space.s }}>
      <PreviewPane label={p.receiptIn}>
        <View style={{ gap: 1 }}>
          <RNText style={mono({ color: colors.label, fontWeight: '700' })}>OXXO</RNText>
          <MonoRow left={p.milk} right="32.00" />
          <MonoRow left={p.bread} right="54.50" />
          {/* A one-sided dashed border doesn't render on iOS, so the tear line is drawn as text. */}
          <RNText style={mono({ color: colors.tertiaryLabel, lineHeight: 12 })} numberOfLines={1} ellipsizeMode="clip">{'- '.repeat(40)}</RNText>
          <MonoRow left={p.total} right="86.50" strong />
        </View>
      </PreviewPane>
      <PreviewArrow />
      <PreviewPane label={p.out}>
        <View style={{ flex: 1, justifyContent: 'center', gap: space.s }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <ColorTile color={groceries.color} size={30} icon={groceries.icon} iconSize={15} ink={groceries.ink} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="footnote" weight="bold" numberOfLines={1}>Oxxo</Text>
              <Text variant="footnote" weight="bold" style={{ color: colors.expense, fontVariant: ['tabular-nums'] }}>-$86.50</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
            <PreviewChip icon="square.grid.2x2" md="category">{groceries.name}</PreviewChip>
            <PreviewChip icon="calendar" md="event">{p.today}</PreviewChip>
          </View>
        </View>
      </PreviewPane>
    </View>
  )
}

function BankPreview({ p }) {
  const groceries = useCat('groceries')
  const salary = useCat('salary')
  const transport = useCat('transport')
  return (
    <View style={{ flexDirection: 'row', gap: space.s }}>
      <PreviewPane label={p.bankIn}>
        <View style={{ gap: 5 }}>
          <MonoRow tall left="OXXO" right="-86.50" />
          <MonoRow tall left={p.payroll} right="12,000.00" />
          <MonoRow tall left="UBER" right="-142.00" />
        </View>
      </PreviewPane>
      <PreviewArrow />
      <PreviewPane label={p.outMany}>
        <View style={{ gap: 5 }}>
          <ResultRow cat={groceries} amount="-$86.50" />
          <ResultRow cat={salary} amount="+$12,000.00" income />
          <ResultRow cat={transport} amount="-$142.00" />
        </View>
      </PreviewPane>
    </View>
  )
}

// ─── Bank sign help ──────────────────────────────────────────────────────────
// What "-" means on a statement, as two side-by-side cases instead of one long alert.

function SignCase({ tile, title, body, examples, action, on }) {
  const colors = useColors()
  return (
    <View style={{ gap: space.m, padding: space.l, borderRadius: radius.xl, borderCurve: 'continuous', backgroundColor: colors.surface }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        {tile}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="headline">{title}</Text>
          <Text variant="subhead" color="secondaryLabel">{body}</Text>
        </View>
      </View>
      <View>
        {examples.map(([amount, meaning, dot]) => (
          <View key={amount} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 40, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator }}>
            <Text variant="body" weight="medium" style={{ flex: 1, fontVariant: ['tabular-nums'] }}>{amount}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 7, height: 7, borderRadius: 2, backgroundColor: dot }} />
              <Text variant="subhead" color="secondaryLabel">{meaning}</Text>
            </View>
          </View>
        ))}
      </View>
      <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: space.m, borderRadius: radius.capsule, backgroundColor: on ? colors.tintWash : colors.surfaceStrong }}>
        <Icon name="switch.2" md={on ? 'toggle_on' : 'toggle_off'} size={13} color={on ? colors.tint : colors.secondaryLabel} />
        <Text variant="footnote" weight="bold" style={{ color: on ? colors.tint : colors.secondaryLabel }}>{action}</Text>
      </View>
    </View>
  )
}

function BankSignHelp({ visible, onClose, strings }) {
  const colors = useColors()
  const h = strings.bankHelp
  return (
    <Sheet visible={visible} onClose={onClose} title={strings.bankHelpTitle} footer={<Button title={strings.helpCloseBtn} onPress={onClose} />}>
      <Text variant="subhead" color="secondaryLabel">{h.intro}</Text>
      <SignCase
        on
        tile={<ColorTile color={accountSpectrum[0]} size={40} icon="bank" iconSize={19} />}
        title={h.debitTitle}
        body={h.debitBody}
        examples={[
          ['$ -450.00', h.expense, colors.expenseFill],
          ['$ 1,200.00', h.income, colors.incomeFill],
        ]}
        action={h.debitAction}
      />
      <SignCase
        tile={<ColorTile color={creditSpectrum[0]} size={40} icon="credit-card" iconSize={19} ink={colors.onTint} />}
        title={h.creditTitle}
        body={h.creditBody}
        examples={[
          ['$ 450.00', h.expense, colors.expenseFill],
          ['$ -32,557.24', h.payment, creditSpectrum[0]],
        ]}
        action={h.creditAction}
      />
    </Sheet>
  )
}

// ─── Screen ──────────────────────────────────────────────────────────────────

export default function IATransactionsScreen() {
  // Clear of a side tab bar; a centered column on a window wider than a phone (the gutter stays inside)
  const layout = useWindowLayout()
  const sides = layout.pad(MAX_WIDTH.column, 0)
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const strings = useTranslation().iaTransactionsScreen
  const lang = useLanguage()
  const { isRecording, isLoading: voiceIsLoading, meteringDb, startRecording, stopAndParse, cancelRecording } = useVoiceTransaction()
  const { isLoading: imageIsLoading, parseFromCamera, parseFromGallery, parseFromDocument } = useImageTransaction()
  const { isLoading: bankIsLoading, pickAndParse } = useBankScreenshot()
  const { data: accounts = [] } = useAccounts()
  // A Pro feature asks for Pro before recording or reading a file, when plans are enforced
  const { gate, needsPro } = useSubscription()
  // `mode`: the tab to open on (voice | receipt | bank), e.g. "Importa un estado de cuenta"
  const { mode } = useLocalSearchParams()

  const isLoading = voiceIsLoading || imageIsLoading || bankIsLoading
  const screenState = isLoading ? 'processing' : isRecording ? 'recording' : 'idle'

  const [activeTab, setActiveTab] = useState(() => (TABS.includes(mode) ? mode : 'voice'))
  const [bankAccount, setBankAccount] = useState(null)
  const [bankNegativeSign, setBankNegativeSign] = useState(false)
  const [isBankAccountModalVisible, setIsBankAccountModalVisible] = useState(false)
  const [isBankHelpVisible, setIsBankHelpVisible] = useState(false)

  // Rotating loading copy while processing
  const [loadingMsgIndex, setLoadingMsgIndex] = useState(() => Math.floor(Math.random() * strings.loadingMsgs.length))
  useEffect(() => {
    if (!isLoading) return
    const id = setInterval(() => {
      setLoadingMsgIndex((i) => {
        const n = strings.loadingMsgs.length
        if (n <= 1) return 0
        let next = i
        while (next === i) next = Math.floor(Math.random() * n)
        return next
      })
    }, 2200)
    return () => clearInterval(id)
  }, [isLoading, strings.loadingMsgs.length])

  // ── Handlers ──────────────────────────────────────────────────────────────
  const navigateWithResult = (result) => {
    const params = {
      typeTrans: result.type,
      prefillAmount: result.amount != null ? String(result.amount) : undefined,
      prefillAccountId: result.idAccount ?? undefined,
      prefillGlobalCategoryId: result.globalCategoryId ?? undefined,
      prefillCustomCategoryId: result.customCategoryId ?? undefined,
      prefillDescription: result.description ?? undefined,
      prefillDate: result.date ?? undefined,
      prefillTranscript: result.transcript ?? undefined,
    }
    Object.keys(params).forEach((k) => params[k] === undefined && delete params[k])
    haptics.success()
    router.replace({ pathname: '/transaction', params })
  }

  const fail = (title, message) => {
    haptics.error()
    showAlert(title, message)
  }

  const handleOrbPress = async () => {
    if (screenState === 'processing') return

    if (screenState === 'idle') {
      if (gate('voice')) return
      try {
        haptics.medium()
        await startRecording()
      } catch (e) {
        fail('Error', e.message ?? strings.errorStartRecording)
      }
      return
    }

    try {
      haptics.rigid()
      const result = await stopAndParse()
      if (!result) {
        fail(strings.errorProcessing, strings.alertNoResponse)
        return
      }
      navigateWithResult(result)
    } catch (e) {
      if (handlePlanError(e, lang, 'voice')) return
      fail(strings.errorProcessing, e.message ?? strings.errorGeneric)
    }
  }

  const mapPermissionError = (msg) => {
    if (msg === 'camera_permission_denied') return strings.errorPermissionCamera
    if (msg === 'gallery_permission_denied') return strings.errorPermissionGallery
    if (msg === 'pdf_locked') return strings.bankPdfLocked
    if (msg === 'pdf_too_long') return strings.bankPdfTooLong
    if (msg === 'pdf_too_big') return strings.bankPdfTooBig
    if (msg === 'pdf_unreadable') return strings.bankPdfUnreadable
    return strings.errorGeneric
  }

  const runImage = (parse, mapError = mapPermissionError) => async () => {
    if (gate('photo')) return
    try {
      const result = await parse()
      if (result) navigateWithResult(result)
    } catch (e) {
      if (handlePlanError(e, lang, 'photo')) return
      fail(strings.errorProcessing, mapError(e.message))
    }
  }

  const handleBank = async (source) => {
    // Without Pro, what the import does comes before picking the account it goes to
    if (gate('pdf')) return
    if (!bankAccount) return
    try {
      const result = await pickAndParse(source, bankNegativeSign)
      if (!result) return
      if (!result.transactions?.length) {
        fail(strings.errorProcessing, strings.bankNoTransactions)
        return
      }
      haptics.success()
      router.push({
        pathname: '/batch-review',
        params: { transactionsKey: stash({ rows: result.transactions, statement: result.statement ?? null }), accountId: String(bankAccount.id), accountName: bankAccount.name },
      })
    } catch (e) {
      if (handlePlanError(e, lang, 'pdf')) return
      fail(strings.errorProcessing, mapPermissionError(e.message))
    }
  }

  const subtitle =
    screenState === 'processing'
      ? strings.subtitleProcessing
      : screenState === 'recording'
      ? strings.subtitleRecording
      : activeTab === 'receipt'
      ? strings.subtitleReceipt
      : activeTab === 'bank'
      ? strings.subtitleBank
      : strings.subtitleIdle

  const miniOrb = screenState === 'idle' && activeTab !== 'voice'
  const description = activeTab === 'voice' ? strings.descVoice : activeTab === 'receipt' ? strings.descReceipt : strings.descBank
  const example = activeTab === 'voice' ? strings.exampleVoice : activeTab === 'receipt' ? strings.exampleReceipt : strings.exampleBank

  return (
    <View onLayout={layout.measure} style={[{ flex: 1, paddingTop: insets.top + space.s, paddingBottom: insets.bottom + space.l, ...sides }, screenBackground()]}>
      <StatusBar style={colors.scheme === 'light' ? 'dark' : 'light'} />

      {/* Top bar */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: gutter }}>
        <GlassIconButton icon="xmark" md="close" accessibilityLabel="Close" onPress={() => router.back()} />
      </View>

      {/* Brand header */}
      <View style={{ alignItems: 'center', gap: space.s, paddingHorizontal: gutter, paddingTop: space.m }}>
        {/* Off the voice tab the orb shrinks up beside the name, so ExpensAI stays present without
            competing with the capture buttons. Only one orb is ever on screen. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          {miniOrb ? (
            <Animated.View entering={ZoomIn.duration(320).easing(Easing.out(Easing.cubic))} exiting={ZoomOut.duration(200)}>
              <LiquidOrb size={36} />
            </Animated.View>
          ) : null}
          <Animated.View layout={LinearTransition.duration(280).easing(Easing.out(Easing.cubic))}>
            <Wordmark ai size={30} />
          </Animated.View>
        </View>
        <Animated.View key={subtitle} entering={FadeIn.duration(220)}>
          <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>{subtitle}</Text>
        </Animated.View>
      </View>

      {/* Mode selector */}
      <View style={{ paddingHorizontal: gutter, paddingTop: space.xl, opacity: screenState === 'idle' ? 1 : 0.4 }} pointerEvents={screenState === 'idle' ? 'auto' : 'none'}>
        <ModeSwitcher
          tabs={TABS}
          labels={[strings.tabVoice, strings.tabReceipt, strings.tabBank]}
          active={activeTab}
          onChange={setActiveTab}
        />
      </View>

      {/* Mode description */}
      {screenState === 'idle' ? (
        <Animated.View key={activeTab} entering={FadeInDown.duration(260)} style={{ paddingHorizontal: gutter + space.s, paddingTop: space.l, gap: 6 }}>
          <Text variant="callout" color="secondaryLabel" style={{ textAlign: 'center' }}>{description}</Text>
          {/* Voice keeps a spoken example; receipt and bank show what goes in and what comes out. */}
          {activeTab === 'voice' ? (
            <Text variant="subhead" style={{ textAlign: 'center', color: colors.highlight, fontStyle: 'italic' }}>{example}</Text>
          ) : (
            <View style={{ paddingTop: space.m, marginHorizontal: -space.s }}>
              {activeTab === 'receipt' ? <ReceiptPreview p={strings.preview} /> : <BankPreview p={strings.preview} />}
            </View>
          )}
        </Animated.View>
      ) : null}

      {/* Body */}
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {activeTab === 'voice' || screenState === 'processing' ? (
          <View style={{ alignItems: 'center', gap: space.l }}>
            <VoiceOrb state={screenState} meteringDb={meteringDb} onPress={handleOrbPress} />
            {screenState === 'processing' ? (
              <Animated.View key={loadingMsgIndex} entering={FadeInDown.duration(320)} exiting={FadeOut.duration(150)} style={{ paddingHorizontal: gutter * 2, minHeight: 44 }}>
                <Text variant="callout" style={{ textAlign: 'center', fontStyle: 'italic' }}>{strings.loadingMsgs[loadingMsgIndex]}</Text>
              </Animated.View>
            ) : (
              <View style={{ alignItems: 'center', gap: space.m, minHeight: 44 }}>
                <Text variant="subhead" color="tertiaryLabel" style={{ textAlign: 'center' }}>
                  {screenState === 'recording' ? strings.hintRecording : strings.hintIdle}
                </Text>
                {screenState === 'recording' ? (
                  <Animated.View entering={FadeIn}>
                    <HapticPressable haptic="light" onPress={() => cancelRecording()}>
                      <Glass radius={radius.capsule} interactive style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: space.l }}>
                        <Icon name="arrow.counterclockwise" md="restart_alt" size={14} color={colors.label} />
                        <Text variant="subhead" weight="medium">{strings.retryBtn}</Text>
                      </Glass>
                    </HapticPressable>
                  </Animated.View>
                ) : null}
              </View>
            )}
          </View>
        ) : null}

        {activeTab === 'receipt' && screenState === 'idle' ? (
          <Animated.View entering={FadeInDown.duration(260).easing(Easing.out(Easing.cubic))} style={{ flexDirection: 'row', gap: space.m, paddingHorizontal: gutter }}>
            <SourceTile icon="camera.fill" md="photo_camera" label={strings.sourceCamera} onPress={runImage(parseFromCamera)} />
            <SourceTile icon="photo.on.rectangle" md="image" label={strings.sourceGallery} onPress={runImage(parseFromGallery)} />
            <SourceTile icon="doc.richtext" md="picture_as_pdf" label={strings.sourceDocument} onPress={runImage(parseFromDocument, (m) => m ?? strings.errorGeneric)} />
          </Animated.View>
        ) : null}

        {activeTab === 'bank' && screenState === 'idle' ? (
          <Animated.View entering={FadeInDown.duration(260).easing(Easing.out(Easing.cubic))} style={{ paddingHorizontal: gutter, gap: space.m }}>
            <Glass radius={radius.xxl} style={{ paddingHorizontal: space.xl }}>
              <HapticPressable haptic="light" pressScale={0.98} onPress={() => setIsBankAccountModalVisible(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
                {bankAccount ? (
                  <AccountTile color={accountColorMap(accounts).get(bankAccount.id) ?? colors.surfaceStrong} size={36} icon={bankAccount.icon} iconSize={17} ink={accountInk(bankAccount)} />
                ) : (
                  <ColorTile color={colors.surfaceStrong} size={36}>
                    <Icon name="building.columns" md="account_balance" size={17} color={colors.secondaryLabel} />
                  </ColorTile>
                )}
                <View style={{ flex: 1, gap: 1 }}>
                  <Text variant="caption" color="secondaryLabel">{strings.bankSelectAccount}</Text>
                  <Text variant="body" weight="medium" numberOfLines={1} color={bankAccount ? 'label' : 'tertiaryLabel'}>
                    {bankAccount?.name ?? strings.bankSelectAccountPlaceholder}
                  </Text>
                </View>
                <Icon name="chevron.up.chevron.down" md="unfold_more" size={14} color={colors.tertiaryLabel} />
              </HapticPressable>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 48 }} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
                <ColorTile color={colors.warning} size={36}>
                  <Icon name="minus.forwardslash.plus" md="exposure" size={16} color={inkOn(colors.warning)} />
                </ColorTile>
                <Text variant="subhead" style={{ flex: 1 }}>{strings.bankNegativeToggle}</Text>
                <HapticPressable haptic="light" hitSlop={8} onPress={() => setIsBankHelpVisible(true)}>
                  <Icon name="questionmark.circle" md="help" size={20} color={colors.secondaryLabel} />
                </HapticPressable>
                <Toggle value={bankNegativeSign} onValueChange={setBankNegativeSign} accessibilityLabel={strings.bankNegativeToggle} />
              </View>
            </Glass>

            <View style={{ flexDirection: 'row', gap: space.m, opacity: bankAccount || needsPro ? 1 : 0.4 }}>
              <SourceTile icon="camera.fill" md="photo_camera" label={strings.bankTakePhoto} onPress={() => handleBank('camera')} disabled={!bankAccount && !needsPro} />
              <SourceTile icon="photo.on.rectangle" md="image" label={strings.bankUpload} onPress={() => handleBank('gallery')} disabled={!bankAccount && !needsPro} />
              <SourceTile icon="doc.richtext" md="picture_as_pdf" label={strings.bankPdf} onPress={() => handleBank('pdf')} disabled={!bankAccount && !needsPro} />
            </View>
          </Animated.View>
        ) : null}
      </View>

      <ModalSelect
        modalVisible={isBankAccountModalVisible}
        setModalVisible={setIsBankAccountModalVisible}
        data={accounts}
        selectedValue={bankAccount ?? {}}
        handleSelectedModal={(acc) => {
          setBankAccount(acc)
          // Debit accounts usually mark expenses with "-" (toggle ON); credit cards mark payments with "-" (OFF)
          setBankNegativeSign(!acc.isCC)
        }}
      />
      {/* The credits left, while nothing is going on (never mid-recording or mid-reading) */}
      <CreditMeter hidden={screenState !== 'idle'} compact style={{ paddingHorizontal: gutter, paddingTop: space.m }} />

      <BankSignHelp visible={isBankHelpVisible} onClose={() => setIsBankHelpVisible(false)} strings={strings} />
    </View>
  )
}
