import { useEffect, useRef } from 'react'
import { useTranslation } from '@hooks/useTranslation'
import haptics from '@utils/haptics'
import { showAlert } from '@utils/keyboard'

/**
 * Destructive confirmation shown as a native alert. Same controlled API as before:
 * modalVisible / setModalVisible / onPressDelete / title / description / confirmButtonLabel.
 */
const ModalDelete = ({ modalVisible, setModalVisible, onPressDelete, title = 'Delete', description, confirmButtonLabel }) => {
  const strings = useTranslation()
  const shown = useRef(false)

  useEffect(() => {
    if (!modalVisible) {
      shown.current = false
      return
    }
    if (shown.current) return
    shown.current = true
    haptics.warning()
    showAlert(title, description, [
      { text: strings.modalDelete.cancelBtn, style: 'cancel', onPress: () => setModalVisible(false) },
      {
        text: confirmButtonLabel ?? strings.modalDelete.deleteBtn,
        style: 'destructive',
        onPress: () => {
          setModalVisible(false)
          onPressDelete?.()
        },
      },
    ], { cancelable: true, onDismiss: () => setModalVisible(false) })
  }, [modalVisible])

  return null
}

export default ModalDelete
