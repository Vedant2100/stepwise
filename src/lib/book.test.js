import { describe, expect, it } from 'vitest'
import { BOOK_MAX, SECTION, buildMap, mapText, passagesFor, sections } from './book.js'

const chapter = (name, topic, n = 30) => `${name}\n\n` + Array.from({ length: n }, (_, i) => `Paragraph ${i} about ${topic}. ${'More words on the same idea. '.repeat(8)}`).join('\n\n')
const book = [chapter('Chapter 1: Tokenizers', 'byte pair encoding merges'), chapter('Chapter 2: Attention', 'softmax attention heads'), chapter('Chapter 3: Optimizers', 'adam momentum warmup')].join('\n\n')

describe('long documents', () => {
  it('splits into sections near the size limit that cover the whole text, and caps at about 300 pages', () => {
    const s = sections(book)
    expect(s.length).toBeGreaterThan(3)
    expect(s.every((x) => x.end - x.start <= SECTION + 10)).toBe(true)
    expect(s[0].title).toBe('Chapter 1: Tokenizers')
    expect(book.slice(s.at(-1).start, s.at(-1).end)).toContain('adam momentum warmup')
    expect(sections('x '.repeat(BOOK_MAX)).at(-1).end).toBeLessThanOrEqual(BOOK_MAX + 2)
  })
  it('maps every section with Haiku in batches and plans from headings and summaries', async () => {
    const calls = []
    const ask = async (system, prompt, share) => {
      calls.push(share.model)
      const n = (prompt.match(/SECTION \d+:/g) ?? []).length
      return { sections: Array.from({ length: n }, (_, i) => ({ title: `T${i}`, summary: `S${i}` })) }
    }
    const progress = []
    const map = await buildMap('Book', book, ask, (f) => progress.push(f))
    expect(map.length).toBe(sections(book).length)
    expect(calls.every((m) => m === 'haiku')).toBe(true)
    expect(progress.at(-1)).toBe(1)
    expect(mapText('Book', map)).toMatch(/^Book .*\n\n1\. T0: S0/)
  })
  it('gives each step the sections about its concept, in reading order, within budget', () => {
    const map = sections(book).map((s) => ({ ...s, summary: '' }))
    const got = passagesFor(book, map, { name: 'Attention heads', summary: 'how softmax attention weighs tokens' }, 8000)
    expect(got).toContain('softmax attention heads')
    const count = (w) => got.split(w).length - 1
    expect(count('softmax attention')).toBeGreaterThan(5 * count('adam momentum'))
    expect(got).not.toContain('byte pair')
    expect(got.length).toBeLessThanOrEqual(8000 + 200)
  })
})
