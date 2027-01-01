import { pdfKey } from './pdf.js'
import { validPlaces, validPrefs, validTracks } from '../src/lib/storage.js'
import { newerIslands } from '../src/lib/islands.js'
import { awayOf, heavy, strip } from '../src/lib/sync.js'

// The complete account still travels through /api/data in both directions.
// Leave headroom below the default 4.5 MB function payload limit.
export const MAX_BYTES = 4_000_000
export const accountBytes = (data) => Buffer.byteLength(JSON.stringify(data))
const empty = { version: 0, tracks: [], deleted: [] }

// Each item's big text is kept under its own key (see api/data.js), so the
// synced data stays small however much is saved.
export const awayKey = (userId, id) => `away:${userId}:${id}`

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
  const prev = await load(store, userId)
  if ((prev.version ?? 0) !== version) return { status: 409, data: prev }
  const next = { version: version + 1, tracks: tracks.map(strip), deleted: deleted.slice(-500), ...(validPrefs(prefs) && { prefs: validPrefs(prefs) }), places: onTracks({ ...validPlaces(prev.places), ...validPlaces(places) }, tracks), ...(newerIslands(prev.islands, islands) && { islands: newerIslands(prev.islands, islands) }), ...((prev.pro || pro) && { pro: true }) }
  // Check the complete snapshot before changing any separately stored article.
  if (accountBytes(next) > MAX_BYTES) return { status: 413, data: { error: 'Your Stepwise account is full. This change wasn’t saved to your account.' } }
  for (const t of tracks) {
    if (heavy(t)) await store.set(awayKey(userId, t.id), { away: awayOf(t), at: Date.now() })
  }
  if (!(await store.swapIfVersion(`data:${userId}`, version, next))) return { status: 409, data: await load(store, userId) }
  // Only a committed deletion can remove the original and its saved text.
  const before = new Set((prev.deleted ?? []).map((d) => d.id))
  const kept = new Set(tracks.map((t) => t.id))
  await Promise.all(deleted.filter((d) => !before.has(d.id) && !kept.has(d.id)).flatMap((d) => [store.del(awayKey(userId, d.id)), store.del(`source:${userId}:${d.id}`)]))
  const retained = new Set(tracks.map(t => t.reading?.pdf))
  await Promise.all((prev.tracks ?? []).map(t => t.reading?.pdf).filter(id => id && !retained.has(id)).map(id => store.del(pdfKey(userId, id))))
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
