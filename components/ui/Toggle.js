import { Switch } from 'react-native'
import { Host, Toggle as SwiftToggle } from '@expo/ui/swift-ui'
import { disabled as disabledMod, labelsHidden, tint } from '@expo/ui/swift-ui/modifiers'
import { useColors } from '@context/themeContext'
import haptics from '@utils/haptics'

/**
 * On/off switch. On iOS it is SwiftUI's native Toggle, which flips on a tap as well as a drag
 * (React Native's Switch only responds to dragging on iOS 26+). Elsewhere it falls back to RN's Switch.
 *
 * @param {{ value: boolean, onValueChange: (v: boolean) => void, disabled?: boolean, accessibilityLabel?: string }} props
 */
export default function Toggle({ value, onValueChange, disabled, accessibilityLabel }) {
  const colors = useColors()
  const change = (v) => {
    haptics.selection()
    onValueChange(v)
  }

  if (process.env.EXPO_OS !== 'ios') {
    return <Switch value={value} onValueChange={change} disabled={disabled} trackColor={{ true: colors.tintFill }} accessibilityLabel={accessibilityLabel} />
  }

  return (
    <Host matchContents>
      <SwiftToggle
        isOn={value}
        onIsOnChange={change}
        label={accessibilityLabel}
        modifiers={[labelsHidden(), tint(colors.tintFill), ...(disabled ? [disabledMod(true)] : [])]}
      />
    </Host>
  )
}
