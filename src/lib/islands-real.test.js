import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { addToIslands, makeIslands, islandOf } from './islands.js'
import { islands as touching, place } from './semantic.js'

// The learner's own goals and saved links (titles and opening text read from
// the live site), with vectors from World's sentence model on the app's own
// text, rebuilt by scripts/world-fixture.mjs.
const { items } = JSON.parse(readFileSync(new URL('./fixtures/world-real.json', import.meta.url), 'utf8'))
const vec = (x) => {
  if (x.f) { const b = Buffer.from(x.f, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4) }
  return Float32Array.from(Buffer.from(x.v, 'base64'), (b) => ((b << 24) >> 24) / 127)
}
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
    expect(isleOf('Enceladus').name).toBe('Enceladus')
  })

  it('never names an island after a word only in the opening text, or with a count', () => {
    for (const s of isles.list) {
      expect(s.name).not.toMatch(/saved links|Environment/)
      expect(s.name.length).toBeLessThanOrEqual(60)
    }
  })

  it('keeps islands as they are when a link is saved: the new link joins the island most like it, or starts its own', () => {
    const last = docs.length - 1
    const before = makeIslands(docs.slice(0, last), links.slice(0, last).map(vec), 1)
    const after = addToIslands(before, docs, links.map(vec), 2)
    for (const s of before.list) expect(after.list.find((x) => x.id === s.id).links.slice(0, s.links.length)).toEqual(s.links)
    expect(after.list.flatMap((s) => s.links)).toContain(docs[last].trackId)
    const gone = addToIslands(after, docs.slice(1), links.slice(1).map(vec), 3)
    expect(gone.list.flatMap((s) => s.links)).not.toContain(docs[0].trackId)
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
