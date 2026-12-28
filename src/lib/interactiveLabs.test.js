import { describe, expect, it } from 'vitest'
import { interactiveLabFor, labCheckpoint, SYSTEM_DESIGN_LESSONS } from './interactiveLabs.js'
import { envForConcept } from './planner.js'

const ROOT = 'https://sohumdamani.github.io/SystemDesign-Projects/'
const course = { id: 'imported', title: 'System Design Lab 1 — Foundations', source: 'Original interactive course: ' + ROOT, grand: { id: 'system-design-lab', title: 'System Design Lab', order: 1 } }
const concept = (id, type = 'concept') => ({ id, name: id, type })

describe('System Design Lab integrated course', () => {
  it('maps all 43 catalogued lessons and the separate build challenge to their original runnable pages', () => {
    expect(SYSTEM_DESIGN_LESSONS).toHaveLength(43)
    expect(new Set(SYSTEM_DESIGN_LESSONS).size).toBe(43)
    for (const id of SYSTEM_DESIGN_LESSONS) {
      expect(interactiveLabFor(course, concept(id))).toMatchObject({ id, url: ROOT + '#/learn/' + id })
    }
    expect(interactiveLabFor(course, concept('rate-limiter-build')).url).toBe(ROOT + '#/build/rate-limiter')
  })

  it('recognizes the already-saved legacy import even if grand grouping is absent', () => {
    const { grand: _grand, ...legacy } = course
    expect(interactiveLabFor(legacy, concept('scale')).url).toBe(ROOT + '#/learn/scale')
    expect(interactiveLabFor({ ...legacy, source: 'unrelated' }, concept('scale'))).toBeNull()
    expect(interactiveLabFor({ ...legacy, title: 'Other course' }, concept('scale'))).toBeNull()
  })

  it('does not embed arbitrary model or user URLs, forged paths, or ordinary concepts', () => {
    expect(interactiveLabFor(course, concept('https://evil.example/'))).toBeNull()
    expect(interactiveLabFor(course, concept('../signin'))).toBeNull()
    expect(interactiveLabFor({ title: 'Unrelated course', source: ROOT }, concept('scale'))).toBeNull()
    expect(interactiveLabFor(course, { ...concept('scale'), url: 'https://evil.example/' }).url).toBe(ROOT + '#/learn/scale')
  })

  it('keeps checkpoint contents and existing progress, removing only the old redundant link paragraphs', () => {
    const lab = interactiveLabFor(course, concept('scale'))
    const original = {
      question: '[Open the original interactive lesson ↗](' + lab.url + ')\n\nComplete its interactive experiments, calculations, source-code inspection and interview prompts where provided. Then attempt this independent Stepwise checkpoint.\n\n**Context / given:** A concrete scenario.\n\n**Your task:** Solve the scenario.\n\n**Course resources:** [Home](' + ROOT + ')',
      rubric: ['A', 'B'], reference: 'Answer',
    }
    const cleaned = labCheckpoint(original, lab)
    expect(cleaned.question).toBe('**Context / given:** A concrete scenario.\n\n**Your task:** Solve the scenario.')
    expect(cleaned.rubric).toBe(original.rubric)
    expect(cleaned.reference).toBe(original.reference)
    expect(original.question).toContain('Open the original interactive lesson')
    expect(labCheckpoint(original, null)).toBe(original)
    expect(labCheckpoint({ question: 'Ordinary question' }, lab)).toEqual({ question: 'Ordinary question' })
  })

  it('restores the step environment on the old estimation exercise even without a seeded env tag', () => {
    expect(envForConcept(concept('estimation', 'procedure'), { ...course, seeded: { estimation: { problem: 'p', steps: [] } } })).toBe('steps')
    expect(envForConcept(concept('scale'), course)).toBe('explain')
    expect(envForConcept(concept('estimation', 'procedure'), { title: 'Other course' })).toBe('work')
  })
})
