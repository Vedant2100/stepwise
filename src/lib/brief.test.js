import { describe, expect, it } from 'vitest'
import { splitBrief } from './brief.js'

describe('splitBrief', () => {
  const md = '**Context.** Bytes, not characters.\n\n**Worked example.** "é" is two bytes.\n\n**Your task.** Implement `f(x)`.\nKeep order.\n\n**Think about / verify.** Empty text.\n\n**Official source:** [A1 handout](https://example.com/a1.pdf) · `run_x`'
  it('puts the task first and folds context and worked example under background', () => {
    expect(splitBrief(md)).toEqual({
      main: 'Implement `f(x)`.\nKeep order.',
      check: 'Empty text.',
      source: '[A1 handout](https://example.com/a1.pdf) · `run_x`',
      background: [{ label: 'Context', text: 'Bytes, not characters.' }, { label: 'Worked example', text: '"é" is two bytes.' }],
    })
  })
  it('leads with the context when a brief has no task paragraph', () => {
    const b = splitBrief('**Context.** Compare two tokenizers.\n\n**Worked example.** 120 bytes in 30 tokens.')
    expect(b.main).toBe('Compare two tokenizers.')
    expect(b.background).toEqual([{ label: 'Worked example', text: '120 bytes in 30 tokens.' }])
  })
  it('leaves an unlabelled brief alone', () => {
    expect(splitBrief('Write a function that adds two numbers.')).toBeNull()
    expect(splitBrief(undefined)).toBeNull()
  })
})
