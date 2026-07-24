import { useEffect, useRef, useState } from 'react'
import {
    Alert,
    Animated,
    Easing,
    Modal,
    StatusBar,
    StyleSheet,
    Switch,
    TouchableOpacity,
    View,
    Image,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, CommonActions } from '@react-navigation/native'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import Text from '@components/Text'
import GradientText from '@components/TextGradient'
import ModalSelect from '@components/ModalSelect'
import Colors from '@constants/colors'
import { closeFabContainerStyle, closeFabIconStyle } from '@utils/closeFabLayout'
import { useVoiceTransaction } from '@hooks/useVoiceTransaction'
import { useImageTransaction } from '@hooks/useImageTransaction'
import { useBankScreenshot } from '@hooks/useBankScreenshot'
import { useAccounts } from '@hooks/queries'
import { useTranslation } from '@hooks/useTranslation'

// idle | recording | processing

export default function IATransactionsScreen() {
    const insets = useSafeAreaInsets()
    const navigation = useNavigation()
    const strings = useTranslation().iaTransactionsScreen
    const { isRecording, isLoading: voiceIsLoading, meteringDb, startRecording, stopAndParse, cancelRecording } =
        useVoiceTransaction()
    const { isLoading: imageIsLoading, parseFromCamera, parseFromGallery, parseFromDocument } =
        useImageTransaction()
    const { isLoading: bankIsLoading, pickAndParse } = useBankScreenshot()
    const { data: accounts = [] } = useAccounts()

    const isLoading = voiceIsLoading || imageIsLoading || bankIsLoading

    // ── Tabs: voice | receipt | bank ──────────────────────────────────────────
    const [activeTab, setActiveTab] = useState('voice')
    const [bankAccount, setBankAccount] = useState(null)
    const [bankNegativeSign, setBankNegativeSign] = useState(false)
    const [isBankHelpVisible, setIsBankHelpVisible] = useState(false)
    const [isBankAccountModalVisible, setIsBankAccountModalVisible] = useState(false)

    // Derived UI state for this screen
    const screenState = isLoading
        ? 'processing'
        : isRecording
        ? 'recording'
        : 'idle'


    // ── Rotating loading copy while processing ─────────────────────────────────
    const randomIndex = (length, exclude) => {
        if (length <= 1) return 0
        let next = Math.floor(Math.random() * length)
        while (next === exclude) {
            next = Math.floor(Math.random() * length)
        }
        return next
    }

    const [loadingMsgIndex, setLoadingMsgIndex] = useState(() =>
        randomIndex(strings.loadingMsgs.length, -1)
    )
    const loadingMsgOpacity = useRef(new Animated.Value(1)).current
    const loadingMsgTranslateY = useRef(new Animated.Value(0)).current

    useEffect(() => {
        StatusBar.setBarStyle('light-content')
        return () => {
            StatusBar.setBarStyle('dark-content')
        }
    }, [])

    useEffect(() => {
        if (!isLoading) return
        const id = setInterval(() => {
            setLoadingMsgIndex((i) => randomIndex(strings.loadingMsgs.length, i))
        }, 2200)
        return () => clearInterval(id)
    }, [isLoading, strings.loadingMsgs.length])

    useEffect(() => {
        if (!isLoading) return
        loadingMsgOpacity.setValue(0)
        loadingMsgTranslateY.setValue(6)
        Animated.parallel([
            Animated.timing(loadingMsgOpacity, {
                toValue: 1,
                duration: 380,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }),
            Animated.timing(loadingMsgTranslateY, {
                toValue: 0,
                duration: 380,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }),
        ]).start()
    }, [isLoading, loadingMsgIndex, loadingMsgOpacity, loadingMsgTranslateY])

    // ── Animations ───────────────────────────────────────────────────────────
    // Main circle scale (reacts to input metering)
    const circleScale = useRef(new Animated.Value(1)).current

    // Inner ring — close glow, reacts to voice volume
    const voiceRingScale = useRef(new Animated.Value(1)).current
    const voiceRingOpacity = useRef(new Animated.Value(0)).current

    // Outer ring — wider border ring, reacts to voice volume
    const outerRingScale = useRef(new Animated.Value(1)).current
    const outerRingOpacity = useRef(new Animated.Value(0)).current

    // ── "Thinking" glow while processing ────────────────────────────────────
    // Single Animated.Value oscillating 0→1→0 to avoid the one-frame glitch
    // from Animated.loop with nested sequence + parallel.
    // Initial value -1 = invisible (outside the useful inputRange)
    const processingBreath = useRef(new Animated.Value(-1)).current
    const processingLoopRef = useRef(null)
    const processingActiveRef = useRef(false)

    const runBreathCycle = () => {
        if (!processingActiveRef.current) return
        Animated.sequence([
            Animated.timing(processingBreath, {
                toValue: 1,
                duration: 850,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
            }),
            Animated.timing(processingBreath, {
                toValue: 0,
                duration: 850,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
            }),
        ]).start(({ finished }) => {
            if (finished) runBreathCycle()
        })
    }

    useEffect(() => {
        if (screenState === 'processing') {
            processingActiveRef.current = true
            processingBreath.setValue(0)
            runBreathCycle()
        } else {
            processingActiveRef.current = false
            processingBreath.stopAnimation()
            Animated.timing(processingBreath, {
                toValue: -1,
                duration: 600,
                easing: Easing.out(Easing.quad),
                useNativeDriver: true,
            }).start()
        }
        return () => {
            processingActiveRef.current = false
            processingBreath.stopAnimation()
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [screenState])

    // ── Rings and circle react to voice metering ─────────────────────────────
    useEffect(() => {
        if (!isRecording) {
            // Collapse everything when not recording
            Animated.parallel([
                Animated.spring(circleScale, { toValue: 1, useNativeDriver: true }),
                Animated.timing(voiceRingOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
                Animated.spring(voiceRingScale, { toValue: 1, useNativeDriver: true }),
                Animated.timing(outerRingOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
                Animated.spring(outerRingScale, { toValue: 1, useNativeDriver: true }),
            ]).start()
            return
        }

        // meteringDb ranges -160 (silence) to 0 (max) — tighter band for stronger response
        const normalized = Math.max(0, Math.min(1, (meteringDb + 50) / 50))

        // Main circle: subtle pulse
        Animated.spring(circleScale, {
            toValue: 1 + normalized * 0.1,
            speed: 60,
            bounciness: 4,
            useNativeDriver: true,
        }).start()

        // Inner ring: close glow, expands with voice
        Animated.spring(voiceRingScale, {
            toValue: 1 + normalized * 0.9,
            speed: 50,
            bounciness: 6,
            useNativeDriver: true,
        }).start()
        Animated.timing(voiceRingOpacity, {
            toValue: 0.15 + normalized * 0.45,
            duration: 60,
            useNativeDriver: true,
        }).start()

        // Outer ring: border ring, expands further with voice
        Animated.spring(outerRingScale, {
            toValue: 1 + normalized * 1.5,
            speed: 40,
            bounciness: 4,
            useNativeDriver: true,
        }).start()
        Animated.timing(outerRingOpacity, {
            toValue: normalized * 0.5,
            duration: 60,
            useNativeDriver: true,
        }).start()
    }, [meteringDb, isRecording])

    // ── Handlers ──────────────────────────────────────────────────────────────
    const navigateWithResult = (result) => {
        navigation.dispatch(state => {
            const routes = [
                ...state.routes.filter(
                    r => r.name !== 'TypeTransaction' && r.name !== 'IATransactions'
                ),
                {
                    name: 'Transaction',
                    params: {
                        typeTrans:               result.type,
                        prefillAmount:           result.amount != null ? String(result.amount) : undefined,
                        prefillAccountId:        result.idAccount ?? undefined,
                        prefillGlobalCategoryId: result.globalCategoryId ?? undefined,
                        prefillCustomCategoryId: result.customCategoryId ?? undefined,
                        prefillDescription:      result.description ?? undefined,
                        prefillDate:             result.date ?? undefined,
                        prefillTranscript:       result.transcript ?? undefined,
                    },
                },
            ]
            return CommonActions.reset({ ...state, routes, index: routes.length - 1 })
        })
    }

    const handlePress = async () => {
        if (screenState === 'processing') return

        if (screenState === 'idle') {
            try {
                await startRecording()
            } catch (e) {
                Alert.alert('Error', e.message ?? strings.errorStartRecording)
            }
            return
        }

        if (screenState === 'recording') {
            try {
                const result = await stopAndParse()
                console.log('[IATransactionsScreen] Backend response:', result)
                if (!result) {
                    Alert.alert(strings.errorProcessing, strings.alertNoResponse)
                    return
                }
                navigateWithResult(result)
            } catch (e) {
                Alert.alert(strings.errorProcessing, e.message ?? strings.errorGeneric)
            }
        }
    }

    const mapPermissionError = (msg) => {
        if (msg === 'camera_permission_denied') return strings.errorPermissionCamera
        if (msg === 'gallery_permission_denied') return strings.errorPermissionGallery
        return strings.errorGeneric
    }

    const handleCamera = async () => {
        try {
            const result = await parseFromCamera()
            console.log('[IATransactionsScreen] Backend response:', result)
            if (result) navigateWithResult(result)
        } catch (e) {
            Alert.alert(strings.errorProcessing, mapPermissionError(e.message))
        }
    }

    const handleGallery = async () => {
        try {
            const result = await parseFromGallery()
            console.log('[IATransactionsScreen] Backend response:', result)
            if (result) navigateWithResult(result)
        } catch (e) {
            Alert.alert(strings.errorProcessing, mapPermissionError(e.message))
        }
    }

    const handleDocument = async () => {
        try {
            const result = await parseFromDocument()
            console.log('[IATransactionsScreen] Backend response:', result)
            if (result) navigateWithResult(result)
        } catch (e) {
            Alert.alert(strings.errorProcessing, e.message ?? strings.errorGeneric)
        }
    }

    const handleBank = async (source) => {
        if (!bankAccount) return
        try {
            const result = await pickAndParse(source, bankNegativeSign)
            console.log('[IATransactionsScreen] Bank parse response:', result)
            if (!result) return
            if (!result.transactions?.length) {
                Alert.alert(strings.errorProcessing, strings.bankNoTransactions)
                return
            }
            navigation.navigate('BatchReview', {
                transactions: result.transactions,
                accountId: bankAccount.id,
                accountName: bankAccount.name,
            })
        } catch (e) {
            Alert.alert(strings.errorProcessing, mapPermissionError(e.message))
        }
    }

    // ── Central circle label ────────────────────────────────────────────
    const circleLabel =
        screenState === 'idle'
            ? strings.hintIdle
            : screenState === 'recording'
            ? strings.hintRecording
            : ''

    return (
        <View style={[styles.root, { paddingBottom: insets.bottom }]}>
            {/* Close */}
            <TouchableOpacity
                activeOpacity={0.7}
                style={closeFabContainerStyle(insets)}
                onPress={() => navigation.goBack()}
                hitSlop={12}
            >
                <Image
                    style={closeFabIconStyle}
                    source={require('../assets/images/icon-close.png')}
                />
            </TouchableOpacity>

            {/* Title — Expens[IA] brand logo (same as TypeTransactionScreen) */}
            <View style={[styles.header, { paddingTop: insets.top + 70 }]}>
                <View style={styles.brandRow}>
                    <Text weight="bold" color="white" style={styles.title}>Expens </Text>
                    <View style={styles.iaContainer}>
                        <GradientText style={styles.title} weight="bold">IA</GradientText>
                    </View>
                </View>
                <Text style={styles.subtitle}>
                    {screenState === 'processing'
                        ? strings.subtitleProcessing
                        : screenState === 'recording'
                        ? strings.subtitleRecording
                        : activeTab === 'receipt'
                        ? strings.subtitleReceipt
                        : activeTab === 'bank'
                        ? strings.subtitleBank
                        : strings.subtitleIdle}
                </Text>
            </View>

            {/* Tab selector — native-style underline tabs */}
            <View style={styles.tabsRow}>
                {[
                    { key: 'voice',   label: strings.tabVoice,   icon: 'microphone-outline' },
                    { key: 'receipt', label: strings.tabReceipt, icon: 'receipt-text-outline' },
                    { key: 'bank',    label: strings.tabBank,    icon: 'bank-outline' },
                ].map((tab) => (
                    <TouchableOpacity
                        key={tab.key}
                        style={[styles.tabItem, activeTab === tab.key && styles.tabItemActive]}
                        onPress={() => setActiveTab(tab.key)}
                        disabled={screenState !== 'idle'}
                        activeOpacity={0.75}
                    >
                        <MaterialCommunityIcons
                            name={tab.icon}
                            size={18}
                            color={activeTab === tab.key ? Colors.white : Colors.tabBarInactive}
                        />
                        <Text style={[styles.tabItemText, activeTab === tab.key && styles.tabItemTextActive]}>
                            {tab.label}
                        </Text>
                    </TouchableOpacity>
                ))}
            </View>

            {/* Per-tab description + usage example */}
            {screenState === 'idle' && (
                <View style={styles.tabDescCard}>
                    <Text style={styles.tabDescText}>
                        {activeTab === 'voice'
                            ? strings.descVoice
                            : activeTab === 'receipt'
                            ? strings.descReceipt
                            : strings.descBank}
                    </Text>
                    <Text style={styles.tabDescExample}>
                        {activeTab === 'voice'
                            ? strings.exampleVoice
                            : activeTab === 'receipt'
                            ? strings.exampleReceipt
                            : strings.exampleBank}
                    </Text>
                </View>
            )}

            {/* Center area — animated rings (voice tab, or any tab while processing) */}
            {(activeTab === 'voice' || screenState === 'processing') && (
            <View style={styles.center}>
                {/* Processing breath glow */}
                <Animated.View
                    style={[
                        styles.processingGlow,
                        {
                            opacity: processingBreath.interpolate({
                                inputRange: [-1, 0, 1],
                                outputRange: [0, 0.55, 0.15],
                            }),
                            transform: [{
                                scale: processingBreath.interpolate({
                                    inputRange: [-1, 0, 1],
                                    outputRange: [1, 1, 1.22],
                                }),
                            }],
                        },
                    ]}
                />

                {/* Outer border ring — expands with voice volume */}
                <Animated.View
                    style={[
                        styles.outerRing,
                        {
                            opacity: outerRingOpacity,
                            transform: [{ scale: outerRingScale }],
                        },
                    ]}
                    pointerEvents="none"
                />

                {/* Inner glow ring — expands with voice volume */}
                <Animated.View
                    style={[
                        styles.voiceRing,
                        {
                            opacity: voiceRingOpacity,
                            transform: [{ scale: voiceRingScale }],
                        },
                    ]}
                    pointerEvents="none"
                />

                {/* Main tap target */}
                <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={handlePress}
                    disabled={screenState === 'processing'}
                >
                    <Animated.View
                        style={[
                            styles.circle,
                            screenState === 'recording' && styles.circleRecording,
                            screenState === 'processing' && styles.circleProcessing,
                            { transform: [{ scale: circleScale }] },
                        ]}
                    >
                        <MaterialCommunityIcons
                            name={
                                screenState === 'recording'
                                    ? 'stop'
                                    : screenState === 'processing'
                                    ? 'dots-horizontal'
                                    : 'microphone'
                            }
                            size={48}
                            color={Colors.white}
                        />
                    </Animated.View>
                </TouchableOpacity>
            </View>
            )}

            {/* Hint label — voice tab only, just below the circle */}
            {activeTab === 'voice' && screenState !== 'processing' && (
                <View style={styles.hintRow}>
                    <Text style={styles.hintMsg}>{circleLabel}</Text>
                    {screenState === 'recording' && (
                        <TouchableOpacity
                            style={styles.retryBtn}
                            activeOpacity={0.7}
                            onPress={async () => {
                                await cancelRecording()
                            }}
                        >
                            <Text style={styles.retryBtnText}>↺  {strings.retryBtn}</Text>
                        </TouchableOpacity>
                    )}
                </View>
            )}

            {/* Receipt tab — camera / gallery / PDF sources */}
            {activeTab === 'receipt' && screenState === 'idle' && (
                <View style={styles.tabPanel}>
                    <View style={styles.sourceBar}>
                        <TouchableOpacity style={styles.sourceBtn} onPress={handleCamera} activeOpacity={0.75}>
                            <MaterialCommunityIcons name="camera-outline" size={32} color={Colors.light} />
                            <Text style={styles.sourceBtnLabel}>{strings.sourceCamera}</Text>
                        </TouchableOpacity>
                        <View style={styles.sourceDivider} />
                        <TouchableOpacity style={styles.sourceBtn} onPress={handleGallery} activeOpacity={0.75}>
                            <MaterialCommunityIcons name="image-outline" size={32} color={Colors.light} />
                            <Text style={styles.sourceBtnLabel}>{strings.sourceGallery}</Text>
                        </TouchableOpacity>
                        <View style={styles.sourceDivider} />
                        <TouchableOpacity style={styles.sourceBtn} onPress={handleDocument} activeOpacity={0.75}>
                            <MaterialCommunityIcons name="file-pdf-box" size={32} color={Colors.light} />
                            <Text style={styles.sourceBtnLabel}>{strings.sourceDocument}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            )}

            {/* Bank tab — account + negative-sign toggle + screenshot sources */}
            {activeTab === 'bank' && screenState === 'idle' && (
                <View style={styles.tabPanel}>
                    {/* Account selector */}
                    <Text style={styles.bankLabel}>{strings.bankSelectAccount}</Text>
                    <TouchableOpacity
                        style={styles.bankAccountInput}
                        activeOpacity={0.75}
                        onPress={() => setIsBankAccountModalVisible(true)}
                    >
                        <MaterialCommunityIcons
                            name={bankAccount?.icon || 'bank'}
                            size={20}
                            color={Colors.light}
                        />
                        <Text style={styles.bankAccountText} numberOfLines={1}>
                            {bankAccount?.name ?? strings.bankSelectAccountPlaceholder}
                        </Text>
                        <MaterialCommunityIcons name="chevron-down" size={20} color={Colors.light} />
                    </TouchableOpacity>

                    {/* Negative sign toggle */}
                    <View style={styles.bankToggleRow}>
                        <Text style={styles.bankToggleText}>{strings.bankNegativeToggle}</Text>
                        <TouchableOpacity
                            onPress={() => setIsBankHelpVisible(true)}
                            hitSlop={8}
                            style={styles.bankHelpBtn}
                        >
                            <Text style={styles.bankHelpBtnText}>?</Text>
                        </TouchableOpacity>
                        <Switch
                            value={bankNegativeSign}
                            onValueChange={setBankNegativeSign}
                            trackColor={{ false: Colors.knobTrack, true: Colors.secondary }}
                            thumbColor={Colors.white}
                        />
                    </View>

                    {/* Screenshot source buttons */}
                    <View style={[styles.sourceBar, !bankAccount && styles.sourceBarDisabled]}>
                        <TouchableOpacity
                            style={styles.sourceBtn}
                            onPress={() => handleBank('camera')}
                            activeOpacity={0.75}
                            disabled={!bankAccount}
                        >
                            <MaterialCommunityIcons name="camera-outline" size={32} color={Colors.light} />
                            <Text style={styles.sourceBtnLabel}>{strings.bankTakePhoto}</Text>
                        </TouchableOpacity>
                        <View style={styles.sourceDivider} />
                        <TouchableOpacity
                            style={styles.sourceBtn}
                            onPress={() => handleBank('gallery')}
                            activeOpacity={0.75}
                            disabled={!bankAccount}
                        >
                            <MaterialCommunityIcons name="tray-arrow-up" size={32} color={Colors.light} />
                            <Text style={styles.sourceBtnLabel}>{strings.bankUpload}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            )}

            {/* Footer: loading copy while processing / bottom padding */}
            <View style={styles.footer}>
                {screenState === 'processing' && (
                    <Animated.View
                        style={{
                            opacity: loadingMsgOpacity,
                            transform: [{ translateY: loadingMsgTranslateY }],
                        }}
                    >
                        <Text style={styles.loadingMsg}>
                            {strings.loadingMsgs[loadingMsgIndex]}
                        </Text>
                    </Animated.View>
                )}
            </View>

            {/* Bank negative-sign help modal */}
            <Modal
                visible={isBankHelpVisible}
                transparent
                animationType="fade"
                onRequestClose={() => setIsBankHelpVisible(false)}
            >
                <View style={styles.helpOverlay}>
                    <View style={styles.helpCard}>
                        <Text weight="bold" size="l" style={styles.helpTitle}>{strings.bankHelpTitle}</Text>
                        <Text style={styles.helpBody}>{strings.bankHelpBody}</Text>

                        <TouchableOpacity
                            activeOpacity={0.8}
                            style={styles.helpCloseBtn}
                            onPress={() => setIsBankHelpVisible(false)}
                        >
                            <Text style={styles.helpCloseBtnText}>{strings.helpCloseBtn}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>

            {/* Bank account picker */}
            <ModalSelect
                modalVisible={isBankAccountModalVisible}
                setModalVisible={setIsBankAccountModalVisible}
                data={accounts}
                selectedValue={bankAccount ?? {}}
                handleSelectedModal={(acc) => {
                    setBankAccount(acc)
                    // Default: debit accounts usually mark expenses with "-" (toggle ON);
                    // credit cards usually mark payments with "-" (toggle OFF)
                    setBankNegativeSign(!acc.isCC)
                }}
            />
        </View>
    )
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const CIRCLE_SIZE = 140

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: Colors.primary,
    },
    header: {
        alignItems: 'center',
        paddingHorizontal: 24,
    },
    title: {
        fontSize: 22,
        fontWeight: '700',
        color: Colors.white,
        letterSpacing: 0.4,
    },
    brandRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },
    iaContainer: {
        backgroundColor: Colors.primary,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 5,
        paddingVertical: 2,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: Colors.white,
    },
    subtitle: {
        marginTop: 6,
        fontSize: 14,
        color: Colors.light,
        opacity: 0.75,
    },
    center: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 70,
        paddingBottom: 55,
    },
    processingGlow: {
        position: 'absolute',
        width: CIRCLE_SIZE + 96,
        height: CIRCLE_SIZE + 96,
        borderRadius: (CIRCLE_SIZE + 96) / 2,
        backgroundColor: Colors.secondary,
    },
    voiceRing: {
        position: 'absolute',
        width: CIRCLE_SIZE,
        height: CIRCLE_SIZE,
        borderRadius: CIRCLE_SIZE / 2,
        backgroundColor: Colors.accent,
    },
    outerRing: {
        position: 'absolute',
        width: CIRCLE_SIZE + 50,
        height: CIRCLE_SIZE + 50,
        borderRadius: (CIRCLE_SIZE + 50) / 2,
        borderWidth: 2,
        borderColor: Colors.accent,
    },
    circle: {
        width: CIRCLE_SIZE,
        height: CIRCLE_SIZE,
        borderRadius: CIRCLE_SIZE / 2,
        backgroundColor: Colors.secondary,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: Colors.secondary,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.7,
        shadowRadius: 24,
        elevation: 12,
    },
    circleRecording: {
        backgroundColor: Colors.accent,
        shadowColor: Colors.accent,
    },
    circleProcessing: {
        backgroundColor: Colors.primary,
        borderWidth: 2,
        borderColor: Colors.secondary,
        shadowColor: Colors.secondary,
    },
    hintRow: {
        paddingTop: 14,
        paddingBottom: 8,
        paddingHorizontal: 32,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 44,
    },
    orSeparator: {
        color: Colors.light,
        fontSize: 12,
        opacity: 0.45,
        textAlign: 'center',
        marginBottom: 10,
        paddingHorizontal: 32,
    },
    footer: {
        flex: 1,
        paddingBottom: 40,
        paddingHorizontal: 32,
        alignItems: 'center',
        justifyContent: 'flex-start',
        paddingTop: 10,
    },
    loadingMsg: {
        color: Colors.light,
        fontSize: 15,
        textAlign: 'center',
        fontStyle: 'italic',
        opacity: 0.9,
    },
    hintMsg: {
        color: Colors.light,
        fontSize: 14,
        textAlign: 'center',
        opacity: 0.6,
    },
    retryBtn: {
        marginTop: 16,
        paddingVertical: 10,
        paddingHorizontal: 24,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: Colors.light + '55',
        backgroundColor: Colors.light + '12',
    },
    retryBtnText: {
        color: Colors.light,
        fontSize: 14,
        opacity: 0.85,
    },
    helpOverlay: {
        flex: 1,
        backgroundColor: Colors.overlay,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 24,
    },
    helpCard: {
        width: '100%',
        maxWidth: 420,
        borderRadius: 20,
        padding: 20,
        backgroundColor: '#10123c',
        borderWidth: 1,
        borderColor: Colors.light + '22',
    },
    helpTitle: {
        color: Colors.white,
        fontSize: 18,
        fontWeight: '700',
        marginBottom: 10,
    },
    helpBody: {
        color: Colors.light,
        fontSize: 14,
        lineHeight: 21,
        opacity: 0.9,
    },
    helpCloseBtn: {
        marginTop: 18,
        alignSelf: 'flex-end',
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderRadius: 14,
        backgroundColor: Colors.secondary,
    },
    helpCloseBtnText: {
        color: Colors.white,
        fontSize: 14,
        fontWeight: '600',
    },
    sourceBar: {
        flexDirection: 'row',
        marginHorizontal: 32,
        marginBottom: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: Colors.light + '22',
        overflow: 'hidden',
    },
    sourceBtn: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        gap: 4,
    },
    sourceBtnLabel: {
        color: Colors.light,
        fontSize: 11,
        opacity: 0.75,
    },
    sourceDivider: {
        width: StyleSheet.hairlineWidth,
        backgroundColor: Colors.light + '44',
    },
    tabsRow: {
        flexDirection: 'row',
        marginTop: 16,
        marginHorizontal: 24,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: Colors.light + '33',
    },
    tabItem: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 12,
        borderBottomWidth: 3,
        borderBottomColor: 'transparent',
    },
    tabItemActive: {
        borderBottomColor: Colors.accent,
    },
    tabItemText: {
        color: Colors.tabBarInactive,
        fontSize: 14,
    },
    tabItemTextActive: {
        color: Colors.white,
        fontFamily: 'Poppins-SemiBold',
    },
    tabPanel: {
        marginTop: 28,
        paddingHorizontal: 32,
        gap: 14,
    },
    tabDescCard: {
        marginTop: 16,
        marginHorizontal: 28,
        gap: 8,
    },
    tabDescText: {
        color: Colors.light,
        fontSize: 15,
        lineHeight: 22,
        opacity: 0.85,
        textAlign: 'center',
    },
    tabDescExample: {
        color: Colors.turquoise,
        fontSize: 14,
        fontStyle: 'italic',
        textAlign: 'center',
    },
    sourceBarDisabled: {
        opacity: 0.35,
    },
    bankLabel: {
        color: Colors.light,
        fontSize: 14,
        opacity: 0.8,
    },
    bankAccountInput: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderWidth: 1,
        borderColor: Colors.light + '44',
        borderRadius: 14,
        paddingHorizontal: 14,
        paddingVertical: 13,
        backgroundColor: Colors.light + '0d',
    },
    bankAccountText: {
        flex: 1,
        color: Colors.light,
        fontSize: 15,
    },
    bankToggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 4,
    },
    bankToggleText: {
        flex: 1,
        color: Colors.light,
        fontSize: 13,
        opacity: 0.9,
    },
    bankHelpBtn: {
        width: 26,
        height: 26,
        borderRadius: 13,
        borderWidth: 1,
        borderColor: Colors.light + '66',
        alignItems: 'center',
        justifyContent: 'center',
    },
    bankHelpBtnText: {
        color: Colors.light,
        fontSize: 14,
        fontWeight: '700',
    },
})
