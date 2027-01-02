import { expect, it } from 'vitest'
import { manyItem, mergePrompt, normalizeMerge } from './many.js'

const posts = [{ title: 'Caching', url: 'https://example.org/a' }, { title: 'Inference', url: 'https://example.org/b' }]
const claims = [
  { id: 'p0.c0.0', post: 0, claim: 'Reusing keys avoids repeated work.', quote: 'With a shared prefix, the cache reuses keys for earlier tokens instead of recomputing them.', scope: 'shared prefix', weight: 3 },
  { id: 'p1.c0.0', post: 1, claim: 'Prefill latency fell by 20%.', quote: 'For repeated prompts with a shared prefix, prefill latency fell by 20%.', scope: 'repeated prompts', weight: 2 },
]
const check = { ask: 'Which tokens can reuse keys?', options: ['The shared prefix', 'Only new tokens'], answer: 0 }
const idea = {
  name: 'Reusing prefix keys',
  claim: 'A cache avoids recomputing keys for a shared prefix.',
  explanation: 'The cache keeps keys for earlier tokens, so the next prompt can skip that work. In the test with repeated prompts, prefill latency fell by 20%.',
  from: claims.map(c => c.id),
  check, thread: 0, relation: 'extends', connection: 'The latency measurement shows the effect of reusing keys.',
}
const generate = (patch = {}) => normalizeMerge({
  ideas: [{ ...idea, ...patch }],
  threads: [{ name: 'What can be reused?', link: 'The second test measures the cost of computing keys.' }],
}, claims, posts.length)

it('requests a mechanism, scope and consequence in the existing merge, and keeps the evidence separate', () => {
  const prompt = mergePrompt(posts, claims, [])
  expect(prompt).toContain('"explanation"')
  expect(prompt).toContain('how it works and why it matters')
  expect(prompt).toContain('holds shared prefix')
  const [x] = generate().ideas
  expect(x).toMatchObject({ name: idea.name, claim: idea.claim, explanation: idea.explanation, relation: 'extends', connection: idea.connection, thread: 0 })
  expect(x.sources).toEqual(claims.map(({ post, quote, scope }) => ({ post, quote, scope })))
})

it('drops unsupported numbers, labels and filler without losing the underlying supported idea', () => {
  for (const explanation of [
    'This is important to understand and has many different practical implications.',
    'P0 explains how the cache keeps keys for earlier tokens in the shared prefix.',
    idea.claim, claims[0].quote,
    idea.explanation.replace('20%', '20×'),
    idea.explanation.replace('20%', '120%'),
    idea.explanation.replace('20%', '-20%'),
  ]) {
    const [x] = generate({ explanation, name: 'Key insight' }).ideas
    expect(x).toMatchObject({ claim: idea.claim, check })
    expect(x.name).toBeUndefined()
    expect(x.explanation).toBeUndefined()
  }
  // The percentage is real, but it came from a different post.
  const [alone] = generate({ from: [claims[0].id] }).ideas
  expect(alone.explanation).toBeUndefined()
  expect(alone.relation).toBeUndefined()
  expect(generate({ claim: 'Reusing keys cuts latency by 80%.' }).ideas).toEqual([])
})

it('preserves teaching copy and thread membership when a legacy-shaped refresh lacks them, and retires them on source removal', () => {
  const first = manyItem({ posts, ...generate(), mode: 'cards' }, 1)
  const legacy = generate({ name: undefined, explanation: undefined, connection: undefined, thread: null })
  const next = manyItem({ previous: first, posts, ...legacy, mode: 'cards' }, 2)
  const m = next.reading.many
  expect(m.ideas).toHaveLength(1)
  expect(m.ideas[0]).toMatchObject({ name: idea.name, explanation: idea.explanation, relation: idea.relation, connection: idea.connection })
  expect(m.threads[m.ideas[0].thread].name).toBe('What can be reused?')
  const pruned = manyItem({ previous: next, retainedUrls: [posts[0].url], posts: [], ideas: [], mode: 'cards' }, 3)
  const [remaining] = pruned.reading.many.ideas
  expect(remaining.claim).toBe(idea.claim)
  expect(remaining.explanation).toBeUndefined()
  expect(remaining.connection).toBeUndefined()
})
