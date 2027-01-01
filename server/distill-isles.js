import { mapLimit, postClaims } from '../src/lib/distill.js'
import { knownFrom, manyItem, mergePrompt, normalizeMerge, pooledClaims, teachable } from '../src/lib/many.js'
import { system } from '../src/lib/prompts.js'
import { linkTitle, takenInto } from '../src/lib/reading.js'

// Distills islands ahead of time, while Stepwise is closed. An island of two or
// more saved links whose links changed since it was last distilled is read and
// merged into one distillation (the same claims-then-merge steps the app runs
// when posts are taken in together), saved as a session the learner opens
// from World. The island takes the distillation's theme as its name, and its
// links are marked as in that session. Only islands changed since their last
// distillation are done, oldest first, within the time and count given.
export const MIN_LINKS = 2
export const PER_PASS = 2
export const POST_MAX = 60_000
export const LINKS_READ = 8
// An island that couldn't be distilled waits this long before it is tried again.
export const RETRY_AFTER = 3 * 86_400_000
// A model call or read is only started with at least this much time left.
export const MIN_LEFT = 75_000
export const islandKey = (island) => [...island.links].sort().join(',')

// A theme as an island's name: a capital first, whole words, at most 60 characters.
function themeName(theme) {
  let t = String(theme ?? '').trim().replace(/[.!]+$/, '')
  if (t.length > 60) t = t.slice(0, 60).replace(/\s+\S*$/, '')
  return t ? t[0].toUpperCase() + t.slice(1) : ''
}

// Islands whose distillation is missing, gone, or older than their links, and
// that haven't failed recently.
export const due = (islands, tracks = null, now = Date.now()) => {
  const ids = tracks && new Set(tracks.map((t) => t.id))
  return (islands?.list ?? []).filter((s) => s.links.length >= MIN_LINKS
    && (s.distilled !== islandKey(s) || (ids && !ids.has(s.session)))
    && !(s.failedAt && now - s.failedAt < RETRY_AFTER))
}

const outOfTime = () => Object.assign(new Error('out of time'), { outOfTime: true })

export async function distillIslands({ tracks, islands }, { ask, textOf, now = Date.now(), deadline = Infinity, max = PER_PASS, log = console }) {
  const byId = new Map(tracks.map((t) => [t.id, t]))
  const left = () => deadline - Date.now()
  // Every model call and read checks the clock first, so the pass ends inside the function's time.
  const timedAsk = (...a) => (left() < MIN_LEFT ? Promise.reject(outOfTime()) : ask(...a))
  let list = islands.list
  let out = tracks
  const done = []
  let tried = 0
  const mark = (id, patch) => { list = list.map((s) => (s.id === id ? { ...s, ...patch } : s)) }
  for (const island of due(islands, tracks, now)) {
    if (tried >= max || left() < MIN_LEFT) break
    // Links already distilled together by hand: that session is the island's.
    const shared = island.links.map((id) => byId.get(id)?.reading?.manyId)
    if (!byId.get(island.session) && shared[0] && shared.every((m) => m === shared[0]) && byId.get(shared[0])) {
      mark(island.id, { session: shared[0], distilled: islandKey(island) })
      done.push({ island: island.id, adopted: shared[0] })
      continue
    }
    try {
      if (island.links.slice(LINKS_READ).some(id => byId.get(id)?.reading?.pdf)) {
        log.warn?.('[stepwise] PDF outside the automatic reading limit. Leaving this island for manual reading.')
        continue
      }
      const pages = []
      for (const id of island.links.slice(0, LINKS_READ)) {
        if (left() < MIN_LEFT) throw outOfTime()
        const t = byId.get(id)
        const text = t && (await textOf(t))
        if (text?.trim()) pages.push({ id, title: linkTitle(t) || t.title, url: t.reading?.url ?? '', ...(t.reading?.pdf ? { pdf: t.reading.pdf, text } : { text: text.slice(0, POST_MAX) }) })
      }
      // Too few of its links have text yet: it waits, without counting as a try.
      if (pages.length < MIN_LINKS) { log.warn?.(`[stepwise] island ${island.id}: only ${pages.length} of its links have text, so it waits`); continue }
      tried += 1
      const got = await mapLimit(pages, 3, (p) => postClaims(p, timedAsk, { system: system() }))
      if (got.some((r) => r.status === 'rejected' && r.reason?.outOfTime)) throw outOfTime()
      const failedPdf = got.find((r, i) => r.status === 'rejected' && pages[i].pdf)
      if (failedPdf) throw failedPdf.reason
      const perPost = got.map((r) => (r.status === 'fulfilled' ? r.value : []))
      const read = pages.filter((_, i) => perPost[i].length)
      if (read.length < MIN_LINKS) throw got.find((r) => r.status === 'rejected')?.reason ?? new Error('too few posts had clear claims')
      const claims = pooledClaims(perPost.filter((c) => c.length))
      const merged = normalizeMerge(await timedAsk(system(), mergePrompt(read, claims, knownFrom(out)), { variant: 0, long: true, ...(read.some(p => p.pdf) && { private: true }) }), claims, read.length)
      if (!merged.ideas.length) throw new Error('the merge returned no ideas')
      const fresh = manyItem({ posts: read, theme: merged.theme, ideas: merged.ideas, threads: merged.threads, aside: merged.aside, tensions: merged.tensions, mode: 'cards', work: {} }, now)
      // A changed island's session is replaced in place, keeping its id and when it was made.
      // Its recall checks start again, since its ideas are new.
      const had = byId.get(island.session)
      const session = had ? { ...fresh, id: had.id, createdAt: had.createdAt, updatedAt: now, island: island.id } : { ...fresh, updatedAt: now, island: island.id }
      const ids = new Set(read.map((p) => p.id))
      out = [...out.filter((t) => t.id !== session.id).map((t) => (ids.has(t.id) ? { ...takenInto(t, session.id), updatedAt: now } : t)), session]
      byId.set(session.id, session)
      const { failedAt: _f, ...rest } = list.find((s) => s.id === island.id)
      list = list.map((s) => (s.id === island.id ? { ...rest, name: themeName(merged.theme) || s.name, named: 'model', session: session.id, distilled: islandKey(island) } : s))
      done.push({ island: island.id, posts: read.length, ideas: teachable(merged.ideas).length })
    } catch (e) {
      if (e?.outOfTime) break
      log.error?.(`[stepwise] couldn't distill island ${island.id}:`, e?.message ?? e)
      mark(island.id, { failedAt: now })
      done.push({ island: island.id, failed: String(e?.message ?? e) })
    }
  }
  // Islands changed here carry a new time, so a device's older copy doesn't replace them.
  return { tracks: out, islands: { ...islands, list, ...(done.length && { at: now }) }, done }
}
