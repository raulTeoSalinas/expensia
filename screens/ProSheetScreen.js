import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { Easing, FadeInDown, useReducedMotion } from 'react-native-reanimated'
import { BlurView } from 'expo-blur'
import { router } from 'expo-router'
import Text from '@components/Text'
import ProHeading from '@components/ProHeading'
import McpSummaryWidget, { McpRecorded } from '@components/McpSummaryWidget'
import { Button, Icon } from '@components/ui'
import { useColors } from '@context/themeContext'
import useProOffer from '@hooks/useProOffer'
import { useTranslation } from '@hooks/useTranslation'
import { inkOn, palette } from '@theme/colors'
import { radius, space } from '@theme/tokens'
import { useWindowLayout } from '@hooks/useWindowLayout'

const SWATCH = { lime: palette.lime, teal: palette.tealSoft, lavender: palette.lavender, amber: palette.amber }

// The result of the example comes in a moment after what it starts from
const later = (reduce, delay = 350) => (reduce ? undefined : FadeInDown.delay(delay).duration(260).easing(Easing.out(Easing.cubic)))

// One transaction as the app lists it
function SampleRow({ row, last }) {
  const colors = useColors()
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        paddingVertical: space.s + 2,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: colors.separator,
      }}
    >
      <View style={{ width: 26, height: 26, borderRadius: 8, backgroundColor: SWATCH[row.color] ?? palette.lime }} />
      <View style={{ flex: 1 }}>
        <Text variant="subhead" weight="medium" numberOfLines={1}>
          {row.name}
        </Text>
        <Text variant="caption" color="tertiaryLabel">
          {row.meta}
        </Text>
      </View>
      <Text variant="subhead" weight="bold" style={{ fontVariant: ['tabular-nums'] }}>
        {row.amount}
      </Text>
    </View>
  )
}

// The card that holds an example
function SampleCard({ children, style }) {
  const colors = useColors()
  return (
    <View
      style={[
        {
          borderRadius: radius.xl,
          borderCurve: 'continuous',
          borderWidth: 1,
          borderColor: colors.separator,
          backgroundColor: colors.surface,
          paddingHorizontal: space.l,
          paddingVertical: space.s,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}

function Arrow() {
  const colors = useColors()
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xs }}>
      <Icon name="arrow.down" md="arrow_downward" size={16} color={colors.tertiaryLabel} weight="semibold" />
    </View>
  )
}

function Bubble({ text, mine }) {
  const colors = useColors()
  return (
    <View
      style={{
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: '86%',
        paddingHorizontal: space.m,
        paddingVertical: space.s,
        borderRadius: 16,
        borderBottomRightRadius: mine ? 4 : 16,
        borderBottomLeftRadius: mine ? 16 : 4,
        backgroundColor: mine ? colors.tintFill : colors.surfaceStrong,
      }}
    >
      <Text variant="subhead" style={mine ? { color: inkOn(colors.tintFill) } : null}>
        {text}
      </Text>
    </View>
  )
}

function Sample({ source, t }) {
  const colors = useColors()
  const reduce = useReducedMotion()
  if (source === 'voice' || source === 'photo') {
    return (
      <View>
        <SampleCard>
          {source === 'voice' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: space.s }}>
              <Icon name="waveform" md="graphic_eq" size={18} color={colors.tint} />
              <Text variant="callout" style={{ flex: 1, fontStyle: 'italic' }}>
                {t.voiceSaid}
              </Text>
            </View>
          ) : (
            <View style={{ paddingVertical: space.s, gap: 4 }}>
              <Text variant="footnote" weight="bold">
                {t.receiptStore}
              </Text>
              {t.receiptLines.map(([item, price]) => (
                <View key={item} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text variant="caption" color="secondaryLabel">
                    {item}
                  </Text>
                  <Text variant="caption" color="secondaryLabel" style={{ fontVariant: ['tabular-nums'] }}>
                    {price}
                  </Text>
                </View>
              ))}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.separator, borderStyle: 'dashed', paddingTop: 4 }}>
                <Text variant="caption" weight="bold">
                  {t.receiptTotal}
                </Text>
                <Text variant="caption" weight="bold" style={{ fontVariant: ['tabular-nums'] }}>
                  $157.40
                </Text>
              </View>
            </View>
          )}
        </SampleCard>
        <Arrow />
        <Animated.View entering={later(reduce)}>
          <SampleCard>
            {t.rows[source].map((row, i, all) => (
              <SampleRow key={row.name} row={row} last={i === all.length - 1} />
            ))}
          </SampleCard>
        </Animated.View>
      </View>
    )
  }

  if (source === 'pdf') {
    const rows = t.rows.pdf
    const clear = rows.filter((r) => !r.blur)
    const blurred = rows.filter((r) => r.blur)
    return (
      <View style={{ gap: space.s }}>
        <SampleCard style={{ paddingBottom: 0 }}>
          {clear.map((row) => (
            <SampleRow key={row.name} row={row} />
          ))}
          <View>
            {blurred.map((row, i) => (
              <SampleRow key={row.name} row={row} last={i === blurred.length - 1} />
            ))}
            <BlurView
              intensity={14}
              tint={colors.scheme === 'light' ? 'light' : 'dark'}
              style={{ position: 'absolute', top: 0, bottom: 0, left: -space.l, right: -space.l }}
            />
            <View
              style={{
                position: 'absolute',
                left: -space.l,
                right: -space.l,
                bottom: 0,
                height: 64,
                justifyContent: 'flex-end',
                alignItems: 'center',
                paddingBottom: space.s,
                experimental_backgroundImage: `linear-gradient(180deg, transparent, ${colors.background} 75%)`,
              }}
            >
              <Text variant="footnote" weight="bold" color="tint">
                {t.pdfMore}
              </Text>
            </View>
          </View>
        </SampleCard>
        <Text variant="caption" color="secondaryLabel">
          {t.pdfNote}
        </Text>
      </View>
    )
  }

  if (source === 'chat') {
    return (
      <SampleCard style={{ paddingVertical: space.l, gap: space.s }}>
        <Bubble text={t.chatAsk} mine />
        <Animated.View entering={later(reduce)}>
          <Bubble text={t.chatAnswer} />
        </Animated.View>
      </SampleCard>
    )
  }

  if (source === 'mcp') {
    // In Claude or ChatGPT: a question and Expensia's summary, then a request that records. The
    // summary keeps its top three categories so both fit.
    return (
      <View style={{ gap: space.s }}>
        <Bubble text={t.mcpAsk} mine />
        <Animated.View entering={later(reduce)}>
          <McpSummaryWidget w={t.mcpWidget} bars={3} actions={false} />
        </Animated.View>
        <Animated.View entering={later(reduce, 900)} style={{ gap: space.s }}>
          <Bubble text={t.mcpAskWrite} mine />
          <McpRecorded r={t.mcpRecorded} />
        </Animated.View>
      </View>
    )
  }

  if (source === 'export') {
    // A month's report as the PDF and the Excel file have it, then the two files
    return (
      <View style={{ gap: space.s }}>
        <SampleCard style={{ paddingVertical: space.m, gap: space.m }}>
          <Text variant="footnote" weight="bold">
            {t.exportMonth}
          </Text>
          <View style={{ flexDirection: 'row', gap: space.s }}>
            {t.exportTotals.map(([label, value], i) => (
              <View key={label} style={{ flex: 1, gap: 2 }}>
                <Text variant="caption2" color="tertiaryLabel" style={{ letterSpacing: 0.8, textTransform: 'uppercase' }}>
                  {label}
                </Text>
                <Text
                  variant="subhead"
                  weight="bold"
                  style={{ fontVariant: ['tabular-nums'], color: i === 0 ? colors.income : i === 1 ? colors.expense : colors.label }}
                >
                  {value}
                </Text>
              </View>
            ))}
          </View>
          <View style={{ gap: space.s }}>
            {t.exportBars.map(([name, share], i) => (
              <View key={name} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <Text variant="caption" color="secondaryLabel" numberOfLines={1} style={{ width: 92 }}>
                  {name}
                </Text>
                <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.surfaceStrong, overflow: 'hidden' }}>
                  <Animated.View
                    entering={later(reduce, 250 + i * 90)}
                    style={{ width: `${Math.round((share / t.exportBars[0][1]) * 100)}%`, height: '100%', borderRadius: 4, backgroundColor: palette.lime }}
                  />
                </View>
                <Text variant="caption" color="secondaryLabel" style={{ width: 34, textAlign: 'right', fontVariant: ['tabular-nums'] }}>
                  {`${Math.round(share * 100)}%`}
                </Text>
              </View>
            ))}
          </View>
        </SampleCard>
        <Animated.View entering={later(reduce, 550)} style={{ flexDirection: 'row', gap: space.s }}>
          {t.exportFiles.map((file) => (
            <View
              key={file}
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: space.m,
                paddingVertical: space.s,
                borderRadius: radius.capsule,
                borderWidth: 1,
                borderColor: colors.separator,
                backgroundColor: colors.surface,
              }}
            >
              <Icon name={file.endsWith('.pdf') ? 'doc.richtext' : 'tablecells'} md={file.endsWith('.pdf') ? 'picture_as_pdf' : 'table_chart'} size={14} color={colors.tint} />
              <Text variant="caption" weight="medium" numberOfLines={1} style={{ flex: 1 }}>
                {file}
              </Text>
            </View>
          ))}
        </Animated.View>
      </View>
    )
  }

  // sync: the same data on this iPhone and on another device
  const device = (icon, md, name) => (
    <View style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: space.m }}>
      <Icon name={icon} md={md} size={26} color={colors.label} />
      <Text variant="footnote" weight="bold">
        {name}
      </Text>
      <Text variant="caption" color="secondaryLabel" style={{ textAlign: 'center' }}>
        {t.syncSame}
      </Text>
    </View>
  )
  return (
    <SampleCard>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {device('iphone', 'smartphone', t.syncThis)}
        <Icon name="checkmark.icloud.fill" md="cloud_done" size={22} color={colors.positive} />
        <Animated.View entering={later(reduce)} style={{ flex: 1 }}>
          {device('laptopcomputer.and.ipad', 'devices', t.syncOther)}
        </Animated.View>
      </View>
    </SampleCard>
  )
}

/**
 * What a Pro feature does, before the paywall: the feature's own title and an example labeled
 * as one. Opened when the feature needs Pro (before calling the server when plans are enforced,
 * or on a 402). The button leads to the paywall with this `source`.
 */
export default function ProSheetScreen({ source }) {
  // Clear of a side tab bar; a centered column on a window wider than a phone, measured on the
  // screen itself so a sheet on an iPad goes by its own width
  const layout = useWindowLayout()
  const sides = layout.pad()
  const insets = useSafeAreaInsets()
  const strings = useTranslation().subscription
  const t = strings.sheet
  const { trialDays } = useProOffer()

  return (
    <View onLayout={layout.measure} style={{ ...sides, paddingTop: space.xxxl, paddingBottom: Math.max(insets.bottom, space.l), gap: space.l }}>
      <View style={{ gap: space.s }}>
        <ProHeading source={source} size={26} />
        <Text variant="subhead" color="secondaryLabel">
          {t.subtitles[source]}
        </Text>
      </View>
      <View style={{ gap: space.s }}>
        {/* What follows is an example, not the user's data */}
        <Text variant="caption2" color="tertiaryLabel" style={{ letterSpacing: 1.2, textTransform: 'uppercase' }}>
          {t.sample}
        </Text>
        <Sample source={source} t={t} />
      </View>
      <Button
        title={trialDays ? t.ctaTrial(trialDays) : t.ctaPlans}
        onPress={() => router.replace({ pathname: '/paywall', params: { source } })}
        style={{ marginTop: space.s }}
      />
    </View>
  )
}
