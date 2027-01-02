import { merge, restoreAway } from './sync.js'
import { describe, expect, it } from 'vitest'
import { DAY, dueChecks, introduceIdeas, knownFrom, manyItem, mergeLearning, pendingIdeas, recordCheck, syncLearning } from './many.js'

const post = (n) => ({ trackId: 'source' + n, url: 'https://example.org/' + n, title: 'Article ' + n })
const q = { setup: '', ask: 'When?', answer: 0, options: ['A', 'B'] }
const claim = 'Agents forget when the context fills.'
const idea = (id, text = claim, i = 0) => ({ id, claim: text, status: 'new', check: q, sources: [{ post: i, quote: 'The first messages disappear when the context fills.' }] })
const make = (opts = {}, now = 1) => manyItem({ posts: [post(1)], ideas: [idea('k0')], mode: 'cards', theme: 'Memory', ...opts }, now)
const session = (t) => t.reading.many
const withProgress = (t, s) => ({ ...t, reading: { ...t.reading, many: s } })

describe('learning starts with exposure', () => {
  it('never quizzes an unopened article, even after weeks, and schedules each idea only once', () => {
    const s = session(make({ ideas: [idea('k0'), idea('k1', 'Another claim')] }))
    const at = 30 * DAY
    expect(s.checks.map((c) => c.due)).toEqual([[], []])
    expect(dueChecks(s, at)).toEqual([])
    expect(recordCheck(s, 'k0', true, at)).toEqual(s)
    const seen = introduceIdeas(s, ['k1'], at)
    expect(pendingIdeas(seen).map((x) => x.id)).toEqual(['k0'])
    expect(seen.checks[1]).toMatchObject({ introducedAt: at, due: [at + DAY, at + 7 * DAY], results: [] })
    expect(introduceIdeas(seen, ['k1'], at + DAY)).toBe(seen)
    expect(dueChecks(seen, at + DAY).map((c) => c.idea)).toEqual(['k1'])
  })

  it('treats unanswered legacy schedules as pending and keeps answered ones, including misses', () => {
    const t = make({ ideas: [idea('k0'), idea('k1', 'Edit memory as you learn')] })
    const s = session(t)
    s.ideas.forEach((x) => { delete x.knowledgeId })
    s.checks.forEach((c) => { c.due = [DAY, 7 * DAY] })
    s.checks[1].results.push({ at: DAY, ok: false })
    expect(dueChecks(s, 10 * DAY).map((c) => c.idea)).toEqual(['k1'])
    expect(pendingIdeas(s).map((x) => x.id)).toEqual(['k0'])
    const updated = session(make({ previous: t }, 10 * DAY))
    expect(updated.checks[0].due).toEqual([])
    expect(updated.checks[1]).toEqual(s.checks[1])
    expect(introduceIdeas(s, ['k0'], 10 * DAY).checks[0].due).toEqual([11 * DAY, 17 * DAY])
  })

  it('uses the last recall result as evidence of knowledge', () => {
    const t = make()
    const seen = introduceIdeas(session(t), ['k0'], 0)
    expect(knownFrom([withProgress(t, seen)])).toEqual([])
    const pass = recordCheck(seen, 'k0', true, DAY)
    expect(knownFrom([withProgress(t, pass)])).toEqual([claim])
    const miss = recordCheck(pass, 'k0', false, 7 * DAY)
    expect(knownFrom([withProgress(t, miss)])).toEqual([])
  })
})

describe('cumulative sessions', () => {
  it('preserves evidence, stable identities and learning across reordering, new articles and missing ideas', () => {
    const t = make({
      posts: [{ ...post(1), pdf: 'private-id' }, post(2)],
      threads: [{ name: 'Old', link: 'P0 agrees with P1.' }],
      ideas: [idea('k0'), { ...idea('k1', 'Remember the question', 1), thread: 0 }],
      tensions: [{ on: 'P0 and P1 differ.', sources: [{ post: 0, quote: 'First' }, { post: 1, quote: 'Second' }] }],
    })
    const progress = recordCheck(introduceIdeas(session(t), ['k0'], 3), 'k0', true, DAY + 3)
    const updated = make({
      previous: withProgress(t, progress),
      posts: [post(3), post(1)],
      ideas: [idea('k0', 'A genuinely new idea'), { ...idea('k1', '  AGENTS  forget when the context fills!'), status: 'known' }],
    }, 3 * DAY)
    const s = session(updated)
    expect(updated).toMatchObject({ id: t.id, createdAt: 1, updatedAt: 3 * DAY })
    expect(s).toMatchObject({ private: true, generatedAt: 3 * DAY, posts: [post(3), post(1), post(2)] })
    expect(s.ideas).toHaveLength(3)
    expect(new Set(s.ideas.map((x) => x.id)).size).toBe(3)
    expect(s.ideas[1].knowledgeId).toBe(session(t).ideas[0].knowledgeId)
    expect(s.ideas[1].sources.map((x) => x.post)).toEqual([0, 1])
    expect(s.ideas[2].sources[0].post).toBe(2)
    expect(s.threads[s.ideas[2].thread].name).toBe('Old')
    expect(s.tensions[0].sources.map((x) => x.post)).toEqual([1, 2])
    expect(s.checks.find((c) => c.idea === 'k1')).toEqual({ ...progress.checks[0], idea: 'k1' })
    expect(pendingIdeas(s).map((x) => x.claim)).toEqual(['A genuinely new idea', 'Remember the question'])
    expect(JSON.stringify(updated)).not.toContain('private-id')
  })

  it('matches conservative edits on shared evidence, keeping opposing claims separate', () => {
    const t = make()
    const edit = make({ previous: t, ideas: [idea('k0', 'Agents forget when context fills.')] })
    expect(session(edit).ideas.map((x) => x.knowledgeId)).toEqual([session(t).ideas[0].knowledgeId])
    expect(session(edit).ideas[0].sources).toHaveLength(1)
    const contradiction = make({ previous: edit, ideas: [idea('k0', 'Agents never forget when context fills.')] })
    expect(session(contradiction).ideas).toHaveLength(2)
  })

  it('can prune a removed article without regenerating or retaining its text', () => {
    const t = make({
      posts: [post(1), post(2)], ideas: [idea('k0'), idea('k1', 'Remove this claim', 1)],
      tensions: [{ on: 'Conflict', sources: [{ post: 0, quote: 'One' }, { post: 1, quote: 'Two' }] }],
    })
    const pruned = make({ previous: { ...t, away: true }, retainedUrls: [post(1).url], posts: [], ideas: [] })
    expect(session(pruned).posts).toEqual([post(1)])
    expect(session(pruned).tensions).toEqual([])
    expect(pruned.away).toBeUndefined()
    expect(JSON.stringify(pruned)).not.toContain('Remove this claim')
    expect(JSON.stringify(pruned)).not.toContain(post(2).url)
  })

  it('shares progress by knowledge id across sessions and devices, without moving content', () => {
    const a = make()
    const day = recordCheck(introduceIdeas(session(a), ['k0'], 0), 'k0', true, DAY)
    const answered = withProgress(a, day)
    const b = make({ posts: [post(2)], ideas: [idea('k0', 'Other'), idea('k4')], tracks: [answered] })
    expect(session(b).posts).toEqual([post(2)])
    expect(session(b).checks[0].results).toEqual([])
    expect(session(b).checks[1]).toEqual({ ...day.checks[0], idea: 'k4' })
    const week = withProgress(b, recordCheck(session(b), 'k4', false, 7 * DAY))
    const merged = mergeLearning(answered, week)
    expect(session(merged).checks[0].results.map((r) => r.ok)).toEqual([true, false])
    expect(session(merged).posts).toEqual([post(1)])
    const ordinary = { id: 'climb' }
    const synced = syncLearning([a, week, ordinary])
    expect(synced[0]).toEqual(merged)
    expect(synced[1]).toBe(week)
    expect(synced[2]).toBe(ordinary)
    expect(syncLearning(synced)).toBe(synced)
  })
})

it('merges an offline answer onto a newer generation without restoring stale article text', () => {
  const original = make()
  const seen = introduceIdeas(session(original), ['k0'], 1)
  const offline = { ...withProgress(original, recordCheck(seen, 'k0', true, DAY + 1)), updatedAt: 3 * DAY }
  const fresh = make({ previous: original, posts: [post(2)], ideas: [idea('k0', 'An unrelated new lesson')] }, 2 * DAY)
  const remote = { tracks: [{ ...fresh, source: '', away: true }] }
  const local = { tracks: [offline] }
  for (const combined of [merge(local, remote), merge(remote, local)]) {
    const item = combined.tracks[0]
    expect(session(item).posts).toEqual([post(2), post(1)])
    expect(session(item).checks.map(c => c.results.length)).toEqual([0, 1])
    expect(restoreAway(combined, local).missing).toEqual([item.id])
  }
})
