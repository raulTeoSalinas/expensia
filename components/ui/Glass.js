import { useEffect, useState } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { BlurView } from 'expo-blur'
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect'
import { useColors } from '@context/themeContext'
import { radius as radii } from '@theme/tokens'

export const canUseGlass = (() => {
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable()
  } catch {
    return false
  }
})()

export function useReduceTransparency() {
  const [reduce, setReduce] = useState(false)
  useEffect(() => {
    AccessibilityInfo.isReduceTransparencyEnabled?.().then(setReduce).catch(() => {})
    const sub = AccessibilityInfo.addEventListener?.('reduceTransparencyChanged', setReduce)
    return () => sub?.remove?.()
  }, [])
  return reduce
}

/**
 * Liquid glass surface (iOS 26+), with a blur fallback on older iOS / Android and
 * a solid surface when Reduce Transparency is on. Never clip (overflow hidden) a
 * GlassView or its ancestors; it clips itself via borderRadius.
 *
 * @param {{ radius?: number, interactive?: boolean, tint?: string, variant?: 'regular'|'clear' }} props
 */
export default function Glass({
  children,
  style,
  radius = radii.xl,
  interactive = false,
  tint,
  variant = 'regular',
  ...rest
}) {
  const reduceTransparency = useReduceTransparency()
  const colors = useColors()
  const shape = { borderRadius: radius, borderCurve: 'continuous' }

  if (reduceTransparency) {
    return (
      <View style={[shape, { backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border }, style]} {...rest}>
        {children}
      </View>
    )
  }

  if (canUseGlass) {
    return (
      <GlassView
        glassEffectStyle={variant}
        isInteractive={interactive}
        tintColor={tint}
        colorScheme={colors.scheme}
        style={[shape, style]}
        {...rest}
      >
        {children}
      </GlassView>
    )
  }

  return (
    <BlurView
      tint={colors.scheme === 'light' ? 'systemThinMaterialLight' : 'systemThinMaterialDark'}
      intensity={60}
      style={[shape, { overflow: 'hidden', backgroundColor: tint ?? colors.surface, borderWidth: 1, borderColor: colors.border }, style]}
      {...rest}
    >
      {children}
    </BlurView>
  )
}
