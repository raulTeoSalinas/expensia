import { BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import BatchReviewScreen from '../screens/BatchReviewScreen'

// Batch review is a native modal, which sits above the root sheet host, so its date and category
// pickers need a host of their own or they open behind the screen
export default function BatchReviewRoute() {
  return (
    <BottomSheetModalProvider>
      <BatchReviewScreen />
    </BottomSheetModalProvider>
  )
}
