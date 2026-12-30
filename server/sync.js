import { validPrefs, validTracks } from '../src/lib/storage.js'
import { registerDreamUser } from './dream-queue.js'

const MAX_BYTES = 1_000_000
const empty = { version: 0, tracks: [], deleted: [] }

export async function load(store, userId) {
  return (await store.get(`data:${userId}`)) ?? empty
}

export async function save(store, userId, body) {
  const { version, tracks, deleted, prefs } = body ?? {}
  const okDeleted = Array.isArray(deleted) && deleted.every((d) => typeof d?.id === 'string' && Number.isFinite(d.at))
  if (!Number.isInteger(version) || !validTracks(tracks) || !okDeleted) return { status: 400, data: { error: 'That is not valid Stepwise data.' } }
  if (JSON.stringify(body).length > MAX_BYTES) return { status: 413, data: { error: 'Your saved data is over 1 MB. Delete some objectives or their source text.' } }
  const next = { version: version + 1, tracks, deleted: deleted.slice(-500), ...(validPrefs(prefs) && { prefs: validPrefs(prefs) }) }
  if (next.prefs?.dreaming && !(await registerDreamUser(store, userId))) return { status: 503, data: { error: 'Dreaming registration is busy. Try again shortly.' } }
  if (!(await store.swapIfVersion(`data:${userId}`, version, next))) return { status: 409, data: await load(store, userId) }
  return { status: 200, data: { version: next.version } }
}
