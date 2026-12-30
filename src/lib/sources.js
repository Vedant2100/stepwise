import { bookText, loadBooks, saveBook } from './book.js'
import { call } from './sync.js'

// The whole text of every page saved in Library, kept apart from the item
// itself: on the device (IndexedDB, which has room the item's own copy
// doesn't) and, when signed in, in the account. The item keeps a trimmed copy
// for sync and quick reading; this one is never trimmed by reading, taking in
// or distilling, and a shorter copy never replaces a longer one.
export const SOURCE_MAX = 600_000
const key = (id) => `src:${id}`
const path = (id) => `/api/data?source=${encodeURIComponent(id)}`

export async function keepSource(id, text, signedIn = false) {
  if (typeof text !== 'string' || !text.trim()) return
  const whole = text.slice(0, SOURCE_MAX)
  await loadBooks([key(id)])
  if ((bookText(key(id))?.length ?? 0) < whole.length) await saveBook(key(id), whole)
  if (signedIn) await call(path(id), 'PUT', { text: whole })
}

// The whole text, from the device or the account; null when none was kept.
export async function wholeSource(id, signedIn = false) {
  await loadBooks([key(id)])
  const here = bookText(key(id))
  if (here || !signedIn) return here
  const { status, data } = await call(path(id))
  if (status !== 200 || typeof data?.text !== 'string') return null
  await saveBook(key(id), data.text)
  return data.text
}
