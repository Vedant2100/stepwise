import { sameBack, sameStep } from '../src/lib/stepcheck.js'

// The prose in each workspace's exercise: what the learner reads, which may be
// reworded or reformatted (Markdown, TeX). `[]` stands for every
// entry of a list. Everything else in an exercise (code, starters, references,
// tests and their names, checks, setup, solutions, compute, slider params,
// answer indexes, sort items and bucket names, recorded outputs, env, runtime,
// ids, any field not listed) is part of how the exercise works or is scored,
// and must stay exactly as saved.
export const TEXT_FIELDS = {
  code: ['brief', 'hints[]'],
  explain: ['question', 'rubric[]', 'reference'],
  work: ['problem', 'reference[]', 'answer'],
  steps: ['problem', 'steps[].hint'],
  drill: ['cards[].front'],
  sort: ['prompt', 'why'],
  readcode: ['snippets[].ask', 'debug.brief'],
  sim: ['intro', 'chart', 'params[].label', 'questions[].ask', 'questions[].answer'],
  notebook: ['intro', 'tasks[].ask'],
  trace: ['brief', 'questions[].ask', 'questions[].choices[]', 'questions[].why'],
  interview: ['role', 'questions[].ask', 'questions[].strong[]', 'questions[].followup'],
  absorb: ['chunks[].excerpt', 'chunks[].key', 'chunks[].cue', 'connect'],
}

// Answers the learner types back: they may change only in ways the app's own
// answer check ignores, so a right answer stays right.
export const ANSWER_FIELDS = {
  drill: { 'cards[].back': { same: sameBack, rule: 'the learner types this answer and only its letters and digits are compared, so only formatting that keeps them (bold, backticks, $...$, punctuation) may change' } },
  steps: { 'steps[].expected': { same: sameStep, rule: 'the learner’s step is checked against it ignoring only case, spaces, $ delimiters and a final period, so only those may change' } },
}

// Text fields Stepwise shows without Markdown today: simulation slider labels
// lose their formatting, and the interviewer role shows its syntax literally.
export const PLAIN_SHOWN = {
  sim: ['params[].label'],
  interview: ['role'],
}

const IMAGE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)/g
const images = (s) => [...s.matchAll(IMAGE)].map((m) => m[1])
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x)
const show = (v) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return JSON.stringify(s.length > 80 ? `${s.slice(0, 77)}...` : s)
}

// Compares a saved exercise with a proposed one. Returns the text paths that
// changed and, for anything else that differs, an error naming the field.
// Warnings flag Markdown in a field Stepwise shows as plain text.
export function textOnlyChanges(env, before, after) {
  const text = new Set(TEXT_FIELDS[env] ?? [])
  const answers = ANSWER_FIELDS[env] ?? {}
  const plain = new Set(PLAIN_SHOWN[env] ?? [])
  const changed = []
  const errors = []
  const warnings = []

  const walk = (a, b, at, shape) => {
    if (text.has(shape)) {
      if (a === b) return
      if (typeof b !== 'string' || !b.trim()) return errors.push(`${at} must stay a non-empty string.`)
      if (typeof a === 'string') {
        const lost = images(a).filter((src) => !b.includes(src))
        if (lost.length) return errors.push(`${at} dropped its figure ${show(lost[0])}; keep every image in the text.`)
      }
      if (plain.has(shape) && /[*_`$#[\]]/.test(b)) warnings.push(`${at} shows as plain text in Stepwise, so its Markdown formatting is not shown.`)
      return changed.push(at)
    }
    if (answers[shape]) {
      if (a === b) return
      if (typeof a === 'string' && typeof b === 'string' && answers[shape].same(b, a)) return changed.push(at)
      return errors.push(`${at} changed from ${show(a)} to ${show(b)}: ${answers[shape].rule}.`)
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return errors.push(`${at} has ${a.length} entries; keep all ${a.length}, in the same order.`)
      return a.forEach((x, i) => walk(x, b[i], `${at}[${i}]`, `${shape}[]`))
    }
    if (isObj(a) && isObj(b)) {
      const name = (k) => (at ? `${at}.${k}` : k)
      for (const k of Object.keys(a)) if (!(k in b)) errors.push(`${name(k)} is missing; send back every field exactly as saved.`)
      for (const k of Object.keys(b)) if (!(k in a)) errors.push(`${name(k)} is new; only existing text fields may change.`)
      for (const k of Object.keys(a)) if (k in b) walk(a[k], b[k], name(k), shape ? `${shape}.${k}` : k)
      return
    }
    if (a !== b) errors.push(`${at || 'exercise'} is not text and must stay exactly as saved (was ${show(a)}, now ${show(b)}).`)
  }

  walk(before, after, '', '')
  return { changed, errors, warnings }
}

// What a step's exercise lets an editor change, for the agent reading it.
export const editableFields = (env) => ({
  text: TEXT_FIELDS[env] ?? [],
  formatOnly: Object.keys(ANSWER_FIELDS[env] ?? {}),
})
