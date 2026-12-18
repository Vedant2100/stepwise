import { describe, expect, it } from 'vitest'
import { grandClimb } from './grand.js'
import { BKT, MASTERED } from './learner.js'

const c = (id, pL) => ({ id, name: id, type: 'concept', prereqs: [], pL, attempts: 0, review: null })
const track = (id, ...pLs) => ({ id, title: id.toUpperCase(), concepts: pLs.map((p, i) => c(`${id}${i}`, p)) })

describe('grand climb', () => {
  it('makes each climb one step: topped climbs lowest, then the furthest along, with the flag on the closest to its top', () => {
    const g = grandClimb([
      track('a', BKT.init, BKT.init),
      track('b', MASTERED, BKT.init, BKT.init, BKT.init),
      track('c', MASTERED, MASTERED),
      track('d', MASTERED, BKT.init),
    ])
    expect(g.climbs.map((x) => x.id)).toEqual(['c', 'd', 'b', 'a'])
    expect(g.climbs[0]).toEqual({ id: 'c', title: 'C', done: 2, total: 2, topped: true })
    expect(g).toMatchObject({ done: 4, total: 10, topped: 1 })
    expect(g.next.id).toBe('d')
  })

  it('keeps the original order on ties, skips empty climbs, and has no next step once every climb is topped', () => {
    expect(grandClimb([track('x', BKT.init), track('y', BKT.init)]).climbs.map((x) => x.id)).toEqual(['x', 'y'])
    const g = grandClimb([track('x', MASTERED), { id: 'e', title: 'E', concepts: [] }])
    expect(g.climbs.map((x) => x.id)).toEqual(['x'])
    expect(g.next).toBeNull()
    expect(g.topped).toBe(1)
  })
})
