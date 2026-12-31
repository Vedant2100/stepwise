import { describe, expect, it } from 'vitest'
import { FEATURED, FEATURED_READING } from './featured.js'
import { BLOG } from './starters.js'
import { findExcerpt, placeIdeas } from './ingestion.js'

describe('the featured reading', () => {
  it('is the Home card’s post, ready to open with no model call', () => {
    expect(FEATURED[BLOG]).toBe(FEATURED_READING)
    expect(FEATURED_READING.url).toBe(BLOG)
  })
  it('places every idea on its own line, in order, and finds every highlight', () => {
    const { paras, ideas } = placeIdeas(FEATURED_READING.text, FEATURED_READING.ideas)
    expect(ideas).toHaveLength(FEATURED_READING.ideas.length)
    expect(ideas.map((x) => x.name)).toEqual(FEATURED_READING.ideas.map((x) => x.name))
    for (const h of FEATURED_READING.highlights) expect(paras.some((p) => findExcerpt(p, h))).toBe(true)
    const marked = new Set([...FEATURED_READING.ideas.map((x) => x.excerpt), ...FEATURED_READING.highlights])
    expect(paras.filter((p) => !p.startsWith('## ') && !marked.has(p))).toEqual([])
  })
  it('asks questions with a setup, options and a valid answer, and links ideas by name', () => {
    const names = new Set(FEATURED_READING.ideas.map((x) => x.name))
    for (const x of FEATURED_READING.ideas) {
      for (const q of [x.predict, x.recall]) {
        expect(q.setup.length).toBeGreaterThan(20)
        expect(q.options.length).toBeGreaterThanOrEqual(3)
        expect(q.answer).toBeGreaterThanOrEqual(0)
        expect(q.answer).toBeLessThan(q.options.length)
        expect(`${q.setup}${q.ask}`).not.toMatch(/\*\*|\$/)
      }
    }
    for (const l of FEATURED_READING.flow) { expect(names.has(l.from)).toBe(true); expect(names.has(l.to)).toBe(true) }
  })
})
