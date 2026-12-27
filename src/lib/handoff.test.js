import { describe, expect, it } from 'vitest'
import { HANDOFF_PREFIX, buildPrep, contextFor, decodeHandoff, describePrep, encodeHandoff, gapsOf, isHandoffHash, normalizeHandoff } from './handoff.js'
import { validTracks } from './storage.js'

const raw = {
  v: 1,
  source: 'Placement portal',
  role: { title: 'Controls Engineer', company: 'Northwind Systems', summary: 'PLC programming and commissioning on site.', brief: 'Builds warehouse automation.' },
  skills: [
    { name: 'PLC programming', required: true, evidenced: true },
    { name: 'Ladder logic', required: true, evidenced: false },
    { name: 'SCADA', required: false, evidenced: false },
    { name: 'Commissioning', required: true },
    { name: 'ladder logic', required: true },
  ],
  facts: ['Wired and tested 12 conveyor stations during a 2025 internship.'],
  interview: { stage: 'recruiter' },
}

describe('role handoff', () => {
  it('normalizes a package: trims, dedupes skills, defaults required and local only', () => {
    const got = normalizeHandoff(raw)
    expect(got.ok).toBe(true)
    expect(got.handoff.skills.map((s) => s.name)).toEqual(['PLC programming', 'Ladder logic', 'SCADA', 'Commissioning'])
    expect(got.handoff.skills[3]).toMatchObject({ required: true, evidenced: false })
    expect(got.handoff.localOnly).toBe(true)
    expect(normalizeHandoff({ ...raw, localOnly: false }).handoff.localOnly).toBe(false)
  })

  it('refuses packages without a version or role title', () => {
    expect(normalizeHandoff({ ...raw, v: 2 }).ok).toBe(false)
    expect(normalizeHandoff({ ...raw, role: { company: 'X' } }).ok).toBe(false)
    expect(normalizeHandoff(null).ok).toBe(false)
    expect(normalizeHandoff([raw]).ok).toBe(false)
  })

  it('round-trips through the link fragment, including non-ASCII text', () => {
    const h = normalizeHandoff({ ...raw, role: { ...raw.role, company: 'Zürich Robotik — “Nord”' } }).handoff
    const hash = encodeHandoff(h)
    expect(hash.startsWith(HANDOFF_PREFIX)).toBe(true)
    expect(isHandoffHash(hash)).toBe(true)
    expect(hash.slice(HANDOFF_PREFIX.length)).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeHandoff(hash)).toEqual({ ok: true, handoff: h })
  })

  it('rejects damaged or oversized fragments', () => {
    expect(decodeHandoff('#capture').ok).toBe(false)
    expect(decodeHandoff('#prep=!!!').ok).toBe(false)
    expect(decodeHandoff('#prep=bm90IGpzb24').ok).toBe(false)
    expect(decodeHandoff(`#prep=${'a'.repeat(70_000)}`).ok).toBe(false)
  })

  it('orders gaps required first and leaves evidenced skills out', () => {
    expect(gapsOf(normalizeHandoff(raw).handoff).map((s) => s.name)).toEqual(['Ladder logic', 'Commissioning', 'SCADA'])
  })

  it('builds a gap climb and a recruiter climb that Stepwise accepts', () => {
    const h = normalizeHandoff(raw).handoff
    let n = 0
    const tracks = buildPrep(h, { now: 1, uuid: () => `t${++n}` })
    expect(validTracks(tracks)).toBe(true)
    expect(tracks).toHaveLength(2)
    const [gap, interview] = tracks
    expect(gap.concepts.map((c) => c.name)).toEqual(['Ladder logic', 'Commissioning', 'SCADA'])
    expect(gap.concepts[0].summary).toMatch(/^Required for Controls Engineer at Northwind Systems/)
    expect(gap.concepts[2].summary).toMatch(/^Preferred/)
    expect(interview.interview).toBe('recruiter')
    expect(interview.concepts.some((c) => c.id === 'why-company')).toBe(true)
    expect(interview.context).toContain('Wired and tested 12 conveyor stations')
    expect(interview.context).toContain('Ladder logic (required; not yet evidenced)')
    expect(gap.handoff).toEqual({ source: 'Placement portal', role: 'Controls Engineer', company: 'Northwind Systems' })
    expect(describePrep(h, tracks)).toEqual({ role: 'Controls Engineer at Northwind Systems', source: 'Placement portal', gaps: 3, stage: 'recruiter', questions: interview.concepts.length })
  })

  it('makes technical questions from the required skills', () => {
    const h = normalizeHandoff({ ...raw, interview: { stage: 'technical' } }).handoff
    const interview = buildPrep(h).find((t) => t.interview)
    expect(interview.interview).toBe('technical')
    expect(interview.concepts.map((c) => c.name)).toEqual(['How would you use PLC programming in this role?', 'How would you use Ladder logic in this role?', 'How would you use Commissioning in this role?'])
    expect(interview.concepts.every((c) => c.type === 'interview')).toBe(true)
    expect(new Set(interview.concepts.map((c) => c.id)).size).toBe(3)
  })

  it('skips the gap climb when every skill is evidenced and defaults to a recruiter round', () => {
    const h = normalizeHandoff({ v: 1, role: { title: 'Test Engineer' }, skills: [{ name: 'Python', evidenced: true }] }).handoff
    const tracks = buildPrep(h)
    expect(tracks).toHaveLength(1)
    expect(tracks[0].interview).toBe('recruiter')
    expect(validTracks(tracks)).toBe(true)
  })

  it('keeps duplicate-looking gap names on distinct step ids', () => {
    const h = normalizeHandoff({ v: 1, role: { title: 'Dev' }, skills: [{ name: 'C++' }, { name: 'C#' }] }).handoff
    const ids = buildPrep(h)[0].concepts.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('caps the grading context', () => {
    const h = normalizeHandoff({ ...raw, role: { ...raw.role, summary: 'x'.repeat(6000), brief: 'y'.repeat(3000) }, facts: Array.from({ length: 60 }, () => 'z'.repeat(500)) }).handoff
    expect(contextFor(h).length).toBeLessThanOrEqual(15_000)
  })
})
