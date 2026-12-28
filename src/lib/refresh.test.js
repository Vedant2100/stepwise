import { describe, expect, it } from 'vitest'
import { refreshTrack, shippedClimb, signature } from './refresh.js'
import { grandTracks, GRANDS, CS336 } from './grands.js'
import { demoTrack } from './demos.js'

const climb = {
  concepts: [
    { id: 'a', name: 'A, renamed', type: 'skill', summary: 'new', prereqs: [] },
    { id: 'n', name: 'New step', type: 'intuition', summary: 's', prereqs: ['a'] },
    { id: 'b', name: 'B', type: 'recall', summary: 's', prereqs: ['a'] },
  ],
  seeded: { a: { brief: 'new text' }, n: { intro: 'sim' }, b: { cards: [] } },
}
const old = {
  id: 't', title: 'T', objective: 'o', source: '', log: [{ conceptId: 'a' }],
  concepts: [
    { id: 'a', name: 'A', type: 'skill', summary: 'old', prereqs: [], pL: 0.9, attempts: 3, misses: 1, review: { due: 5, interval: 2, ease: 2.5, reps: 1 } },
    { id: 'b', name: 'B', type: 'recall', summary: 's', prereqs: ['a'], pL: 0.2, attempts: 1, misses: 0, review: null },
  ],
  seeded: { a: { brief: 'old text' }, b: { cards: [] } },
}

describe('started climbs follow the shipped ones', () => {
  it('takes the shipped steps and exercises and keeps the learner’s progress', () => {
    const t = refreshTrack(old, climb)
    expect(t.concepts.map((c) => c.id)).toEqual(['a', 'n', 'b'])
    expect(t.concepts[0]).toMatchObject({ name: 'A, renamed', summary: 'new', pL: 0.9, attempts: 3, misses: 1, review: { due: 5 } })
    expect(t.concepts[1]).toMatchObject({ id: 'n', attempts: 0, misses: 0, review: null })
    expect(t.concepts[2]).toMatchObject({ pL: 0.2, attempts: 1 })
    expect(t.seeded.a.brief).toBe('new text')
    expect(t.log).toBe(old.log)
    expect(t.seededRev).toBe(signature(climb))
  })
  it('returns the same track once it matches, so nothing rewrites it again', () => {
    const t = refreshTrack(old, climb)
    expect(refreshTrack(t, climb)).toBe(t)
  })
  it('keeps steps the shipped climb no longer lists', () => {
    const t = refreshTrack({ ...old, concepts: [...old.concepts, { id: 'x', name: 'X', type: 'skill', summary: '', prereqs: [], pL: 0.5, attempts: 2, misses: 0, review: null }] }, climb)
    expect(t.concepts.at(-1).id).toBe('x')
  })
  it('finds the shipped climb for a grand climb and for the demo', async () => {
    const def = await GRANDS[CS336].load()
    const tracks = grandTracks(def)
    expect((await shippedClimb(tracks[2])).title).toBe(def.climbs[2].title)
    const demo = demoTrack('Gradient descent, from scratch')
    expect(Object.keys((await shippedClimb(demo)).seeded)).toContain('gd-lr')
    expect(await shippedClimb({ ...old })).toBe(null)
  })
})
