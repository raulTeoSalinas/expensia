import { use, useCallback, useEffect, useRef, useState } from 'react'
import { Dimensions, FlatList, Keyboard, KeyboardAvoidingView, Text as RNText, TextInput, View } from 'react-native'
import { Image } from 'expo-image'
import { SafeAreaView } from 'react-native-safe-area-context'
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated'
import { router, Stack, useFocusEffect } from 'expo-router'
import { useTabBarInset } from '@components/tabs/tabBarInset'
import { useHeaderHeight } from 'expo-router/react-navigation'
import * as Clipboard from 'expo-clipboard'
import Text from '@components/Text'
import SettingsButton from '@components/SettingsButton'
import { useHeaderNewTransaction } from '@components/NewTransactionButton'
import Wordmark, { baselineWithWordmark } from '@components/Wordmark'
import { Glass, HapticPressable, Icon, LiquidOrb, screenBackground } from '@components/ui'
import { ExpensiaContext, ID_ALREADY_SAVED } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { useWindowLayout } from '@hooks/useWindowLayout'
import { useQueryClient } from '@tanstack/react-query'
import { callAPI } from '../services/apiService'
import { syncAll } from '../services/syncService'
import {
  CHAT_FEATURES,
  DRAFT_KINDS,
  adjustmentDelta,
  createdRow,
  findByBackendId,
  freshLists,
  changeParams,
  changesApplied,
  rowChanged,
  savedDraft,
  formParams,
  latestDraftId,
  localRefs,
  localValues,
  rowMatches,
  savedTransfer,
  toApiMessage,
  transferRefs,
  transferRows,
} from '../services/chatDrafts'
import { matchesId } from '../services/aiContext'
import { signedAmount } from '@components/AccountSheet'
import { formatMoney } from '@components/ui/Money'
import DraftCard from '@components/chat/DraftCard'
import CutoffSheet from '@components/installments/CutoffSheet'
import { editsPlan, needsCutoffDay, planToSave } from '@utils/chatPlan'
import BatchCard from '@components/chat/BatchCard'
import AttachmentPreview from '@components/chat/AttachmentPreview'
import { addDictationLevelListener, useDictation } from '@hooks/useDictation'
import { useChatAttachment } from '@hooks/useChatAttachment'
import { addPasteImageListener, setImagePaste } from '../modules/expensia-paste'
import { stash } from '@utils/routeHandoff'
import { accountFromAnswer } from '@utils/accountAnswer'
import { isCardPayment, savedIds, savable } from '../services/chatBatch'
import { useAccounts, useCustomCategories } from '@hooks/queries'
import { planErrorOf } from '../services/subscriptionService'
import { handlePlanError } from '@utils/plan'
import CreditMeter from '@components/CreditMeter'
import { McpNewCard } from '@components/McpNotices'
import { useSubscription } from '@context/subscriptionContext'
import { useAuth } from '@context/authContext'
import haptics from '@utils/haptics'
import { brandGradient, colors, inkOn } from '@theme/colors'
import { font, radius, space } from '@theme/tokens'
import { showAlert } from '@utils/keyboard'
import { formatLocalDate } from '@utils/dates'
import { reportAiRequestFailed } from '../services/monitoring'
import { useToolbarIcon } from '@utils/toolbarIcon'

const MONO = process.env.EXPO_OS === 'ios' ? 'Menlo' : 'monospace'
const ANDROID = process.env.EXPO_OS === 'android'
// Ease-out entrances only: no spring overshoot anywhere in the chat.
const rise = (delay = 0) => FadeInDown.delay(delay).duration(240).easing(Easing.out(Easing.cubic))

// A function so it reads the live theme at render time
const body = () => ({ fontSize: 15.5, lineHeight: 23, color: colors.label, ...font('400') })

// ─── Markdown renderer ───────────────────────────────────────────────────────
// Everything renders inside ONE RNText so the OS treats the whole message as a single
// selectable region.

function parseInline(text) {
  const tokens = []
  const regex = /\*\*([^*]+)\*\*|`([^`]+)`/g
  let lastIndex = 0
  let m
  while ((m = regex.exec(text)) !== null) {
    if (m.index > lastIndex) tokens.push({ type: 'text', text: text.slice(lastIndex, m.index) })
    if (m[1] !== undefined) tokens.push({ type: 'bold', text: m[1] })
    else tokens.push({ type: 'code', text: m[2] })
    lastIndex = regex.lastIndex
  }
  if (lastIndex < text.length) tokens.push({ type: 'text', text: text.slice(lastIndex) })
  return tokens
}

function renderInline(text) {
  return parseInline(text).map((t, i) => {
    if (t.type === 'bold') return <RNText key={i} style={font('600')}>{t.text}</RNText>
    if (t.type === 'code') return <RNText key={i} style={{ fontFamily: MONO, fontSize: 14, color: colors.highlight }}>{t.text}</RNText>
    return t.text
  })
}

function MarkdownMessage({ content }) {
  const colors = useColors()
  const elements = []
  const lines = content.split('\n')
  let inCodeBlock = false

  lines.forEach((line, idx) => {
    const nl = idx === lines.length - 1 ? '' : '\n'
    if (line.trim().startsWith('```')) {
      inCodeBlock = !inCodeBlock
      return
    }
    if (inCodeBlock) {
      elements.push(<RNText key={`c${idx}`} style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.secondaryLabel }}>{line}{nl}</RNText>)
      return
    }
    if (line.trim() === '') {
      if (nl) elements.push('\n')
      return
    }
    if (line.startsWith('### ')) {
      elements.push(<RNText key={idx} style={{ ...font('600'), fontSize: 16 }}>{renderInline(line.slice(4))}{nl}</RNText>)
    } else if (line.startsWith('## ')) {
      elements.push(<RNText key={idx} style={{ ...font('600'), fontSize: 18, lineHeight: 26 }}>{renderInline(line.slice(3))}{nl}</RNText>)
    } else if (line.startsWith('# ')) {
      elements.push(<RNText key={idx} style={{ ...font('700'), fontSize: 21, lineHeight: 28 }}>{renderInline(line.slice(2))}{nl}</RNText>)
    } else if (/^[-*•]\s/.test(line)) {
      elements.push(<RNText key={idx}><RNText style={{ color: colors.highlight }}>{'  •  '}</RNText>{renderInline(line.slice(2))}{nl}</RNText>)
    } else if (/^\d+\.\s/.test(line)) {
      const match = line.match(/^(\d+)\.\s(.*)/)
      elements.push(<RNText key={idx}><RNText style={{ color: colors.highlight, ...font('600') }}>{`  ${match[1]}.  `}</RNText>{renderInline(match[2])}{nl}</RNText>)
    } else if (line.trim().startsWith('|') && line.trim().endsWith('|') && !/^\|[-:\s|]+\|$/.test(line.trim())) {
      const cells = line.trim().slice(1, -1).split('|').map((c) => c.trim())
      elements.push(<RNText key={idx} style={{ fontFamily: MONO, fontSize: 13 }}>{cells.join('  ·  ')}{nl}</RNText>)
    } else if (/^[-=_]{3,}$/.test(line.trim())) {
      elements.push(<RNText key={idx} style={{ color: colors.quaternaryLabel }}>{'─'.repeat(24)}{nl}</RNText>)
    } else {
      elements.push(<RNText key={idx}>{renderInline(line)}{nl}</RNText>)
    }
  })

  return <RNText selectable style={body()}>{elements}</RNText>
}

function stripMarkdown(text) {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/^[-*•]\s/gm, '• ')
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/, '').replace(/```/, ''))
    .trim()
}

// What the API's code says about a file it refused (contrato-chat-imagenes-lotes-pdf.md, errors);
// null when it isn't about the file. A statement's problems read as the IA screen's (`pdfText`).
function attachmentProblem(code, t, pdfText) {
  switch (code) {
    case 'attachment_unsupported':
      return t.unsupported
    case 'attachment_too_large':
      return t.tooLarge
    case 'pdf_too_many_pages':
      return t.pdfTooLong(20)
    case 'pdf_password':
      return pdfText.bankPdfLocked
    case 'pdf_unreadable':
      return pdfText.bankPdfUnreadable
    case 'statement_too_long':
      return pdfText.bankPdfTooLong
    default:
      return null
  }
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

function AssistantAvatar() {
  const colors = useColors()
  return (
    <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', experimental_backgroundImage: brandGradient }}>
      <Icon name="sparkles" md="auto_awesome" size={14} color={colors.onTint} weight="semibold" />
    </View>
  )
}

function CopyButton({ text }) {
  const colors = useColors()
  const [copied, setCopied] = useState(false)
  return (
    <HapticPressable
      haptic="none"
      hitSlop={10}
      onPress={async () => {
        await Clipboard.setStringAsync(stripMarkdown(text))
        haptics.success()
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, alignSelf: 'flex-start' }}
    >
      <Icon name={copied ? 'checkmark' : 'doc.on.doc'} md={copied ? 'check' : 'content_copy'} size={13} color={copied ? colors.positive : colors.tertiaryLabel} />
    </HapticPressable>
  )
}

// A PDF as a file: its name and pages
function PdfLabel({ attachment, t, onTint }) {
  const colors = useColors()
  const ink = onTint ? colors.onTint : colors.label
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 1 }}>
      <Icon name="doc.text.fill" md="description" size={20} color={onTint ? colors.onTint : colors.highlight} />
      <View style={{ flexShrink: 1 }}>
        <Text variant="footnote" weight="bold" numberOfLines={1} style={{ color: ink }}>
          {attachment.name}
        </Text>
      </View>
    </View>
  )
}

// What a sent message carried: the photo, or the PDF's name. A tap opens it full screen, to look
// at it or download it.
function SentAttachment({ attachment }) {
  const t = useTranslation().chatScreen.attach
  const [open, setOpen] = useState(false)
  const ratio = attachment.width && attachment.height ? attachment.width / attachment.height : 0.75
  return (
    <>
      <HapticPressable onPress={() => setOpen(true)} pressScale={0.97} accessibilityRole="button" accessibilityLabel={attachment.type === 'image' ? t.imageLabel : attachment.name} accessibilityHint={t.preview.openHint}>
        {attachment.type === 'image' ? (
          <Image
            source={{ uri: attachment.uri }}
            accessibilityIgnoresInvertColors
            contentFit="cover"
            style={{ width: 168, aspectRatio: Math.min(Math.max(ratio, 0.5), 1.6), borderRadius: radius.l, borderCurve: 'continuous' }}
          />
        ) : (
          <View style={{ borderRadius: radius.l, borderBottomRightRadius: 6, borderCurve: 'continuous', paddingVertical: 10, paddingHorizontal: 14, experimental_backgroundImage: brandGradient }}>
            <PdfLabel attachment={attachment} t={t} onTint />
          </View>
        )}
      </HapticPressable>
      <AttachmentPreview attachment={open ? attachment : null} onClose={() => setOpen(false)} />
    </>
  )
}

// What will go with the next message, over the composer, with a way to take it off
function AttachmentChip({ attachment, onRemove, t }) {
  const colors = useColors()
  return (
    <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOut.duration(150)} layout={LinearTransition} style={{ marginBottom: space.s, alignSelf: 'flex-start', maxWidth: '100%' }}>
      <Glass radius={radius.m} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, padding: 6, paddingRight: space.s }}>
        {attachment.type === 'image' ? (
          <Image source={{ uri: attachment.uri }} contentFit="cover" accessibilityLabel={t.imageLabel} style={{ width: 44, height: 44, borderRadius: radius.s, borderCurve: 'continuous' }} />
        ) : (
          <View style={{ paddingHorizontal: 6, flexShrink: 1 }}>
            <PdfLabel attachment={attachment} t={t} />
          </View>
        )}
        {attachment.type === 'image' ? (
          <Text variant="footnote" color="secondaryLabel">
            {t.imageLabel}
          </Text>
        ) : null}
        <HapticPressable haptic="light" hitSlop={10} onPress={onRemove} accessibilityRole="button" accessibilityLabel={t.remove} style={{ padding: 4 }}>
          <Icon name="xmark.circle.fill" md="cancel" size={18} color={colors.tertiaryLabel} />
        </HapticPressable>
      </Glass>
    </Animated.View>
  )
}

// A round composer button: attach, dictate
function RoundButton({ icon, md, label, onPress, disabled, active, children }) {
  const colors = useColors()
  return (
    <HapticPressable
      haptic="none"
      pressScale={0.92}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!active }}
      style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}
    >
      {children}
      <Icon name={icon} md={md} size={18} color={active ? colors.onTint : colors.secondaryLabel} weight="semibold" />
    </HapticPressable>
  )
}

// The mic: while it listens it fills with the brand and a ring follows the voice's level
function MicButton({ listening, onPress, disabled, t }) {
  const colors = useColors()
  const [level, setLevel] = useState(0)
  useEffect(() => {
    if (!listening) {
      setLevel(0)
      return undefined
    }
    const sub = addDictationLevelListener(setLevel)
    return () => sub.remove()
  }, [listening])
  return (
    <RoundButton
      icon={listening ? 'stop.fill' : 'mic'}
      md={listening ? 'stop' : 'mic'}
      label={listening ? t.stopLabel : t.micLabel}
      onPress={onPress}
      disabled={disabled}
      active={listening}
    >
      {listening ? (
        <>
          <View style={{ position: 'absolute', width: 38, height: 38, borderRadius: 19, backgroundColor: colors.highlight, opacity: 0.25, transform: [{ scale: 1 + level * 0.45 }] }} />
          <View style={{ position: 'absolute', width: 38, height: 38, borderRadius: 19, experimental_backgroundImage: brandGradient }} />
        </>
      ) : null}
    </RoundButton>
  )
}

function MessageBubble({ message, draftCard }) {
  const colors = useColors()
  if (message.role === 'user') {
    return (
      <Animated.View entering={rise()} style={{ alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '82%', gap: space.xs }}>
        {message.attachment ? <SentAttachment attachment={message.attachment} /> : null}
        {message.content ? (
          <View
            style={{
              borderRadius: radius.l,
              borderBottomRightRadius: 6,
              borderCurve: 'continuous',
              paddingVertical: 10,
              paddingHorizontal: 14,
              experimental_backgroundImage: brandGradient,
            }}
          >
            <Text selectable style={{ ...body(), color: colors.onTint }}>{message.content}</Text>
          </View>
        ) : null}
      </Animated.View>
    )
  }

  return (
    <Animated.View entering={FadeIn.duration(260)} style={{ flexDirection: 'row', gap: space.s, alignItems: 'flex-start', maxWidth: '94%' }}>
      <AssistantAvatar />
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Glass radius={radius.l} style={{ paddingVertical: 10, paddingHorizontal: 14, borderTopLeftRadius: 6 }}>
          <MarkdownMessage content={message.content} />
        </Glass>
        {/* A transaction it proposes: confirmed here, saved the app's usual way */}
        {draftCard ? <View style={{ marginTop: space.s }}>{draftCard}</View> : null}
        <CopyButton text={message.content} />
      </View>
    </Animated.View>
  )
}

function LoadingBubble() {
  const msgs = useTranslation().iaTransactionsScreen.loadingMsgs
  const [index, setIndex] = useState(() => Math.floor(Math.random() * msgs.length))

  useEffect(() => {
    const id = setInterval(() => {
      setIndex((i) => {
        if (msgs.length <= 1) return 0
        let next = i
        while (next === i) next = Math.floor(Math.random() * msgs.length)
        return next
      })
    }, 2200)
    return () => clearInterval(id)
  }, [msgs.length])

  return (
    <Animated.View entering={FadeIn} exiting={FadeOut} style={{ flexDirection: 'row', gap: space.s, alignItems: 'center', maxWidth: '94%' }}>
      {/* The assistant's avatar turns into the liquid orb while it thinks */}
      <LiquidOrb size={28} glow={false} />
      <Glass radius={radius.l} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: 10, paddingHorizontal: 14, flexShrink: 1, borderTopLeftRadius: 6 }}>
        <Animated.View key={index} entering={FadeInDown.duration(240)} style={{ flexShrink: 1 }}>
          <Text variant="subhead" color="secondaryLabel" style={{ fontStyle: 'italic' }}>{msgs[index]}</Text>
        </Animated.View>
      </Glass>
    </Animated.View>
  )
}

// The empty chat's examples, by what they show: ask about the money, record a movement, import a PDF
const SUGGESTION_ICONS = {
  ask: { sf: 'text.bubble', md: 'chat_bubble_outline' },
  record: { sf: 'plus.circle', md: 'add_circle_outline' },
  pdf: { sf: 'doc.text', md: 'description' },
}

function EmptyState({ t, onPick }) {
  const colors = useColors()
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: space.xl, paddingVertical: space.xl }}>
      <View style={{ alignItems: 'center', gap: space.m }}>
        <LiquidOrb size={72} style={{ marginBottom: space.s }} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 6 }}>
          {/* On Android "xpens" sat a few pixels under "Hola, soy": see baselineWithWordmark */}
          <Text variant="title2" style={baselineWithWordmark(21, 21)}>
            {t.emptyTitle.split(/Expens(IA|AI)/)[0].trim()}
          </Text>
          <Wordmark ai size={21} role="text" />
        </View>
        <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center', paddingHorizontal: space.l }}>{t.emptySubtitle}</Text>
      </View>
      <View style={{ gap: space.s }}>
        {t.suggestions.map((s, i) => (
          <Animated.View key={s.text} entering={rise(60 * i)}>
            <HapticPressable haptic="selection" pressScale={0.97} onPress={() => onPick(s)}>
              <Glass radius={radius.l} interactive style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: 14, paddingHorizontal: space.l }}>
                <Icon name={SUGGESTION_ICONS[s.kind]?.sf ?? 'text.bubble'} md={SUGGESTION_ICONS[s.kind]?.md ?? 'chat_bubble_outline'} size={17} color={colors.highlight} />
                <Text variant="subhead" style={{ flex: 1 }}>{s.text}</Text>
                <Icon name={s.kind === 'pdf' ? 'paperclip' : 'arrow.up.left'} md={s.kind === 'pdf' ? 'attach_file' : 'north_west'} size={13} color={colors.tertiaryLabel} />
              </Glass>
            </HapticPressable>
          </Animated.View>
        ))}
      </View>
      {/* Expensia in Claude and ChatGPT: "Nuevo", until closed or connected (behind its switch).
          Last, so it shows above the composer; not while the credits notice says the same */}
      <McpNewCard quietForCredits />
    </View>
  )
}

// ─── ChatScreen ──────────────────────────────────────────────────────────────

// The composer's testID: modules/expensia-paste lets this input take a pasted image
const CHAT_INPUT_ID = 'chat-input'

// The chat's "which account is this from?" and the files each one is asked about: a statement's PDF,
// or an image (a screenshot, a ticket; expensia-api PR 36, feature image_account).
const ACCOUNT_REQUESTS = { statement_account: ['pdf'], image_account: ['image'] }

const ChatScreen = () => {
  const tbIcon = useToolbarIcon()
  const colors = useColors()
  const { user, addTransaction, editTransaction, addTransfer, setCardDays } = use(ExpensiaContext)
  const { data: accounts = [] } = useAccounts()
  const { data: customCats = [] } = useCustomCategories()
  const qc = useQueryClient()
  // With plans enforced and no Pro, the chat's sheet opens before sending, and the text stays
  const { gate } = useSubscription()
  const { isLoggedIn, backendUser } = useAuth()
  const strings = useTranslation()
  const newTransaction = useHeaderNewTransaction()
  const t = strings.chatScreen

  const [messages, setMessages] = useState([])
  const [inputText, setInputText] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  const [keyboardVisible, setKeyboardVisible] = useState(false)
  // Android's floating tab bar covers the bottom of the chat (0 on iOS)
  const tabInset = useTabBarInset()
  // The screen's height, for the canvas behind Android's header (below)
  const [screenHeight, setScreenHeight] = useState(Dimensions.get('window').height)
  // The draft whose Confirmar is saving, so a second tap does nothing
  const [busyDraft, setBusyDraft] = useState(null)
  // A draft a meses whose card has no cutoff day on this phone: the sheet asks for it before saving
  // ({ card, save(plan) }; "Ahora no" saves it without the plan)
  const [cutoffAsk, setCutoffAsk] = useState(null)
  // What goes with the next message: one photo or one PDF (hooks/useChatAttachment)
  const [attachment, setAttachment] = useState(null)
  const [attaching, setAttaching] = useState(false)
  // The PDF a "which account?" question is about, by the question's message: sent again with the
  // account picked (the server keeps no file between requests). Only in memory, like the chat.
  const requestFiles = useRef(new Map())
  const lang = user?.language === 'en' ? 'en' : 'es'

  // Clear of a side tab bar; a centered column on a window wider than a phone
  const sides = useWindowLayout().pad()
  const headerHeight = useHeaderHeight()
  const listRef = useRef(null)
  const inputRef = useRef(null)

  // Dictation into the composer: what is heard lands after what's typed
  const inputValue = useRef('')
  inputValue.current = inputText
  const dictation = useDictation({ lang, getText: () => inputValue.current, setText: setInputText, t: t.voice })
  // Typing while it listens ends it, keeping what was typed
  const onChangeInput = (text) => {
    dictation.detach()
    setInputText(text)
  }

  // ─── Attach: Cámara / Fotos / Archivo (PDF) ─────────────────────────────────
  const pickers = useChatAttachment(t.attach, strings.iaTransactionsScreen)
  // `arg`: the image the field's own "Pegar" saved (clipboard only)
  const pick = async (source, arg) => {
    setAttaching(true)
    try {
      const picked = await pickers[source](arg)
      if (picked) {
        haptics.light()
        setAttachment(picked)
      }
    } catch {
      haptics.error()
      showAlert(t.attach.failedTitle, t.attach.failedBody)
    } finally {
      setAttaching(false)
    }
  }
  // The three sources sit under the input, each with its icon
  // The + shows the three sources under the input, each with its icon
  const [attachOpen, setAttachOpen] = useState(false)
  const attachSources = [
    { source: 'camera', icon: 'camera', md: 'photo_camera', label: t.attach.camera, short: t.attach.camera },
    { source: 'photos', icon: 'photo.on.rectangle', md: 'image', label: t.attach.photos, short: t.attach.photos },
    { source: 'pdf', icon: 'doc.text', md: 'description', label: t.attach.file, short: 'PDF' },
  ]
  const toggleAttach = () => {
    haptics.selection()
    setAttachOpen((open) => !open)
  }
  // An image pasted in the field (long press > Pegar) is attached like one from Fotos; what's typed
  // stays and the keyboard stays up. It follows the + exactly: while the + is off, the field doesn't
  // take an image (iOS doesn't offer "Pegar" with only an image copied).
  const attachDisabled = isLoading || attaching || dictation.listening
  useEffect(() => setImagePaste(CHAT_INPUT_ID, !attachDisabled), [attachDisabled])
  useEffect(() => () => setImagePaste(CHAT_INPUT_ID, false), [])
  // The latest render's handler, so a paste uses the current language and state
  const onPasted = useRef(null)
  onPasted.current = (image) => {
    if (attachDisabled) return
    setAttachOpen(false)
    void pick('clipboard', image)
  }
  useEffect(() => addPasteImageListener((image) => onPasted.current?.(image)), [])
  const openSource = (source) => {
    Keyboard.dismiss()
    setAttachOpen(false)
    void pick(source)
  }

  const scrollToBottom = useCallback((animated = true) => {
    setTimeout(() => listRef.current?.scrollToEnd({ animated }), 60)
  }, [])

  // Whether the chat sits at its end. Then whatever grows at the bottom (a message, the thinking
  // bubble, a draft card) or makes the list shorter (the keyboard, the composer growing) keeps the
  // end in sight. Only the user's own drag moves it away; sending or opening the keyboard comes back.
  const atEnd = useRef(true)
  // The native scroll view's own end: the list's measurements may not have the new row yet
  const followEnd = (animated) => {
    if (atEnd.current) listRef.current?.getNativeScrollRef()?.scrollToEnd({ animated })
  }
  // A drag, and the glide after it (not this screen's own scrolls), decides whether it's at the end
  const dragging = useRef(false)
  const settleDrag = (e) => {
    if (!dragging.current) return
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
    atEnd.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 48
  }

  useEffect(() => {
    const show = Keyboard.addListener(process.env.EXPO_OS === 'android' ? 'keyboardDidShow' : 'keyboardWillShow', () => {
      setKeyboardVisible(true)
      atEnd.current = true
    })
    const hide = Keyboard.addListener(process.env.EXPO_OS === 'android' ? 'keyboardDidHide' : 'keyboardWillHide', () => setKeyboardVisible(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [scrollToBottom])

  // The chat lives only in memory, so starting over loses it for good: confirm first.
  const startNewChat = () => {
    haptics.medium()
    showAlert(t.newChatConfirmTitle, t.newChatConfirmBody, [
      { text: t.newChatCancelBtn, style: 'cancel' },
      {
        text: t.newChatConfirmBtn,
        style: 'destructive',
        onPress: () => {
          setMessages([])
          setError(null)
          setInputText('')
        },
      },
    ])
  }

  // ─── Drafts ──────────────────────────────────────────────────────────────────
  // A draft and its answer live on its message, with the rest of the chat. Only the newest one can
  // still be answered; the next request tells the server what became of it (services/chatDrafts).
  const latestId = latestDraftId(messages)
  const setDraftStatus = (id, draftStatus) => setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, draftStatus } : m)))

  // Back from the form (Editar, or a row to check): saved there means confirmed. A new one is
  // saved with the draft's id; an edit, when its row now has the changes the draft proposed or
  // differs from how it was when its form opened (the user changed the proposal itself). The user
  // may have changed anything there, so the card and the next request's echo take the values that
  // were saved, not the ones proposed.
  const pendingDraft = messages.find((m) => m.id === latestId && !m.draftStatus) ?? null
  const editOpened = useRef(null) // { id: the draft's message, row: as it was when its form opened }
  useFocusEffect(
    useCallback(() => {
      if (!pendingDraft) return
      let live = true
      // A batch: rows may have been saved from the sheet's forms, even if the sheet was swiped away
      if (pendingDraft.batch) {
        savedIds(savable(pendingDraft.batch.drafts).map((d) => d.id))
          .then((ids) => {
            if (!live) return
            const list = [...ids]
            setMessages((prev) => prev.map((m) => (m.id === pendingDraft.id && (m.savedIds?.length ?? 0) !== list.length ? { ...m, savedIds: list } : m)))
          })
          .catch(() => {})
        return () => {
          live = false
        }
      }
      const { draft } = pendingDraft
      // An adjustment has no form: its Confirmar saves it or says it already matches
      if (draft.kind === 'adjust') return
      if (draft.kind === 'transfer') {
        transferRows(draft.id)
          .then((rows) => {
            const asSaved = live ? savedTransfer(draft, rows, accounts) : null
            if (asSaved) setMessages((prev) => prev.map((m) => (m.id === pendingDraft.id ? { ...m, draft: asSaved, draftStatus: 'confirmed' } : m)))
          })
          .catch(() => {})
        return () => {
          live = false
        }
      }
      const saved =
        draft.kind === 'edit'
          ? findByBackendId(draft.transactionId).then((row) => {
              const opened = editOpened.current?.id === pendingDraft.id ? editOpened.current.row : null
              return changesApplied(row, draft.changes, accounts, customCats) || rowChanged(opened, row) ? row : null
            })
          : createdRow(draft.id)
      saved
        .then((row) => {
          if (!live || !row) return
          const asSaved = savedDraft(draft, row, accounts, customCats, lang)
          setMessages((prev) => prev.map((m) => (m.id === pendingDraft.id ? { ...m, draft: asSaved, draftStatus: 'confirmed' } : m)))
        })
        .catch(() => {})
      return () => {
        live = false
      }
    }, [pendingDraft, accounts, customCats, lang]),
  )

  const openForm = (params) => {
    Keyboard.dismiss()
    router.push({ pathname: '/transaction', params })
  }

  const confirmDraft = async (message) => {
    const { draft } = message
    let lists = { accounts, customCats }
    let row = draft.kind === 'edit' ? await findByBackendId(draft.transactionId) : null
    // Something the draft names isn't on this phone yet (made on another device since the last
    // pull, which runs at launch and when the app comes back): one sync first, then what it brought
    if (isLoggedIn && ((draft.kind === 'edit' && !row) || !localRefs(draft.transaction, accounts, customCats).complete)) {
      setBusyDraft(message.id)
      try {
        await syncAll().catch(() => false)
        void qc.invalidateQueries()
        lists = await freshLists()
        if (draft.kind === 'edit') row = await findByBackendId(draft.transactionId)
      } catch {
        // The fallbacks below (the alert, the form) still work with what the phone has
      } finally {
        setBusyDraft(null)
      }
    }
    const refs = localRefs(draft.transaction, lists.accounts, lists.customCats)
    if (draft.kind === 'edit') {
      if (!row) {
        haptics.warning()
        showAlert(t.draft.missingTitle, t.draft.missingBody)
        return
      }
      const editForm = () => {
        editOpened.current = { id: message.id, row }
        openForm({ id: String(row.id), ...changeParams(draft.changes) })
      }
      // Changed since the draft (edited here and not uploaded yet, or elsewhere): never saved blindly
      if (!rowMatches(row, draft.before, lists.accounts, lists.customCats)) {
        haptics.warning()
        showAlert(t.draft.changedTitle, t.draft.changedBody, [
          { text: t.draft.cancel, style: 'cancel' },
          { text: t.draft.review, onPress: editForm },
        ])
        return
      }
      // Its account or category isn't on this phone: the form, to pick it
      if (!refs.complete) return editForm()
      // plan: set, changed or taken off by the draft; undefined leaves the row's as it is
      const saveEdit = async (plan) => {
        setBusyDraft(message.id)
        try {
          await editTransaction(row.id, { ...localValues(draft.transaction, refs), plan })
          haptics.success()
          setDraftStatus(message.id, 'confirmed')
        } catch {
          haptics.error()
        } finally {
          setBusyDraft(null)
        }
      }
      const plan = planToSave(draft)
      if (needsCutoffDay(plan, refs.account)) {
        // "Ahora no": the other changes, the plan as it was; with nothing else to change, the draft waits
        const others = Object.keys(draft.changes ?? {}).some((key) => !editsPlan({ [key]: true }))
        return askCutoff(refs.account, plan, saveEdit, others ? () => saveEdit(undefined) : null)
      }
      return saveEdit(plan)
    }
    if (!refs.complete) return openForm({ ...formParams(draft.transaction), draftId: draft.id })
    const saveNew = async (plan) => {
      setBusyDraft(message.id)
      try {
        // The draft's id is the row's (and the server's clientId): a second save adds nothing
        await addTransaction({ id: draft.id, ...localValues(draft.transaction, refs), plan })
        haptics.success()
        setDraftStatus(message.id, 'confirmed')
      } catch (e) {
        if (e?.message === ID_ALREADY_SAVED) setDraftStatus(message.id, 'confirmed')
        else haptics.error()
      } finally {
        setBusyDraft(null)
      }
    }
    const plan = planToSave(draft)
    // A purchase a meses on a card with no cutoff day here: the sheet first ("Ahora no": a regular expense)
    if (needsCutoffDay(plan, refs.account)) return askCutoff(refs.account, plan, saveNew, () => saveNew(null))
    return saveNew(plan)
  }

  // The cutoff sheet for a draft a meses: saving the card's days saves the draft with its plan
  // (addTransaction reads the cutoff day just written); `skip` is "Ahora no", or null to just close
  const askCutoff = (card, plan, save, skip) => {
    Keyboard.dismiss()
    haptics.light()
    setCutoffAsk({ card, plan, save, skip })
  }
  const saveCutoffAsk = async (days) => {
    const ask = cutoffAsk
    if (!ask) return
    try {
      await setCardDays(ask.card.id, days)
    } catch {
      return // the toast said it failed; the sheet stays to try again
    }
    setCutoffAsk(null)
    // Saved without a cutoff day can't carry the plan (the sheet requires one; this is the guard)
    await ask.save(days.cutoffDay ? ask.plan : null)
  }

  // ─── Transfers and card payments ─────────────────────────────────────────────
  // Confirmar saves it through the app's own transfer (both halves, the usual descriptions), with
  // the draft's id as its transferId: a second tap, or a save from the form, is seen as saved.
  // Editar, and an account not on this phone, open the transfer form with what is known.
  const tp = strings.payments
  const openPay = (draft, refs) => {
    const tr = draft.transfer ?? {}
    const amount = Number(tr.amount)
    Keyboard.dismiss()
    router.push({
      pathname: '/pay',
      params: {
        ...(refs.from ? { fromId: String(refs.from.id) } : {}),
        ...(refs.to ? { toId: String(refs.to.id) } : {}),
        ...(amount > 0 ? { amount: String(amount) } : {}),
        ...(/^\d{4}-\d{2}-\d{2}$/.test(tr.date ?? '') ? { date: tr.date } : {}),
        draftId: draft.id,
      },
    })
  }

  // One sync, for an account made on another device since the last pull; then the phone's accounts
  const syncedAccounts = async (id) => {
    setBusyDraft(id)
    try {
      await syncAll().catch(() => false)
      void qc.invalidateQueries()
      return (await freshLists()).accounts
    } catch {
      return accounts
    } finally {
      setBusyDraft(null)
    }
  }

  const confirmTransfer = async (message) => {
    const { draft } = message
    const tr = draft.transfer ?? {}
    if ((await transferRows(draft.id).catch(() => [])).length) return setDraftStatus(message.id, 'confirmed')
    let refs = transferRefs(tr, accounts)
    if (isLoggedIn && !refs.complete) refs = transferRefs(tr, await syncedAccounts(message.id))
    const amount = Number(tr.amount)
    if (!refs.complete || !(amount > 0)) return openPay(draft, refs)
    setBusyDraft(message.id)
    try {
      // As the transfer form says it: a destination card makes it a payment
      const isPayment = !!refs.to.isCC
      await addTransfer({
        fromAccountId: refs.from.id,
        toAccountId: refs.to.id,
        amount: String(amount),
        outDescription: isPayment ? tp.outPay(refs.to.name) : tp.outTransfer(refs.to.name),
        inDescription: isPayment ? tp.inPay(refs.from.name) : tp.inTransfer(refs.from.name),
        date: /^\d{4}-\d{2}-\d{2}$/.test(tr.date ?? '') ? tr.date : undefined,
        transferId: draft.id,
      })
      haptics.success()
      setDraftStatus(message.id, 'confirmed')
    } catch (e) {
      // Saved already (a second tap): confirmed. Else the toast said it failed; the card stays
      if (e?.message === ID_ALREADY_SAVED) setDraftStatus(message.id, 'confirmed')
      else haptics.error()
    } finally {
      setBusyDraft(null)
    }
  }

  // ─── Balance adjustments ─────────────────────────────────────────────────────
  // The difference comes from the balance on this phone at Confirmar (it may have rows the server
  // hasn't seen), and is recorded as in Editar cuenta: the same alert, the same adjustment row,
  // with the draft's id as the row's. Already matching: it says so and records nothing.
  const ta = strings.walletScreen
  const confirmAdjust = async (message) => {
    const { draft } = message
    const adj = draft.adjust ?? {}
    if (await createdRow(draft.id).catch(() => null)) return setDraftStatus(message.id, 'confirmed')
    // The balances as they are in the database now, not as the list last read them
    let list = await freshLists().then((l) => l.accounts).catch(() => accounts)
    let account = list.find((a) => matchesId(a, adj.accountId)) ?? null
    if (!account && isLoggedIn) {
      list = await syncedAccounts(message.id)
      account = list.find((a) => matchesId(a, adj.accountId)) ?? null
    }
    if (!account) {
      haptics.warning()
      showAlert(t.draft.missingAccountTitle, t.draft.missingAccountBody)
      return
    }
    const current = Number(account.amount) || 0
    const delta = adjustmentDelta(adj, current)
    if (delta == null) return haptics.error()
    const isCC = !!account.isCC
    const shown = formatMoney(isCC ? -current : current)
    if (!delta) {
      haptics.light()
      showAlert(t.draft.matchedTitle, t.draft.matchedBody(isCC, shown))
      setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, draftStatus: 'confirmed', matched: true } : m)))
      return
    }
    // Cancelar leaves the card as it was, to answer later
    haptics.warning()
    showAlert(ta.adjustTitle, ta.adjustBody(isCC, shown, signedAmount(delta)), [
      { text: ta.adjustCancel, style: 'cancel' },
      {
        text: ta.adjustConfirm,
        onPress: async () => {
          setBusyDraft(message.id)
          try {
            await addTransaction({
              id: draft.id,
              type: delta > 0 ? 'i' : 'e',
              amount: String(Math.abs(delta)),
              accountId: account.id,
              date: formatLocalDate(),
              globalCategoryId: delta > 0 ? 'adjustment_in' : 'adjustment_out',
              customCategoryId: null,
              description: ta.adjustmentDescription,
            })
            haptics.success()
            setDraftStatus(message.id, 'confirmed')
          } catch (e) {
            if (e?.message === ID_ALREADY_SAVED) setDraftStatus(message.id, 'confirmed')
            else haptics.error()
          } finally {
            setBusyDraft(null)
          }
        },
      },
    ])
  }

  const onConfirmDraft = (message) => {
    if (message.draft.kind === 'transfer') return void confirmTransfer(message)
    if (message.draft.kind === 'adjust') return void confirmAdjust(message)
    void confirmDraft(message)
  }

  const editDraft = (message) => {
    haptics.light()
    if (message.draft.kind === 'transfer') return openPay(message.draft, transferRefs(message.draft.transfer, accounts))
    openForm({ ...formParams(message.draft.transaction), draftId: message.draft.id })
  }

  const cancelDraft = (message) => {
    haptics.light()
    setDraftStatus(message.id, 'cancelled')
  }

  // ─── Batches ─────────────────────────────────────────────────────────────────
  // Revisar opens the batch review (screens/BatchReviewScreen); what it saved comes back here, and
  // the card says "Guardados N de M". The next request echoes the status and the saved ids.
  // The saved drafts as they were saved (the sheet may have moved the batch to another account, or
  // the user changed an amount or a date): the card and the next request's echo say what was saved
  const echoSaved = async (messageId, ids) => {
    try {
      const lists = await freshLists()
      const rows = new Map()
      for (const id of new Set(ids.map(String))) {
        const row = await createdRow(id)
        if (row) rows.set(id, row)
      }
      if (!rows.size) return
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.batch
            ? {
                ...m,
                batch: {
                  ...m.batch,
                  drafts: m.batch.drafts.map((d) =>
                    rows.has(String(d.id)) ? savedDraft(d, rows.get(String(d.id)), lists.accounts, lists.customCats, lang) : d,
                  ),
                },
              }
            : m,
        ),
      )
    } catch {
      // The ids are already marked saved; the echo keeps the drafts as they came
    }
  }

  const reviewBatch = (message) => {
    Keyboard.dismiss()
    const key = stash({
      drafts: message.batch.drafts,
      statement: message.batch.statement ?? null,
      onSaved: (ids) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === message.id ? { ...m, savedIds: ids, ...(ids.length ? { draftStatus: 'confirmed' } : {}) } : m)),
        )
        if (ids.length) void echoSaved(message.id, ids)
      },
    })
    router.push({ pathname: '/batch-review', params: { batchKey: key } })
  }

  const renderBatch = (message) => (
    <BatchCard
      drafts={message.batch.drafts}
      status={message.draftStatus ?? (message.id === latestId ? 'pending' : 'replaced')}
      savedCount={message.savedIds?.length ?? 0}
      busy={busyDraft === message.id}
      t={t.batch}
      td={t.draft}
      onReview={() => reviewBatch(message)}
      onCancel={() => cancelDraft(message)}
    />
  )

  // ─── "¿De qué cuenta es?" (a statement, a screenshot, a ticket) ──────────────
  // Open while it's the chat's last message, unanswered, and its file is still here to send again
  const requestOpen = (message) =>
    !!message?.attachmentRequest && !message.requestAnswered && message.id === messages[messages.length - 1]?.id && requestFiles.current.has(message.id)

  const pickAttachmentAccount = (message, choice) => {
    const file = requestFiles.current.get(message.id)
    if (!file || isLoading) return
    haptics.selection()
    void sendMessage({
      content: t.attach.attachmentAccount(choice.name),
      attachment: { ...file, accountId: choice.accountId },
      answered: { id: message.id, accountId: choice.accountId },
    })
  }

  const renderRequest = (message) => {
    const open = requestOpen(message)
    return (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        {message.attachmentRequest.choices.map((c) => {
          const picked = message.requestAnswered === c.accountId
          return (
            <HapticPressable
              key={c.accountId}
              haptic="none"
              pressScale={0.95}
              disabled={!open || isLoading}
              onPress={() => pickAttachmentAccount(message, c)}
              accessibilityRole="button"
              accessibilityState={{ selected: picked, disabled: !open }}
              style={{
                paddingVertical: 8,
                paddingHorizontal: 16,
                borderRadius: 999,
                borderCurve: 'continuous',
                backgroundColor: picked ? colors.tintFill : colors.surfaceStrong,
                opacity: open || picked ? 1 : 0.5,
              }}
            >
              <Text variant="footnote" weight="bold" style={{ color: picked ? inkOn(colors.tintFill) : colors.label }}>
                {c.name}
              </Text>
            </HapticPressable>
          )
        })}
      </View>
    )
  }

  const renderDraft = (message) =>
    message.attachmentRequest ? renderRequest(message) : message.batch ? renderBatch(message) : message.draft && DRAFT_KINDS.includes(message.draft.kind) ? (
      <DraftCard
        draft={message.draft}
        status={message.draftStatus ?? (message.id === latestId ? 'pending' : 'replaced')}
        matched={!!message.matched}
        busy={busyDraft === message.id}
        accounts={accounts}
        t={t.draft}
        lang={lang}
        onConfirm={() => onConfirmDraft(message)}
        onEdit={() => editDraft(message)}
        onCancel={() => cancelDraft(message)}
      />
    ) : null

  // `picked`: { content, attachment, answered } for a message the app sends itself (the account a
  // file is from, tapped in the chat's question), instead of what's in the composer
  const sendMessage = async (picked) => {
    let resend = picked
    // Typed instead of tapped: while the question is the chat's last message, an answer that names
    // one of its accounts ("Nu") sends the question's file again with it, under the typed text.
    // Anything else goes as a message of its own, without the file.
    const asked = !resend && !attachment ? messages[messages.length - 1] : null
    const typed = requestOpen(asked) ? accountFromAnswer(inputText, asked.attachmentRequest.choices) : null
    if (typed) {
      resend = {
        content: inputText.trim(),
        attachment: { ...requestFiles.current.get(asked.id), accountId: typed.accountId },
        answered: { id: asked.id, accountId: typed.accountId },
        typed: true,
      }
    }
    // What the composer holds is sent (or comes back to it, when the message isn't answered)
    const fromComposer = !resend || resend.typed
    const content = resend ? resend.content : inputText.trim()
    const sent = resend ? resend.attachment : attachment
    if ((!content && !sent) || isLoading || attaching) return
    // The API answers 403 to an email not verified yet: the code first, the text stays
    if (isLoggedIn && backendUser?.emailVerified === false) {
      router.push('/auth/verify')
      return
    }
    if (gate(sent ? (sent.type === 'pdf' ? 'pdf' : 'photo') : 'chat')) return
    // The question's file goes with this message; reopen() puts it back if it isn't answered
    if (resend?.answered) requestFiles.current.delete(resend.answered.id)
    dictation.detach()
    setAttachOpen(false)
    haptics.light()

    // The message keeps what shows the attachment (not its data): the history only notes it
    const { data: attachmentData, ...shown } = sent ?? {}
    const userMsg = { id: Date.now().toString(), role: 'user', content, ...(sent ? { attachment: shown } : {}) }
    // The question this answers keeps the account picked (built here, with the new message: a
    // separate update would be overwritten by this list)
    const answered = resend?.answered
    const before = answered ? messages.map((m) => (m.id === answered.id ? { ...m, requestAnswered: answered.accountId } : m)) : messages
    const nextMessages = [...before, userMsg]
    // A resend that fails leaves the question open again, with its file, to pick once more
    const reopen = () => {
      if (!answered) return
      const { accountId, ...file } = sent
      requestFiles.current.set(answered.id, file)
      setMessages((prev) => prev.map((m) => (m.id === answered.id ? { ...m, requestAnswered: undefined } : m)))
    }
    atEnd.current = true
    setMessages(nextMessages)
    if (fromComposer) {
      setInputText('')
      setAttachment(null)
    }
    setIsLoading(true)
    setError(null)

    const history = nextMessages.slice(-30).map((m) => toApiMessage(m, latestId))
    // The attachment goes only with this message
    if (sent) {
      const file = { type: sent.type, mime: sent.mime, data: attachmentData }
      if (sent.type === 'pdf') file.filename = sent.name
      // The account picked in the chat's question, for a statement or an image
      if (sent.accountId) file.accountId = sent.accountId
      history[history.length - 1] = { role: 'user', content, attachments: [file] }
    }

    const res = await callAPI('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        messages: history,
        language: user?.language ?? 'es',
        userName: user?.name ?? 'User',
        clientDate: formatLocalDate(),
        features: CHAT_FEATURES,
      }),
    })

    setIsLoading(false)

    // No plan or no credits left: the message wasn't answered, so it goes back to the input to
    // send again later, and the paywall opens or an alert says when the credits renew
    const planError = planErrorOf(res)
    if (planError) {
      setMessages((prev) => prev.filter((m) => m.id !== userMsg.id))
      reopen()
      if (fromComposer) {
        setInputText((current) => current || content)
        if (!resend && sent) setAttachment((current) => current ?? sent)
      }
      handlePlanError(planError, lang, sent ? (sent.type === 'pdf' ? 'pdf' : 'photo') : 'chat')
      return
    }

    // Not answered (no connection, a server error): the same, so sending it again adds it once and
    // the next request's history never carries it twice
    const { data, errorType, errorCode } = res
    if (errorType || !data?.reply) {
      haptics.error()
      // Codes only, never the message or the attachment (services/monitoring)
      reportAiRequestFailed({ route: 'chat', status: res.status, code: errorCode, errorType: errorType ?? 'NO_REPLY' })
      setMessages((prev) => prev.filter((m) => m.id !== userMsg.id))
      // A file the server can't take (too big, locked, too many pages) stays out; the text comes back
      const fileProblem = attachmentProblem(errorCode, t.attach, strings.iaTransactionsScreen)
      if (!fileProblem) reopen()
      if (fromComposer) {
        setInputText((current) => current || content)
        if (!resend && sent && !fileProblem) setAttachment((current) => current ?? sent)
      }
      setError(fileProblem ?? t.errorGeneric)
      return
    }

    haptics.success()
    const reply = { id: (Date.now() + 1).toString(), role: 'assistant', content: data.reply }
    // Several drafts at once (a ticket with several purchases, a screenshot, a statement): one card
    const drafts = Array.isArray(data.drafts) ? data.drafts.filter((d) => d?.kind === 'create' || isCardPayment(d)) : []
    let withDraft = drafts.length
      ? { ...reply, batch: { drafts, statement: data.statement ?? null, meta: data.batch ?? null } }
      : data.draft
      ? { ...reply, draft: data.draft }
      : reply
    // The chat asks which account a statement, a screenshot or a ticket is from: the same file goes
    // again with the one picked (tapped, or typed while the question is the last message)
    const request = data.attachmentRequest
    if (sent && request?.choices?.length && ACCOUNT_REQUESTS[request.reason]?.includes(sent.type)) {
      const { accountId, ...file } = sent
      requestFiles.current.set(reply.id, file)
      withDraft = { ...withDraft, attachmentRequest: { reason: request.reason, choices: request.choices } }
    }
    setMessages((prev) => [...prev, withDraft])
  }

  const canSend = (!!inputText.trim() || !!attachment) && !isLoading && !attaching

  return (
    <View style={[{ flex: 1 }, screenBackground()]} onLayout={ANDROID ? (e) => setScreenHeight(e.nativeEvent.layout.height) : undefined}>
      {/* The empty state already shows the logo and the wordmark; the header only carries it once a chat starts. */}
      {/* headerTitleAlign: Android starts a bar's title at the left; iOS already centers it */}
      <Stack.Screen
        options={{
          title: '',
          headerTitleAlign: 'center',
          headerTitle: messages.length > 0 ? () => <Wordmark ai size={17} /> : '',
          // Android's bar is solid (theme/navigation), in the plain page color: against the chat's
          // lit canvas that left a straight edge. Here it's the canvas itself, the screen's own slice
          // of it, so the two meet without a seam and messages still pass out of sight beneath it.
          ...(ANDROID && {
            headerStyle: { backgroundColor: 'transparent' },
            headerBackground: () => (
              <View style={{ flex: 1, overflow: 'hidden' }}>
                <View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: screenHeight }, screenBackground()]} />
              </View>
            ),
          }),
        }}
      />
      <SettingsButton />
      {messages.length > 0 || newTransaction ? (
        <Stack.Toolbar placement="right">
          {messages.length > 0 ? <Stack.Toolbar.Button icon={tbIcon('square.and.pencil', 'edit_square')} accessibilityLabel={t.newChatBtn} onPress={startNewChat}>{t.newChatBtn}</Stack.Toolbar.Button> : null}
          {newTransaction}
        </Stack.Toolbar>
      ) : null}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <FlatList
          ref={listRef}
          data={messages}
          extraData={`${colors.scheme}:${busyDraft}:${accounts.length}`}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <MessageBubble message={item} draftCard={renderDraft(item)} />}
          // The header is transparent and floats over the list. Its height goes in as padding rather
          // than an automatic inset: scrollToEnd clamps at offset 0, and with an automatic inset the
          // resting offset is negative, so a short chat used to jump up and hide under the header.
          contentInsetAdjustmentBehavior="never"
          scrollIndicatorInsets={{ top: headerHeight }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onScrollBeginDrag={() => { dragging.current = true }}
          onScrollEndDrag={settleDrag}
          onMomentumScrollEnd={(e) => {
            settleDrag(e)
            dragging.current = false
          }}
          onContentSizeChange={() => followEnd(true)}
          onLayout={() => followEnd(false)}
          contentContainerStyle={{ flexGrow: 1, ...sides, paddingTop: headerHeight + space.m, paddingBottom: space.l, gap: space.l }}
          ListEmptyComponent={
            <EmptyState
              t={t}
              onPick={(s) => {
                // The PDF example opens the picker; the others go into the input to send or edit
                if (s.kind === 'pdf') return openSource('pdf')
                setInputText(s.text)
                inputRef.current?.focus()
              }}
            />
          }
          ListFooterComponent={isLoading ? <LoadingBubble /> : null}
        />

        {/* Composer: the native SafeAreaView pads by this view's safe area, which includes the tab bar.
            While the keyboard is up the tab bar is hidden behind it, so drop that padding. Android's
            floating bar isn't in the safe area: there the composer clears it by its inset instead. */}
        <SafeAreaView edges={keyboardVisible || tabInset ? [] : ['bottom']} style={{ ...sides, paddingBottom: space.s + tabInset }}>
          {/* The credits left; not while a message is on its way or being typed */}
          <CreditMeter hidden={isLoading || keyboardVisible} compact style={{ paddingHorizontal: space.s, marginBottom: space.m }} />
          {error ? (
            <Animated.View entering={FadeInDown} exiting={FadeOut} layout={LinearTransition} style={{ marginBottom: space.s }}>
              <HapticPressable haptic="none" onPress={() => setError(null)}>
                <Glass radius={radius.m} tint={colors.dangerGlass} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: 10, paddingHorizontal: space.m }}>
                  <Icon name="exclamationmark.triangle.fill" md="error" size={15} color={colors.danger} />
                  <Text variant="footnote" style={{ flex: 1 }}>{error}</Text>
                  <Icon name="xmark" md="close" size={12} color={colors.secondaryLabel} />
                </Glass>
              </HapticPressable>
            </Animated.View>
          ) : null}

          {attachment ? <AttachmentChip attachment={attachment} t={t.attach} onRemove={() => setAttachment(null)} /> : null}

          <Glass radius={radius.xl} interactive style={{ gap: 4, paddingHorizontal: 6, paddingVertical: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
              <RoundButton
                icon={attachOpen ? 'xmark' : 'plus'}
                md={attachOpen ? 'close' : 'add'}
                label={attachOpen ? t.attach.close : t.attach.label}
                onPress={toggleAttach}
                disabled={attachDisabled}
              />
              <TextInput
                ref={inputRef}
                testID={CHAT_INPUT_ID}
                value={inputText}
                onChangeText={onChangeInput}
                placeholder={dictation.listening ? t.voice.listening : attachment ? t.attach.placeholder : t.inputPlaceholder}
                placeholderTextColor={colors.tertiaryLabel}
                keyboardAppearance={colors.scheme}
                selectionColor={colors.highlight}
                multiline
                maxLength={500}
                autoCapitalize="sentences"
                onFocus={() => {
                  atEnd.current = true
                  scrollToBottom(true)
                }}
                style={{ flex: 1, color: colors.label, fontSize: 16, lineHeight: 22, ...font('400'), paddingTop: 9, paddingBottom: 9, paddingHorizontal: space.xs, maxHeight: 120 }}
              />
              <MicButton listening={dictation.listening} onPress={dictation.toggle} disabled={isLoading} t={t.voice} />
              <HapticPressable
                haptic="none"
                disabled={!canSend}
                onPress={() => void sendMessage()}
                accessibilityLabel="Send"
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  alignItems: 'center',
                  justifyContent: 'center',
                  experimental_backgroundImage: canSend ? brandGradient : undefined,
                  backgroundColor: canSend ? undefined : colors.surfaceStrong,
                }}
              >
                <Icon name="arrow.up" md="arrow_upward" size={18} color={canSend ? colors.onTint : colors.tertiaryLabel} weight="bold" />
              </HapticPressable>
            </View>
            {/* The + opens the sources under the input: camera, photos, PDF */}
            {attachOpen ? (
              <Animated.View entering={FadeInDown.duration(180)} exiting={FadeOut.duration(120)} style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: 2, paddingBottom: 2 }}>
                {attachSources.map((s) => (
                  <HapticPressable
                    key={s.source}
                    haptic="light"
                    pressScale={0.95}
                    disabled={isLoading || attaching}
                    onPress={() => openSource(s.source)}
                    accessibilityRole="button"
                    accessibilityLabel={s.label}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 999, borderCurve: 'continuous', backgroundColor: colors.surfaceStrong }}
                  >
                    <Icon name={s.icon} md={s.md} size={20} color={colors.label} weight="semibold" />
                    <Text variant="footnote" weight="medium">{s.short}</Text>
                  </HapticPressable>
                ))}
              </Animated.View>
            ) : null}
          </Glass>
        </SafeAreaView>
      </KeyboardAvoidingView>
      <CutoffSheet
        visible={cutoffAsk != null}
        onClose={() => setCutoffAsk(null)}
        cardName={cutoffAsk?.card?.name ?? ''}
        cutoffDay={cutoffAsk?.card?.cutoffDay ?? null}
        dueDay={cutoffAsk?.card?.dueDay ?? null}
        onSave={saveCutoffAsk}
        onSkip={cutoffAsk?.skip ? () => { const skip = cutoffAsk.skip; setCutoffAsk(null); void skip() } : undefined}
      />
    </View>
  )
}

export default ChatScreen
