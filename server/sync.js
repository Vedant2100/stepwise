import { validPlaces, validPrefs, validTracks } from '../src/lib/storage.js'
import { newerIslands } from '../src/lib/islands.js'
import { awayOf, heavy, strip } from '../src/lib/sync.js'

export const MAX_BYTES = 1_000_000
const empty = { version: 0, tracks: [], deleted: [] }

// Each item's big text is kept under its own key (see api/data.js), so the
// synced data stays small however much is saved.
export const awayKey = (userId, id) => `away:${userId}:${id}`

// Moves the big text of any track that still carries it (an older app, a
// page saved from Dock) to its own key, and returns the tracks without it.
export async function stripHeavy(store, userId, tracks, now = Date.now()) {
  const out = []
  for (const t of tracks) {
    if (!heavy(t)) { out.push(t); continue }
    await store.set(awayKey(userId, t.id), { away: awayOf(t), at: now })
    out.push(strip(t))
  }
  return out
}

export async function load(store, userId) {
  return (await store.get(`data:${userId}`)) ?? empty
}

// A spot on World belongs to an item (its key starts with the item's id), so a removed item's spots go with it.
const onTracks = (places, tracks) => {
  const ids = new Set(tracks.map((t) => t.id))
  return Object.fromEntries(Object.entries(places).filter(([k]) => ids.has(k.split(':')[0])))
}

// `pro` marks the account Pro for good: the scheduled pass then distills its
// islands ahead of time (server/distill-isles.js).
export async function save(store, userId, body, { pro = false } = {}) {
  const { version, tracks, deleted, prefs, places, islands } = body ?? {}
  const okDeleted = Array.isArray(deleted) && deleted.every((d) => typeof d?.id === 'string' && Number.isFinite(d.at))
  if (!Number.isInteger(version) || !validTracks(tracks) || !okDeleted) return { status: 400, data: { error: 'That is not valid Stepwise data.' } }
  // An item removed since the last save takes its kept text with it.
  const prev = await load(store, userId)
  const before = new Set((prev.deleted ?? []).map((d) => d.id))
  const kept = new Set(tracks.map((t) => t.id))
  await Promise.all(deleted.filter((d) => !before.has(d.id) && !kept.has(d.id)).flatMap((d) => [store.del(awayKey(userId, d.id)), store.del(`source:${userId}:${d.id}`)]))
  const next = { version: version + 1, tracks: await stripHeavy(store, userId, tracks), deleted: deleted.slice(-500), ...(validPrefs(prefs) && { prefs: validPrefs(prefs) }), places: onTracks({ ...validPlaces(prev.places), ...validPlaces(places) }, tracks), ...(newerIslands(prev.islands, islands) && { islands: newerIslands(prev.islands, islands) }), ...((prev.pro || pro) && { pro: true }) }
  if (JSON.stringify(next).length > MAX_BYTES) return { status: 413, data: { error: 'Your account couldn’t take this save. Everything is kept on this device.' } }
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
