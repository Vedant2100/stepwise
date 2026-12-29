import { describe, expect, it } from 'vitest'
import { TYPICAL, overdue, remaining, sayLeft, usual } from './eta.js'

const plan = [{ stage: 'read', units: 5 }, { stage: 'merge', units: 1 }, { stage: 'watch', units: 1 }]

describe('time left in a run of many posts', () => {
  it('starts from typical times, reading posts two at a time', () => {
    const left = remaining(plan, { at: 0, startedAt: 0, done: 0, now: 0, past: {} })
    expect(left).toBe(3 * TYPICAL.read + TYPICAL.merge + TYPICAL.watch)
  })

  it('settles on this device’s own past runs', () => {
    expect(usual('merge', { merge: [10000, 30000, 20000] })).toBe(20000)
    expect(usual('merge', { merge: [] })).toBe(TYPICAL.merge)
  })

  it('counts posts read as well as time spent, and never goes below what is left after this step', () => {
    const past = { read: [10000], merge: [20000], watch: [30000] }
    expect(remaining(plan, { at: 0, startedAt: 0, done: 4, now: 1000, past })).toBe(30000 * 0.2 + 50000)
    expect(remaining(plan, { at: 1, startedAt: 0, now: 99000, past })).toBe(30000)
  })

  it('says it is taking longer than usual instead of counting below zero', () => {
    const past = { watch: [30000] }
    const last = [{ stage: 'watch', units: 1 }]
    expect(overdue(last, { at: 0, startedAt: 0, now: 30000, past })).toBe(false)
    expect(overdue(last, { at: 0, startedAt: 0, now: 40000, past })).toBe(true)
    expect(sayLeft(0, true)).toBe('Taking longer than usual')
  })

  it('says the time in round, plain words', () => {
    expect(sayLeft(5000)).toBe('Almost ready')
    expect(sayLeft(34000)).toBe('About 30 seconds left')
    expect(sayLeft(70000)).toBe('About 1 minute left')
    expect(sayLeft(150000)).toBe('About 3 minutes left')
  })
})
