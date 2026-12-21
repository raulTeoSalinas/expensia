import { SymbolView } from 'expo-symbols'
import { useColors } from '@context/themeContext'

/**
 * SF Symbol on iOS, Material Symbol on Android (pass `md`).
 * @param {{ name: string, md?: string, size?: number, color?: string, weight?: string, style?: any }} props
 */
export default function Icon({ name, md, size = 20, color: colorProp, weight = 'medium', style, ...rest }) {
  const colors = useColors()
  const color = colorProp ?? colors.label
  return (
    <SymbolView
      name={md ? { ios: name, android: md, web: md } : name}
      size={size}
      tintColor={color}
      weight={weight}
      resizeMode="scaleAspectFit"
      style={[{ width: size, height: size }, style]}
      {...rest}
    />
  )
}
