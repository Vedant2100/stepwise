import { hideSources, describe, expect, it } from 'vitest'
import { keepSourceImages, sourceImages, splitBrief, splitSource, withoutImages } from './brief.js'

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

describe('images in generated steps', () => {
  const source = 'Intro.\n\n![](https://blog.example/posts/agent/overview.png)\n\n_Overview of the agent._\n\nMore text.'
  const allowed = sourceImages(source)
  it('keeps a figure the source carries, with the caption the model wrote', () => {
    const out = keepSourceImages({ problem: 'Look at this.\n\n![ The agent loop ](https://blog.example/posts/agent/overview.png)' }, allowed)
    expect(out.problem).toBe('Look at this.\n\n![The agent loop](https://blog.example/posts/agent/overview.png)')
  })
  it('drops image links the source does not hold, and a Figure label left empty', () => {
    const ex = {
      brief: '**Your task.** Do it.\n\n**Figure.** ![made up](https://tracker.example/pixel.png)\n\n**Think about / verify.** Edge cases.',
      cards: [{ front: 'Q ![x](javascript:alert(1))', back: 'A' }],
      tests: [{ name: 't', code: 'assert f("![a](b)") == 1' }],
    }
    const out = keepSourceImages(ex, allowed)
    expect(out.brief).toBe('**Your task.** Do it.\n\n**Think about / verify.** Edge cases.')
    expect(out.cards[0].front).not.toContain('javascript')
    expect(out.tests[0].code).toBe(ex.tests[0].code)
    expect(keepSourceImages({ q: 'plain' }, new Set())).toEqual({ q: 'plain' })
  })
  it('matches an excerpt against the source without its figure line', () => {
    expect(withoutImages('More text.\n\n![Overview](https://blog.example/posts/agent/overview.png)')).toBe('More text.')
  })
})

it('hides source and recording lines from what the learner sees, and leaves other text alone', () => {
  const step = '**Your task.** Do it.\n\n**Official source:** [A1 handout](https://example.com/a1) · `train_bpe`'
  expect(hideSources(step)).toBe('**Your task.** Do it.')
  expect(hideSources('The back.\n\n**Watch:** [Lecture 1 at 05:33](https://example.com/v)')).toBe('The back.')
  expect(hideSources('Open source software matters: it is free.')).toBe('Open source software matters: it is free.')
  expect(hideSources('Watch: the loss falls.')).toBe('Watch: the loss falls.')
})
