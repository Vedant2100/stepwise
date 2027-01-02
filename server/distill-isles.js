import { fitClaims, mapLimit, postClaims } from '../src/lib/distill.js'
import { knownFrom, manyItem, mergePrompt, normalizeMerge, pooledClaims, teachable } from '../src/lib/many.js'
import { system } from '../src/lib/prompts.js'
import { linkTitle, takenInto } from '../src/lib/reading.js'

// Scheduled work is bounded per pass. Each session's actual sources are the
// checkpoint, so neither the batch boundary nor a failed read loses a link.
export const MIN_LINKS = 2
export const PER_PASS = 2
export const LINKS_READ = 8
export const RETRY_AFTER = 3 * 86_400_000
export const MIN_LEFT = 75_000
export const islandKey = (island) => [...island.links].sort().join(',')

function themeName(theme) {
  let t = String(theme ?? '').trim().replace(/[.!]+$/, '')
  if (t.length > 60) t = t.slice(0, 60).replace(/\s+\S*$/, '')
  return t ? t[0].toUpperCase() + t.slice(1) : ''
}

export function processing(t, status, at, reason) {
  const state = { status, at, ...(reason && { reason, retryAt: at + RETRY_AFTER }) }
  return { ...t, updatedAt: at, reading: { ...t.reading, processing: state } }
}

const byAttempt = (a, b) => (a.reading.processing?.at ?? 0) - (b.reading.processing?.at ?? 0)
export const retryable = (t, now) => !(t.reading.processing?.retryAt > now)

// Old versions stamped the whole island after processing only the first eight.
// Reconstruct coverage from the session, including legacy posts without trackId.
function plan(island, byId, now) {
  const links = island.links.map((id) => byId.get(id)).filter((t) => t?.reading)
  const urls = new Set(links.map((t) => t.reading.url))
  const shared = links[0]?.reading.manyId
  const adopted = shared && links.every((t) => t.reading.manyId === shared) && byId.get(shared)
  const candidate = byId.get(island.session) ?? adopted
  // A hand-built session can span several islands and notes. Never replace
  // such a session with the subset of posts on just one island.
  const many = candidate?.reading?.many
  const outside = many?.posts?.some((p) => !urls.has(p.url))
  const ownsSession = candidate?.island && island.session === candidate.id
  const previous = many && (!outside || ownsSession) ? candidate : null
  const posts = previous?.reading?.many?.posts
  const ids = new Set(posts?.map((p) => p.trackId))
  const legacy = new Set(posts?.filter((p) => !p.trackId).map((p) => p.url))
  const included = (t) => posts ? ids.has(t.id) || legacy.has(t.reading.url) : previous && t.reading.manyId === previous.id
  const covered = links.filter(included)
  const pending = links.filter((t) => !included(t) && retryable(t, now)).sort(byAttempt)
  const prune = previous && outside
  return { previous, urls, covered, pending, prune }
}

export function due(islands, tracks = null, now = Date.now()) {
  const byId = tracks && new Map(tracks.map((t) => [t.id, t]))
  return (islands?.list ?? []).filter((s) => {
    if (s.failedAt && now - s.failedAt < RETRY_AFTER && !s.links.some((id) => byId?.get(id)?.reading?.processing)) return false
    if (!byId) return s.links.length >= MIN_LINKS && s.distilled !== islandKey(s)
    const { previous, covered, pending, prune } = plan(s, byId, now)
    if (prune && covered.length) return true
    if (covered.length + pending.length < MIN_LINKS) return false
    return pending.length || previous?.id !== s.session || s.distilled !== islandKey({ links: covered.map((t) => t.id) })
  })
}

// Supply a small amount of verified prior evidence to compare a new batch
// against, including when the final batch is a single article.
function referencePosts(previous, urls) {
  const many = previous?.reading?.many
  const refs = new Map()
  for (const idea of many?.ideas ?? []) {
    for (const s of idea.sources) {
      const post = many.posts[s.post]
      if (!urls.has(post?.url) || refs.has(post.url)) continue
      refs.set(post.url, { post, claims: [{ id: 'c0.0', claim: idea.claim, quote: s.quote, weight: 3, scope: '' }] })
      if (refs.size === 3) return [...refs.values()]
    }
  }
  return [...refs.values()]
}

const outOfTime = () => Object.assign(new Error('out of time'), { outOfTime: true })

export async function distillIslands({ tracks, islands }, { ask, textOf, canRead = () => true, now = Date.now(), deadline = Infinity, max = PER_PASS, log = console }) {
  const byId = new Map(tracks.map((t) => [t.id, t]))
  const checkTime = () => { if (deadline - Date.now() < MIN_LEFT) throw outOfTime() }
  const timedAsk = async (...args) => { checkTime(); return ask(...args) }
  const fail = (t, reason) => byId.set(t.id, processing(t, 'failed', now, reason))
  const done = []
  let list = islands.list
  let tried = 0
  for (const island of due(islands, tracks, now)) {
    if (tried >= max || deadline - Date.now() < MIN_LEFT) break
    const { previous, covered, pending, prune, urls } = plan(island, byId, now)
    const mark = (patch) => { list = list.map((s) => s.id === island.id ? { ...s, ...patch } : s) }
    const save = (merged, posts, newlyRead = posts) => {
      const fresh = manyItem({ previous, tracks: [...byId.values()], retainedUrls: [...urls], posts, ...merged, mode: 'cards' }, now)
      const session = { ...fresh, updatedAt: now, island: island.id }
      byId.set(session.id, session)
      const ids = newlyRead.map((p) => p.trackId)
      for (const id of ids) {
        const t = byId.get(id)
        byId.set(id, ['unread', 'taken'].includes(t.reading.status)
          ? { ...takenInto(t, session.id, now), updatedAt: now }
          : processing(t, 'processed', now))
      }
      mark({
        failedAt: undefined, session: session.id,
        name: themeName(merged.theme) || island.name, named: 'model',
        distilled: islandKey({ links: [...covered.map((t) => t.id), ...ids] }),
      })
      done.push({ island: island.id, posts: newlyRead.length, ideas: teachable(merged.ideas).length })
    }

    if (!pending.length) {
      if (prune) save({ theme: island.name, ideas: [] }, [])
      else {
        mark({ session: previous.id, distilled: islandKey({ links: covered.map((t) => t.id) }) })
        done.push({ island: island.id, adopted: previous.id })
      }
      continue
    }
    const pages = []
    const read = []
    try {
      for (const t of pending.filter(canRead).slice(0, LINKS_READ)) {
        checkTime()
        let text
        try { text = await textOf(t) } catch { /* A failed page must not block its peers. */ }
        if (!text?.trim()) {
          fail(t, 'Couldn’t open this page.')
          continue
        }
        pages.push({ trackId: t.id, title: linkTitle(t) || t.title, url: t.reading.url, pdf: t.reading.pdf, text })
      }
      if (!pages.length || covered.length + pages.length < MIN_LINKS) continue
      tried += 1
      const got = await mapLimit(pages, 3, (page) => postClaims(page, timedAsk, { system: system(), strict: true }))
      if (got.some((r) => r.reason?.outOfTime)) throw outOfTime()
      const refs = referencePosts(previous, urls)
      // Reserve room for every source. An oversized quote from one post
      // should only send that post back to the queue.
      const share = Math.floor(36_000 / (pages.length + refs.length))
      const batches = []
      got.forEach((result, i) => {
        if (!result.value?.length || !fitClaims(result.value, share).length) fail(byId.get(pages[i].trackId), 'Couldn’t verify the claims in this post.')
        else {
          read.push(pages[i])
          batches.push(result.value)
        }
      })
      if (!read.length) throw new Error('No posts had verified claims.')
      if (covered.length + read.length < MIN_LINKS) continue
      const posts = [...read, ...refs.map((r) => r.post)]
      const claims = pooledClaims([...batches, ...refs.map((r) => r.claims)])
      const prompt = mergePrompt(posts, claims, knownFrom([...byId.values()]))
      const merged = normalizeMerge(await timedAsk(system(), prompt, { private: true, long: true }), claims, posts.length)
      if (!merged.ideas.length) throw new Error('The merge returned no ideas.')
      const usedNew = merged.ideas.some((x) => x.sources.some((s) => s.post < read.length))
      if (!usedNew && !merged.aside.some((a) => a.post < read.length)) throw new Error('The merge ignored the new posts.')
      save(merged, posts, read)
    } catch (e) {
      if (e?.outOfTime) break
      log.error?.(`[stepwise] couldn't distill island ${island.id}:`, e?.message ?? e)
      for (const page of read) fail(byId.get(page.trackId), 'Couldn’t combine the ideas from these posts.')
      if (pending.length <= LINKS_READ) mark({ failedAt: now })
      done.push({ island: island.id, failed: String(e?.message ?? e) })
    }
  }
  return { tracks: [...byId.values()], islands: { ...islands, list, ...(list !== islands.list && { at: now }) }, done }
}
