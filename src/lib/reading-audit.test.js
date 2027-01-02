import { expect, it } from 'vitest'
import { attachReferences, DAY, dueChecks, introduceIdeas, knownFrom, manyItem, mergePrompt, mergeLearning, modeStats, nextCheckAt, normalizeMerge, pooledClaims, recordCheck, referencePosts } from './many.js'
import { addToIslands, stale, validIslands } from './islands.js'
import { buildWorld, islandDocs, worldItems } from './earth.js'

const posts = [{ title: 'Keys', url: 'https://example.org/keys' }]
const claim = 'The cache reuses earlier keys.'
const check = { ask: 'Which keys?', options: ['Earlier', 'Later'], answer: 0 }
const idea = { id: 'k0', claim, check, status: 'new', sources: [{ post: 0, quote: 'Earlier keys can be used again.' }] }
const make = (opts = {}) => manyItem({ posts, mode: 'cards', ideas: [idea], ...opts }, 0)
const learn = t => introduceIdeas(t.reading.many, ['k0'], 0)

it('carries recall through a paraphrase only with matching evidence and meaning', () => {
  const previous = make()
  previous.reading.many = recordCheck(learn(previous), 'k0', true, DAY)
  const edit = { ...idea, claim: 'A cache reutilizes earlier keys.' }
  const next = make({ previous, ideas: [edit] }).reading.many
  expect(next.ideas).toHaveLength(1)
  expect(next.checks[0].results).toHaveLength(1)
  for (const text of ['A cache never reutilizes earlier keys.', 'A cache reutilizes 3 earlier keys.', 'Earlier keys reuse the cache.']) {
    expect(make({ previous, ideas: [{ ...edit, claim: text }] }).reading.many.ideas).toHaveLength(2)
  }
  expect(make({ previous, ideas: [edit], posts: [{ ...posts[0], url: 'https://example.org/new' }] }).reading.many.ideas).toHaveLength(2)
})

it('retries missed final checks until success across stale sync without changing weekly statistics', () => {
  const t = make()
  const week = recordCheck(recordCheck(learn(t), 'k0', true, DAY), 'k0', false, 7 * DAY)
  expect(nextCheckAt(week.checks[0])).toBe(8 * DAY)
  const retry = recordCheck(week, 'k0', false, 8 * DAY)
  expect(dueChecks(retry, 9 * DAY - 1)).toHaveLength(0)
  expect(dueChecks(retry, 9 * DAY)).toHaveLength(1)
  const pass = recordCheck(retry, 'k0', true, 9 * DAY)
  const saved = mergeLearning({ reading: { many: week } }, { reading: { many: pass } })
  expect(knownFrom([saved])).toEqual([claim])
  expect(dueChecks(saved.reading.many, 30 * DAY)).toHaveLength(0)
  expect(modeStats([pass]).cards.week).toEqual([0, 1])
})

it('gives three daily starts priority over unfinished climbs and reviews priority over both', () => {
  const t = make({ ideas: Array.from({ length: 5 }, (_, i) => ({ ...idea, id: 'k' + i, claim: claim + i })) })
  const tracks = [{ id: 'goal', log: [], concepts: [{ id: 'step', name: 'A goal', prereqs: [], pL: 0.1 }] }, t]
  const places = Object.fromEntries(worldItems(tracks).map(x => [x.id, { x: 0, z: 0 }]))
  const next = at => buildWorld(tracks, places, at).fuzzy[0]
  expect(next(0).ready).toBe(true)
  t.reading.many = introduceIdeas(t.reading.many, ['k0','k1','k2'], 0)
  expect(next(1).conceptId).toBe('step')
  expect(next(DAY).reviewDue).toBe(true)
})

it('compares new claims to relevant earlier quotes and rejects unsupported connections', () => {
  const incoming = [{ id: 'x', claim: 'The cache stores earlier keys.', quote: 'It stores earlier keys.', weight: 3, scope: '' }]
  const refs = referencePosts([make().reading.many], new Set([posts[0].url]), incoming)
  expect(refs).toHaveLength(1)
  const claims = pooledClaims([incoming, refs[0].claims])
  const linked = { claim, check, relation: 'supports', connection: 'Both explain key reuse.' }
  const merged = normalizeMerge({ ideas: [['p0.x','p1.c0.0'], ['p0.x','fake'], ['p1.c0.0']].map(from => ({ ...linked, from })) }, claims, 2)
  expect(merged.ideas.map(x => x.relation)).toEqual(['supports', undefined])
  expect(attachReferences(merged, [{ url: 'new' }], refs)[1].referenceOnly).toBe(true)
  expect(merged.ideas[0].sources[1].quote).toBe(idea.sources[0].quote)
  expect(referencePosts([make().reading.many], new Set(), incoming)).toEqual([])
})

it('includes recurring terms beyond the introduction and removes image URLs', () => {
  const source = '![Image](https://example.org/image) ' + 'Introduction. '.repeat(80) + 'Orchestration. Orchestration.'
  const [doc] = islandDocs([{ id: 'a', kind: 'reading', title: 'A', source, reading: { ideas: [], status: 'unread', url: 'https://example.org' } }])
  expect(doc.text).toContain('orchestration')
  expect(doc.text).not.toContain('https://')
})

it('rebuilds legacy groups without letting a split overwrite the earlier session', () => {
  const old = validIslands({ v: 1, at: 1, list: [{ id: 'old', name: 'Notes', links: ['a', 'b'], session: 'old-session' }] })
  const docs = ['a', 'b', 'c'].map(trackId => ({ trackId, title: trackId, text: '', topics: ['shared'] }))
  expect(stale(old, ['a', 'b'])).toBe(true)
  const next = addToIslands(old, docs, [[1, 0], [0, -1], [0.4, 0.916]], 2)
  expect(next.list.map(s => s.links)).toEqual([['a', 'c'], ['b']])
  expect(next.list.some(s => s.session)).toBe(false)
  expect(stale(next, ['a', 'b', 'c'])).toBe(false)
})

it('offers stable wording on the same passage without treating it as learned', () => {
  const claims = [{ id: 'p0.c0.0', post: 0, claim: 'Prior keys are reused.', quote: idea.sources[0].quote }]
  const sessions = [make().reading.many]
  expect(mergePrompt(posts, claims, [], sessions)).toContain('p0.c0.0 — ' + claim)
  expect(mergePrompt([{ ...posts[0], url: 'other' }], claims, [], sessions)).not.toContain(claim)
  expect(mergePrompt(posts, claims, [], [{ ...sessions[0], private: true }])).not.toContain(claim)
})
