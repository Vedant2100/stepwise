import { describe, expect, it } from 'vitest'
import { seededPlan, seededRound } from './interviews.js'

describe('seeded recruiter rounds', () => {
  const plan = seededPlan('recruiter', 'Recruiter screen for a robotics field engineer role')
  const track = { interview: 'recruiter', concepts: plan.concepts }
  it('gives every step of the recruiter screen its own question, with what a strong answer covers', () => {
    for (const c of plan.concepts) {
      const ex = seededRound(track, c)
      expect(ex.role).toBe('Recruiter')
      expect(ex.questions).toHaveLength(1)
      const [q] = ex.questions
      expect(q.ask.length).toBeGreaterThan(10)
      expect(q.strong.length).toBeGreaterThanOrEqual(3)
      expect(q.seconds).toBeGreaterThanOrEqual(30)
      expect(q.followup).not.toMatch(/\[|\{/)
    }
  })
  it('is only for the recruiter round', () => {
    expect(seededRound({ interview: 'technical' }, plan.concepts[0])).toBeNull()
    expect(seededRound(track, { id: 'something-else' })).toBeNull()
  })
})
