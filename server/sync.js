import { validPlaces, validPrefs, validTracks } from '../src/lib/storage.js'

const MAX_BYTES = 1_000_000
const empty = { version: 0, tracks: [], deleted: [] }

export async function load(store, userId) {
  return (await store.get(`data:${userId}`)) ?? empty
}

export async function save(store, userId, body) {
  const { version, tracks, deleted, prefs, places } = body ?? {}
  const okDeleted = Array.isArray(deleted) && deleted.every((d) => typeof d?.id === 'string' && Number.isFinite(d.at))
  if (!Number.isInteger(version) || !validTracks(tracks) || !okDeleted) return { status: 400, data: { error: 'That is not valid Stepwise data.' } }
  if (JSON.stringify(body).length > MAX_BYTES) return { status: 413, data: { error: 'Your saved data is over 1 MB. Delete some objectives or their source text.' } }
  const cur = await load(store, userId)
  const next = { version: version + 1, tracks, deleted: deleted.slice(-500), ...(validPrefs(prefs) && { prefs: validPrefs(prefs) }), places: { ...validPlaces(cur.places), ...validPlaces(places) } }
  if (!(await store.swapIfVersion(`data:${userId}`, version, next))) return { status: 409, data: await load(store, userId) }
  await remember(store, userId)
  return { status: 200, data: { version: next.version } }
}

// Accounts that sync, for the scheduled pass (server/dream.js) to go through.
export const USERS = 'sync:users'
async function remember(store, userId) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = (await store.get(USERS)) ?? { version: 0, items: [] }
    if (cur.items.includes(userId)) return
    if (await store.swapIfVersion(USERS, cur.version, { version: cur.version + 1, items: [...cur.items, userId] })) return
  }
}
