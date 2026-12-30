import { load, save } from './sync.js'
import { dreamUsers } from './dream-queue.js'
import { isWaiting, isUnread, postKey, keepSourcePages, keepConsolidation, READING_TEXT_MAX } from '../src/lib/reading.js'
import { mapLimit, postClaims } from '../src/lib/distill.js'
import { knownFrom, manyItem, mergePrompt, normalizeMerge, pooledClaims, teachable } from '../src/lib/many.js'
import { system } from '../src/lib/prompts.js'

const DAY = 86400000
const BATCH = 3
const SCAN = 30
const MAX_ACCOUNTS = 2
const pageOf = (t) => ({ title: t.title, url: t.reading.url, text: t.source })
const pending = (t, now) => isWaiting(t) && Boolean(postKey(t.reading.url)) && !(t.reading.dreamRetryAt > now)

const words = (p) => new Set((p.title + ' ' + p.text.slice(0, 4000)).toLowerCase().match(/[a-z][a-z-]{5,}/g) ?? [])
// Revisit just one overlapping older source, so new batches can connect to past
// material without repeatedly reprocessing the entire library.
export function relatedSource(tracks, pages) {
  const fresh = new Set(pages.flatMap((p) => [...words(p)]))
  return tracks.filter((t) => t.reading?.url && (t.reading.consolidatedIn || !isUnread(t)) && t.source && !pages.some((p) => postKey(p.url) === postKey(t.reading.url)))
    .map((t) => {
      const p = pageOf(t), terms = words(p)
      const overlap = [...terms].filter((w) => fresh.has(w)).length
      return { p, score: overlap / Math.max(1, Math.min(fresh.size, terms.size)), overlap }
    })
    .filter((x) => x.overlap >= 5 && x.score >= 0.2)
    .sort((a, b) => b.score - a.score)[0]?.p ?? null
}

// The existing, quote-checked Stepwise pipeline. No media generation and no
// recall schedule until the learner actually finishes the learning session.
export async function consolidate(pages, tracks, ask, now = Date.now()) {
  const got = await mapLimit(pages, 2, (p) => postClaims(p, ask, { system: system(), limit: 2 }))
  const claims = pooledClaims(got.map((r) => r.status === 'fulfilled' ? r.value : []))
  if (!claims.length) return null
  const merged = normalizeMerge(await ask(system(), mergePrompt(pages, claims, knownFrom(tracks)), { long: true }), claims, pages.length)
  if (!merged.ideas.length) return null
  const item = manyItem({ posts: pages, theme: merged.theme, ideas: merged.ideas, threads: merged.threads, aside: merged.aside, tensions: merged.tensions, mode: 'cards' }, now)
  item.reading.many = { ...item.reading.many, dreamed: teachable(merged.ideas).length > 0, dreamedAt: now, checks: [] }
  return item
}

export async function dreamAccount(store, userId, { read, synthesize, now = Date.now() }) {
  const cur = await load(store, userId)
  if (!cur.prefs?.dreaming) return { status: 'disabled' }
  const waiting = cur.tracks.filter((t) => pending(t, now)).sort((a, b) => a.createdAt - b.createdAt).slice(0, BATCH)
  if (!waiting.length) return { status: 'idle' }
  const results = await mapLimit(waiting, 2, async (t) => {
    if (t.source.trim()) return pageOf(t)
    const p = await read(t.reading.url)
    if (!p?.text?.trim()) throw new Error('No readable text')
    return { title: p.title || t.title, url: t.reading.url, text: p.text.slice(0, READING_TEXT_MAX) }
  })
  const pages = results.flatMap((r) => r.status === 'fulfilled' ? [r.value] : [])
  let tracks = keepSourcePages(cur.tracks, pages, now)
  let item = null
  if (pages.length) {
    const related = relatedSource(tracks, pages)
    const inputs = related ? [...pages, related] : pages
    try {
      const proposed = await synthesize(inputs, tracks, now)
      // A batch must contribute something actually grounded in a new source;
      // a synthesis of the old related article alone is not progress.
      if (proposed?.reading.many?.ideas.some((idea) => idea.sources.some((s) => s.post >= 0 && s.post < pages.length))) {
        item = proposed
        tracks = keepConsolidation(tracks, item, inputs, now)
      }
    } catch {
      // Raw links and any fetched text are still persisted, and tried again.
    }
  }
  const attempted = new Set(waiting.map((t) => t.id))
  const delay = pages.length && !item ? DAY : 3 * DAY
  tracks = tracks.map((t) => attempted.has(t.id) && isWaiting(t)
    ? { ...t, updatedAt: now, reading: { ...t.reading, dreamRetryAt: now + delay } } : t)
  // This compare-and-swap protects changes from a live learner, including
  // deletions and turning dreaming off during a run.
  const result = await save(store, userId, { version: cur.version, tracks, deleted: cur.deleted, prefs: cur.prefs })
  return { status: result.status === 200 ? item ? 'prepared' : 'retry' : result.status === 409 ? 'conflict' : 'refused', links: waiting.length, saved: result.status === 200 && Boolean(item) }
}

export async function runDreams(store, { read, synthesize, now = Date.now() }) {
  if (!(await store.set('dream:lock', true, { nx: true, ttl: 330 }))) return { status: 'busy' }
  try {
    const users = await dreamUsers(store)
    if (!users.length) return { status: 'idle', processed: 0 }
    const start = ((await store.get('dream:cursor')) ?? 0) % users.length
    const accounts = []
    let inspected = 0
    // Skip unsubscribed / empty accounts; run a bounded amount of model work.
    while (inspected < Math.min(SCAN, users.length) && accounts.length < MAX_ACCOUNTS) {
      const userId = users[(start + inspected++) % users.length]
      const cur = await load(store, userId)
      if (cur.prefs?.dreaming && cur.tracks.some((t) => pending(t, now))) accounts.push(userId)
    }
    await store.set('dream:cursor', (start + inspected) % users.length)
    const results = await Promise.allSettled(accounts.map((userId) => dreamAccount(store, userId, { read, synthesize, now })))
    return { status: 'done', processed: results.length, prepared: results.filter((r) => r.status === 'fulfilled' && r.value.saved).length, refused: results.filter((r) => r.status === 'rejected' || r.value.status === 'refused').length }
  } finally {
    await store.del('dream:lock')
  }
}
