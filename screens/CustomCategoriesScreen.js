import { use, useState } from 'react'
import { View } from 'react-native'
import { Stack } from 'expo-router'
import BarTitle from '@components/BarTitle'
import Text from '@components/Text'
import ModalDelete from '@components/ModalDelete'
import CreateCategorySheet from '@components/CreateCategorySheet'
import { Button, ColorTile, HapticPressable, Icon, Panel, Screen, Separator } from '@components/ui'
import { ExpensiaContext } from '@context/expensiaContext'
import { useColors } from '@context/themeContext'
import { useTranslation } from '@hooks/useTranslation'
import { useCustomCategories } from '@hooks/queries'
import haptics from '@utils/haptics'
import { categoryColor, categoryInk } from '@theme/colors'
import { space } from '@theme/tokens'
import { useToolbarIcon } from '@utils/toolbarIcon'

const CustomCategoriesScreen = () => {
  const tbIcon = useToolbarIcon()
  const colors = useColors()
  const { deleteCustomCategory } = use(ExpensiaContext)
  const strings = useTranslation()
  const t = strings.customCategoriesScreen
  const { data: categories = [] } = useCustomCategories()

  const [sheetVisible, setSheetVisible] = useState(false)
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)

  const openAdd = () => {
    setEditing(null)
    setSheetVisible(true)
  }

  const group = (title, list) =>
    list.length ? (
      <Panel label={title} gap={space.xs} padding={0} style={{ paddingHorizontal: space.xl, paddingTop: space.l }}>
        <View>
          {list.map((cat, i) => (
            <View key={cat.id}>
              {i > 0 ? <Separator inset={48} /> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m }}>
                <HapticPressable
                  pressScale={0.98}
                  onPress={() => {
                    setEditing(cat)
                    setSheetVisible(true)
                  }}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m }}
                >
                  <ColorTile color={categoryColor({ ...cat, isCustom: true })} size={36} icon={cat.icon} iconSize={17} ink={categoryInk({ ...cat, isCustom: true })} />
                  <Text variant="body" weight="medium" numberOfLines={1} style={{ flex: 1 }}>{cat.name}</Text>
                </HapticPressable>
                <HapticPressable haptic="none" hitSlop={10} onPress={() => setDeleting(cat)} accessibilityLabel={t.deleteCatTitle}>
                  <Icon name="trash" md="delete" size={17} color={colors.danger} />
                </HapticPressable>
              </View>
            </View>
          ))}
        </View>
      </Panel>
    ) : null

  return (
    <Screen>
      <BarTitle>{strings.settingsScreen.customCategories}</BarTitle>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={tbIcon('plus', 'add')}
          variant="prominent"
          tintColor={colors.tintFill}
          onPress={() => {
            haptics.medium()
            openAdd()
          }}
        />
      </Stack.Toolbar>

      {categories.length === 0 ? (
        <View style={{ alignItems: 'center', gap: space.m, paddingVertical: space.xxxl }}>
          <Icon name="square.grid.2x2" md="category" size={44} color={colors.tertiaryLabel} weight="light" />
          <Text variant="subhead" color="secondaryLabel" style={{ textAlign: 'center' }}>{t.empty}</Text>
          <Button title={strings.createCategorySheet.newCategoryBtn} icon="plus" fullWidth={false} onPress={openAdd} />
        </View>
      ) : null}

      {group(t.sectionExpenses, categories.filter((c) => c.type === 'e'))}
      {group(t.sectionIncome, categories.filter((c) => c.type === 'i'))}

      <CreateCategorySheet visible={sheetVisible} onClose={() => setSheetVisible(false)} editingCategory={editing} initialType={null} />
      <ModalDelete
        title={t.deleteCatTitle}
        description={t.deleteCatDesc}
        modalVisible={!!deleting}
        setModalVisible={(v) => {
          if (!v) setDeleting(null)
        }}
        onPressDelete={async () => {
          if (deleting) await deleteCustomCategory(deleting.id)
        }}
      />
    </Screen>
  )
}

export default CustomCategoriesScreen
