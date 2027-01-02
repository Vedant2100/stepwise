import { describe, expect, it, vi } from 'vitest'
import { ONE_CALL_MAX, claimsFromIdeas, distill, fitClaims, normalizeClaims, postClaims, resolveClaims, sections } from './distill.js'
import { findExcerpt, normalizeIngest } from './ingestion.js'
import { keptText, readingItem } from './reading.js'

const q = (n) => ({ setup: 's', ask: `Question ${n}?`, options: ['a', 'b', 'c'], answer: 0 })
const sentence = (k, i) => `Section ${k} makes point number ${i} about how memory agents decide what to keep.`

function longPost(n = 6) {
  const out = []
  for (let k = 0; k < n; k++) {
    out.push(`## Part ${k}`)
    for (let p = 0; p < 9; p++) out.push(Array.from({ length: 12 }, (_, i) => sentence(k, p * 12 + i)).join(' '))
  }
  return out.join('\n\n')
}

describe('sections', () => {
  it('splits a long post on paragraph breaks, prefers headings, and loses nothing', () => {
    const text = longPost()
    const parts = sections(text, 9000)
    expect(parts.length).toBeGreaterThan(3)
    expect(parts.every((s) => s.length <= 9000)).toBe(true)
    expect(parts.join('\n\n')).toBe(text)
    expect(parts.slice(1).every((s) => s.startsWith('## Part'))).toBe(true)
  })
})

describe('claims', () => {
  it('keeps only claims whose quote is really in the section', () => {
    const s = 'Agents forget because context windows are finite. Summaries lose detail over time.'
    const got = normalizeClaims({ claims: [
      { claim: 'Agents forget.', quote: 'Agents forget because context windows are finite.', kind: 'mechanism', weight: 3 },
      { claim: 'Made up.', quote: 'Agents remember everything forever and ever.', kind: 'result', weight: 3 },
      { claim: 'Bad kind.', quote: 'Summaries lose detail over time.', kind: 'vibes', weight: 9 },
    ] }, s, 2)
    expect(got.map((c) => [c.id, c.kind, c.weight])).toEqual([['c2.0', 'mechanism', 3], ['c2.1', 'argument', 2]])
  })

  it('drops details before key points to fit the request limit, keeping post order', () => {
    const c = (id, weight, len) => ({ id, claim: 'x', quote: 'q'.repeat(len), scope: '', weight })
    const kept = fitClaims([c('a', 3, 400), c('b', 1, 400), c('c', 2, 400), c('d', 1, 400)], 1000)
    expect(kept.map((x) => x.id)).toEqual(['a', 'c'])
  })

  it('turns claim ids in the reply into exact quotes the ingest flow can place', () => {
    const claims = [{ id: 'c0.0', quote: 'Agents forget because context windows are finite.' }, { id: 'c1.0', quote: 'Summaries lose detail over time.' }]
    const out = resolveClaims({ ideas: [{ name: 'Why agents forget', from: 'c0.0' }, { name: 'Ghost', from: 'c9.9' }], highlights: ['c1.0', 'nope'] }, claims)
    expect(out.ideas[0].excerpt).toBe(claims[0].quote)
    expect(out.ideas[1].excerpt).toBeUndefined()
    expect(out.highlights).toEqual([{ text: 'Summaries lose detail over time.', gloss: '' }])
  })
})

describe('distill', () => {
  it('sends a short post to the model in one call, as before', async () => {
    const ask = vi.fn(async () => ({ ideas: [] }))
    const { claims } = await distill({ title: 'T', text: 'Short post. '.repeat(100) }, ask, { system: 'sys' })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0][1]).toContain('POST: T')
    expect(claims).toBeNull()
  })

  it('reads a long post in full: claims from every section at once, then ideas from those claims', async () => {
    const text = longPost(8)
    expect(text.length).toBeGreaterThan(ONE_CALL_MAX)
    const parts = sections(text)
    const steps = []
    const ask = vi.fn(async (system, prompt, opts) => {
      if (opts.model === 'haiku') {
        const k = +prompt.match(/SECTION (\d+) OF/)[1] - 1
        return { claims: [{ claim: `Point from part ${k}`, quote: sentence(k, 0), kind: 'mechanism', weight: 3, scope: '' }] }
      }
      expect(prompt.length).toBeLessThan(60000)
      expect(prompt).toContain(`[c${parts.length - 1}.0]`)
      return { title: 'Memory agents', ideas: [0, 3, parts.length - 1].map((k) => ({ name: `Idea ${k}`, from: `c${k}.0`, predict: q(1), takeaway: 't', gloss: '', recall: q(2) })), flow: [], highlights: ['c1.0'] }
    })
    const { raw, claims } = await distill({ title: 'Memory', text }, ask, { system: 'sys', onStep: (s) => steps.push(s.phase) })
    expect(ask.mock.calls.filter((c) => c[2].model === 'haiku')).toHaveLength(parts.length)
    expect(claims).toHaveLength(parts.length)
    const out = normalizeIngest(raw, text, () => 0.5)
    expect(out.ideas.map((x) => x.excerpt)).toEqual([sentence(0, 0), sentence(3, 0), sentence(parts.length - 1, 0)])
    expect(out.highlights).toEqual([sentence(1, 0)])
    expect(steps[0]).toBe('claims')
    expect(steps.at(-1)).toBe('ideas')
  })

  it('stops when the learner stops, and explains when a post yields too few claims', async () => {
    const text = longPost(8)
    const stopped = Object.assign(new Error('Stopped.'), { stopped: true })
    await expect(distill({ title: 'T', text }, async () => { throw stopped }, {})).rejects.toBe(stopped)
    await expect(distill({ title: 'T', text }, async () => ({ claims: [] }), {})).rejects.toThrow(/enough clear ideas/)
  })

  it('gives a short post a claim list too', () => {
    expect(claimsFromIdeas({ ideas: [{ takeaway: 't', excerpt: 'e' }], highlights: ['h'] }).map((c) => c.id)).toEqual(['i0', 'h0'])
  })
})

describe('findExcerpt', () => {
  it('matches a quote despite spacing, curly quotes and case', () => {
    const para = 'See the “docs” , and  the guide. Then build.'
    const span = findExcerpt(para, 'see the "docs", and the guide.')
    expect(para.slice(...span)).toBe('See the “docs” , and  the guide.')
    expect(findExcerpt(para, 'nothing like this at all')).toBeNull()
  })
})

describe('saved readings', () => {
  it('keeps the whole text of a short post, and only the idea paragraphs of a long one', () => {
    expect(keptText('short', ['x'])).toBe('short')
    const text = longPost(8)
    const kept = keptText(text, [sentence(5, 24)], 2000)
    expect(kept).toContain('## Part 5')
    expect(kept).toContain(sentence(5, 24))
    expect(kept.length).toBeLessThanOrEqual(2000)
  })

  it('stores the claims with the reading', () => {
    const item = readingItem({ title: 'P', url: 'u', text: 'body', ideas: [{ src: 0, excerpt: 'e' }], claims: [{ id: 'c0.0', quote: 'e' }] })
    expect(item.reading.claims).toEqual([{ id: 'c0.0', quote: 'e' }])
    expect(item.reading.ideas[0].src).toBeUndefined()
  })
})

it('leaves a post retryable if a later section fails during consolidation', async () => {
  const text = longPost(8)
  const ask = async (_, prompt) => {
    if (!prompt.includes('SECTION 1 OF')) throw new Error('busy')
    return { claims: [{ claim: 'Memory', quote: sentence(0, 0) }] }
  }
  await expect(postClaims({ title: 'Memory', text }, ask, { strict: true })).rejects.toThrow('busy')
})
