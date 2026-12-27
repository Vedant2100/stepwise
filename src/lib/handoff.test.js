import { describe, expect, it } from 'vitest'
import { HANDOFF_PREFIX, buildPrep, decodeHandoff, describePrep, encodeHandoff, gapsOf, isHandoffHash, normalizeHandoff } from './handoff.js'
import { validTracks } from './storage.js'

const raw = {
  v: 1,
  source: 'Placement portal',
  role: { title: 'Controls Engineer', company: 'Northwind Systems', summary: 'PLC programming and commissioning on site.', brief: 'Builds warehouse automation.' },
  skills: [
    { name: 'PLC programming', required: true, evidenced: true },
    { name: 'Ladder logic', required: true, evidenced: false },
    { name: 'SCADA', required: false, evidenced: false },
    { name: 'Commissioning', required: true, evidenced: false },
  ],
  facts: ['Wired and tested 12 conveyor stations during a 2025 internship.'],
  interview: { stage: 'recruiter' },
}
const errorFor = (changes) => normalizeHandoff({ ...raw, ...changes }).error

describe('role handoff: validation', () => {
  it('accepts a valid package and keeps local only on unless the sender turns it off', () => {
    const got = normalizeHandoff(raw)
    expect(got.ok).toBe(true)
    expect(got.handoff.skills.map((s) => s.name)).toEqual(['PLC programming', 'Ladder logic', 'SCADA', 'Commissioning'])
    expect(got.handoff.localOnly).toBe(true)
    expect(normalizeHandoff({ ...raw, localOnly: false }).handoff.localOnly).toBe(false)
  })

  it('refuses with the reason instead of guessing', () => {
    expect(normalizeHandoff(null).error).toBe('This is not a role package.')
    expect(normalizeHandoff([raw]).error).toBe('This is not a role package.')
    expect(errorFor({ v: 2 })).toBe('This role package is version 2; Stepwise reads version 1.')
    expect(errorFor({ role: { company: 'X' } })).toBe('The role package has no role title.')
    expect(errorFor({ role: { title: '  ' } })).toBe("The role package's role title must be text.")
    expect(errorFor({ role: { title: 'x'.repeat(201) } })).toBe("The role package's role title is longer than 200 characters.")
    expect(errorFor({ skills: 'PLC' })).toBe("The role package's skills must be a list.")
    expect(errorFor({ skills: [{ name: 'PLC programming', evidenced: true }] })).toBe('Skill "PLC programming" needs "required" and "evidenced" set to true or false.')
    expect(errorFor({ skills: [...raw.skills, { name: 'ladder logic', required: true, evidenced: false }] })).toBe('The role package lists "ladder logic" twice.')
    expect(errorFor({ skills: Array.from({ length: 41 }, (_, i) => ({ name: `s${i}`, required: true, evidenced: false })) })).toBe('The role package lists more than 40 skills.')
    expect(errorFor({ facts: [''] })).toBe("The role package's fact 1 must be text.")
    expect(errorFor({ interview: { stage: 'onsite' } })).toBe('The interview stage must be one of recruiter, behavioral, technical.')
    expect(errorFor({ interview: { stage: 'technical' }, skills: [{ name: 'SCADA', required: false, evidenced: false }] })).toBe('A technical round needs at least one required skill to ask about.')
    expect(errorFor({ localOnly: 'yes' })).toBe('The role package\'s "localOnly" must be true or false.')
  })

  it('refuses a package with nothing to practice', () => {
    expect(errorFor({ interview: undefined, skills: [{ name: 'Python', required: true, evidenced: true }] }))
      .toBe('The role package has nothing to practice: every skill is already evidenced and it names no interview round.')
  })

  it('refuses text that adds up past the grading limit instead of cutting it', () => {
    const facts = Array.from({ length: 40 }, () => 'z'.repeat(500))
    expect(errorFor({ facts })).toMatch(/^The role package's text adds up to more than 15,000 characters/)
  })
})

describe('role handoff: the link', () => {
  it('round-trips through the fragment, including non-ASCII text', () => {
    const h = normalizeHandoff({ ...raw, role: { ...raw.role, company: 'Zürich Robotik “Nord”' } }).handoff
    const hash = encodeHandoff(h)
    expect(hash.startsWith(HANDOFF_PREFIX)).toBe(true)
    expect(isHandoffHash(hash)).toBe(true)
    expect(hash.slice(HANDOFF_PREFIX.length)).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeHandoff(hash)).toEqual({ ok: true, handoff: h })
  })

  it('says why a link fails', () => {
    expect(decodeHandoff('#capture').error).toBe('No role package in this link.')
    expect(decodeHandoff('#prep=!!!').error).toBe('The role package in this link is damaged.')
    expect(decodeHandoff('#prep=bm90IGpzb24').error).toBe('The role package in this link is damaged.')
    expect(decodeHandoff(`#prep=${'a'.repeat(70_000)}`).error).toBe('The role package in this link is longer than 60,000 characters.')
  })
})

describe('role handoff: the climbs', () => {
  it('orders gaps required first and leaves evidenced skills out', () => {
    expect(gapsOf(normalizeHandoff(raw).handoff).map((s) => s.name)).toEqual(['Ladder logic', 'Commissioning', 'SCADA'])
  })

  it('builds a gap climb and a recruiter climb that Stepwise accepts', () => {
    const h = normalizeHandoff(raw).handoff
    let n = 0
    const tracks = buildPrep(h, { now: 1, uuid: () => `t${++n}` })
    expect(validTracks(tracks)).toBe(true)
    const [gap, interview] = tracks
    expect(gap.concepts.map((c) => c.name)).toEqual(['Ladder logic', 'Commissioning', 'SCADA'])
    expect(gap.concepts[0].summary).toMatch(/^Required for Controls Engineer at Northwind Systems/)
    expect(gap.concepts[2].summary).toMatch(/^Preferred/)
    expect(interview.interview).toBe('recruiter')
    expect(interview.concepts.some((c) => c.id === 'why-company')).toBe(true)
    expect(interview.context).toContain('Wired and tested 12 conveyor stations')
    expect(interview.context).toContain('Ladder logic (required; not yet evidenced)')
    expect(gap.handoff).toEqual({ source: 'Placement portal', role: 'Controls Engineer', company: 'Northwind Systems' })
    expect(describePrep(h, tracks)).toEqual({ title: 'Controls Engineer', company: 'Northwind Systems', source: 'Placement portal', gaps: ['Ladder logic', 'Commissioning', 'SCADA'], stage: 'recruiter', questions: interview.concepts.length })
  })

  it('makes the gap climb only when no interview round is named', () => {
    const h = normalizeHandoff({ ...raw, interview: undefined }).handoff
    const tracks = buildPrep(h)
    expect(tracks).toHaveLength(1)
    expect(tracks[0].interview).toBeUndefined()
    expect(describePrep(h, tracks)).toMatchObject({ stage: null, questions: 0 })
  })

  it('makes the interview climb only when every skill is evidenced', () => {
    const h = normalizeHandoff({ ...raw, skills: [{ name: 'Python', required: true, evidenced: true }] }).handoff
    const tracks = buildPrep(h)
    expect(tracks.map((t) => t.interview)).toEqual(['recruiter'])
    expect(validTracks(tracks)).toBe(true)
  })

  it('asks a technical question for every required skill', () => {
    const h = normalizeHandoff({ ...raw, interview: { stage: 'technical' } }).handoff
    const interview = buildPrep(h).find((t) => t.interview)
    expect(interview.concepts.map((c) => c.name)).toEqual(['How would you use PLC programming in this role?', 'How would you use Ladder logic in this role?', 'How would you use Commissioning in this role?'])
    expect(interview.concepts.every((c) => c.type === 'interview')).toBe(true)
    expect(new Set(interview.concepts.map((c) => c.id)).size).toBe(3)
  })

  it('keeps names that slug the same on distinct step ids', () => {
    const h = normalizeHandoff({ v: 1, role: { title: 'Dev' }, skills: [{ name: 'C++', required: true, evidenced: false }, { name: 'C#', required: true, evidenced: false }], interview: { stage: 'technical' } }).handoff
    for (const t of buildPrep(h)) expect(new Set(t.concepts.map((c) => c.id)).size).toBe(t.concepts.length)
  })
})

describe('role handoff: minimal packages', () => {
  it('round-trips a package with only a title and one gap', () => {
    const h = normalizeHandoff({ v: 1, role: { title: 'Test Engineer' }, skills: [{ name: 'Python', required: true, evidenced: false }] }).handoff
    expect(decodeHandoff(encodeHandoff(h))).toEqual({ ok: true, handoff: h })
  })
})
