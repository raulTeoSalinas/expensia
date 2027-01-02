import { useEffect, useRef, useState } from 'react'
import DateTimePicker from '@expo/ui/community/datetime-picker'
import { Button, Sheet } from '@components/ui'
import { useColors } from '@context/themeContext'
import { useLanguage, useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'

const toDate = (iso) => {
  const [y, m, d] = (iso ?? '').split('-').map(Number)
  return y ? new Date(y, m - 1, d) : new Date()
}
const toIso = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/**
 * Date picker sheet using the native iOS inline calendar.
 * Same props as before: modalVisible / setModalVisible / selectedDate (YYYY-MM-DD) / setSelectedDate.
 */
const ModalDate = ({ modalVisible, setModalVisible, selectedDate, setSelectedDate, title }) => {
  const colors = useColors()
  const strings = useTranslation()
  const lang = useLanguage()
  const [draft, setDraft] = useState(() => toDate(selectedDate))
  // The sheet footer can keep an old render of the button, so confirm reads the latest pick from a ref.
  const draftRef = useRef(draft)
  draftRef.current = draft

  useEffect(() => {
    if (modalVisible) setDraft(toDate(selectedDate))
  }, [modalVisible, selectedDate])

  const close = () => setModalVisible(false)

  return (
    <Sheet
      visible={modalVisible}
      onClose={close}
      title={title ?? strings.monthYearPicker.title}
      scrollable={false}
      footer={
        <Button
          title={strings.monthYearPicker.confirm}
          onPress={() => {
            haptics.success()
            setSelectedDate(toIso(draftRef.current))
            close()
          }}
        />
      }
    >
      <DateTimePicker
        value={draft}
        mode="date"
        display="inline"
        presentation="inline"
        themeVariant={colors.scheme}
        accentColor={colors.tint}
        locale={lang === 'en' ? 'en-US' : 'es-MX'}
        onValueChange={(_, date) => {
          haptics.selection()
          setDraft(date)
        }}
        style={{ alignSelf: 'stretch', minHeight: 340 }}
      />
    </Sheet>
  )
}

export default ModalDate
