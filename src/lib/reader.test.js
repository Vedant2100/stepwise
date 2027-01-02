import { describe, expect, it } from 'vitest'
import { chapterFor } from './reader.js'

const posts = [{ title: 'Model report' }, { title: 'Evaluation' }]
const threads = [{ name: 'Training', link: 'P0 presents the method.' }, { name: 'Results', link: 'P1 measures it.' }]
const source = (post, quote) => ({ post, quote })
const idea = (id, claim, thread, sources = []) => ({ id, claim, thread, sources, status: 'new' })

describe('a chapter from a saved distillation', () => {
  it('keeps local ids, thread order, and source indices without modifying the saved data', () => {
    const result = {
      ...idea('k0', 'The scores rise.', 1, [source(1, 'Scores rose five points.')]),
      name: 'Test set', explanation: 'The scores measure held-out tasks.', connection: 'P1 tests P0.',
    }
    const method = idea('k1', 'Method', 0)
    const many = {
      posts, threads,
      ideas: [result, method, { ...idea('k2', 'Skip', 0), status: 'known' }, idea('k3', 'More', null)],
      flow: [{ from: 'k1', to: 'k0', label: 'Tested on' }, { from: 'k2', to: 'k0', label: 'Skipped' }],
    }
    const before = structuredClone(many)
    const chapter = chapterFor(many)
    expect(chapter.ideas.map((x) => x.id)).toEqual(['k1', 'k0', 'k3'])
    expect(chapter.sections).toEqual([
      { name: 'Training', link: '“Model report” presents the method.', indices: [0] },
      { name: 'Results', link: '“Evaluation” measures it.', indices: [1] },
      { name: 'Also', link: '', indices: [2] },
    ])
    expect(chapter.ideas[1]).toMatchObject({
      name: result.name, para: 1, takeaway: result.claim, explanation: result.explanation,
      explanationIsQuote: false, sources: result.sources, connection: '“Evaluation” tests “Model report”.',
    })
    expect(chapter.flow).toEqual([{ from: 'Method', to: 'Test set', label: 'Tested on' }])
    expect(many).toEqual(before)
  })

  it('backs a vague legacy claim with the exact measured result and preserves attribution', () => {
    const result = source(1, 'Success on the benchmark rose from 11.2% to 23.5% in this run.')
    const legacy = idea('k4', 'One training run can tune several efforts, and performance improved a lot on DeepSWE.', 1, [
      source(0, 'We varied the reasoning budget.'), result,
    ])
    const { ideas } = chapterFor({ posts, threads, ideas: [legacy] })
    expect(ideas[0]).toMatchObject({
      name: 'DeepSWE', takeaway: legacy.claim, explanation: result.quote,
      explanationIsQuote: true, explanationSource: result, excerpt: result.quote,
    })
  })

  it('never expands a claim with a quiz premise or a repeated quote', () => {
    const x = idea('k1', 'Memory can fill.', null, [source(0, 'Memory can fill.')])
    const { ideas } = chapterFor({ posts, ideas: [{ ...x, check: { setup: 'An imaginary example' } }] })
    expect(ideas[0]).toMatchObject({ explanation: '', explanationIsQuote: false, excerpt: x.claim })
    expect(chapterFor({ ideas: [{ ...x, status: 'known' }] })).toEqual({ ideas: [], flow: [], sections: [] })
  })

  it('links only uniquely attributed comparisons, even with duplicate titles and shared threads', () => {
    const a = source(0, 'Method A did better.'), b = source(1, 'Method B did better.')
    const ideas = [idea('k0', 'Result', 0, [a]), idea('k1', 'Result', 0, [b])]
    const many = { posts, threads, ideas }
    expect(chapterFor(many).flow).toEqual([])
    const tensions = [{ on: 'Different results', sources: [b, a] }]
    expect(chapterFor({ ...many, tensions }).flow).toEqual([{ from: 'Result', to: 'Result (2)', label: 'Contrasts with' }])
    expect(chapterFor({ ...many, tensions, ideas: [...ideas, idea('k2', 'Another claim', 0, [a])] }).flow).toEqual([])
  })
})
