import { describe, expect, it } from 'vitest'
import { grandClimb } from './grand.js'
import { CS336, GRANDS, grandGroups, grandTracks, isGrandStarter } from './grands.js'
import { BKT, MASTERED } from './learner.js'
import { envForConcept } from './planner.js'
import { validateExercise } from './schemas.js'
import { STARTERS } from './starters.js'
import { validTracks } from './storage.js'

describe('CS336 grand climb', () => {
  it('is a featured starter that adds six whole climbs in course order, with no progress', async () => {
    expect(STARTERS).toContain(CS336)
    expect(isGrandStarter(CS336)).toBe(true)
    const tracks = grandTracks(await GRANDS[CS336].load(), 1000)
    expect(validTracks(tracks)).toBe(true)
    expect(tracks.map((t) => t.title.split(' — ')[0])).toEqual(['CS336 1', 'CS336 2', 'CS336 3', 'CS336 4', 'CS336 5', 'CS336 6'])
    expect(tracks.map((t) => t.grand)).toEqual([1, 2, 3, 4, 5, 6].map((order) => ({ id: 'cs336', title: 'CS336', order })))
    expect(tracks.reduce((n, t) => n + t.concepts.length, 0)).toBe(113)
    expect(new Set(tracks.map((t) => t.id)).size).toBe(6)
    for (const t of tracks) {
      expect(t.log).toEqual([])
      expect(t.concepts.every((c) => c.pL === BKT.init && c.attempts === 0 && c.review === null)).toBe(true)
      expect(t.seededReps.length).toBeGreaterThan(0)
    }
  })

  it('has a seeded exercise for every step that passes its workspace schema, so starting needs no model call', async () => {
    const tracks = grandTracks(await GRANDS[CS336].load())
    const bad = []
    for (const t of tracks) for (const c of t.concepts) {
      const ex = t.seeded[c.id]
      if (!ex) { bad.push(`${t.title}: ${c.id} has no exercise`); continue }
      const { env: _env, ...body } = ex
      const res = validateExercise(envForConcept(c, t), body)
      if (!res.ok) bad.push(`${t.title}: ${c.id} ${res.errors.join('; ')}`)
    }
    expect(bad).toEqual([])
  })

  it('groups named grand climbs in course order and leaves other climbs out', () => {
    const c = (pL) => ({ id: String(Math.random()), name: 'x', type: 'concept', prereqs: [], pL, attempts: 0, review: null })
    const t = (id, grand, pL = BKT.init) => ({ id, title: id, concepts: [c(pL)], ...(grand ? { grand } : {}) })
    const tracks = [t('b2', { id: 'b', title: 'B', order: 2 }), t('solo'), t('a1', { id: 'a', title: 'A', order: 1 }, MASTERED), t('b1', { id: 'b', title: 'B', order: 1 }, MASTERED)]
    const groups = grandGroups(tracks)
    expect(groups.map((g) => [g.title, g.tracks.map((x) => x.id)])).toEqual([['B', ['b1', 'b2']], ['A', ['a1']]])
    const g = grandClimb(groups[0].tracks, { inOrder: true })
    expect(g.climbs.map((x) => x.id)).toEqual(['b1', 'b2'])
    expect(g.next.id).toBe('b2')
  })
})
