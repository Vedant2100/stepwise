import { describe, expect, it } from 'vitest'
import { splitBrief, splitSource } from './brief.js'

describe('splitBrief', () => {
  const md = '**Context.** Bytes, not characters.\n\n**Worked example.** "é" is two bytes.\n\n**Your task.** Implement `f(x)`.\nKeep order.\n\n**Think about / verify.** Empty text.\n\n**Official source:** [A1 handout](https://example.com/a1.pdf) · `run_x`'
  it('puts the task first and folds context and worked example under background', () => {
    expect(splitBrief(md)).toEqual({
      main: 'Implement `f(x)`.\nKeep order.',
      figure: null,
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
  it('keeps a figure in view under the task instead of folding it', () => {
    const b = splitBrief('**Context.** A bowl.\n\n**Figure.** ![Steps down a bowl](/figures/gd/bowl.svg)\n\n**Your task.** Pick a step size.')
    expect(b.main).toBe('Pick a step size.')
    expect(b.figure).toBe('![Steps down a bowl](/figures/gd/bowl.svg)')
    expect(b.background).toEqual([{ label: 'Context', text: 'A bowl.' }])
  })
  it('leaves an unlabelled brief alone', () => {
    expect(splitBrief('Write a function that adds two numbers.')).toBeNull()
    expect(splitBrief(undefined)).toBeNull()
  })
})

it('splitSource pulls a trailing official source off an answer', () => {
  const back = 'Mechanics, mindset and intuitions.\n\n**Official source:** [Lecture 1](https://cs336.stanford.edu/lectures/?trace=lecture_01)'
  expect(splitSource(back)).toEqual({ body: 'Mechanics, mindset and intuitions.', source: '[Lecture 1](https://cs336.stanford.edu/lectures/?trace=lecture_01)' })
})

it('splitSource leaves text without a source paragraph alone', () => {
  const back = 'Mix data sources: web, code and books.'
  expect(splitSource(back)).toEqual({ body: back, source: null })
})
