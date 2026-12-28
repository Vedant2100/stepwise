import { expect, test } from 'vitest'
import { exercisePrompt, planPrompt, system } from './prompts.js'

test('the model is told that every learner-facing field renders Markdown, and what stays plain', () => {
  const s = system({ title: 't', concepts: [] })
  expect(s).toMatch(/titles, concept names, labels, questions, prompts, cards, choices, sort items, bucket names, interview questions, answers, hints and explanations/)
  expect(s).toMatch(/`backticks` for code/)
  expect(s).toMatch(/never as one run-on line/)
  expect(s).toMatch(/a short list when a problem gives several values/)
  expect(s).toMatch(/number with units in \$\.\.\.\$/)
  expect(s).toContain('$3 \\times 10^{20}$')
  expect(s).toMatch(/GFM table for givens or a comparison/)
  expect(s).toMatch(/```mermaid fenced diagram/)
  expect(s).toMatch(/Short fields \(titles, names, labels, items, choices, spoken questions\) take inline Markdown only/)
  expect(s).toMatch(/read aloud with the Markdown removed/)
  expect(s).toMatch(/Short exact answers that the learner types back .* stay plain words and numbers, because they are matched as typed/)
  expect(s).not.toMatch(/stay plain text/)
  expect(s).not.toMatch(/options and short answers are plain text/)
})

test('climb titles and concept names may carry inline Markdown', () => {
  const p = planPrompt('Learn sorting')
  expect(p).toContain('"title":"short title, inline markdown"')
  expect(p).toContain('"name":"short name, inline markdown (e.g. $O(n \\log n)$ or `softmax`)"')
})

test('question fields in the exercise shapes are marked as Markdown', () => {
  const track = { objective: 'o', title: 't', concepts: [], log: [] }
  const concept = { id: 'c', name: 'C', type: 'concept', summary: 's', pL: 0.1 }
  expect(exercisePrompt('drill', concept, track)).toContain('"front":"prompt, markdown"')
  expect(exercisePrompt('trace', concept, track)).toContain('"ask":"markdown","choices":["markdown","markdown"]')
  expect(exercisePrompt('sim', concept, track)).toContain('"ask":"markdown: a prediction')
  expect(exercisePrompt('explain', concept, track)).toContain('"question":"markdown"')
  expect(exercisePrompt('sort', concept, track)).toContain('"buckets":[{"name":"inline markdown","items":["inline markdown"]}]')
  expect(exercisePrompt('sort', concept, track)).toContain('Items are short phrases in inline markdown')
  expect(exercisePrompt('interview', concept, track)).toContain('"ask":"the question as spoken, inline markdown')
  expect(exercisePrompt('drill', concept, track)).toContain('"back":"short exact answer, plain text"')
})
