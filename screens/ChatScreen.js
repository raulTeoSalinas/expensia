import { use, useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Keyboard, KeyboardAvoidingView, Text as RNText, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Animated, { FadeIn, FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated'
import { Stack } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import Text from '@components/Text'
import Wordmark, { LogoMark } from '@components/Wordmark'
import { Glass, HapticPressable, Icon, screenBackground } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useTranslation } from '@hooks/useTranslation'
import { callAPI } from '../services/apiService'
import haptics from '@utils/haptics'
import { brandGradient, colors } from '@theme/colors'
import { font, gutter, radius, space } from '@theme/tokens'

const MONO = process.env.EXPO_OS === 'ios' ? 'Menlo' : 'monospace'
const BODY = { fontSize: 15.5, lineHeight: 23, color: colors.label, ...font('400') }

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

  return <RNText selectable style={BODY}>{elements}</RNText>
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

// ─── Pieces ──────────────────────────────────────────────────────────────────

function AssistantAvatar() {
  return (
    <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', experimental_backgroundImage: brandGradient }}>
      <Icon name="sparkles" md="auto_awesome" size={14} color={colors.onTint} weight="semibold" />
    </View>
  )
}

function CopyButton({ text }) {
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

function MessageBubble({ message }) {
  if (message.role === 'user') {
    return (
      <Animated.View entering={FadeInDown.springify().damping(18)} style={{ alignSelf: 'flex-end', maxWidth: '82%' }}>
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
          <Text selectable style={{ ...BODY, color: colors.onTint }}>{message.content}</Text>
        </View>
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
      <AssistantAvatar />
      <Glass radius={radius.l} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: 10, paddingHorizontal: 14, flexShrink: 1, borderTopLeftRadius: 6 }}>
        <ActivityIndicator size="small" color={colors.highlight} />
        <Animated.View key={index} entering={FadeInDown.duration(240)} style={{ flexShrink: 1 }}>
          <Text variant="subhead" color="secondaryLabel" style={{ fontStyle: 'italic' }}>{msgs[index]}</Text>
        </Animated.View>
      </Glass>
    </Animated.View>
  )
}

function EmptyState({ t, onPick }) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: space.xl, paddingVertical: space.xl }}>
      <View style={{ alignItems: 'center', gap: space.m }}>
        <LogoMark size={64} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 6 }}>
          <Text variant="title2">{t.emptyTitle.split('ExpensIA')[0].trim()}</Text>
          <Wordmark ai size={21} role="text" />
        </View>
        <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center', paddingHorizontal: space.l }}>{t.emptySubtitle}</Text>
      </View>
      <View style={{ gap: space.s }}>
        {t.suggestions.map((s, i) => (
          <Animated.View key={s} entering={FadeInDown.delay(80 * i).springify().damping(18)}>
            <HapticPressable haptic="selection" pressScale={0.97} onPress={() => onPick(s)}>
              <Glass radius={radius.l} interactive style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: 14, paddingHorizontal: space.l }}>
                <Icon name="text.bubble" md="chat_bubble_outline" size={17} color={colors.highlight} />
                <Text variant="subhead" style={{ flex: 1 }}>{s}</Text>
                <Icon name="arrow.up.left" md="north_west" size={13} color={colors.tertiaryLabel} />
              </Glass>
            </HapticPressable>
          </Animated.View>
        ))}
      </View>
    </View>
  )
}

// ─── ChatScreen ──────────────────────────────────────────────────────────────

const ChatScreen = () => {
  const { user } = use(ExpensiaContext)
  const strings = useTranslation()
  const t = strings.chatScreen

  const [messages, setMessages] = useState([])
  const [inputText, setInputText] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  const [keyboardVisible, setKeyboardVisible] = useState(false)

  const listRef = useRef(null)
  const inputRef = useRef(null)

  const scrollToBottom = useCallback((animated = true) => {
    setTimeout(() => listRef.current?.scrollToEnd({ animated }), 60)
  }, [])

  useEffect(() => {
    if (messages.length > 0 || isLoading) scrollToBottom()
  }, [messages.length, isLoading, scrollToBottom])

  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => {
      setKeyboardVisible(true)
      scrollToBottom(false)
    })
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboardVisible(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [scrollToBottom])

  const startNewChat = () => {
    haptics.medium()
    setMessages([])
    setError(null)
    setInputText('')
  }

  const sendMessage = async () => {
    const content = inputText.trim()
    if (!content || isLoading) return
    haptics.light()

    const userMsg = { id: Date.now().toString(), role: 'user', content }
    const nextMessages = [...messages, userMsg]
    setMessages(nextMessages)
    setInputText('')
    setIsLoading(true)
    setError(null)

    const { data, errorType } = await callAPI('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        messages: nextMessages.slice(-30).map((m) => ({ role: m.role, content: m.content })),
        language: user?.language ?? 'es',
        userName: user?.name ?? 'User',
        clientDate: new Date().toISOString().split('T')[0],
      }),
    })

    setIsLoading(false)

    if (errorType || !data?.reply) {
      haptics.error()
      setError(t.errorGeneric)
      return
    }

    haptics.success()
    setMessages((prev) => [...prev, { id: (Date.now() + 1).toString(), role: 'assistant', content: data.reply }])
  }

  const canSend = !!inputText.trim() && !isLoading

  return (
    <View style={[{ flex: 1 }, screenBackground]}>
      <Stack.Screen options={{ headerTitle: () => <Wordmark ai size={17} /> }} />
      {messages.length > 0 ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="square.and.pencil" accessibilityLabel={t.newChatBtn} onPress={startNewChat} />
        </Stack.Toolbar>
      ) : null}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <MessageBubble message={item} />}
          contentInsetAdjustmentBehavior="automatic"
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: gutter, paddingTop: space.m, paddingBottom: space.l, gap: space.l }}
          ListEmptyComponent={
            <EmptyState
              t={t}
              onPick={(s) => {
                setInputText(s)
                inputRef.current?.focus()
              }}
            />
          }
          ListFooterComponent={isLoading ? <LoadingBubble /> : null}
        />

        {/* Composer: the native SafeAreaView pads by this view's safe area, which includes the tab bar.
            While the keyboard is up the tab bar is hidden behind it, so drop that padding. */}
        <SafeAreaView edges={keyboardVisible ? [] : ['bottom']} style={{ paddingHorizontal: gutter, paddingBottom: space.s }}>
          {error ? (
            <Animated.View entering={FadeInDown} exiting={FadeOut} layout={LinearTransition} style={{ marginBottom: space.s }}>
              <HapticPressable haptic="none" onPress={() => setError(null)}>
                <Glass radius={radius.m} tint="rgba(255, 69, 58, 0.35)" style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: 10, paddingHorizontal: space.m }}>
                  <Icon name="exclamationmark.triangle.fill" md="error" size={15} color={colors.danger} />
                  <Text variant="footnote" style={{ flex: 1 }}>{error}</Text>
                  <Icon name="xmark" md="close" size={12} color={colors.secondaryLabel} />
                </Glass>
              </HapticPressable>
            </Animated.View>
          ) : null}

          <Glass radius={radius.xl} interactive style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.s, paddingLeft: space.l, paddingRight: 6, paddingVertical: 6 }}>
            <TextInput
              ref={inputRef}
              value={inputText}
              onChangeText={setInputText}
              placeholder={t.inputPlaceholder}
              placeholderTextColor={colors.tertiaryLabel}
              keyboardAppearance="dark"
              selectionColor={colors.highlight}
              multiline
              maxLength={500}
              autoCapitalize="sentences"
              onFocus={() => scrollToBottom(true)}
              style={{ flex: 1, color: colors.label, fontSize: 16, lineHeight: 22, ...font('400'), paddingTop: 9, paddingBottom: 9, maxHeight: 120 }}
            />
            <HapticPressable
              haptic="none"
              disabled={!canSend}
              onPress={sendMessage}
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
          </Glass>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  )
}

export default ChatScreen
