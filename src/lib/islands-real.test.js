import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { makeIslands, islandOf } from './islands.js'
import { islands as touching, place } from './semantic.js'

// The learner's own goals and saved links (titles and opening text read from
// the live site), with vectors from World's sentence model (scripts/world-fixture.mjs).
const { items } = JSON.parse(readFileSync(new URL('./fixtures/world-real.json', import.meta.url), 'utf8'))
const vec = (x) => Float32Array.from(Buffer.from(x.v, 'base64'), (b) => ((b << 24) >> 24) / 127)
const links = items.filter((x) => x.link)
const docs = links.map((x) => ({ trackId: x.trackId, title: x.name, text: x.summary }))
const isles = makeIslands(docs, links.map(vec), 1)
const named = (start) => links.find((x) => x.name.startsWith(start)).trackId
const isleOf = (start) => islandOf(isles).get(named(start))

describe('grouping the learner’s real saved links into islands', () => {
  it('puts posts on the same subject on one island, under a name they share', () => {
    expect(isleOf('Studying Swarm Architectures')).toBe(isleOf('Swarm Scaling Laws'))
    expect(isleOf('Swarm Scaling Laws').name).toBe('Swarm')
    expect(isleOf('Introducing Dreaming')).toBe(isleOf('Dreams are messages from the deep'))
    expect(isleOf('Introducing Dreaming').name).toMatch(/dreaming/i)
  })

  it('keeps unrelated posts apart, and a post with nothing like it on an island of its own, named for itself', () => {
    expect(isleOf('Swarm Scaling Laws')).not.toBe(isleOf('Introducing Dreaming'))
    expect(isleOf('Enceladus').links).toHaveLength(1)
    expect(isleOf('Enceladus').name).toBe('Enceladus: Exploring A Habitable Ocean World')
  })

  it('puts every link on exactly one island', () => {
    expect(isles.list.flatMap((s) => s.links).sort()).toEqual(links.map((x) => x.trackId).sort())
  })

  it('draws each island of links as its own land, apart from every goal', () => {
    const spots = place(items, items.map(vec), {}, islandOf(isles))
    const points = items.map((x) => ({ ...x, ...spots[x.id] }))
    const land = touching(points).map((g) => g.map((i) => points[i]))
    for (const g of land) {
      const groups = new Set(g.map((p) => (p.link ? islandOf(isles).get(p.trackId).id : p.trackId)))
      expect(groups.size, g.map((p) => p.name).join(' | ')).toBe(1)
    }
  })
})
