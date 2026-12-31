import { USERS, awayKey, load } from './sync.js'
import { islandDocs, worldItems } from '../src/lib/earth.js'
import { addToIslands, islandOf, stale } from '../src/lib/islands.js'
import { ideaText, place } from '../src/lib/semantic.js'
import { validPlaces } from '../src/lib/storage.js'

// The scheduled pass that works while Stepwise is closed. Every two days, for
// each account that syncs, it:
// - reads the text of saved links that came in with none (the phone's Share
//   menu, a site that cut Dock off), by a plain fetch with no model, and keeps
//   it whole under the item's own key, with a short preview on the item;
// - places every saved link and idea not yet on World, with the same model and
//   the same rules as the app, so new links have joined their islands by the
//   time World opens on any device. Saved links are grouped into islands by
//   meaning first (src/lib/islands.js) and the islands are stored with the
//   account. Spots stay where they are unless their link moved island.
// It only adds: it never removes or rewrites an item's own text.
export const EVERY = 2 * 86_400_000
export const FETCH_MAX = 12
export const PREVIEW = 1500
export const SOURCE_MAX = 600_000
const lastKey = (userId) => `dream:${userId}`
const sourceKey = (userId, id) => `source:${userId}:${id}`

const bare = (t) => t.kind === 'reading' && t.reading?.status === 'unread' && !t.source && !t.away && /^https?:\/\//.test(t.reading.url ?? '')

export async function dreamFor(store, userId, { now = Date.now(), embed, readLink }) {
  if (now - ((await store.get(lastKey(userId)))?.at ?? 0) < EVERY) return { userId, skipped: 'recent' }
  const data = await load(store, userId)
  const read = new Map()
  for (const t of data.tracks.filter(bare).slice(0, FETCH_MAX)) {
    const page = await readLink(t.reading.url)
    if (page?.text?.trim()) read.set(t.id, page)
  }
  for (const [id, page] of read) {
    const had = await store.get(sourceKey(userId, id))
    if ((had?.text?.length ?? 0) < Math.min(page.text.length, SOURCE_MAX)) await store.set(sourceKey(userId, id), { text: page.text.slice(0, SOURCE_MAX), at: now })
  }
  const tracks = data.tracks.map((t) => {
    const page = read.get(t.id)
    if (!page) return t
    return { ...t, title: t.title === t.reading.url && page.title ? page.title.slice(0, 300) : t.title, source: page.text.slice(0, PREVIEW), updatedAt: now }
  })
  const places = validPlaces(data.places)
  const items = worldItems(tracks, now)
  // A link whose text is kept under its own key is grouped by that text, as on a device.
  const whole = await Promise.all(tracks.map(async (t) => (t.away && !t.source ? { ...t, source: (await store.get(awayKey(userId, t.id)))?.away?.source ?? '' } : t)))
  const docs = islandDocs(whole)
  let islands = data.islands ?? null
  const regroup = stale(islands, docs.map((d) => d.trackId))
  const of = islandOf(islands)
  // The model runs only when there is something to group or place.
  const unplaced = items.some((x) => !places[x.id] || (x.post && places[x.id].isle !== (of.get(x.trackId)?.id ?? `post:${x.trackId}`)))
  const vectors = regroup || unplaced ? await embed([...items.map(ideaText), ...docs.map((d) => ideaText({ name: d.title, summary: d.text }))]) : []
  if (regroup) islands = addToIslands(islands, docs, vectors.slice(items.length), now)
  const spots = regroup || unplaced ? place(items, vectors.slice(0, items.length), places, islandOf(islands)) : {}
  const moved = Object.fromEntries(Object.entries(spots).filter(([id, p]) => places[id] !== p))
  const placed = Object.keys(moved).length
  if (read.size || placed || regroup) {
    const next = { ...data, version: (data.version ?? 0) + 1, tracks, places: { ...places, ...moved }, ...(islands && { islands }) }
    if (!(await store.swapIfVersion(`data:${userId}`, data.version ?? 0, next))) return { userId, skipped: 'changed' }
  }
  await store.set(lastKey(userId), { at: now })
  return { userId, read: read.size, placed, islands: islands?.list.length ?? 0 }
}

export async function dream(store, deps) {
  const { items = [] } = (await store.get(USERS)) ?? {}
  const out = []
  for (const userId of items) {
    try { out.push(await dreamFor(store, userId, deps)) } catch (e) { console.error('[stepwise] the scheduled pass failed for one account:', e); out.push({ userId, failed: true }) }
  }
  return out
}
