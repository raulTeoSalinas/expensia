import { useEffect } from 'react'
import { Alert, Keyboard } from 'react-native'
import { useNavigationContainerRef } from 'expo-router'

// The rule: nothing opens over a screen (sheet, modal, alert, picker, another screen) with the
// keyboard still up. Every way of opening something goes through one of these.

/**
 * Closes the keyboard and runs `then` once it is down, or right away if it is not up. Lets a sheet
 * rise once to its place instead of jumping when the keyboard leaves mid-animation.
 * Returns a function that cancels the pending call.
 */
export function afterKeyboardCloses(then) {
  if (!Keyboard.isVisible()) {
    then()
    return () => {}
  }
  let done = false
  const run = () => {
    if (done) return
    done = true
    sub.remove()
    clearTimeout(fallback)
    then()
  }
  const sub = Keyboard.addListener('keyboardDidHide', run)
  const fallback = setTimeout(run, 400)
  Keyboard.dismiss()
  return () => {
    done = true
    sub.remove()
    clearTimeout(fallback)
  }
}

/** Alert.alert that closes the keyboard first: an iOS alert leaves it up behind it. Same arguments. */
export function showAlert(...args) {
  Keyboard.dismiss()
  Alert.alert(...args)
}

/** For an overlay that is not a Sheet (a React Native Modal): closes the keyboard when it opens. */
export function useCloseKeyboardWhen(visible) {
  useEffect(() => {
    if (visible) Keyboard.dismiss()
  }, [visible])
}

/**
 * Mounted once at the root: closes the keyboard whenever the focused screen changes, in any
 * navigator (route modals, form sheets, pushes, tabs), so no screen opens over a keyboard left by
 * the one below. A field that should come up focused on the new screen focuses after this runs
 * (see AmountInput).
 */
export function useCloseKeyboardOnNavigate() {
  const navigation = useNavigationContainerRef()
  useEffect(() => {
    let current = null
    return navigation.addListener('state', () => {
      const key = navigation.getCurrentRoute()?.key
      if (key === current) return // same screen (params changed): leave the keyboard alone
      current = key
      Keyboard.dismiss()
    })
  }, [navigation])
}
