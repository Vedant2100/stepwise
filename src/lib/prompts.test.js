import { expect, test } from 'vitest'
import { EXERCISE_RULES, FIGURE_NOTE, SOURCE_LINK, exercisePrompt, fromSolutionPrompt, system } from './prompts.js'
import { AUTHORING_QUALITY } from './schemas.js'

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

const GUIDANCE = [/Self-contained context: state every definition, value and assumption/, /A worked example distinct from the task: .*never the task itself solved/, /A precise task: say exactly what to produce/, /A verifiable answer: one concrete result/]
const NO_SOURCE_LINE = 'Never add a separate "Source:" or "Official source:" line.'
const ENVS = ['absorb', 'explain', 'work', 'steps', 'code', 'drill', 'readcode', 'sort', 'notebook', 'trace', 'interview', 'sim']

test('every exercise type is asked for self-contained context, a distinct worked example, a precise task and a verifiable answer', () => {
  const track = { objective: 'o', title: 't', concepts: [], log: [], source: 'Attention weighs tokens. See https://example.com/paper.' }
  const concept = { id: 'c', name: 'C', type: 'concept', summary: 's', pL: 0.5 }
  for (const env of ENVS) {
    const p = exercisePrompt(env, concept, track)
    for (const rule of GUIDANCE) expect(p, `${env}: ${rule}`).toMatch(rule)
    expect(p, env).toContain(NO_SOURCE_LINE)
    expect(p, env).toMatch(/link a few words of the context inline/)
  }
  const pack = fromSolutionPrompt({ title: 'Two Sum', difficulty: 'Easy', section: 'Arrays', solution: 'class Solution: pass' })
  for (const rule of GUIDANCE) expect(pack).toMatch(rule)
  expect(pack).toContain(NO_SOURCE_LINE)
  expect(pack).toMatch(/Never copy LeetCode's statement or examples/)
})

test('MCP authors get the same exercise rules', () => {
  for (const rule of [...EXERCISE_RULES, SOURCE_LINK]) expect(AUTHORING_QUALITY).toContain(rule)
})

test('the source is the main material, not a strict limit, and the learner rule stays', () => {
  const s = system({ source: 'notes', context: 'my resume' })
  expect(s).not.toMatch(/Ground everything in the SOURCE|Do not teach claims the source does not support/)
  expect(s).toMatch(/Use the SOURCE you are given as the main material\. Standard, well-established knowledge may fill gaps it leaves, but never contradict it\./)
  expect(s).toMatch(/The learner's own material is the source of truth about them/)
  expect(system()).toMatch(/No source material was given/)
})

test('figure and line-chart notes survive alongside the new rules', () => {
  const track = { objective: 'o', title: 't', concepts: [], log: [], source: 'Loop.\n\n![loop](https://b.example/loop.png)' }
  const concept = { id: 'c', name: 'C', type: 'concept', summary: 's', pL: 0.5 }
  expect(exercisePrompt('explain', concept, track)).toContain(FIGURE_NOTE)
  expect(exercisePrompt('sim', concept, track)).toMatch(/"kind":"line"/)
})
