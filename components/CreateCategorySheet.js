import { use, useEffect, useState } from 'react'
import { View } from 'react-native'
import SegmentedControl from '@expo/ui/community/segmented-control'
import { Button, ColorTile, FieldLabel, HapticPressable, MappedIcon, Sheet, TextField } from '@components/ui'
import ColorSwatches from '@components/ColorSwatches'
import { ExpensiaContext, generateId } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { CATEGORY_ICON_OPTIONS } from '@constants/categoryIcons'
import haptics from '@utils/haptics'
import { categoryColor, categoryInk, categoryPalette, colorInPalette } from '@theme/colors'
import { radius, space } from '@theme/tokens'

export default function CreateCategorySheet({
  visible,
  onClose,
  onSaved,
  initialType, // 'e' | 'i' | null — pre-selects type (hides toggle if set)
  editingCategory, // null = create mode | {id, name, type, icon, color} = edit mode
}) {
  const colors = useColors()
  const { addCustomCategory, editCustomCategory } = use(ExpensiaContext)
  const t = useTranslation().createCategorySheet

  const [name, setName] = useState('')
  const [type, setType] = useState('e')
  const [icon, setIcon] = useState(null)
  const [color, setColor] = useState(null) // a picked color's name, null = automatic
  // A new category's id, made when the sheet opens: its automatic color comes from it
  const [draftId, setDraftId] = useState(generateId)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (visible) {
      setName(editingCategory?.name ?? '')
      setType(editingCategory?.type ?? initialType ?? 'e')
      setIcon(editingCategory?.icon ?? null)
      setColor(colorInPalette(editingCategory?.color, categoryPalette(editingCategory ?? { type: initialType ?? 'e' })))
      if (!editingCategory) setDraftId(generateId())
      setSaving(false)
    }
  }, [visible])

  const isEditing = !!editingCategory
  const showTypeToggle = !isEditing && !initialType
  const canSave = name.trim().length > 0 && icon !== null
  const tone = type === 'i' ? colors.income : colors.expense
  const preview = { id: editingCategory?.id ?? draftId, type, isCustom: true, color }
  const autoColor = categoryColor({ ...preview, color: null })

  const handleSave = async () => {
    if (!canSave) {
      haptics.error()
      return
    }
    setSaving(true)
    try {
      let category
      if (isEditing) {
        await editCustomCategory(editingCategory.id, name.trim(), icon, color)
        category = { ...editingCategory, name: name.trim(), icon, color }
      } else {
        category = await addCustomCategory(name.trim(), type, icon, color, draftId)
      }
      haptics.success()
      onSaved?.(category)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={isEditing ? t.editTitle : t.createTitle}
      snapPoints={['85%']}
      footer={<Button title={saving ? t.saving : t.saveBtn} loading={saving} disabled={!canSave} onPress={handleSave} />}
    >
      <TextField
        inSheet
        value={name}
        onChangeText={setName}
        placeholder={t.namePlaceholder}
        maxLength={40}
        returnKeyType="done"
        leading={icon ? <ColorTile color={categoryColor(preview)} size={28} icon={icon} iconSize={16} ink={categoryInk(preview)} /> : null}
      />

      {showTypeToggle ? (
        <View style={{ gap: space.m }}>
          <FieldLabel>{t.typeLabel}</FieldLabel>
          <SegmentedControl
            values={[t.typeExpense, t.typeIncome]}
            selectedIndex={type === 'e' ? 0 : 1}
            onChange={(e) => {
              haptics.selection()
              const next = e.nativeEvent.selectedSegmentIndex === 0 ? 'e' : 'i'
              setType(next)
              // Each type has its own palette: a color from the other one goes back to automatic
              setColor((c) => colorInPalette(c, categoryPalette({ type: next })))
            }}
            style={{ height: 34 }}
          />
        </View>
      ) : null}

      <View style={{ gap: space.m }}>
        <FieldLabel>{t.iconLabel}</FieldLabel>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
          {CATEGORY_ICON_OPTIONS.map((name) => {
            const active = icon === name
            return (
              <View key={name} style={{ width: '16.666%', padding: 4 }}>
                <HapticPressable
                  haptic="selection"
                  pressScale={0.88}
                  onPress={() => setIcon(name)}
                  style={{
                    aspectRatio: 1,
                    borderRadius: radius.m,
                    borderCurve: 'continuous',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active ? `${tone}38` : colors.surface,
                    borderWidth: 1.5,
                    borderColor: active ? tone : 'transparent',
                  }}
                >
                  <MappedIcon name={name} size={20} color={active ? colors.label : colors.secondaryLabel} />
                </HapticPressable>
              </View>
            )
          })}
        </View>
      </View>

      <ColorSwatches value={color} onChange={setColor} autoColor={autoColor} palette={categoryPalette({ type })} />
    </Sheet>
  )
}
