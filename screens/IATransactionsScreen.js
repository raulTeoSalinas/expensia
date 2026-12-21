import { useEffect, useState } from 'react'
import { Alert, Switch, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { router } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import SegmentedControl from '@expo/ui/community/segmented-control'
import Text from '@components/Text'
import Wordmark from '@components/Wordmark'
import ModalSelect from '@components/ModalSelect'
import { Glass, GlassIconButton, HapticPressable, Icon, IconBadge, MappedIcon, screenBackground } from '@components/ui'
import { stash } from '@utils/routeHandoff'
import haptics from '@utils/haptics'
import { useVoiceTransaction } from '@hooks/useVoiceTransaction'
import { useImageTransaction } from '@hooks/useImageTransaction'
import { useBankScreenshot } from '@hooks/useBankScreenshot'
import { useAccounts } from '@hooks/queries'
import { useTranslation } from '@hooks/useTranslation'
import { brandGradient, colors, expenseGradient } from '@theme/colors'
import { gutter, radius, space } from '@theme/tokens'

const ORB = 132
const TABS = ['voice', 'receipt', 'bank']

// ─── Voice orb ───────────────────────────────────────────────────────────────

function VoiceOrb({ state, meteringDb, onPress }) {
  const level = useSharedValue(0) // 0..1 voice volume
  const breath = useSharedValue(0) // 0..1 "thinking" pulse

  useEffect(() => {
    if (state !== 'recording') {
      level.value = withSpring(0, { damping: 16, stiffness: 140 })
      return
    }
    // meteringDb ranges -160 (silence) to 0 (max); use a tighter band for a stronger response
    const normalized = Math.max(0, Math.min(1, (meteringDb + 50) / 50))
    level.value = withSpring(normalized, { damping: 12, stiffness: 220, mass: 0.6 })
  }, [meteringDb, state, level])

  useEffect(() => {
    if (state === 'processing') {
      breath.value = 0
      breath.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true)
    } else {
      breath.value = withTiming(0, { duration: 400 })
    }
  }, [state, breath])

  const orbStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + level.value * 0.1 - breath.value * 0.04 }],
  }))
  const innerRing = useAnimatedStyle(() => ({
    opacity: 0.12 + level.value * 0.45,
    transform: [{ scale: 1 + level.value * 0.85 }],
  }))
  const outerRing = useAnimatedStyle(() => ({
    opacity: level.value * 0.55,
    transform: [{ scale: 1.15 + level.value * 1.3 }],
  }))
  const glow = useAnimatedStyle(() => ({
    opacity: state === 'processing' ? interpolate(breath.value, [0, 1], [0.5, 0.15]) : 0.25,
    transform: [{ scale: interpolate(breath.value, [0, 1], [1.1, 1.45]) }],
  }))

  const recording = state === 'recording'
  const processing = state === 'processing'

  return (
    // Rings grow past this box on purpose (nothing clips them); the box only reserves layout space
    <View style={{ width: ORB * 1.7, height: ORB * 1.7, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        pointerEvents="none"
        style={[
          { position: 'absolute', width: ORB, height: ORB, borderRadius: ORB / 2, backgroundColor: recording ? colors.expenseStrong : colors.tint },
          glow,
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', width: ORB, height: ORB, borderRadius: ORB / 2, borderWidth: 2, borderColor: recording ? colors.expense : colors.tint }, outerRing]}
      />
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: ORB, height: ORB, borderRadius: ORB / 2, backgroundColor: recording ? colors.expenseStrong : colors.incomeStrong }, innerRing]} />

      <HapticPressable haptic="none" pressScale={0.92} disabled={processing} onPress={onPress} accessibilityLabel="Record">
        <Animated.View
          style={[
            {
              width: ORB,
              height: ORB,
              borderRadius: ORB / 2,
              alignItems: 'center',
              justifyContent: 'center',
              experimental_backgroundImage: processing ? undefined : recording
                ? expenseGradient
                : brandGradient,
              backgroundColor: processing ? colors.surfaceSolid : undefined,
              borderWidth: processing ? 2 : 0,
              borderColor: colors.tint,
              boxShadow: `0 0 36px ${recording ? colors.expenseGlow : colors.tintGlow}`,
            },
            orbStyle,
          ]}
        >
          <Icon
            name={recording ? 'stop.fill' : processing ? 'ellipsis' : 'mic.fill'}
            md={recording ? 'stop' : processing ? 'more_horiz' : 'mic'}
            size={46}
            color={processing ? colors.tint : colors.onTint}
            weight="semibold"
          />
        </Animated.View>
      </HapticPressable>
    </View>
  )
}

// ─── Source tiles (camera / gallery / pdf) ──────────────────────────────────

function SourceTile({ icon, md, label, onPress, disabled }) {
  return (
    <HapticPressable haptic="light" pressScale={0.94} onPress={onPress} disabled={disabled} style={{ flex: 1 }}>
      <Glass radius={radius.l} interactive style={{ alignItems: 'center', justifyContent: 'center', gap: space.s, paddingVertical: space.xl }}>
        <IconBadge color={colors.highlight} size={48}>
          <Icon name={icon} md={md} size={22} color={colors.highlight} />
        </IconBadge>
        <Text variant="footnote" weight="medium" style={{ textAlign: 'center' }}>{label}</Text>
      </Glass>
    </HapticPressable>
  )
}

// ─── Screen ──────────────────────────────────────────────────────────────────

export default function IATransactionsScreen() {
  const insets = useSafeAreaInsets()
  const strings = useTranslation().iaTransactionsScreen
  const { isRecording, isLoading: voiceIsLoading, meteringDb, startRecording, stopAndParse, cancelRecording } = useVoiceTransaction()
  const { isLoading: imageIsLoading, parseFromCamera, parseFromGallery, parseFromDocument } = useImageTransaction()
  const { isLoading: bankIsLoading, pickAndParse } = useBankScreenshot()
  const { data: accounts = [] } = useAccounts()

  const isLoading = voiceIsLoading || imageIsLoading || bankIsLoading
  const screenState = isLoading ? 'processing' : isRecording ? 'recording' : 'idle'

  const [activeTab, setActiveTab] = useState('voice')
  const [bankAccount, setBankAccount] = useState(null)
  const [bankNegativeSign, setBankNegativeSign] = useState(false)
  const [isBankAccountModalVisible, setIsBankAccountModalVisible] = useState(false)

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
    Alert.alert(title, message)
  }

  const handleOrbPress = async () => {
    if (screenState === 'processing') return

    if (screenState === 'idle') {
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
      fail(strings.errorProcessing, e.message ?? strings.errorGeneric)
    }
  }

  const mapPermissionError = (msg) => {
    if (msg === 'camera_permission_denied') return strings.errorPermissionCamera
    if (msg === 'gallery_permission_denied') return strings.errorPermissionGallery
    return strings.errorGeneric
  }

  const runImage = (parse, mapError = mapPermissionError) => async () => {
    try {
      const result = await parse()
      if (result) navigateWithResult(result)
    } catch (e) {
      fail(strings.errorProcessing, mapError(e.message))
    }
  }

  const handleBank = async (source) => {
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
        params: { transactionsKey: stash(result.transactions), accountId: String(bankAccount.id), accountName: bankAccount.name },
      })
    } catch (e) {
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

  const description = activeTab === 'voice' ? strings.descVoice : activeTab === 'receipt' ? strings.descReceipt : strings.descBank
  const example = activeTab === 'voice' ? strings.exampleVoice : activeTab === 'receipt' ? strings.exampleReceipt : strings.exampleBank

  return (
    <View style={[{ flex: 1, paddingTop: insets.top + space.s, paddingBottom: insets.bottom + space.l }, screenBackground]}>
      <StatusBar style="light" />

      {/* Top bar */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: gutter }}>
        <GlassIconButton icon="xmark" md="close" accessibilityLabel="Close" onPress={() => router.back()} />
      </View>

      {/* Brand header */}
      <View style={{ alignItems: 'center', gap: space.s, paddingHorizontal: gutter, paddingTop: space.m }}>
        <Wordmark ai size={30} />
        <Animated.View key={subtitle} entering={FadeIn.duration(220)}>
          <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>{subtitle}</Text>
        </Animated.View>
      </View>

      {/* Mode selector */}
      <View style={{ paddingHorizontal: gutter, paddingTop: space.xl, opacity: screenState === 'idle' ? 1 : 0.4 }} pointerEvents={screenState === 'idle' ? 'auto' : 'none'}>
        <SegmentedControl
          values={[strings.tabVoice, strings.tabReceipt, strings.tabBank]}
          selectedIndex={TABS.indexOf(activeTab)}
          onChange={(e) => {
            haptics.selection()
            setActiveTab(TABS[e.nativeEvent.selectedSegmentIndex])
          }}
          style={{ height: 34 }}
        />
      </View>

      {/* Mode description */}
      {screenState === 'idle' ? (
        <Animated.View key={activeTab} entering={FadeInDown.duration(260)} style={{ paddingHorizontal: gutter + space.s, paddingTop: space.l, gap: 6 }}>
          <Text variant="callout" color="secondaryLabel" style={{ textAlign: 'center' }}>{description}</Text>
          <Text variant="subhead" style={{ textAlign: 'center', color: colors.highlight, fontStyle: 'italic' }}>{example}</Text>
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
          <Animated.View entering={FadeInDown.springify().damping(18)} style={{ flexDirection: 'row', gap: space.m, paddingHorizontal: gutter }}>
            <SourceTile icon="camera.fill" md="photo_camera" label={strings.sourceCamera} onPress={runImage(parseFromCamera)} />
            <SourceTile icon="photo.on.rectangle" md="image" label={strings.sourceGallery} onPress={runImage(parseFromGallery)} />
            <SourceTile icon="doc.richtext" md="picture_as_pdf" label={strings.sourceDocument} onPress={runImage(parseFromDocument, (m) => m ?? strings.errorGeneric)} />
          </Animated.View>
        ) : null}

        {activeTab === 'bank' && screenState === 'idle' ? (
          <Animated.View entering={FadeInDown.springify().damping(18)} style={{ paddingHorizontal: gutter, gap: space.m }}>
            <Glass radius={radius.l} style={{ paddingHorizontal: space.l }}>
              <HapticPressable haptic="light" pressScale={0.98} onPress={() => setIsBankAccountModalVisible(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
                <IconBadge color={colors.highlight} size={36}>
                  {bankAccount ? <MappedIcon name={bankAccount.icon} size={17} color={colors.highlight} /> : <Icon name="building.columns" md="account_balance" size={17} color={colors.highlight} />}
                </IconBadge>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text variant="caption" color="secondaryLabel">{strings.bankSelectAccount}</Text>
                  <Text variant="body" weight="medium" numberOfLines={1} color={bankAccount ? 'label' : 'tertiaryLabel'}>
                    {bankAccount?.name ?? strings.bankSelectAccountPlaceholder}
                  </Text>
                </View>
                <Icon name="chevron.up.chevron.down" md="unfold_more" size={14} color={colors.tertiaryLabel} />
              </HapticPressable>
              <View style={{ height: 1, backgroundColor: colors.separator, marginLeft: 48 }} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
                <IconBadge color={colors.warning} size={36}>
                  <Icon name="minus.forwardslash.plus" md="exposure" size={16} color={colors.warning} />
                </IconBadge>
                <Text variant="subhead" style={{ flex: 1 }}>{strings.bankNegativeToggle}</Text>
                <HapticPressable haptic="light" hitSlop={8} onPress={() => Alert.alert(strings.bankHelpTitle, strings.bankHelpBody, [{ text: strings.helpCloseBtn }])}>
                  <Icon name="questionmark.circle" md="help" size={20} color={colors.secondaryLabel} />
                </HapticPressable>
                <Switch
                  value={bankNegativeSign}
                  onValueChange={(v) => {
                    haptics.selection()
                    setBankNegativeSign(v)
                  }}
                  trackColor={{ true: colors.tint }}
                />
              </View>
            </Glass>

            <View style={{ flexDirection: 'row', gap: space.m, opacity: bankAccount ? 1 : 0.4 }}>
              <SourceTile icon="camera.fill" md="photo_camera" label={strings.bankTakePhoto} onPress={() => handleBank('camera')} disabled={!bankAccount} />
              <SourceTile icon="square.and.arrow.up" md="upload" label={strings.bankUpload} onPress={() => handleBank('gallery')} disabled={!bankAccount} />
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
    </View>
  )
}
