import { useEffect, useRef } from 'react'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'

/** Positive confirmation shown as a native alert (counterpart of ModalDelete). */
const ModalConfirm = ({ modalVisible, setModalVisible, onPressConfirm, title, description, confirmButtonLabel }) => {
  const strings = useTranslation()
  const shown = useRef(false)

  useEffect(() => {
    if (!modalVisible) {
      shown.current = false
      return
    }
    if (shown.current) return
    shown.current = true
    haptics.light()
    showAlert(title, description, [
      { text: strings.modalDelete.cancelBtn, style: 'cancel', onPress: () => setModalVisible(false) },
      {
        text: confirmButtonLabel ?? 'OK',
        style: 'default',
        isPreferred: true,
        onPress: () => {
          setModalVisible(false)
          onPressConfirm?.()
        },
      },
    ], { cancelable: true, onDismiss: () => setModalVisible(false) })
  }, [modalVisible])

  return null
}

export default ModalConfirm
