import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { islands, place } from './semantic.js'

// The learner's own goals and saved links (titles and opening text read from
// the live site), with vectors from World's sentence model, built by
// scripts/world-fixture.mjs. Placing them must keep every goal its own island
// and put no saved link on a goal it isn't about.
const { items } = JSON.parse(readFileSync(new URL('./fixtures/world-real.json', import.meta.url), 'utf8'))
const vectors = items.map((x) => Float32Array.from(Buffer.from(x.v, 'base64'), (b) => ((b << 24) >> 24) / 127))

describe('placing the learner’s real goals and saved links', () => {
  const spots = place(items, vectors, {})
  const points = items.map((x) => ({ ...x, ...spots[x.id] }))
  const groups = islands(points).map((g) => g.map((i) => points[i]))
  const islandOf = (id) => groups.find((g) => g.some((p) => p.id === id))

  it('keeps every goal whole, on an island of its own', () => {
    for (const goal of new Set(items.filter((x) => !x.post).map((x) => x.trackId))) {
      const isle = islandOf(`${goal}:0`)
      expect(isle.filter((p) => !p.post).every((p) => p.trackId === goal), goal).toBe(true)
      expect(isle.filter((p) => p.trackId === goal)).toHaveLength(items.filter((x) => x.trackId === goal).length)
    }
  })

  it('puts none of these saved links on a goal, since none is about one', () => {
    for (const link of items.filter((x) => x.link)) expect(islandOf(link.id).some((p) => !p.post), link.name).toBe(false)
  })

  it('keeps the city guide apart from NeetCode, and the Letta post off NeetCode', () => {
    expect(islandOf('city:1')).not.toBe(islandOf('neetcode:0'))
    const letta = items.find((x) => x.name === 'Studying Swarm Architectures')
    expect(islandOf(letta.id)).not.toBe(islandOf('neetcode:0'))
  })

  it('gathers posts on the same subject', () => {
    const at = (name) => islandOf(items.find((x) => x.name.startsWith(name)).id)
    expect(at('Studying Swarm Architectures')).toBe(at('Swarm Scaling Laws'))
    expect(at('Introducing Dreaming')).toBe(at('Dreams are messages from the deep'))
  })
})
