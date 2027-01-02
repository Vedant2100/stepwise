import { MAX_BYTES, accountBytes, USERS, awayKey, load } from './sync.js'
import { awayOf, heavy, strip } from '../src/lib/sync.js'
import { distillIslands, due, processing, retryable } from './distill-isles.js'
import { islandDocs, worldItems } from '../src/lib/earth.js'
import { islandOf, makeIslands, stale } from '../src/lib/islands.js'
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
// - for a Pro account, distills each island of two or more links whose links
//   changed since its last distillation (server/distill-isles.js), so opening
//   an island on World opens its distillation, with nothing to take in. This
//   part runs on every daily pass while islands wait, within the time left.
// It only adds: it never removes or rewrites an item's own text.
// Keep the scheduled pass below the interactive save limit so Dock can still add links.
const BACKGROUND_BYTES = MAX_BYTES - 500_000
export const EVERY = 2 * 86_400_000
export const FETCH_MAX = 12
export const PREVIEW = 1500
export const SOURCE_MAX = 600_000
const lastKey = (userId) => `dream:${userId}`
const sourceKey = (userId, id) => `source:${userId}:${id}`

const bare = (t) => !t.reading?.pdf && t.kind === 'reading' && t.reading?.status === 'unread' && !t.source && !t.away && /^https?:\/\//.test(t.reading.url ?? '')

const sameIslands = (a, b) => JSON.stringify(a?.list ?? null) === JSON.stringify(b?.list ?? null)

// A link's whole text: kept under its own key when it came in whole, else the
// copy on the item. Only the bounded fetch queue visits public addresses.
const textFor = (store, userId) => async (t) => {
  const kept = t.reading?.pdf ? null : (await store.get(sourceKey(userId, t.id)))?.text
  if (kept?.trim()) return kept
  const away = t.away && (await store.get(awayKey(userId, t.id)))?.away?.source
  if (away && away.trim()) return away
  if (t.source?.trim()) return t.source
  if (t.reading?.pdf) throw new Error('The saved PDF text is missing.')
  return ''
}

export async function dreamFor(store, userId, { now = Date.now(), embed, readLink, ask = null, deadline = Infinity }) {
  const recent = now - ((await store.get(lastKey(userId)))?.at ?? 0) < EVERY
  const data = await load(store, userId)
  if (accountBytes(data) > BACKGROUND_BYTES) return { userId, skipped: 'too big' }
  // Distilling ahead of time is for Pro accounts (data.pro, set by server/sync.js); it runs on every pass with islands waiting.
  const distill = Boolean(data.pro && ask)
  if (recent && !(distill && due(data.islands, data.tracks, now).length)) return { userId, skipped: 'recent' }
  let tracks = data.tracks
  let places = validPlaces(data.places)
  let islands = data.islands ?? null
  const read = new Map()
  let placed = 0, regrouped = false, changed = false
  if (!recent) {
    // The oldest untried links go first. Repeated failures cannot monopolize the queue.
    const queue = tracks.filter((t) => bare(t) && retryable(t, now))
      .sort((a, b) => (a.reading.processing?.at ?? a.createdAt) - (b.reading.processing?.at ?? b.createdAt))
    const failed = new Set()
    for (const t of queue.slice(0, FETCH_MAX)) {
      if (Date.now() > deadline - 60_000) break
      let page
      try { page = await readLink(t.reading.url) } catch { /* Retry this link on a later pass. */ }
      if (page?.text?.trim()) read.set(t.id, page)
      else failed.add(t.id)
    }
    for (const [id, page] of read) {
      const had = await store.get(sourceKey(userId, id))
      if ((had?.text?.length ?? 0) < Math.min(page.text.length, SOURCE_MAX)) await store.set(sourceKey(userId, id), { text: page.text.slice(0, SOURCE_MAX), at: now })
    }
    changed = Boolean(read.size || failed.size)
    tracks = tracks.map((t) => {
      if (failed.has(t.id)) return processing(t, 'failed', now, 'Couldn’t open this page.')
      const page = read.get(t.id)
      if (!page) return t
      return processing({ ...t, title: t.title === t.reading.url && page.title ? page.title.slice(0, 300) : t.title, source: page.text.slice(0, PREVIEW) }, 'pending', now)
    })
    // Every pass groups the saved links again, so islands follow what has come in since.
    const items = worldItems(tracks, now)
    // A link whose text is kept under its own key is grouped by that text, as on a device.
    const whole = await Promise.all(tracks.map(async (t) => (t.away && !t.source ? { ...t, source: (await store.get(awayKey(userId, t.id)))?.away?.source ?? '' } : t)))
    const docs = islandDocs(whole)
    const vectors = items.length || docs.length ? await embed([...items.map(ideaText), ...docs.map((d) => ideaText({ name: d.title, summary: d.text }))]) : []
    const grouped = makeIslands(docs, vectors.slice(items.length), now, islands)
    regrouped = !sameIslands(grouped, islands) || stale(islands, docs.map((d) => d.trackId))
    if (regrouped) islands = grouped
    const spots = items.length ? place(items, vectors.slice(0, items.length), places, islandOf(islands)) : {}
    const moved = Object.fromEntries(Object.entries(spots).filter(([id, p]) => places[id] !== p))
    placed = Object.keys(moved).length
    places = { ...places, ...moved }
  }
  let distilled = []
  let heavyText = []
  if (distill && islands) {
    const got = await distillIslands({ tracks, islands }, {
      ask: (sys, prompt, opts) => ask(sys, prompt, { ...opts, account: userId }),
      textOf: textFor(store, userId),
      canRead: (t) => !bare(t),
      now, deadline,
    })
    distilled = got.done
    if (got.done.length || got.tracks.some((t, i) => t !== tracks[i])) {
      // A session's merged text goes to its own key, as the app's saves do, so
      // the synced data stays small. It is written only once the save below has
      // gone through, so a save that loses to the learner's own leaves no trace.
      heavyText = got.tracks.filter(heavy).map((t) => [t.id, awayOf(t)])
      const next = { ...data, tracks: got.tracks.map(strip), places, islands: got.islands }
      // Distillations that would take the account past its size limit wait.
      if (accountBytes(next) <= BACKGROUND_BYTES) { tracks = next.tracks; islands = got.islands; changed = true } else { heavyText = []; distilled = [...distilled, { skipped: 'too big' }] }
    }
  }
  if (changed || placed || regrouped) {
    const next = { ...data, version: (data.version ?? 0) + 1, tracks, places, ...(islands && { islands }) }
    if (accountBytes(next) > BACKGROUND_BYTES) return { userId, skipped: 'too big' }
    if (!(await store.swapIfVersion(`data:${userId}`, data.version ?? 0, next))) return { userId, skipped: 'changed' }
    for (const [id, away] of heavyText) await store.set(awayKey(userId, id), { away, at: now })
  }
  if (!recent) await store.set(lastKey(userId), { at: now })
  return { userId, read: read.size, placed, islands: islands?.list.length ?? 0, ...(distill && { distilled }) }
}

export async function dream(store, deps) {
  const { items = [] } = (await store.get(USERS)) ?? {}
  const out = []
  for (const userId of items) {
    if (Date.now() > (deps.deadline ?? Infinity)) { out.push({ userId, skipped: 'out of time' }); continue }
    try { out.push(await dreamFor(store, userId, deps)) } catch (e) { console.error('[stepwise] the scheduled pass failed for one account:', e); out.push({ userId, failed: true }) }
  }
  return out
}
