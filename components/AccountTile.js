import { useState } from 'react'
import { View } from 'react-native'
import { Image } from 'expo-image'
import Text from '@components/Text'
import { ColorTile } from '@components/ui'
import { BANK_LOGOS } from '@constants/bankLogos'
import { bankIdOf, bankInitials, bankOf } from '@utils/banks'
import { brandEdge, inkOn, palette } from '@theme/colors'
import { useColors } from '@context/themeContext'

/**
 * A bank's logo in the same rounded tile as the account icons. Logos come as app-icon squares,
 * some with transparent corners, so they sit on white like on a home screen. If the image can't be
 * drawn, the tile falls back to the brand color with the bank's initials.
 */
export function BankTile({ bank, size = 40 }) {
  useColors() // re-render on theme change: the fallback's outline depends on it
  // Remembered per bank: the same tile showing another bank (a sheet's preview) tries its logo again
  const [failedId, setFailedId] = useState(null)
  const source = bank ? BANK_LOGOS[bank.id] ?? null : null
  const showLogo = source && failedId !== bank.id
  const tile = {
    width: size,
    height: size,
    borderRadius: size * 0.3,
    borderCurve: 'continuous',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: showLogo ? palette.white : bank?.brandColor ?? palette.white,
  }
  if (showLogo) {
    return (
      <View style={tile} accessibilityLabel={bank.name}>
        <Image source={source} style={{ width: size, height: size }} contentFit="cover" onError={() => setFailedId(bank.id)} />
      </View>
    )
  }
  // The fallback is filled with the brand color as it is; an outline keeps it from vanishing on the card
  const edge = brandEdge(bank?.brandColor)
  return (
    <View style={[tile, edge ? { borderWidth: 1, borderColor: edge } : null]} accessibilityLabel={bank?.name}>
      <Text weight="bold" style={{ fontSize: Math.round(size * 0.36), lineHeight: Math.round(size * 0.44), color: inkOn(bank?.brandColor ?? palette.white) }} allowFontScaling={false}>
        {bankInitials(bank)}
      </Text>
    </View>
  )
}

/**
 * An account's tile: its bank's logo when its icon is `bank:<id>`, otherwise its icon on its color.
 * Takes the same props as ColorTile, so it drops in wherever an account icon is drawn.
 */
export default function AccountTile({ icon, color, size = 40, iconSize, ink }) {
  const bank = bankOf(icon)
  if (bank) return <BankTile bank={bank} size={size} />
  // A bank id this build doesn't know (say, from a newer catalog) shows the plain bank icon
  const glyph = !icon || bankIdOf(icon) !== null ? 'bank' : icon
  return <ColorTile color={color} size={size} icon={glyph} iconSize={iconSize} ink={ink} />
}
