import { expect, test } from 'vitest'
import { exercisePrompt, system } from './prompts.js'

test('the model is told that question fields render Markdown, and what stays plain', () => {
  const s = system({ title: 't', concepts: [] })
  expect(s).toMatch(/questions, prompts, cards, choices, answers, hints and explanations/)
  expect(s).toMatch(/`backticks` for code/)
  expect(s).toMatch(/never as one run-on line/)
  expect(s).toMatch(/a short list when a problem gives several values/)
  expect(s).toMatch(/number with units in \$\.\.\.\$/)
  expect(s).toContain('$3 \\times 10^{20}$')
  expect(s).toMatch(/sort items and bucket names stay plain text/)
  expect(s).not.toMatch(/options and short answers are plain text/)
})

test('question fields in the exercise shapes are marked as Markdown', () => {
  const track = { objective: 'o', title: 't', concepts: [], log: [] }
  const concept = { id: 'c', name: 'C', type: 'concept', summary: 's', pL: 0.1 }
  expect(exercisePrompt('drill', concept, track)).toContain('"front":"prompt, markdown"')
  expect(exercisePrompt('trace', concept, track)).toContain('"ask":"markdown","choices":["markdown","markdown"]')
  expect(exercisePrompt('sim', concept, track)).toContain('"ask":"markdown: a prediction')
  expect(exercisePrompt('explain', concept, track)).toContain('"question":"markdown"')
})
