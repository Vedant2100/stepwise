import { describe, expect, it } from 'vitest'
import { sceneMarkdown } from './Diagram.jsx'

const flow = { kind: 'flow', nodes: [{ id: 'a', label: '**Store** "notes"', row: 0, col: 0 }, { id: 'b', label: 'Run `grep` $x^2$', row: 1, col: 0 }], edges: [{ id: 'e', from: 'a', to: 'b', label: '~~old~~ then' }], steps: [{ says: 'one', show: ['a'] }, { says: 'two', show: ['b', 'e'] }] }
const trend = { kind: 'trend', x: 'Notes `saved`', y: '**Time**', lines: [{ id: 'l', label: '**Rereading** all', shape: 'rises' }, { id: 'm', label: '%%', shape: 'flat' }], steps: [{ says: 's', show: ['l', 'm'] }, { says: 't', show: [] }] }

describe('A video scene as one Markdown page', () => {
  it('keeps titles and labels as Markdown, with only the parts shown so far', () => {
    const md = sceneMarkdown({ title: 'Why **early** turns vanish', scene: flow, step: 0, says: 'It fills.' })
    expect(md).toMatch(/^## Why \*\*early\*\* turns vanish\n\n```mermaid\n/)
    expect(md).toContain('n_a["`**Store** \u201cnotes\u201d`"]')
    expect(md).not.toContain('n_b')
    expect(md.endsWith('It fills.')).toBe(true)
    const all = sceneMarkdown({ title: 't', scene: flow, step: 1 })
    expect(all).toContain('n_b["`Run \u2018grep\u2019 x^2`"]')
    expect(all).toContain('n_a -->|"`old then`"| n_b')
  })
  it('keeps prices and products as words, not math or emphasis', () => {
    const md = sceneMarkdown({ title: 'From $5 to $10', says: 'a*b costs $5 now' })
    expect(md).toContain('## From \\$5 to \\$10')
    expect(md).toContain('a\\*b costs \\$5 now')
    expect(sceneMarkdown({ title: '# Hash', says: '1. not a list' })).toBe('## \\# Hash\n\n1\\. not a list')
  })
  it('names trend lines in plain words, with no numbers on the axes', () => {
    const md = sceneMarkdown({ title: 't', scene: trend, step: 0 })
    expect(md).toContain('x-axis "Notes \u2018saved\u2019" 0 --> 1')
    expect(md).toContain('y-axis "Time" 0 --> 1')
    expect(md).toContain('line "Rereading all" [')
    expect(md).toContain('line "% %" [')
    expect(md).toContain('"showLabel": false')
  })
})
