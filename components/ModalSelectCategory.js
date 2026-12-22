import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { BottomSheetTextInput } from '@gorhom/bottom-sheet'
import Text from '@components/Text'
import { FieldLabel, HapticPressable, Icon, MappedIcon, Sheet } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import { useCustomCategories } from '@hooks/queries'
import { PICKABLE_CATEGORIES } from '@utils/category'
import { sortCategoriesByDisplayName } from '@utils/sortCategoriesByDisplayName'
import haptics from '@utils/haptics'
import { categoryColor, categoryInk } from '@theme/colors'
import { font, radius, space } from '@theme/tokens'
import CreateCategorySheet from './CreateCategorySheet'

const matches = (c, q) => !q || (c.nameES ?? '').toLowerCase().includes(q) || (c.nameEN ?? '').toLowerCase().includes(q)

// Same treatment as the Resumen breakdown: a tile filled with the category's color and the glyph
// inked dark or white for contrast. Selection is the app's lime ring, never the category hue.
function CategoryTile({ category, label, selected, onPress, dashed = false, icon }) {
  const colors = useColors()
  const fill = dashed ? colors.tintWash : categoryColor(category)
  return (
    <View style={{ width: '33.333%', padding: 4 }}>
      <HapticPressable
        haptic="none"
        pressScale={0.93}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        style={{
          height: 96,
          borderRadius: radius.l,
          borderCurve: 'continuous',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.s,
          paddingHorizontal: space.xs,
          backgroundColor: selected ? colors.tintWash : colors.surface,
          borderWidth: dashed ? 1.5 : 1,
          borderStyle: dashed ? 'dashed' : 'solid',
          borderColor: selected ? colors.tint : dashed ? colors.quaternaryLabel : 'transparent',
        }}
      >
        <View style={{ width: 40, height: 40, borderRadius: 12, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: fill }}>
          {icon ?? <MappedIcon name={category.icon} size={19} color={categoryInk(category)} />}
        </View>
        <Text variant="caption" weight={selected ? 'bold' : 'medium'} numberOfLines={2} style={{ textAlign: 'center' }}>{label}</Text>
      </HapticPressable>
    </View>
  )
}

/** Category picker sheet (grid). Props unchanged from the previous implementation. */
const ModalSelectCategory = ({ modalVisible, setModalVisible, selectedValue, handleSelectedModal, type }) => {
  const colors = useColors()
  const strings = useTranslation()
  const lang = useLanguage()
  const t = strings.createCategorySheet
  const ms = strings.modalSelectCategory
  const { data: customData = [] } = useCustomCategories()
  const [createVisible, setCreateVisible] = useState(false)
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (!modalVisible) setQuery('')
  }, [modalVisible])

  const builtIn = useMemo(() => sortCategoriesByDisplayName(type ? PICKABLE_CATEGORIES.filter((c) => c.type === type) : PICKABLE_CATEGORIES, lang), [type, lang])
  const custom = useMemo(
    () =>
      sortCategoriesByDisplayName(
        (type ? customData.filter((c) => c.type === type) : customData).map((c) => ({ id: c.id, nameEN: c.name, nameES: c.name, type: c.type, icon: c.icon, color: c.color ?? null, isCustom: true })),
        lang
      ),
    [type, customData, lang]
  )

  const q = query.trim().toLowerCase()
  const many = builtIn.length + custom.length > 9
  const fBuiltIn = builtIn.filter((c) => matches(c, q))
  const fCustom = custom.filter((c) => matches(c, q))
  const label = (c) => (lang === 'en' ? c.nameEN : c.nameES)

  const pick = (category) => {
    haptics.selection()
    handleSelectedModal(category)
    setModalVisible(false)
  }

  const searchBar = many ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, height: 44, paddingHorizontal: space.m, borderRadius: radius.l, backgroundColor: colors.surface }}>
      <Icon name="magnifyingglass" md="search" size={16} color={colors.tertiaryLabel} />
      <BottomSheetTextInput
        value={query}
        onChangeText={setQuery}
        placeholder={ms.searchPlaceholder}
        placeholderTextColor={colors.tertiaryLabel}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={{ flex: 1, color: colors.label, fontSize: 16, ...font('400') }}
      />
    </View>
  ) : null

  return (
    <>
      <Sheet visible={modalVisible} onClose={() => setModalVisible(false)} title={ms.chooseCategory} header={searchBar} snapPoints={['85%']}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
          {fBuiltIn.map((c) => (
            <CategoryTile key={c.id} category={c} label={label(c)} selected={selectedValue?.id === c.id} onPress={() => pick(c)} />
          ))}
        </View>

        {fCustom.length > 0 || !q ? (
          <View style={{ gap: space.s }}>
            <FieldLabel>{t.myCategoriesLabel}</FieldLabel>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
              {fCustom.map((c) => (
                <CategoryTile key={c.id} category={c} label={c.nameES} selected={selectedValue?.id === c.id} onPress={() => pick(c)} />
              ))}
              {!q ? (
                <CategoryTile
                  dashed
                  label={t.newCategoryBtn}
                  icon={<Icon name="plus" md="add" size={18} color={colors.tint} weight="bold" />}
                  onPress={() => {
                    haptics.light()
                    setCreateVisible(true)
                  }}
                />
              ) : null}
            </View>
          </View>
        ) : null}

        {q && fBuiltIn.length === 0 && fCustom.length === 0 ? (
          <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center', paddingVertical: space.l }}>{ms.noResults}</Text>
        ) : null}
      </Sheet>

      <CreateCategorySheet
        visible={createVisible}
        onClose={() => setCreateVisible(false)}
        initialType={type ?? null}
        onSaved={(cat) => pick({ id: cat.id, nameEN: cat.name, nameES: cat.name, type: cat.type, icon: cat.icon, color: cat.color ?? null, isCustom: true })}
      />
    </>
  )
}

export default ModalSelectCategory
