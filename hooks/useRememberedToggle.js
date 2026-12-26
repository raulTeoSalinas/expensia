import { useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'

/** An open/closed toggle that remembers its last state under `key` (starts closed until read). */
export default function useRememberedToggle(key) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    AsyncStorage.getItem(key)
      .then((v) => v === '1' && setOn(true))
      .catch(() => {})
  }, [key])
  const toggle = () =>
    setOn((prev) => {
      AsyncStorage.setItem(key, prev ? '0' : '1').catch(() => {})
      return !prev
    })
  return [on, toggle]
}
