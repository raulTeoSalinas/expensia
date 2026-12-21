// Expo Router serializes route params into the URL, so arrays/objects can't travel
// through router.push. Stash them here and pass only the returned key.

const store = new Map()
let counter = 0

export function stash(value) {
  const key = `h${Date.now().toString(36)}${(counter++).toString(36)}`
  store.set(key, value)
  return key
}

/** Read without deleting, so the screen survives re-renders and fast refresh. */
export function peek(key) {
  return key ? store.get(key) : undefined
}

export function release(key) {
  if (key) store.delete(key)
}
