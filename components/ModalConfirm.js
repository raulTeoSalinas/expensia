// React / React-Native
import {
    StyleSheet,
    Modal,
    TouchableOpacity,
    View,
} from "react-native";
import Text from '@components/Text';
// Utils
import Colors from "../constants/colors";
// Icons
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '@hooks/useTranslation';

/**
 * Positive confirmation modal (blue accept colors) — counterpart of ModalDelete
 * for non-destructive actions like bulk-creating transactions.
 */
const ModalConfirm = ({ modalVisible, setModalVisible, onPressConfirm, title, description, confirmButtonLabel }) => {

    const strings = useTranslation();

    const handleCancelButton = () => {
        setModalVisible(!modalVisible)
    }

    return (
        <Modal
            animationType="fade"
            transparent={true}
            visible={modalVisible}
            statusBarTranslucent={true}
            onRequestClose={() => {
                setModalVisible(!modalVisible);
            }}>

            <View style={styles.container}>
                <View style={styles.modalContent}>
                    <View style={styles.iconContainer}>
                        <Ionicons name="checkmark-circle-outline" size={48} color={Colors.secondary} />
                    </View>
                    <Text size="l" weight="bold" color="primary" style={styles.headerText}>{title}</Text>
                    <Text color="primary" style={styles.descriptionText}>{description}</Text>
                    <View style={styles.buttonsContainer}>
                        <TouchableOpacity onPress={handleCancelButton} style={styles.cancelButton}>
                            <Text color="primary" style={styles.cancelButtonText}>{strings.modalDelete.cancelBtn}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={onPressConfirm} style={styles.confirmButton}>
                            <Text weight="bold" color="light" style={styles.confirmButtonText}>{confirmButtonLabel}</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </Modal>
    );
}
export default ModalConfirm;

const styles = StyleSheet.create({
    container: {
        backgroundColor: Colors.overlay,
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center'
    },
    modalContent: {
        width: '90%',
        borderRadius: 10,
        overflow: "hidden",
        borderTopRightRadius: 10,
        backgroundColor: Colors.light,
        paddingHorizontal: 10,
        paddingVertical: 25,
        borderBottomWidth: 20,
        borderColor: Colors.secondary,
    },
    headerText: {
        textAlign: 'center',
    },
    descriptionText: {
        textAlign: 'center',
        marginTop: 20,
    },
    buttonsContainer: {
        flexDirection: "row",
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 20,
        gap: 20,
        paddingHorizontal: 10
    },
    cancelButton: {
        borderWidth: 1,
        borderColor: Colors.sheetBorder,
        paddingHorizontal: 20,
        paddingVertical: 8,
        borderRadius: 10,
        flex: 1
    },
    cancelButtonText: {
        textAlign: 'center'
    },
    confirmButton: {
        backgroundColor: Colors.secondary,
        paddingHorizontal: 20,
        paddingVertical: 8,
        borderRadius: 10,
        flex: 1
    },
    confirmButtonText: {
        textAlign: 'center'
    },
    iconContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 20,
    },
});
