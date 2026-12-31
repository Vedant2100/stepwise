import { describe, expect, it } from 'vitest'
import { merge } from './sync.js'
import { place } from './semantic.js'
import { islandOf, makeIslands, nameIslands, newerIslands, shortTitle } from './islands.js'

describe('islands', () => {
  it('keeps this device’s re-placed spot when it matches the merged islands and the account’s does not', () => {
    const islands = { v: 1, at: 5, list: [{ id: 'isle-a', name: 'Agent memory', links: ['a'] }] }
    const mine = { tracks: [], deleted: [], places: { 'a:link': { x: 1, z: 1, isle: 'isle-a' }, 'g:x': { x: 0, z: 0 } }, islands }
    const theirs = { tracks: [], deleted: [], places: { 'a:link': { x: 9, z: 9 }, 'g:x': { x: 3, z: 3 } }, islands: { ...islands, at: 1 } }
    const out = merge(mine, theirs)
    expect(out.places['a:link']).toEqual({ x: 1, z: 1, isle: 'isle-a' })
    expect(out.places['g:x']).toEqual({ x: 3, z: 3 })
    expect(out.islands.at).toBe(5)
  })

  it('places again a goal’s idea that older rules left on another goal’s land', () => {
    const items = [
      { id: 'g1:a', trackId: 'g1', post: false, after: null },
      { id: 'g2:a', trackId: 'g2', post: false, after: null },
    ]
    const v = [Float32Array.from([1, 0]), Float32Array.from([0, 1])]
    const out = place(items, v, { 'g1:a': { x: 0, z: 0 }, 'g2:a': { x: 1, z: 0 } })
    expect(Math.hypot(out['g1:a'].x - out['g2:a'].x, out['g1:a'].z - out['g2:a'].z)).toBeGreaterThanOrEqual(6)
    expect(islandOf(null).size).toBe(0)
  })

  it('names a lone link without its subtitle, and links with no shared title word for the first of them', () => {
    expect(shortTitle('Enceladus: Exploring A Habitable Ocean World')).toBe('Enceladus')
    expect(shortTitle('Swarm Scaling Laws')).toBe('Swarm Scaling Laws')
    const docs = [
      { trackId: 'a', title: 'Taming Reward Seeking in Small Models', text: 'learning from rewards' },
      { trackId: 'b', title: 'Self-Improvement Unlocks Continual Learning', text: 'learning over time' },
      { trackId: 'c', title: 'Sourdough starter', text: 'flour' },
    ]
    const [name] = nameIslands([[0, 1]], docs)
    expect(name).toBe('Taming Reward Seeking in Small Models')
  })

  it('keeps an island’s distillation when a device with an older-made copy regroups, and when grouping changes its id', () => {
    const pass = { v: 1, at: 5, list: [{ id: 'isle-a', name: 'How agents keep memory', named: 'model', session: 's1', distilled: 'a,b', links: ['a', 'b'] }] }
    const device = { v: 1, at: 9, list: [{ id: 'isle-a', name: 'Agent memory', links: ['a', 'b'] }, { id: 'isle-c', name: 'C', links: ['c'] }] }
    expect(newerIslands(pass, device).list[0]).toMatchObject({ session: 's1', name: 'How agents keep memory' })
    const docs = [{ trackId: 'z', title: 'Agent memory first', text: '' }, { trackId: 'a', title: 'Agent memory notes', text: '' }, { trackId: 'b', title: 'Agent memory edits', text: '' }]
    const v = [Float32Array.from([1, 0]), Float32Array.from([1, 0]), Float32Array.from([1, 0])]
    const again = makeIslands(docs, v, 10, pass)
    expect(again.list).toHaveLength(1)
    expect(again.list[0]).toMatchObject({ id: 'isle-z', session: 's1', distilled: 'a,b' })
  })
})
