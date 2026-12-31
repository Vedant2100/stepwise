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
export const islandKey = (island) => [...island.links].sort().join(',')

const themeName = (theme) => {
  const t = String(theme ?? '').trim().replace(/[.!]+$/, '')
  return t ? t[0].toUpperCase() + t.slice(1, 80) : ''
}

// due: islands whose distillation is missing or older than their links.
export const due = (islands) => (islands?.list ?? []).filter((s) => s.links.length >= MIN_LINKS && s.distilled !== islandKey(s))

export async function distillIslands({ tracks, islands }, { ask, textOf, now = Date.now(), deadline = Infinity, max = PER_PASS, log = console }) {
  const byId = new Map(tracks.map((t) => [t.id, t]))
  let list = islands.list
  let out = tracks
  const done = []
  for (const island of due(islands).slice(0, max)) {
    if (Date.now() > deadline) break
    try {
      const pages = []
      for (const id of island.links) {
        const t = byId.get(id)
        const text = t && (await textOf(t))
        if (text?.trim()) pages.push({ id, title: linkTitle(t) || t.title, url: t.reading?.url ?? '', text: text.slice(0, POST_MAX) })
      }
      if (pages.length < MIN_LINKS) { log.warn?.(`[stepwise] island ${island.id}: only ${pages.length} of its links have text, so it waits`); continue }
      const got = await mapLimit(pages, 3, (p) => postClaims(p, ask, { system: system() }))
      const perPost = got.map((r) => (r.status === 'fulfilled' ? r.value : []))
      const read = pages.filter((_, i) => perPost[i].length)
      if (read.length < MIN_LINKS) throw got.find((r) => r.status === 'rejected')?.reason ?? new Error('too few posts had clear claims')
      const claims = pooledClaims(perPost.filter((c) => c.length))
      const merged = normalizeMerge(await ask(system(), mergePrompt(read, claims, knownFrom(out)), { variant: 0, long: true }), claims, read.length)
      if (!merged.ideas.length) throw new Error('the merge returned no ideas')
      const fresh = manyItem({ posts: read, theme: merged.theme, ideas: merged.ideas, threads: merged.threads, aside: merged.aside, tensions: merged.tensions, mode: 'cards', work: {} }, now)
      // A changed island's session is replaced in place, keeping its id and when it was made.
      const had = island.session && byId.get(island.session)
      const session = had ? { ...fresh, id: had.id, createdAt: had.createdAt, updatedAt: now } : { ...fresh, updatedAt: now, island: island.id }
      const ids = new Set(read.map((p) => p.id))
      out = [...out.filter((t) => t.id !== session.id).map((t) => (ids.has(t.id) ? { ...takenInto(t, session.id), updatedAt: now } : t)), session]
      list = list.map((s) => (s.id === island.id ? { ...s, name: themeName(merged.theme) || s.name, named: 'model', session: session.id, distilled: islandKey(island), at: now } : s))
      done.push({ island: island.id, posts: read.length, ideas: teachable(merged.ideas).length })
    } catch (e) {
      log.error?.(`[stepwise] couldn't distill island ${island.id}:`, e?.message ?? e)
      done.push({ island: island.id, failed: String(e?.message ?? e) })
    }
  }
  return { tracks: out, islands: { ...islands, list }, done }
}
