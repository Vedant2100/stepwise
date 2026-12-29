import { describe, expect, it } from 'vitest'
import { sectionOf, sectionsOf, sourceLine } from './sections.js'

const c = (id, section, summary = '') => ({ id, section, summary })
describe('sections', () => {
  it('groups an imported repo by its sections, in order', () => {
    const t = { pack: { owner: 'neetcode-gh', repo: 'leetcode' }, concepts: [c('a', 'Arrays'), c('b', 'Arrays'), c('c', 'Stack')] }
    expect(sectionsOf(t).map((s) => [s.name, s.steps.length])).toEqual([['Arrays', 2], ['Stack', 1]])
  })
  it('reads an older import\'s section from the step summary', () => {
    const t = { pack: {}, concepts: [{ id: 'a', summary: 'Linked List, Easy' }] }
    expect(sectionOf(t.concepts[0], t)).toBe('Linked List')
  })
  it('has no sections for a climb without them, or with only one', () => {
    expect(sectionsOf({ concepts: [{ id: 'a', summary: 'An idea, with a comma' }] })).toBeNull()
    expect(sectionsOf({ pack: {}, concepts: [c('a', 'Arrays'), c('b', 'Arrays')] })).toBeNull()
  })
  it('names the source quietly, with no link', () => {
    expect(sourceLine({ pack: { owner: 'neetcode-gh', repo: 'leetcode' } })).toBe('neetcode-gh/leetcode on GitHub')
    expect(sourceLine({ pages: [{ url: 'https://www.blog.example/attention' }] })).toBe('From blog.example')
    expect(sourceLine({ pages: [{ url: 'https://a.example/1' }, { url: 'https://b.example/2' }] })).toBe('From 2 posts')
    expect(sourceLine({ objective: 'Learn attention' })).toBe('')
  })
})
