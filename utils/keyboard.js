import { useEffect, useSyncExternalStore } from 'react'
import { Alert, Keyboard, Platform, TextInput } from 'react-native'
import { useNavigationContainerRef } from 'expo-router'

// The rule: nothing opens over a screen (sheet, modal, alert, picker, another screen) with the
// keyboard still up. Every way of opening something goes through one of these.

// Keyboard.isVisible() only turns true once the keyboard has finished coming up, so one still on its
// way (a field focused as the screen opened) would count as down. Track it from the start instead.
let keyboardComing = false
const comingListeners = new Set()
const setComing = (value) => {
  if (keyboardComing === value) return
  keyboardComing = value
  comingListeners.forEach((l) => l())
}
Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setComing(true))
Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setComing(false))

/** Re-renders when the keyboard starts coming up or going down; true from the first. */
export function useKeyboardComing() {
  return useSyncExternalStore(
    (l) => {
      comingListeners.add(l)
      return () => comingListeners.delete(l)
    },
    () => keyboardComing
  )
}

/** Whether the keyboard is up or on its way up. */
export const isKeyboardUp = () => keyboardComing || Keyboard.isVisible() || TextInput.State.currentlyFocusedInput() != null

// Without a keyboard that actually leaves (a hardware keyboard), nothing ever says it went down
const NO_KEYBOARD_WAIT = 300
// Longest wait for one that does, whatever its own animation says
const MAX_WAIT = 1000
// A field that focused itself (autoFocus) is only known to Keyboard.dismiss() once its focus event
// reaches JS, a moment after the keyboard starts coming up: until then, ask again this often.
const RETRY_EVERY = 50

let pending = null // the call waiting for the keyboard to go down

/**
 * Closes the keyboard and runs `then` once it is down, or right away if it is not up. Lets a sheet
 * rise once to its place instead of jumping when the keyboard leaves mid-animation.
 * Only one call waits at a time: while one does, another (a second row tapped before the first
 * sheet showed) is turned down and gets `onSkipped` instead.
 * Returns a function that cancels the pending call.
 */
export function afterKeyboardCloses(then, onSkipped) {
  if (pending) {
    onSkipped?.()
    return () => {}
  }
  if (!isKeyboardUp()) {
    then()
    return () => {}
  }
  const call = {}
  pending = call
  let timer
  let leaving = false // the keyboard said it is going down
  const finish = (run) => {
    if (pending !== call) return
    pending = null
    clearTimeout(timer)
    clearInterval(retry)
    subs.forEach((s) => s.remove())
    if (run) then()
  }
  const wait = (ms) => {
    clearTimeout(timer)
    timer = setTimeout(() => finish(true), ms)
  }
  const retry = setInterval(() => {
    if (leaving) clearInterval(retry)
    else Keyboard.dismiss()
  }, RETRY_EVERY)
  const subs = [
    Keyboard.addListener('keyboardDidHide', () => finish(true)),
    // Its own animation says how long it takes to go down
    Keyboard.addListener('keyboardWillHide', (e) => {
      leaving = true
      wait(Math.min((e?.duration || 250) + 100, MAX_WAIT))
    }),
    // It finished coming up although it was asked to go: the field is known by now
    Keyboard.addListener('keyboardDidShow', () => {
      if (!leaving) {
        Keyboard.dismiss()
        wait(MAX_WAIT)
      }
    }),
  ]
  // A keyboard still on its way gets the longest wait; with none actually up, go on soon
  wait(keyboardComing ? MAX_WAIT : NO_KEYBOARD_WAIT)
  Keyboard.dismiss()
  return () => finish(false)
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
 * the one below.
 * Keyboard.dismiss() blurs the field the JS side knows as focused, which at this point is still the
 * previous screen's: a field that focuses itself on the new screen (autoFocus) keeps the keyboard.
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
